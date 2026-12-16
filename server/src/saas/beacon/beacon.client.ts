import type { SaasConfig } from "@/saas/config.js";
import { callJson, remember, type Remembered } from "@/saas/beacon/http.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { AppError } from "@/utils/AppError.js";

// A site as Beacon returns it, and the part of it the dashboard shows: Beacon's own wiring (origin, live_setup) stays on the server
type Site = {
	hostname: string;
	hosting: string;
	prerender: boolean;
	recache: unknown;
	shield: boolean;
	credit: boolean;
	credit_position: string | null;
};
const shown = ({ hostname, hosting, prerender, recache, shield, credit, credit_position }: Site) => ({
	hostname,
	hosting,
	prerender,
	recache,
	shield,
	credit,
	credit_position,
});

/**
 * Beacon's API (Server only: the token never reaches a browser). Every method takes a hostname the caller
 * has already been checked to own, so the dashboard can only ever read or change its own customers' sites.
 */
export const createBeaconClient = (config: SaasConfig["beacon"]) => {
	const call = <T>(path: string, init: RequestInit = {}) => {
		if (!config) throw new AppError(saasErrors.notConfigured, { service: "beacon" });
		return callJson<T>("Beacon", `${config.url}${path}`, { ...init, token: config.token });
	};
	const site = (hostname: string) => `/sites/${encodeURIComponent(hostname)}`;
	return {
		get: async (hostname: string) => shown(await call<Site>(site(hostname))),
		crawlers: (hostname: string, days: number) => call(`${site(hostname)}/crawlers?days=${days}`),
		renders: (hostname: string) => call(`${site(hostname)}/renders`),
		check: (hostname: string) => call(`${site(hostname)}/check`),
		purge: (hostname: string) => call(`${site(hostname)}/purge`, { method: "POST" }),
		recache: (hostname: string, paths?: string[]) =>
			call(`${site(hostname)}/recache`, { method: "POST", body: JSON.stringify(paths ? { paths } : {}) }),
		update: async (hostname: string, settings: Record<string, unknown>) =>
			shown(await call<Site>(site(hostname), { method: "PATCH", body: JSON.stringify(settings) })),
		add: (hostname: string, origin: string) =>
			call("/sites", { method: "POST", body: JSON.stringify({ hostname, origin, hosting: "cloudflare", prerender: true }) }),
	};
};

export type BeaconClient = ReturnType<typeof createBeaconClient>;

const CRAWLER_TTL_MS = 10 * 60_000; // daily counts: this only spares Beacon the same report on every visit

// One team's crawler report for a site and range, kept 10 minutes; shared by the site's pages and the agency's client list
export const createCrawlerReports = (beacon: BeaconClient) => {
	const kept: Remembered = new Map();
	return (teamId: string, hostname: string, days: number) =>
		remember(kept, `${teamId}:${hostname}:${days}`, CRAWLER_TTL_MS, () => beacon.crawlers(hostname, days));
};
export type CrawlerReports = ReturnType<typeof createCrawlerReports>;
