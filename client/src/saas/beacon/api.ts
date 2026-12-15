import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { useSWRConfig } from "swr";
import { setAuthState } from "@/Features/Auth/authSlice";
import { useGet } from "@/Hooks/UseApi";
import { post } from "@/Utils/ApiClient";
import type { ApiResponse } from "@/Hooks/UseApi";
import type { User } from "@/Types/User";
import type { MonitorDetailsResponse } from "@/Types/Monitor";
import type { Range } from "@/saas/beacon/ui";

// Shapes of the hosted server's Beacon routes (server/src/saas/beacon)
export type Site = {
	id: string;
	hostname: string | null;
	state: "connecting" | "stalled" | "expired" | "live" | "failed";
	monitorId: string | null;
};
export type Me = {
	homeTeamId: string;
	name: string | null;
	agency: boolean;
	client: { teamId: string; name: string | null } | null;
};
export type CrawlerKind = "search" | "ai" | "social" | "tool" | "other";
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
	avg_ms: number;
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

// Hosted mode is on when the server offers Beacon sign-in; the route answers either way. null until known.
export const useHosted = () => {
	const { data, isLoading } = useGet<{ enabled: boolean }>("/auth/oidc", undefined, {
		shouldRetryOnError: false,
	});
	return isLoading ? null : Boolean(data?.enabled);
};

export const useMe = (enabled = true) => useGet<Me>(enabled ? "/saas/me" : null);
export const useSites = () =>
	useGet<Site[]>("/saas/sites", undefined, {
		refreshInterval: (d) =>
			d?.data?.some((s: Site) => s.state === "connecting") ? 10_000 : 0,
	});
export const useSiteData = <T>(
	hostname: string | undefined,
	view: "" | "/check" | "/renders" | `/crawlers?days=${number}`
) => useGet<T>(hostname ? `/saas/sites/${encodeURIComponent(hostname)}${view}` : null);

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
	return async (teamId: string, to: string) => {
		const res = await post<ApiResponse<{ token: string; user: User }>>("/saas/me/team", {
			teamId,
		});
		dispatch(setAuthState({ success: true, msg: "", data: res.data.data }));
		await mutate(() => true, undefined, { revalidate: false });
		navigate(to);
	};
};
