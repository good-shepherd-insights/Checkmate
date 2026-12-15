import type { ApiServices } from "@/config/services.api.js";
import type { BeaconConfig } from "@/saas/config.js";
import type { BeaconClient } from "@/saas/beacon/beacon.client.js";
import { callJson } from "@/saas/beacon/http.js";
import { SiteModel, type SiteState } from "@/saas/beacon/site.model.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { runAsSystem, runAsTeam } from "@/saas/tenantContext.js";
import { AppError } from "@/utils/AppError.js";
import type { Monitor } from "@/domain/monitors/monitor.type.js";

const SERVICE_NAME = "beaconSetup";
const MONITOR_INTERVAL_MS = 60_000;
const PAGESPEED_INTERVAL_MS = 6 * 60 * 60 * 1000; // one of Checkmate's presets; each check is a slow Google call

type ConnectSession = { id: string; domain?: string; status: string; zone?: { host: string; id: string } };
type DnsRecord = { type: string; content: string };

const CONNECT_STATE: Record<string, SiteState> = { stalled: "stalled", expired: "expired" };

/**
 * Adding a website: connect proves the domain is the customer's and moves it into our Cloudflare account, then this
 * adds it to Beacon and turns on its uptime monitor and down alert. Every step can run again safely: connect retries
 * domain.live until it gets a 2xx, and a step already done is skipped.
 */
export const createSetup = (
	config: Pick<BeaconConfig, "connect" | "cloudflareDnsToken">,
	beacon: BeaconClient,
	services: Pick<ApiServices, "monitorService" | "notificationsRepository" | "usersRepository" | "logger">,
	returnUrl: () => string
) => {
	const connect = <T>(path: string, init: RequestInit = {}) => {
		if (!config.connect) throw new AppError(saasErrors.notConfigured, { message: "connect is not set up", service: SERVICE_NAME });
		return callJson<T>("connect", `${config.connect.url}${path}`, { ...init, token: config.connect.apiKey });
	};

	// The site's real host, from the records Cloudflare copied into the zone when connect added it
	const originOf = async (session: ConnectSession): Promise<string> => {
		if (!config.cloudflareDnsToken || !session.zone || !session.domain)
			throw new AppError(saasErrors.notConfigured, { message: "No way to read the zone's records", service: SERVICE_NAME });
		const { result } = await callJson<{ result: DnsRecord[] }>(
			"Cloudflare",
			`https://api.cloudflare.com/client/v4/zones/${session.zone.id}/dns_records?name=${encodeURIComponent(session.domain)}`,
			{ token: config.cloudflareDnsToken }
		);
		const record = result.find((r) => ["A", "AAAA", "CNAME"].includes(r.type));
		if (!record) throw new AppError(saasErrors.upstreamFailed, { message: "The domain has no A, AAAA or CNAME record", service: SERVICE_NAME });
		return `https://${record.type === "AAAA" ? `[${record.content}]` : record.content}`;
	};

	const turnOnMonitor = async (teamId: string, userId: string, hostname: string): Promise<string> => {
		const user = await runAsSystem(() => services.usersRepository.findById(userId));
		const alert = await services.notificationsRepository.create({
			teamId,
			userId,
			type: "email",
			notificationName: `Down alert for ${hostname}`,
			address: user.email,
		});
		const monitor = await services.monitorService.createMonitor(teamId, userId, {
			name: hostname,
			url: `https://${hostname}`,
			type: "http",
			interval: MONITOR_INTERVAL_MS,
			notifications: [alert.id],
		} as unknown as Monitor);
		return monitor.id;
	};

	// Google's PageSpeed scores for the home page, tested as a phone the way Google ranks it; no alerts
	const turnOnPageSpeed = async (teamId: string, userId: string, hostname: string): Promise<string> => {
		const monitor = await services.monitorService.createMonitor(teamId, userId, {
			name: `${hostname} PageSpeed`,
			url: `https://${hostname}`,
			type: "pagespeed",
			strategy: "mobile",
			interval: PAGESPEED_INTERVAL_MS,
		} as unknown as Monitor);
		return monitor.id;
	};

	const running = new Set<string>();

	return {
		// Starts adding a website: the browser goes to the returned connect page
		start: async (teamId: string, userId: string, ownerEmail?: string) => {
			const session = await connect<{ id: string; url: string }>("/v1/sessions", {
				method: "POST",
				body: JSON.stringify({ returnUrl: returnUrl(), reference: teamId, ownerEmail }),
			});
			const site = await SiteModel.create({ teamId, userId, connectSessionId: session.id, state: "connecting" });
			return { id: String(site._id), url: session.url };
		},

		/**
		 * A connect event for one of our sessions. Only the session id is taken from the request: what happened is read
		 * back from connect itself, so a forged event can do nothing. Returns false while another run is in progress.
		 */
		onEvent: async (sessionId: string): Promise<boolean> => {
			if (running.has(sessionId)) return false;
			running.add(sessionId);
			try {
				const site = await runAsSystem(() => SiteModel.findOne({ connectSessionId: sessionId }));
				if (!site || site.state === "live") return true;
				const session = await connect<ConnectSession>(`/v1/sessions/${encodeURIComponent(sessionId)}`);
				const teamId = String(site.teamId);
				await runAsTeam(
					teamId,
					async () => {
						if (session.status !== "live" || !session.domain) {
							const state = CONNECT_STATE[session.status];
							if (state) await SiteModel.updateOne({ _id: site._id }, { $set: { state } });
							return;
						}
						const hostname = session.domain;
						try {
							await SiteModel.updateOne({ _id: site._id }, { $set: { hostname } }); // unique: one owner per website
							await beacon.add(hostname, await originOf(session)); // adds, or updates the same site on a repeat
							let monitorId = site.monitorId ? String(site.monitorId) : null;
							if (!monitorId) {
								monitorId = await turnOnMonitor(teamId, String(site.userId), hostname);
								// kept now, so a later step failing and connect retrying never makes a second monitor and alert
								await SiteModel.updateOne({ _id: site._id }, { $set: { monitorId } });
							}
							const pagespeedMonitorId = site.pagespeedMonitorId
								? String(site.pagespeedMonitorId)
								: await turnOnPageSpeed(teamId, String(site.userId), hostname);
							await SiteModel.updateOne({ _id: site._id }, { $set: { monitorId, pagespeedMonitorId, state: "live" }, $unset: { failure: 1 } });
						} catch (error) {
							const failure = error instanceof Error ? error.message : String(error);
							await SiteModel.updateOne({ _id: site._id }, { $set: { state: "failed", failure } });
							services.logger.warn({ err: error, hostname, teamId }, "Adding a website failed");
							throw error; // non-2xx: connect sends domain.live again later
						}
					},
					String(site.userId)
				);
				return true;
			} finally {
				running.delete(sessionId);
			}
		},
	};
};

export type Setup = ReturnType<typeof createSetup>;
