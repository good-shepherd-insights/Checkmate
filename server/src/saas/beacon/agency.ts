import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { authApiLimiter, tooManyRequests } from "@/api/middleware/rateLimiter.js";
import type { Customer } from "@/saas/customers/customer.repository.js";
import { agencyOf, type AgencyService, type SessionUser } from "@/saas/beacon/agency.service.js";
import { requireOperatorToken } from "@/saas/customers/customer.routes.js";
import { saasConfig } from "@/saas/config.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { requireAdmin, send } from "@/saas/beacon/http.js";
import { AppError } from "@/utils/AppError.js";
import { MS_PER_HOUR } from "@/utils/time.js";

const SERVICE_NAME = "beaconAgency";

// An agency user working in a client's team carries their own team as homeTeamId; everyone else works in their own
const homeTeamOf = (req: Request) => String((req.user as SessionUser).homeTeamId ?? req.user?.teamId);

// Adding a client or a member tells whether an email already has an account at Zitadel: only a few per team an hour, so it can't serve as a lookup
const inviteLimiter = rateLimit({
	windowMs: MS_PER_HOUR,
	limit: () => saasConfig.teamInvitesPerHour,
	standardHeaders: true,
	legacyHeaders: false,
	keyGenerator: (req) => `invite:${homeTeamOf(req)}`,
	handler: tooManyRequests,
});

// Zitadel takes names of 1 to 200 characters
const personName = z.string().trim().min(1).max(200);
const person = z.object({ email: z.email(), firstName: personName, lastName: personName });
const newCustomer = person.extend({ name: z.string().trim().min(1).max(100) });
// Base64 because app.ts's HTML sanitizer, which saas code can't skip, rewrites <, > and & in a plain password
// Zitadel checks it against its policy; this only bounds it (its API takes 1 to 200)
const passwordBase64 = z
	.base64()
	.transform((encoded) => Buffer.from(encoded, "base64").toString("utf8"))
	.pipe(z.string().min(1).max(200));
const idpText = z.string().min(1).max(200);
// One way in: with both, the password wins (zod drops the unmatched idpLink)
const signUp = z.union([
	newCustomer.extend({ passwordBase64 }),
	newCustomer.extend({ idpLink: z.object({ idpId: idpText, userId: idpText, userName: idpText }) }),
]);
const newMember = person.extend({ admin: z.boolean() });
const switchBody = z.object({ teamId: z.string().min(1).max(64) });

// Agencies' routes (Beacon's /me, /agency and /team); the work is in agency.service.ts
export const createAgency = (agency: AgencyService) => {
	// requireAgency and the handler both ask: the caller's own customer is read once per request
	const homes = new WeakMap<Request, Promise<Customer | null>>();
	const home = (req: Request): Promise<Customer | null> => {
		const own = homes.get(req) ?? agency.home(homeTeamOf(req));
		homes.set(req, own);
		return own;
	};
	const requireAgency: RequestHandler = async (req, _res, next) =>
		next(agencyOf(await home(req)) ? undefined : new AppError(saasErrors.agencyOnly, { service: SERVICE_NAME }));
	const teamOf = (req: Request) => String(req.user?.teamId);

	const router = Router();

	// Create account on the Beacon login, the only sign-up: the person's own organization and team, with them as its admin.
	// shortcut: every sign-up comes from the login's address, so authApiLimiter caps all sign-ups together at 15 a minute;
	// have the login pass the visitor's address before sign-ups get near that
	if (saasConfig.signupToken)
		router.post("/signup", authApiLimiter, requireOperatorToken(saasConfig.signupToken), async (req, res) => {
			const body = signUp.parse(req.body);
			const { name, email, firstName, lastName } = body;
			const signIn = "idpLink" in body ? { idpLink: body.idpLink } : { password: body.passwordBase64 };
			send(res, { userId: await agency.signUp(name, { email, firstName, lastName }, signIn) }, "Account created");
		});

	router.get("/me", async (req, res) => send(res, await agency.me(await home(req), homeTeamOf(req), teamOf(req))));

	router.get("/agency/clients", requireAgency, async (req, res) => send(res, await agency.clients((await home(req)) as Customer)));

	router.post("/agency/clients", requireAgency, requireAdmin, inviteLimiter, async (req, res) => {
		const { name, ...admin } = newCustomer.parse(req.body);
		const client = await agency.addClient((await home(req)) as Customer, name, admin);
		send(res, { teamId: client.teamId, name }, "Client added. Their admin gets an email to sign in.");
	});

	router.post("/me/team", async (req, res) => {
		const { teamId } = switchBody.parse(req.body);
		send(res, await agency.switchTeam(req.user as SessionUser, homeTeamOf(req), teamId));
	});

	router.get("/team/members", async (req, res) => send(res, await agency.members(teamOf(req))));

	router.post("/team/members", requireAdmin, inviteLimiter, async (req, res) => {
		const { admin, ...member } = newMember.parse(req.body);
		send(res, { userId: await agency.invite(teamOf(req), member, admin) }, "Invitation sent");
	});

	return { router, requireAgency };
};

export type Agency = ReturnType<typeof createAgency>;
