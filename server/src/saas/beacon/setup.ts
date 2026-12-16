import type { ApiServices } from "@/config/services.api.js";
import type { SaasConfig } from "@/saas/config.js";
import type { BeaconClient } from "@/saas/beacon/beacon.client.js";
import { answeredStatus, callJson } from "@/saas/beacon/http.js";
import { ConnectSessionModel, SiteModel, type SiteDocument } from "@/saas/beacon/site.model.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { runAsSystem, runAsTeam } from "@/saas/tenantContext.js";
import { AppError } from "@/utils/AppError.js";
import type { Monitor } from "@/domain/monitors/monitor.type.js";
import { MonitorModel } from "@/domain/monitors/monitor.model.js";
import { NotificationModel } from "@/domain/notifications/notification.model.js";

const SERVICE_NAME = "beaconSetup";
const MONITOR_INTERVAL_MS = 60_000;
const PAGESPEED_INTERVAL_MS = 6 * 60 * 60 * 1000; // one of Checkmate's presets; each check is a slow Google call

export const alertName = (hostname: string) => `Down alert for ${hostname}`;

type ConnectSession = { id: string; domain?: string; status: string; zone?: { host: string; id: string } };
type DnsRecord = { type: string; content: string };

/**
 * Adding a website: connect proves the domain is the customer's and moves it into our Cloudflare account, then this
 * adds it to Beacon and turns on its uptime monitor and down alert. Every step can run again safely: connect retries
 * domain.live until it gets a 2xx, and a step already done is skipped.
 */
export const createSetup = (
	config: Pick<SaasConfig, "connect" | "cloudflareDnsToken">,
	beacon: BeaconClient,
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
		const made = await MonitorModel.findOne({ teamId, type: "http", name: hostname, url: `https://${hostname}` }, { _id: 1 }).lean();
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
			const left = await NotificationModel.findOne({ teamId, notificationName: alertName(hostname) }, { _id: 1 }).lean();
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
			if (madeAlert && alertId)
				await services.notificationsRepository
					.deleteById(alertId, teamId)
					.catch((err: unknown) => services.logger.warn({ err, hostname }, "Removing a half-made alert failed"));
			if (!made)
				await services.monitorService
					.deleteMonitor({ teamId, monitorId })
					.catch((err: unknown) => services.logger.warn({ err, hostname }, "Removing a half-made monitor failed"));
			throw error;
		}
		return monitorId;
	};

	// Google's PageSpeed scores for the home page, tested as a phone the way Google ranks it; no alerts
	const turnOnPageSpeed = async (teamId: string, userId: string, hostname: string): Promise<string> => {
		const made = await MonitorModel.findOne(
			{ teamId, type: "pagespeed", name: `${hostname} PageSpeed`, url: `https://${hostname}` },
			{ _id: 1 }
		).lean();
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
		if (!site.monitorId) {
			const monitorId = await turnOnMonitor(teamId, userId, site.hostname);
			// kept now, so a later step failing and a retry never makes a second monitor and alert
			await SiteModel.updateOne({ _id: site._id }, { $set: { monitorId } });
		}
		if (!site.pagespeedMonitorId) {
			const pagespeedMonitorId = await turnOnPageSpeed(teamId, userId, site.hostname);
			await SiteModel.updateOne({ _id: site._id }, { $set: { pagespeedMonitorId } });
		}
		await SiteModel.updateOne({ _id: site._id }, { $set: { state: "live" }, $unset: { failure: 1 } });
	};

	// shortcut: per-process lock, one API process; claim the ConnectSession in Mongo (findOneAndUpdate) before running more
	const running = new Set<string>();

	return {
		provision,
		// Starts adding a website: the browser goes to the returned connect page
		start: async (teamId: string, userId: string, ownerEmail?: string, domain?: string) => {
			const session = await connect<{ id: string; url: string }>("/v1/sessions", {
				method: "POST",
				body: JSON.stringify({ returnUrl: returnUrl(), reference: teamId, ownerEmail, domain }),
			}).catch((error: unknown) => {
				// connect refuses what isn't a domain name; its other checks are on our own settings, which fail without one too
				if (domain && answeredStatus(error) === 400) throw new AppError(saasErrors.notADomain, { service: SERVICE_NAME });
				throw error;
			});
			await runAsSystem(() => ConnectSessionModel.create({ _id: session.id, teamId, userId }));
			return { url: session.url };
		},

		/**
		 * A connect event for one of our sessions. Only the session id is taken from the request: what happened is read
		 * back from connect itself, so a forged event can do nothing. Returns false while another run is in progress.
		 */
		onEvent: async (sessionId: string): Promise<boolean> => {
			if (running.has(sessionId)) return false;
			running.add(sessionId);
			try {
				const opened = await runAsSystem(() => ConnectSessionModel.findById(sessionId).lean());
				if (!opened) return true; // not ours, or already live
				const session = await connect<ConnectSession>(`/v1/sessions/${encodeURIComponent(sessionId)}`);
				if (session.status !== "live" || !session.domain) return true; // connect shows its own progress until then
				const hostname = session.domain;
				const teamId = String(opened.teamId);
				const userId = String(opened.userId);
				const linked = await runAsTeam(
					teamId,
					async () => {
						// unique hostname: one owner per website; another team's domain can't change on a retry, so connect is told it's done
						const site = await SiteModel.findOneAndUpdate(
							{ hostname },
							{ $setOnInsert: { teamId, userId, hostname, state: "connecting" } },
							{ upsert: true, new: true }
						).catch((error: unknown) => {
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
							await SiteModel.updateOne({ _id: site._id, state: { $ne: "live" } }, { $set: { state: "failed", failure } });
							services.logger.warn({ err: error, hostname, teamId }, "Adding a website failed");
							throw error; // non-2xx: connect sends domain.live again later
						}
						return true;
					},
					userId
				);
				// done: this session, and any older one where this team was told another owned the hostname
				if (linked) await runAsSystem(() => ConnectSessionModel.deleteMany({ $or: [{ _id: sessionId }, { teamId, taken: hostname }] }));
				// another team owns the hostname: the session keeps it, so this team is told (GET /me) until it expires
				else await runAsSystem(() => ConnectSessionModel.updateOne({ _id: sessionId }, { $set: { taken: hostname } }));
				return true;
			} finally {
				running.delete(sessionId);
			}
		},
	};
};

export type Setup = ReturnType<typeof createSetup>;
