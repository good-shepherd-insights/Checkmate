import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import { tooManyRequests } from "@/api/middleware/rateLimiter.js";
import type { ApiServices } from "@/config/services.api.js";
import type { BeaconClient } from "@/saas/beacon/beacon.client.js";
import { SiteModel } from "@/saas/beacon/site.model.js";
import type { ZitadelClient } from "@/saas/beacon/zitadel.client.js";
import type { Customer, CustomersRepository } from "@/saas/customers/customer.repository.js";
import { saasConfig } from "@/saas/config.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { runAsSystem, runAsTeam } from "@/saas/tenantContext.js";
import { requireAdmin, send } from "@/saas/beacon/http.js";
import { AppError } from "@/utils/AppError.js";
import { MS_PER_HOUR } from "@/utils/time.js";

const SERVICE_NAME = "beaconAgency";
const CRAWLER_DAYS = 30;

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
export const newCustomer = person.extend({ name: z.string().trim().min(1).max(100) });
const newMember = person.extend({ admin: z.boolean() });
const switchBody = z.object({ teamId: z.string().min(1).max(64) });

type Crawlers = { daily: { requests: Record<string, number> }[] };
const visits = (report: Crawlers) => report.daily.reduce((sum, day) => sum + Object.values(day.requests).reduce((a, b) => a + b, 0), 0);

export const createAgency = (
	customers: CustomersRepository,
	zitadel: ZitadelClient,
	beacon: BeaconClient,
	services: Pick<ApiServices, "monitorService" | "settingsService" | "logger">
) => {
	const home = (req: Request): Promise<Customer | null> => runAsSystem(() => customers.findByTeam(homeTeamOf(req)));
	const isAgency = async (req: Request) => (await home(req))?.enabledFeatures.includes("agency") ?? false;
	const requireAgency: RequestHandler = async (req, _res, next) =>
		next((await isAgency(req)) ? undefined : new AppError(saasErrors.agencyOnly, { service: SERVICE_NAME }));

	// One client row: its websites, each with its monitor's state and 30 days of uptime and crawler visits, read live
	const clientRow = async (client: Customer) => {
		const sites = await runAsTeam(client.teamId, () => SiteModel.find({ state: "live" }, { hostname: 1, monitorId: 1 }).lean());
		const websites = await Promise.all(
			sites.map(async (site) => {
				const [uptime, crawlers] = await Promise.all([
					site.monitorId
						? runAsTeam(client.teamId, () =>
								services.monitorService.getUptimeDetailsById({ teamId: client.teamId, monitorId: String(site.monitorId), dateRange: "month" })
							).then(
								(d) => ({ status: d.monitorData.monitor.status, uptime: d.monitorData.groupedUptimePercentage }),
								() => null
							)
						: null,
					beacon.crawlers(site.hostname ?? "", CRAWLER_DAYS).then(
						(r) => visits(r as Crawlers),
						() => null
					),
				]);
				return { hostname: site.hostname, status: uptime?.status ?? null, uptime: uptime?.uptime ?? null, crawlerVisits: crawlers };
			})
		);
		return { teamId: client.teamId, name: await zitadel.orgName(client.externalId), websites };
	};

	const router = Router();

	// Who the caller is in Beacon: their own customer or agency, and the client they are viewing, if any
	router.get("/me", async (req, res) => {
		const own = await home(req);
		const viewing = homeTeamOf(req) !== String(req.user?.teamId) ? await runAsSystem(() => customers.findByTeam(String(req.user?.teamId))) : null;
		send(res, {
			homeTeamId: homeTeamOf(req),
			name: own ? await zitadel.orgName(own.externalId) : null,
			agency: own?.enabledFeatures.includes("agency") ?? false,
			client: viewing ? { teamId: viewing.teamId, name: await zitadel.orgName(viewing.externalId) } : null,
		});
	});

	router.get("/agency/clients", requireAgency, async (req, res) => {
		const own = (await home(req)) as Customer;
		const clients = await runAsSystem(() => customers.findClients(own.externalId));
		send(res, await Promise.all(clients.map(clientRow)));
	});

	// Add a client: its own Zitadel organization and admin, managed by this agency
	router.post("/agency/clients", requireAgency, requireAdmin, inviteLimiter, async (req, res) => {
		const { name, ...admin } = newCustomer.parse(req.body);
		const own = (await home(req)) as Customer;
		// checked first: the admin's invite would fail and leave an empty client
		if (await zitadel.emailTaken(admin.email)) throw new AppError(saasErrors.emailTaken, { service: SERVICE_NAME });
		const orgId = await zitadel.createOrg(name);
		const client = await runAsSystem(() => customers.setAgency(orgId, own.externalId)).catch(async (error: unknown) => {
			await zitadel.deleteOrg(orgId).catch(() => undefined); // unlinked, it would be an organization nobody sees
			throw error;
		});
		// The client is linked now: a failed setup step must not look like "not added", or a retry makes a second one
		const ready = await zitadel.setUp(orgId, admin).then(
			() => true,
			(error: unknown) => (services.logger.warn({ err: error, orgId }, "Setting up a new client failed"), false)
		);
		send(
			res,
			{ teamId: client.teamId, name },
			ready ? "Client added. Their admin gets an email to sign in." : "Client added, but their admin's invitation failed. Invite them from Team."
		);
	});

	/**
	 * Work in a client's team, or back in one's own: a new session token with that team. Allowed only for the caller's
	 * own team or a client of the caller's agency, checked again on every switch.
	 */
	router.post("/me/team", async (req, res) => {
		const { teamId } = switchBody.parse(req.body);
		const homeTeamId = homeTeamOf(req);
		if (teamId !== homeTeamId) {
			const own = await home(req);
			const target = await runAsSystem(() => customers.findByTeam(teamId));
			const allowed = own?.enabledFeatures.includes("agency") && target?.agencyExternalId === own.externalId;
			if (!allowed) throw new AppError(saasErrors.clientNotFound, { service: SERVICE_NAME });
		}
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

	return { router, isAgency, requireAgency };
};

export type Agency = ReturnType<typeof createAgency>;
