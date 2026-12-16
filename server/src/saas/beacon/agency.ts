import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import { authApiLimiter, tooManyRequests } from "@/api/middleware/rateLimiter.js";
import type { ApiServices } from "@/config/services.api.js";
import type { CrawlerReports } from "@/saas/beacon/beacon.client.js";
import type { ConnectSessionsRepository } from "@/saas/beacon/connect-session.repository.js";
import type { SitesRepository } from "@/saas/beacon/site.repository.js";
import type { Person, SignIn, ZitadelClient } from "@/saas/beacon/zitadel.client.js";
import type { Customer, CustomersRepository } from "@/saas/customers/customer.repository.js";
import { requireOperatorToken } from "@/saas/customers/customer.routes.js";
import { saasConfig } from "@/saas/config.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { runAsSystem, runAsTeam } from "@/saas/tenantContext.js";
import { inBatches, requireAdmin, send } from "@/saas/beacon/http.js";
import { AppError } from "@/utils/AppError.js";
import { MS_PER_HOUR } from "@/utils/time.js";

const SERVICE_NAME = "beaconAgency";
const CRAWLER_DAYS = 30;
const CLIENT_CONCURRENCY = 4; // websites (or client names) read at once for the client list

// An agency user working in a client's team carries their own team as homeTeamId; everyone else works in their own
type SessionUser = NonNullable<Request["user"]> & { homeTeamId?: string };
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

type Crawlers = { daily: { requests: Record<string, number> }[] };
const visits = (report: Crawlers) => report.daily.reduce((sum, day) => sum + Object.values(day.requests).reduce((a, b) => a + b, 0), 0);

export const createAgency = (
	customers: CustomersRepository,
	sites: SitesRepository,
	sessions: ConnectSessionsRepository,
	zitadel: ZitadelClient,
	crawlerReports: CrawlerReports,
	services: Pick<ApiServices, "monitorService" | "settingsService" | "logger">
) => {
	// requireAgency and the handler both ask: the caller's own customer is read once per request
	const homes = new WeakMap<Request, Promise<Customer | null>>();
	const home = (req: Request): Promise<Customer | null> => {
		const own = homes.get(req) ?? runAsSystem(() => customers.findByTeam(homeTeamOf(req)));
		homes.set(req, own);
		return own;
	};
	const agencyOf = (customer: Customer | null) => customer?.enabledFeatures.includes("agency") ?? false;
	const requireAgency: RequestHandler = async (req, _res, next) =>
		next(agencyOf(await home(req)) ? undefined : new AppError(saasErrors.agencyOnly, { service: SERVICE_NAME }));

	// The client rows: each client's websites, each with its monitor's state and 30 days of uptime (read live) and crawler visits
	const clientRows = async (clients: Customer[]) => {
		const teamIds = clients.map((client) => client.teamId);
		const live = await runAsSystem(() => sites.liveOfTeams(teamIds));
		const websites = await inBatches(live, CLIENT_CONCURRENCY, async (site) => {
			const teamId = String(site.teamId);
			const [uptime, crawlers] = await Promise.all([
				site.monitorId
					? runAsTeam(teamId, () =>
							services.monitorService.getUptimeDetailsById({ teamId, monitorId: String(site.monitorId), dateRange: "month" })
						).then(
							(d) => ({
								status: d.monitorData.monitor.status,
								uptime: d.monitorData.groupedChecks.length ? d.monitorData.groupedUptimePercentage : null,
							}),
							() => null
						)
					: null,
				crawlerReports(teamId, site.hostname ?? "", CRAWLER_DAYS).then(
					(r) => visits(r as Crawlers),
					() => null
				),
			]);
			return { teamId, hostname: site.hostname, status: uptime?.status ?? null, uptime: uptime?.uptime ?? null, crawlerVisits: crawlers };
		});
		const names = await inBatches(clients, CLIENT_CONCURRENCY, (client) => zitadel.orgName(client.externalId));
		return clients.map((client, i) => ({
			teamId: client.teamId,
			name: names[i],
			websites: websites.filter((w) => w.teamId === client.teamId).map(({ teamId: _teamId, ...website }) => website),
		}));
	};

	/**
	 * A new customer: its Zitadel organization linked to a team, then made ready (wording, project grant, first admin).
	 * The admin's email goes out last, and any failure deletes both, so a customer is never half-made and a retry starts clean.
	 */
	const addCustomer = async (name: string, admin: Person, link: (orgId: string) => Promise<Customer>, signIn?: SignIn) => {
		// checked first: the admin's step would fail on it after the organization exists
		if (await zitadel.emailTaken(admin.email)) throw new AppError(saasErrors.emailTaken, { service: SERVICE_NAME });
		const orgId = await zitadel.createOrg(name);
		try {
			const customer = await runAsSystem(() => link(orgId));
			return { customer, userId: await zitadel.setUp(orgId, admin, signIn) };
		} catch (error) {
			await runAsSystem(() => customers.remove(orgId)).catch((err: unknown) =>
				services.logger.warn({ err, orgId }, "Removing a half-made customer failed")
			);
			// left behind, its name and the admin's email stay taken until someone deletes it by hand
			await zitadel.deleteOrg(orgId).catch((err: unknown) => services.logger.error({ err, orgId }, "Removing a half-made organization failed"));
			throw error;
		}
	};

	const router = Router();

	// Create account on the Beacon login, the only sign-up: the person's own organization and team, with them as its admin.
	// shortcut: every sign-up comes from the login's address, so authApiLimiter caps all sign-ups together at 15 a minute;
	// have the login pass the visitor's address before sign-ups get near that
	if (saasConfig.signupToken)
		router.post("/signup", authApiLimiter, requireOperatorToken(saasConfig.signupToken), async (req, res) => {
			const body = signUp.parse(req.body);
			const { name, email, firstName, lastName } = body;
			const signIn = "idpLink" in body ? { idpLink: body.idpLink } : { password: body.passwordBase64 };
			const { userId } = await addCustomer(name, { email, firstName, lastName }, (orgId) => customers.findOrCreate(orgId), signIn);
			send(res, { userId }, "Account created");
		});

	// Who the caller is in Beacon: their own customer or agency, and the client they are viewing, if any
	router.get("/me", async (req, res) => {
		const own = await home(req);
		const viewing = homeTeamOf(req) !== String(req.user?.teamId) ? await runAsSystem(() => customers.findByTeam(String(req.user?.teamId))) : null;
		send(res, {
			homeTeamId: homeTeamOf(req),
			name: own ? await zitadel.orgName(own.externalId) : null,
			agency: agencyOf(own),
			client: viewing ? { teamId: viewing.teamId, name: await zitadel.orgName(viewing.externalId) } : null,
			taken: await sessions.taken(), // the guard keeps it to the team in view
		});
	});

	router.get("/agency/clients", requireAgency, async (req, res) => {
		const own = (await home(req)) as Customer;
		const clients = await runAsSystem(() => customers.findClients(own.externalId));
		send(res, await clientRows(clients));
	});

	// Add a client: its own Zitadel organization and admin, managed by this agency
	router.post("/agency/clients", requireAgency, requireAdmin, inviteLimiter, async (req, res) => {
		const { name, ...admin } = newCustomer.parse(req.body);
		const own = (await home(req)) as Customer;
		const { customer: client } = await addCustomer(name, admin, (orgId) => customers.setAgency(orgId, own.externalId));
		send(res, { teamId: client.teamId, name }, "Client added. Their admin gets an email to sign in.");
	});

	/**
	 * Work in a client's team, or back in one's own: a new session token with that team. Allowed only for the caller's
	 * own team or a client of the caller's agency, checked again on every switch.
	 */
	router.post("/me/team", async (req, res) => {
		const { teamId } = switchBody.parse(req.body);
		const homeTeamId = homeTeamOf(req);
		if (teamId !== homeTeamId && !(await runAsSystem(() => customers.isClientOf(teamId, homeTeamId))))
			throw new AppError(saasErrors.clientNotFound, { service: SERVICE_NAME });
		const { iat: _iat, homeTeamId: _home, ...user } = req.user as SessionUser & { iat?: number; exp?: number };
		const payload = teamId === homeTeamId ? { ...user, teamId } : { ...user, teamId, homeTeamId };
		// keeps the sign-in's exp: a switch never extends a session, so removal at the provider ends it within TOKEN_TTL
		const token = jwt.sign(payload, services.settingsService.getSettings().jwtSecret);
		send(res, { token, user: jwt.decode(token) });
	});

	// The caller's own organization's people (the client's, while viewing a client)
	const teamOrg = async (req: Request) => {
		const customer = await runAsSystem(() => customers.findByTeam(String(req.user?.teamId)));
		if (!customer) throw new AppError(saasErrors.clientNotFound, { service: SERVICE_NAME });
		return customer.externalId;
	};
	router.get("/team/members", async (req, res) => send(res, await zitadel.members(await teamOrg(req))));

	router.post("/team/members", requireAdmin, inviteLimiter, async (req, res) => {
		const { admin, ...member } = newMember.parse(req.body);
		send(res, { userId: await zitadel.inviteMember(await teamOrg(req), member, admin) }, "Invitation sent");
	});

	return { router, requireAgency };
};

export type Agency = ReturnType<typeof createAgency>;
