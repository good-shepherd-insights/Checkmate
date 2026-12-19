import jwt from "jsonwebtoken";
import type { Request } from "express";
import type { ApiServices } from "@/config/services.api.js";
import type { CrawlerReports } from "@/saas/beacon/beacon.client.js";
import type { ConnectSessionsRepository } from "@/saas/beacon/connect-session.repository.js";
import type { SitesRepository } from "@/saas/beacon/site.repository.js";
import type { Person, ZitadelClient } from "@/saas/beacon/zitadel.client.js";
import type { Customer, CustomersRepository } from "@/saas/customers/customer.repository.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { runAsSystem, runAsTeam } from "@/saas/tenantContext.js";
import type { IdentitiesRepository } from "@/saas/oidc/identity.repository.js";
import { inBatches } from "@/saas/beacon/http.js";
import { AppError } from "@/utils/AppError.js";

const SERVICE_NAME = "beaconAgency";
const CRAWLER_DAYS = 30;
const CLIENT_CONCURRENCY = 4; // websites (or client names) read at once for the client list

// An agency user working in a client's team carries their own team as homeTeamId; everyone else works in their own
export type SessionUser = NonNullable<Request["user"]> & { homeTeamId?: string };

type Crawlers = { daily: { requests: Record<string, number> }[] };
const visits = (report: Crawlers) => report.daily.reduce((sum, day) => sum + Object.values(day.requests).reduce((a, b) => a + b, 0), 0);

export const agencyOf = (customer: Customer | null) => customer?.enabledFeatures.includes("agency") ?? false;

// Agencies and their clients, and the people of a customer's organization; the routes are in agency.ts
export const createAgencyService = (
	customers: CustomersRepository,
	sites: SitesRepository,
	sessions: ConnectSessionsRepository,
	zitadel: ZitadelClient,
	crawlerReports: CrawlerReports,
	identities: IdentitiesRepository,
	services: Pick<ApiServices, "monitorService" | "settingsService" | "usersRepository" | "logger">
) => {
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
	 * A new client of an agency: its Zitadel organization linked to a team, then made ready (project grant, first admin).
	 * The admin's email goes out last, and any failure deletes both, so a client is never half-made and a retry starts clean.
	 */
	const addCustomer = async (name: string, admin: Person, agencyId: string) => {
		// checked first: the admin's step would fail on it after the organization exists
		if (await zitadel.emailTaken(admin.email)) throw new AppError(saasErrors.emailTaken, { service: SERVICE_NAME });
		const orgId = await zitadel.createOrg(name);
		try {
			const customer = await runAsSystem(() => customers.setAgency(orgId, agencyId));
			await zitadel.setUp(orgId, admin);
			return customer;
		} catch (error) {
			await runAsSystem(() => customers.remove(orgId)).catch((err: unknown) =>
				services.logger.warn({ err, orgId }, "Removing a half-made customer failed")
			);
			// left behind, its name and the admin's email stay taken until someone deletes it by hand
			await zitadel.deleteOrg(orgId).catch((err: unknown) => services.logger.error({ err, orgId }, "Removing a half-made organization failed"));
			throw error;
		}
	};

	// The caller's own organization (the client's, while viewing a client)
	const orgOf = async (teamId: string) => {
		const customer = await runAsSystem(() => customers.findByTeam(teamId));
		if (!customer) throw new AppError(saasErrors.clientNotFound, { service: SERVICE_NAME });
		return customer.externalId;
	};

	return {
		home: (homeTeamId: string) => runAsSystem(() => customers.findByTeam(homeTeamId)),

		// Who the caller is in Beacon: their own customer or agency, and the client they are viewing, if any
		me: async (own: Customer | null, homeTeamId: string, teamId: string) => {
			const viewing = homeTeamId !== teamId ? await runAsSystem(() => customers.findByTeam(teamId)) : null;
			return {
				homeTeamId,
				name: own ? await zitadel.orgName(own.externalId) : null,
				agency: agencyOf(own),
				client: viewing ? { teamId: viewing.teamId, name: await zitadel.orgName(viewing.externalId) } : null,
				taken: await sessions.taken(), // the guard keeps it to the team in view
			};
		},

		clients: async (own: Customer) => clientRows(await runAsSystem(() => customers.findClients(own.externalId))),

		// A client: its own Zitadel organization and admin, managed by this agency
		addClient: (own: Customer, name: string, admin: Person) => addCustomer(name, admin, own.externalId),

		/**
		 * Work in a client's team, or back in one's own: a new session token with that team. Allowed only for the caller's
		 * own team or a client of the caller's agency, checked again on every switch.
		 */
		switchTeam: async (user: SessionUser & { iat?: number; exp?: number }, homeTeamId: string, teamId: string) => {
			if (teamId !== homeTeamId && !(await runAsSystem(() => customers.isClientOf(teamId, homeTeamId))))
				throw new AppError(saasErrors.clientNotFound, { service: SERVICE_NAME });
			const { iat: _iat, homeTeamId: _home, ...rest } = user;
			const payload = teamId === homeTeamId ? { ...rest, teamId } : { ...rest, teamId, homeTeamId };
			// keeps the sign-in's exp: a switch never extends a session, so removal at the provider ends it within TOKEN_TTL
			const token = jwt.sign(payload, services.settingsService.getSettings().jwtSecret);
			return { token, user: jwt.decode(token) };
		},

		members: async (teamId: string) => zitadel.members(await orgOf(teamId)),
		invite: async (teamId: string, member: Person, admin: boolean) => zitadel.inviteMember(await orgOf(teamId), member, admin),

		// The person's sign-in goes first (at Zitadel, the only way in), then their user here, so a next sign-in can't remake them
		removeMember: async (teamId: string, callerId: string, memberId: string) => {
			if (!(await zitadel.members(await orgOf(teamId))).some((m) => m.userId === memberId))
				throw new AppError(saasErrors.memberNotFound, { service: SERVICE_NAME });
			const userId = await runAsSystem(() => identities.findUserIdBySubject(memberId));
			if (userId === callerId) throw new AppError(saasErrors.cannotRemoveSelf, { service: SERVICE_NAME });
			await zitadel.deleteUser(memberId);
			if (!userId) return; // never signed in: nothing here
			await runAsSystem(async () => {
				await identities.unlink(memberId);
				await services.usersRepository.deleteById(userId);
			}).catch((err: unknown) => services.logger.error({ err, userId, memberId }, "Removing a member's user failed; their sign-in is gone"));
		},

		// The operator puts a customer under an agency
		linkAgency: async (externalId: string, agencyExternalId: string) => {
			const agency = await runAsSystem(() => customers.find(agencyExternalId));
			if (!agencyOf(agency) || agencyExternalId === externalId)
				throw new AppError(saasErrors.customerNotFound, { message: "No such agency", service: "beaconOperator" });
			// never made here: a mistyped id would make a team with no organization
			if (!(await runAsSystem(() => customers.find(externalId))))
				throw new AppError(saasErrors.customerNotFound, { message: "No such customer", service: "beaconOperator" });
			return runAsSystem(() => customers.setAgency(externalId, agencyExternalId));
		},
	};
};

export type AgencyService = ReturnType<typeof createAgencyService>;
