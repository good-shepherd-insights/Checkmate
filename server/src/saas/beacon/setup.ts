import { Types } from "mongoose";
import type { ApiServices } from "@/config/services.api.js";
import type { SaasConfig } from "@/saas/config.js";
import type { BeaconClient } from "@/saas/beacon/beacon.client.js";
import { answeredStatus, callJson } from "@/saas/beacon/http.js";
import { alertName, type SiteDocument } from "@/saas/beacon/site.model.js";
import type { ConnectSessionsRepository } from "@/saas/beacon/connect-session.repository.js";
import type { SiteMonitorsRepository } from "@/saas/beacon/site-monitors.repository.js";
import type { SitesRepository } from "@/saas/beacon/site.repository.js";
import type { CustomersRepository } from "@/saas/customers/customer.repository.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { runAsSystem, runAsTeam } from "@/saas/tenantContext.js";
import { AppError } from "@/utils/AppError.js";
import type { Monitor } from "@/domain/monitors/monitor.type.js";
import { monitorErrors } from "@/domain/monitors/monitor.errors.js";

const SERVICE_NAME = "beaconSetup";
const MONITOR_INTERVAL_MS = 60_000;
const PAGESPEED_INTERVAL_MS = 6 * 60 * 60 * 1000; // one of Checkmate's presets; each check is a slow Google call
// connect waits 10 s for a webhook answer (connect/src/webhook.ts); a run still going after this answers "in progress"
const ANSWER_MS = 5_000;
// a run's lease on its session: well past a run's length (each call to another service gives up after 15 s)
const LEASE_MS = 5 * 60_000;

type ConnectSession = { id: string; domain?: string; status: string; zone?: { host: string; id: string } };
type DnsRecord = { type: string; content: string };
// the Checkmate user whose email gets the down alert: given, any missing monitor is turned on
type LinkSite = { externalId: string; hostname: string; monitorId?: string; pagespeedMonitorId?: string; userId?: string };

/**
 * A website on the dashboard: adding it, the operator's link of one already on Beacon, and its removal.
 * Adding: connect proves the domain is the customer's and moves it into our Cloudflare account, then this
 * adds it to Beacon and turns on its uptime monitor and down alert. Every step can run again safely: connect retries
 * domain.live until it gets a 2xx, and a step already done is skipped.
 */
export const createSetup = (
	config: Pick<SaasConfig, "connect" | "cloudflareDnsToken">,
	beacon: BeaconClient,
	sites: SitesRepository,
	sessions: ConnectSessionsRepository,
	monitors: SiteMonitorsRepository,
	customers: CustomersRepository,
	services: Pick<ApiServices, "monitorService" | "notificationsRepository" | "usersRepository" | "logger">,
	returnUrl: () => string
) => {
	const connect = <T>(path: string, init: RequestInit = {}) => {
		if (!config.connect) throw new AppError(saasErrors.notConfigured, { service: SERVICE_NAME });
		return callJson<T>("connect", `${config.connect.url}${path}`, { ...init, token: config.connect.apiKey });
	};

	// The site's real host, from the records Cloudflare copied into the zone when connect added it
	const originOf = async (session: ConnectSession): Promise<string> => {
		if (!config.cloudflareDnsToken || !session.zone || !session.domain)
			throw new AppError(saasErrors.notConfigured, { service: SERVICE_NAME, details: { missing: "zone records" } });
		const { result } = await callJson<{ result: DnsRecord[] }>(
			"Cloudflare",
			`https://api.cloudflare.com/client/v4/zones/${session.zone.id}/dns_records?name=${encodeURIComponent(session.domain)}`,
			{ token: config.cloudflareDnsToken }
		);
		const record = result.find((r) => ["A", "AAAA", "CNAME"].includes(r.type));
		if (!record) throw new AppError(saasErrors.upstreamFailed, { message: "The domain has no A, AAAA or CNAME record", service: SERVICE_NAME });
		return `https://${record.type === "AAAA" ? `[${record.content}]` : record.content}`;
	};

	// The monitor first, then its alert; if the alert step fails the monitor is removed, so no monitor runs without one.
	// A run that stopped before the site kept the ids left them behind: those are reused, never made twice.
	const turnOnMonitor = async (teamId: string, userId: string, hostname: string): Promise<string> => {
		const made = await monitors.findMade(teamId, "http", hostname, `https://${hostname}`);
		const monitorId = made
			? String(made._id)
			: (
					await services.monitorService.createMonitor(teamId, userId, {
						name: hostname,
						url: `https://${hostname}`,
						type: "http",
						interval: MONITOR_INTERVAL_MS,
					} as unknown as Monitor)
				).id;
		let alertId: string | undefined;
		let madeAlert = false; // only what this run made is removed on failure: a reused monitor or alert may be the team's own
		try {
			const left = await monitors.findAlert(teamId, alertName(hostname));
			alertId = left ? String(left._id) : undefined;
			if (!alertId) {
				const user = await runAsSystem(() => services.usersRepository.findById(userId));
				const alert = await services.notificationsRepository.create({
					teamId,
					userId,
					type: "email",
					notificationName: alertName(hostname),
					address: user.email,
				});
				alertId = alert.id;
				madeAlert = true;
			}
			await services.monitorService.updateNotifications({ teamId, monitorIds: [monitorId], notificationIds: [alertId], action: "add" });
		} catch (error) {
			// a failed cleanup is logged, so the alert step's error is the one connect and the logs see
			// as system: the site row already exists, so siteParts.plugin.ts would refuse the team; both name the team themselves
			const halfMade = madeAlert ? alertId : undefined;
			if (halfMade)
				await runAsSystem(() => services.notificationsRepository.deleteById(halfMade, teamId)).catch((err: unknown) =>
					services.logger.warn({ err, hostname }, "Removing a half-made alert failed")
				);
			if (!made)
				await runAsSystem(() => services.monitorService.deleteMonitor({ teamId, monitorId })).catch((err: unknown) =>
					services.logger.warn({ err, hostname }, "Removing a half-made monitor failed")
				);
			throw error;
		}
		return monitorId;
	};

	// Google's PageSpeed scores for the home page, tested as a phone the way Google ranks it; no alerts
	const turnOnPageSpeed = async (teamId: string, userId: string, hostname: string): Promise<string> => {
		const made = await monitors.findMade(teamId, "pagespeed", `${hostname} PageSpeed`, `https://${hostname}`);
		if (made) return String(made._id); // left by a run that stopped before the site kept its id
		const monitor = await services.monitorService.createMonitor(teamId, userId, {
			name: `${hostname} PageSpeed`,
			url: `https://${hostname}`,
			type: "pagespeed",
			strategy: "mobile",
			interval: PAGESPEED_INTERVAL_MS,
		} as unknown as Monitor);
		return monitor.id;
	};

	// Turns on what a site is missing (uptime monitor with its alert, PageSpeed) and marks it live; run inside runAsTeam
	const provision = async (site: SiteDocument & { _id: unknown }, teamId: string, userId: string) => {
		const started = new Date();
		const got: string[] = [];
		// the row changed under this run (removed meanwhile): the removal stands, and only what this run made goes
		const undo = async () => {
			for (const monitorId of got)
				if (await monitors.madeSince(new Types.ObjectId(monitorId), started))
					await runAsSystem(() => services.monitorService.deleteMonitor({ teamId, monitorId }));
			await runAsSystem(() => monitors.removeAlertMadeSince(teamId, alertName(site.hostname), started));
		};
		if (!site.monitorId) {
			const monitorId = await turnOnMonitor(teamId, userId, site.hostname);
			got.push(monitorId);
			// kept now, so a later step failing and a retry never makes a second monitor and alert
			if (!(await sites.set(site, { monitorId }))) return undo();
		}
		if (!site.pagespeedMonitorId) {
			const pagespeedMonitorId = await turnOnPageSpeed(teamId, userId, site.hostname);
			got.push(pagespeedMonitorId);
			if (!(await sites.set(site, { pagespeedMonitorId }))) return undo();
		}
		if (!(await sites.markLive(site))) await undo();
	};

	// Whether Beacon already serves a hostname: its 404 means no; any other failure stops the run, as beacon.add would
	const onBeacon = (hostname: string) =>
		beacon.get(hostname).then(
			() => true,
			(error: unknown) => {
				if (answeredStatus(error) === 404) return false;
				throw error;
			}
		);

	/**
	 * One run for a connect event. Only the session id is taken from the request: what happened is read back from connect
	 * itself, so a forged event can do nothing. Every step can run again: one already done is skipped.
	 */
	const handle = async (sessionId: string, opened: { teamId: unknown; userId: unknown }): Promise<boolean> => {
		const session = await connect<ConnectSession>(`/v1/sessions/${encodeURIComponent(sessionId)}`);
		if (session.status !== "live" || !session.domain) return true; // connect shows its own progress until then
		const hostname = session.domain;
		const teamId = String(opened.teamId);
		const userId = String(opened.userId);
		// a site Beacon already serves that no team has linked is another Beacon account's: told taken, never overwritten
		if (!(await runAsSystem(() => sites.exists(hostname))) && (await onBeacon(hostname))) {
			services.logger.warn({ hostname, teamId }, "Adding a website refused: Beacon already serves it, unlinked");
			await runAsSystem(() => sessions.markTaken(sessionId, hostname));
			return true;
		}
		const linked = await runAsTeam(
			teamId,
			async () => {
				// unique hostname: one owner per website; another team's domain can't change on a retry, so connect is told it's done
				const site = await sites.claim(hostname, teamId, userId).catch((error: unknown) => {
					services.logger.warn({ err: error, hostname, teamId }, "Adding a website failed: saving its row (another team may own the hostname)");
					if ((error as { code?: number }).code === 11000) return null;
					throw error;
				});
				if (!site) return false;
				try {
					await beacon.add(hostname, await originOf(session)); // adds, or updates the same site on a repeat
					await provision(site, teamId, userId);
				} catch (error) {
					const failure = error instanceof Error ? error.message : String(error);
					await sites.noteFailure(site, failure);
					services.logger.warn({ err: error, hostname, teamId }, "Adding a website failed");
					throw error; // non-2xx: connect sends domain.live again later
				}
				return true;
			},
			userId
		);
		// done: this session, and any older one where this team was told another owned the hostname
		if (linked) await runAsSystem(() => sessions.close(sessionId, teamId, hostname));
		// another team owns the hostname: the session keeps it, so this team is told (GET /me) until it expires
		else await runAsSystem(() => sessions.markTaken(sessionId, hostname));
		return true;
	};

	return {
		// Link a website already on Beacon to a customer (one added before the dashboard existed); every check runs before any write
		link: async ({ externalId, hostname, monitorId, pagespeedMonitorId, userId }: LinkSite) => {
			await beacon.get(hostname); // must exist on Beacon
			const known = await runAsSystem(() => customers.find(externalId));
			const linked = await runAsSystem(() => sites.ownerOf(hostname));
			const mine = Boolean(linked && String(linked.teamId) === known?.teamId);
			// another customer's removed website is taken over below: its domain has changed hands
			if (linked && !mine && linked.state !== "removed")
				throw new AppError(saasErrors.siteTaken, { message: `${hostname} belongs to another customer`, service: "beaconOperator" });
			// a different monitor in place of the site's own would leave that one running, and never removed with the site
			for (const [kept, given] of [
				[linked?.monitorId, monitorId],
				[linked?.pagespeedMonitorId, pagespeedMonitorId],
			])
				if (mine && kept && given && String(kept) !== given)
					throw new AppError(saasErrors.siteMonitorSet, { message: `${hostname} already has monitor ${String(kept)}`, service: "beaconOperator" });
			if (userId && !(known && (await runAsSystem(() => services.usersRepository.findIdInTeam(userId, known.teamId)))))
				throw new AppError(saasErrors.customerNotFound, { message: "That user is not in the customer's team", service: "beaconOperator" });
			for (const id of [monitorId, pagespeedMonitorId])
				// the guard scopes exists() to the customer's team
				if (id && !(known && (await runAsTeam(known.teamId, () => monitors.exists(id)))))
					throw new AppError(monitorErrors.notFound, { message: `No monitor ${id} in the customer's team`, service: "beaconOperator" });
			if (linked && !mine) await runAsSystem(() => sites.remove(hostname));
			const customer = known ?? (await runAsSystem(() => customers.findOrCreate(externalId)));
			const site = await runAsSystem(() => sites.link(hostname, customer.teamId, { userId, monitorId, pagespeedMonitorId }));
			if (site && userId) await runAsTeam(customer.teamId, () => provision(site, customer.teamId, userId), userId);
			return { id: String(site?._id), teamId: customer.teamId };
		},

		// Remove a website the team owns from the dashboard: its monitors go, its row stays as removed (the hostname stays the team's).
		// Beacon keeps serving it. The deletes run as system, past siteParts.plugin.ts; each names the team itself.
		remove: async (teamId: string, hostname: string) => {
			const site = await sites.find(hostname);
			for (const monitorId of [site?.monitorId, site?.pagespeedMonitorId]) {
				if (!monitorId) continue;
				// setup may adopt the team's own older monitor for this site: only monitors made with or after the site go, older ones are just unlinked
				if (!(await monitors.madeSince(monitorId, site?._id.getTimestamp()))) continue;
				await runAsSystem(() => services.monitorService.deleteMonitor({ teamId, monitorId: String(monitorId) })).catch((error: unknown) => {
					if (!(error instanceof AppError && error.status === 404)) throw error; // already deleted in Checkmate
				});
			}
			// deleteMonitor leaves notifications: the site's down alert goes by its name (found on a retry too), and like the monitors
			// only if made with or after the site, so a team's own notification of that name is kept (no site row: no date, so none goes)
			if (!site) return;
			await runAsSystem(() => monitors.removeAlertMadeSince(teamId, alertName(hostname), site._id.getTimestamp()));
			await sites.markRemoved(site);
		},

		// Starts adding a website: the browser goes to the returned connect page. A team's newest session is reused while
		// connect still waits for its domain (or, before any website, for its first), so opening setup again leaves none behind.
		start: async (teamId: string, userId: string, ownerEmail?: string) => {
			const open = await runAsSystem(() => sessions.newestOpen(teamId));
			if (open?.url) {
				const state = await connect<ConnectSession>(`/v1/sessions/${encodeURIComponent(String(open._id))}`).catch((error: unknown) => {
					if (answeredStatus(error) === 404) return null; // connect no longer has it
					throw error;
				});
				// one with a domain belongs to that domain, so another website needs its own; with no website yet, it is the
				// team's first one, still on its way, and connect shows its progress
				const firstSite = !(await runAsTeam(teamId, () => sites.list(), userId)).length;
				if (state?.status === "needs_domain" || (firstSite && (state?.status === "pending" || state?.status === "stalled"))) return { url: open.url };
			}
			const session = await connect<{ id: string; url: string }>("/v1/sessions", {
				method: "POST",
				body: JSON.stringify({ returnUrl: returnUrl(), reference: teamId, ownerEmail }),
			});
			await runAsSystem(() => sessions.open(session.id, teamId, userId, session.url));
			return { url: session.url };
		},

		/**
		 * A connect event for one of our sessions: false (connect's 409) while a run is in progress, including one still
		 * going when connect stops waiting.
		 */
		onEvent: async (sessionId: string): Promise<boolean> => {
			const opened = await runAsSystem(() => sessions.lease(sessionId, LEASE_MS));
			// no lease: a session that is gone is not ours or already live (200); one that is there has a run going (409)
			if (!opened) return !(await runAsSystem(() => sessions.find(sessionId)));
			const run = handle(sessionId, opened).finally(() =>
				runAsSystem(() => sessions.release(sessionId, opened.runningUntil)).catch((error: unknown) =>
					services.logger.warn({ err: error, sessionId }, "Releasing a setup lease failed; it runs out on its own")
				)
			);
			// a run slower than connect waits carries on: connect is told 409 and asks again, by then the session is closed (200),
			// or the run failed and the next one picks up from the steps it finished
			run.catch((error: unknown) => services.logger.warn({ err: error, sessionId }, "Adding a website stopped; connect will send it again"));
			const late = new Promise<false>((answer) => setTimeout(answer, ANSWER_MS, false).unref());
			return Promise.race([run, late]);
		},
	};
};

export type Setup = ReturnType<typeof createSetup>;
