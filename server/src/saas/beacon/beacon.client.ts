import type { BeaconConfig } from "@/saas/config.js";
import { callJson } from "@/saas/beacon/http.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { AppError } from "@/utils/AppError.js";

// The settings a site's owner may change, and those only an agency may (Beacon PATCH /sites/{hostname})
export const CUSTOMER_SETTINGS = ["credit"] as const;
export const AGENCY_SETTINGS = ["credit", "credit_position", "recache", "shield"] as const;

/**
 * Beacon's API (Server only: the token never reaches a browser). Every method takes a hostname the caller
 * has already been checked to own, so the dashboard can only ever read or change its own customers' sites.
 */
export const createBeaconClient = (config: BeaconConfig["beacon"]) => {
	const call = <T>(path: string, init: RequestInit = {}) => {
		if (!config) throw new AppError(saasErrors.notConfigured, { message: "Beacon is not set up", service: "beacon" });
		return callJson<T>("Beacon", `${config.url}${path}`, { ...init, token: config.token });
	};
	const site = (hostname: string) => `/sites/${encodeURIComponent(hostname)}`;
	return {
		get: (hostname: string) => call(site(hostname)),
		crawlers: (hostname: string, days: number) => call(`${site(hostname)}/crawlers?days=${days}`),
		renders: (hostname: string) => call(`${site(hostname)}/renders`),
		check: (hostname: string) => call(`${site(hostname)}/check`),
		purge: (hostname: string) => call(`${site(hostname)}/purge`, { method: "POST" }),
		recache: (hostname: string, paths?: string[]) =>
			call(`${site(hostname)}/recache`, { method: "POST", body: JSON.stringify(paths ? { paths } : {}) }),
		update: (hostname: string, settings: Record<string, unknown>) => call(site(hostname), { method: "PATCH", body: JSON.stringify(settings) }),
		add: (hostname: string, origin: string) =>
			call("/sites", { method: "POST", body: JSON.stringify({ hostname, origin, hosting: "cloudflare", prerender: true }) }),
	};
};

export type BeaconClient = ReturnType<typeof createBeaconClient>;
