import type { ReactNode } from "react";
import {
	Navigate,
	Outlet,
	Route,
	Routes,
	useLocation,
	useParams,
} from "react-router-dom";
import { useSelector } from "react-redux";
import { useMediaQuery, useTheme } from "@mui/material";
import type { RootState } from "@/Types/state";
import { ProtectedRoute } from "@/Components/routing/RouteProtected";
import { useHosted, useMe, useSites } from "@/saas/beacon/api";
import { ProviderSignIn } from "@/saas/ProviderSignIn";
import { brandAsBeacon } from "@/saas/beacon/i18n";
import { Shell } from "@/saas/beacon/Shell";
import { AddClient } from "@/saas/beacon/pages/AddClient";
import { Clients } from "@/saas/beacon/pages/Clients";
import { Crawlers } from "@/saas/beacon/pages/Crawlers";
import { Google } from "@/saas/beacon/pages/Google";
import { More } from "@/saas/beacon/pages/More";
import { MonitoringPhone } from "@/saas/beacon/MonitoringPhone";
import { MONITORING_MORE } from "@/saas/beacon/navItems";
import { Overview } from "@/saas/beacon/pages/Overview";
import { PageSpeed } from "@/saas/beacon/pages/PageSpeed";
import { Pages } from "@/saas/beacon/pages/Pages";
import { Profile } from "@/saas/beacon/pages/Profile";
import { RefreshRules } from "@/saas/beacon/pages/RefreshRules";
import { RemoveWebsite } from "@/saas/beacon/pages/RemoveWebsite";
import { Settings } from "@/saas/beacon/pages/Settings";
import { SiteTools } from "@/saas/beacon/pages/SiteTools";
import { Team } from "@/saas/beacon/pages/Team";
import { Uptime } from "@/saas/beacon/pages/Uptime";
import { Websites } from "@/saas/beacon/pages/Websites";
import { Welcome } from "@/saas/beacon/pages/Welcome";

// Checkmate's own sign-in pages: in hosted mode Beacon signs everyone in, so they never render
const SIGN_IN = ["/login", "/register", "/forgot-password", "/set-new-password"];
// Pages anyone may open, signed in or not (public status pages)
const OPEN = ["/status"];
const under = (pathname: string, paths: string[]) =>
	paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));

// A website's pages open only for one of the team's live websites; any other address goes home
const OwnSite = () => {
	const { hostname } = useParams();
	const sites = useSites().data;
	if (!sites) return null;
	return sites.some((s) => s.hostname === hostname && s.state === "live") ? (
		<Outlet />
	) : (
		<Navigate
			to="/beacon"
			replace
		/>
	);
};

// No dashboard until connect has made the team's first website: every page is the welcome, which opens connect
const SiteGate = () => {
	const { pathname } = useLocation();
	const me = useMe().data;
	const sites = useSites().data;
	if (!me || !sites) return null;
	const agencyHome = me.agency && !me.client; // an agency's own clients list needs no website
	if (agencyHome || sites.length) return <Outlet />;
	// one address for it, so no website's menu is drawn around it
	return pathname === "/beacon" ? (
		<Welcome />
	) : (
		<Navigate
			to="/beacon"
			replace
		/>
	);
};

// /beacon: the agency's clients, the first live website, or the list showing a website's setup
const Home = () => {
	const me = useMe().data;
	const live = useSites().data?.find((s) => s.state === "live");
	if (!me) return null;
	const to = me.agency && !me.client ? "clients" : (live?.hostname ?? "websites");
	return (
		<Navigate
			to={`/beacon/${to}`}
			replace
		/>
	);
};

// An agency's pages; anyone else is sent home. The server refuses them their data regardless.
const AgencyOnly = ({ children }: { children: ReactNode }) => {
	const me = useMe().data;
	if (!me) return null;
	return me.agency ? (
		children
	) : (
		<Navigate
			to="/beacon"
			replace
		/>
	);
};
const agency = (page: ReactNode) => <AgencyOnly>{page}</AgencyOnly>;

/**
 * Hosted mode's routes, around Checkmate's own. /beacon is the Beacon dashboard. A customer has no use for
 * Checkmate's screens, so a signed-in customer is sent to it; agencies and the operator keep them (Monitoring).
 * With hosted mode off this renders Checkmate's routes untouched.
 */
export const SaasRoutes = ({ children }: { children: ReactNode }) => {
	const hosted = useHosted();
	const { pathname } = useLocation();
	// noSsr: measured on the first render, or a phone would be sent away before the query answers
	const phone = useMediaQuery(useTheme().breakpoints.down("md"), { noSsr: true });
	const signedIn = useSelector((state: RootState) => Boolean(state.auth.authToken));
	const superadmin = useSelector(
		(state: RootState) => state.auth.user?.role?.includes("superadmin") ?? false
	);
	const signIn = under(pathname, SIGN_IN);
	const open = signIn || under(pathname, OPEN);
	const me = useMe(Boolean(hosted && signedIn && !open));

	if (hosted === null) return null; // not known yet: nothing, rather than a screen in the wrong theme
	if (!hosted) return children;
	brandAsBeacon(); // before any child renders the name
	if (signIn) return <ProviderSignIn />;
	if (open) return children;
	if (pathname === MONITORING_MORE)
		return !phone ? (
			<Navigate
				to="/dashboard"
				replace
			/>
		) : (
			<ProtectedRoute>
				<MonitoringPhone>
					<More monitoring />
				</MonitoringPhone>
			</ProtectedRoute>
		);
	// upstream's Account screens have nothing to do here (provider sign-in, no invites): Beacon's own instead
	if (under(pathname, ["/account"]))
		return (
			<Navigate
				to={under(pathname, ["/account/team"]) ? "/beacon/team" : "/beacon/profile"}
				replace
			/>
		);
	if (pathname === "/beacon" || pathname.startsWith("/beacon/"))
		return (
			<ProtectedRoute>
				<Routes>
					<Route
						path="/beacon"
						element={<Shell />}
					>
						<Route element={<SiteGate />}>
							<Route
								index
								element={<Home />}
							/>
							<Route
								path="websites"
								element={<Websites />}
							/>
							<Route
								path="team"
								element={agency(<Team />)}
							/>
							<Route
								path=":hostname"
								element={<OwnSite />}
							>
								<Route
									index
									element={<Overview />}
								/>
								<Route
									path="uptime"
									element={<Uptime />}
								/>
								<Route
									path="pagespeed"
									element={<PageSpeed />}
								/>
								<Route
									path="pages"
									element={<Pages />}
								/>
								<Route
									path="crawlers"
									element={<Crawlers />}
								/>
								<Route
									path="google"
									element={<Google />}
								/>
								<Route
									path="settings"
									element={<Settings />}
								/>
								<Route
									path="more"
									element={<More />}
								/>
								<Route
									path="tools"
									element={agency(<SiteTools />)}
								/>
								<Route
									path="tools/rules"
									element={agency(<RefreshRules />)}
								/>
								<Route
									path="tools/remove"
									element={agency(<RemoveWebsite />)}
								/>
							</Route>
						</Route>
						<Route
							path="clients"
							element={agency(<Clients />)}
						/>
						<Route
							path="clients/add"
							element={agency(<AddClient />)}
						/>
						<Route
							path="profile"
							element={<Profile />}
						/>
					</Route>
					<Route
						path="*"
						element={
							<Navigate
								to="/beacon"
								replace
							/>
						}
					/>
				</Routes>
			</ProtectedRoute>
		);
	if (pathname === "/")
		return (
			<Navigate
				to="/beacon"
				replace
			/>
		);
	if (!signedIn || superadmin) return children;
	if (!me.data) return me.error ? children : null; // not known yet: nothing, rather than a screen a customer can't use
	return me.data.agency || me.data.client ? (
		children
	) : (
		<Navigate
			to="/beacon"
			replace
		/>
	);
};
