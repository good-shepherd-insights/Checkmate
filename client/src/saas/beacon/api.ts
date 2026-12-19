import { useDispatch } from "react-redux";
import { useNavigate, useParams } from "react-router-dom";
import { isAxiosError } from "axios";
import useSWR, { useSWRConfig } from "swr";
import { clearAuthState, setAuthState } from "@/Features/Auth/authSlice";
import { useGet, usePost } from "@/Hooks/UseApi";
import { useIsAdmin } from "@/Hooks/useIsAdmin";
import { useToast } from "@/Hooks/UseToast";
import { useTranslation } from "react-i18next";
import { post } from "@/Utils/ApiClient";
import type { ApiResponse } from "@/Hooks/UseApi";
import type { User } from "@/Types/User";
import type {
	Monitor,
	MonitorDetailsResponse,
	PageSpeedDetailsResponse,
} from "@/Types/Monitor";
import type { IncidentsResponse } from "@/Types/Incident";
import type { Notification } from "@/Types/Notification";
import type { Range } from "@/saas/beacon/ui";

// Shapes of the hosted server's Beacon routes (server/src/saas/beacon)
export type Site = {
	id: string;
	hostname: string;
	state: "connecting" | "live" | "failed";
	monitorId: string | null;
	pagespeedMonitorId: string | null;
};
type Me = {
	homeTeamId: string;
	name: string | null;
	agency: boolean;
	client: { teamId: string; name: string | null } | null;
	taken: string[]; // websites the team tried to add that another account has
};
type CrawlerKind = "search" | "ai" | "social" | "tool" | "other";
export type CrawlerRow = {
	crawler: string;
	kind: CrawlerKind;
	requests: number;
	pages: number;
	files: number;
	statuses: Record<string, number>;
	cached: number;
	rendered: number;
	origin: number;
	error: number;
	fake?: number; // claimed to be a search crawler but failed Beacon's check
};
export type Crawlers = {
	daily: { day: string; requests: Partial<Record<CrawlerKind, number>> }[];
	crawlers: CrawlerRow[];
};
export type Renders = {
	recache: { hours: number; rules: { prefix: string; hours: number }[] } | null;
	sitemap_pages: number;
	sitemap_read_at: string | null;
	waiting: number;
	pages: { path: string; rendered_at: string; status: number; ms: number }[];
};
export type Check = {
	passed: boolean;
	checks: { visitor: "person" | "crawler"; passed: boolean; detail: string }[];
};
export type BeaconSite = {
	hostname: string;
	hosting: string;
	prerender: boolean;
	recache: Renders["recache"];
	credit: boolean;
	credit_position: "right" | "left" | "bottom" | null;
	shield: boolean;
};

// With hosted mode off the route isn't mounted. Any other failure is a server restarting: "not known yet", never "off",
// or Checkmate's own login shows to customers until the page is reloaded
const notHosted = (err: unknown) => isAxiosError(err) && err.response?.status === 404;

/** Beacon sign-in: hosted is null until known, then whether hosted mode is on. Retries until the server answers. */
export const useSignInStatus = () => {
	const { data, error } = useGet<{
		enabled: boolean;
		logoutUrl: string | null;
		passwordUrl: string | null;
	}>("/auth/oidc", undefined, {
		shouldRetryOnError: true, // the app turns retries off
		onErrorRetry: (err, _key, _config, revalidate, opts) => {
			// dedupe off: inside the app's 5 s window a deduped retry gets the old failure back
			if (!notHosted(err)) setTimeout(() => revalidate({ ...opts, dedupe: false }), 2000);
		},
	});
	return {
		hosted: data ? data.enabled : notHosted(error) ? false : null,
		logoutUrl: data?.logoutUrl ?? null,
		passwordUrl: data?.passwordUrl ?? null,
	};
};
export const useHosted = () => useSignInStatus().hosted;

// Sign out here; /login then asks Beacon for a fresh sign-in
export const useSignOut = () => {
	const dispatch = useDispatch();
	const navigate = useNavigate();
	return () => {
		dispatch(clearAuthState());
		navigate("/login");
	};
};

export const useMe = (enabled = true) => useGet<Me>(enabled ? "/saas/me" : null);
export const useSites = () =>
	useGet<Site[]>("/saas/sites", undefined, {
		refreshInterval: (d) =>
			d?.data?.some((s: Site) => s.state === "connecting") ? 10_000 : 0,
	});
/**
 * Add a website: straight to connect's page, which comes back to the dashboard, where the setup's progress shows.
 * Someone who isn't an admin can't add one: they are told to ask one.
 */
export const useAddWebsite = () => {
	const isAdmin = useIsAdmin();
	const { t } = useTranslation();
	const { toastInfo } = useToast();
	const { post, loading } = usePost<Record<string, never>, { url: string }>();
	// replace: leave no history entry to come back to, for a page that only opens connect
	const add = async (replace = false) => {
		if (!isAdmin) {
			toastInfo(t("saas.beacon.add.askAdmin"));
			return false;
		}
		const url = (await post("/saas/sites", {}))?.data?.url;
		if (url) window.location[replace ? "replace" : "assign"](url);
		return Boolean(url);
	};
	return { add, loading };
};
// The website the page is about, from its address
export const useSite = () => {
	const { hostname = "" } = useParams();
	return { hostname, site: useSites().data?.find((s) => s.hostname === hostname) };
};
// One website's route on the hosted server; every read and change of a site goes through it
export const siteApi = (hostname: string, rest = "") =>
	`/saas/sites/${encodeURIComponent(hostname)}${rest}`;
export const useSiteData = <T>(
	hostname: string | undefined,
	view: "" | "/renders" | `/crawlers?days=${number}`
) => useGet<T>(hostname ? siteApi(hostname, view) : null);

// The monitor alone, without its checks: for its settings
export const useMonitorConfig = (monitorId: string | null | undefined) =>
	useGet<Monitor>(monitorId ? `/monitors/${monitorId}` : null);

// The site's uptime monitor, read through Checkmate's own route
export const useMonitor = (monitorId: string | null | undefined, range: Range) =>
	useGet<MonitorDetailsResponse>(
		monitorId
			? `/monitors/uptime/details/${monitorId}?dateRange=${range.checkmate}`
			: null,
		undefined,
		{
			refreshInterval: 60_000,
			keepPreviousData: true,
		}
	);

// The site's PageSpeed monitor (Google Lighthouse, as a phone), through Checkmate's own route
export const usePageSpeed = (monitorId: string | null | undefined, range: Range) =>
	useGet<PageSpeedDetailsResponse>(
		monitorId
			? `/monitors/pagespeed/details/${monitorId}?dateRange=${range.checkmate}`
			: null,
		undefined,
		{ keepPreviousData: true }
	);

// Pages Beacon refreshed that answered without an error
export const pagesReady = (renders: Renders | null) =>
	renders ? renders.pages.filter((p) => p.status < 400).length : null;

export const visitsOf = (daily: Crawlers["daily"], kinds?: CrawlerKind[]) =>
	daily.reduce(
		(sum, day) =>
			sum +
			Object.entries(day.requests).reduce(
				(s, [kind, n]) =>
					s + (!kinds || kinds.includes(kind as CrawlerKind) ? (n ?? 0) : 0),
				0
			),
		0
	);

/**
 * Work as a client (agency only), or back as oneself: the server issues a session for that team.
 * Every cached answer belonged to the other team, so all of them are dropped.
 */
export const useSwitchTeam = () => {
	const dispatch = useDispatch();
	const navigate = useNavigate();
	const { mutate } = useSWRConfig();
	const { t } = useTranslation();
	const { toastError } = useToast();
	return async (teamId: string, to: string) => {
		const res = await post<ApiResponse<{ token: string; user: User }>>("/saas/me/team", {
			teamId,
		}).catch(() => toastError(t("saas.beacon.failed")));
		if (!res) return false; // still in the team it was in
		dispatch(setAuthState({ success: true, msg: "", data: res.data.data }));
		await mutate(() => true, undefined, { revalidate: false });
		navigate(to);
		return true;
	};
};

// An agency's way back to its clients: out of a client's team when it is in one. Null for anyone else.
export const useBackToClients = () => {
	const me = useMe().data;
	const switchTeam = useSwitchTeam();
	const navigate = useNavigate();
	if (!me?.agency) return null;
	return () =>
		me.client
			? switchTeam(me.homeTeamId, "/beacon/clients")
			: navigate("/beacon/clients");
};

// Google Search Console, through the hosted server (server/src/saas/beacon/google.ts)
type GoogleStatus = { available: boolean; email: string | null };
type GoogleSite = {
	property: string;
	days: number;
	totals: { clicks: number; impressions: number; ctr: number; position: number | null };
	searches: { query: string; clicks: number; impressions: number }[];
	sitemaps: {
		path: string;
		lastRead: string | null;
		errors: number;
		warnings: number;
		pending: boolean;
	}[];
};
type Inspection = {
	path: string;
	verdict: string | null;
	coverage: string | null;
	lastCrawl: string | null;
	crawledAs: string | null;
};
export const useGoogle = () => useGet<GoogleStatus>("/saas/google");
export const useGoogleSite = (hostname: string | undefined, connected: boolean) =>
	useGet<GoogleSite>(
		hostname && connected ? `/saas/google/sites/${encodeURIComponent(hostname)}` : null,
		undefined,
		{ onError: () => {} } // the Google page explains each of its errors itself
	);

// Whether Google has each page in its index; slow (one Google call per page), so asked apart from the rest
export const useInspections = (hostname: string, paths: string[] | undefined) =>
	useSWR(
		paths?.length ? ["google-pages", hostname, ...paths] : null,
		async () =>
			(
				await post<ApiResponse<Inspection[]>>(
					`/saas/google/sites/${encodeURIComponent(hostname)}/pages`,
					{ paths }
				)
			).data.data,
		{ revalidateOnFocus: false }
	);

// The website monitor's incidents in a date range, newest first, through Checkmate's own route
const INCIDENT_ROWS = 50;
export const useIncidents = (monitorId: string | null | undefined, range: Range) =>
	useGet<IncidentsResponse>(
		monitorId
			? `/incidents/team?monitorId=${monitorId}&dateRange=${range.checkmate}&sortOrder=desc&page=0&rowsPerPage=${INCIDENT_ROWS}`
			: null
	);

// The team's alert channels, from Checkmate; a monitor names the ones it uses
export const useNotifications = () => useGet<Notification[]>("/notifications/team");

export type Member = { userId: string; name: string; email: string; admin: boolean };
export const useMembers = () => useGet<Member[]>("/saas/team/members");

// An agency's clients, each with its live websites' state over the last 30 days (server/src/saas/beacon/agency.ts)
export type ClientRow = {
	teamId: string;
	name: string | null;
	websites: {
		hostname: string | null;
		status: string | null;
		uptime: number | null;
		crawlerVisits: number | null;
	}[];
};
export const useClients = () => useGet<ClientRow[]>("/saas/agency/clients");

// The changes made to one website, newest first, from the team's audit log (admins only)
type AuditLog = {
	id: string;
	action: string;
	status?: number;
	createdAt: string;
};
const HISTORY_ROWS = 25;
export const useSiteHistory = (hostname: string | null) =>
	useGet<{ logs: AuditLog[]; count: number }>(
		hostname &&
			`/saas/audit-logs?rowsPerPage=${HISTORY_ROWS}&path=${encodeURIComponent(`/api/v1${siteApi(hostname)}`)}`
	);
