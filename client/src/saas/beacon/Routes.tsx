import { useEffect, useRef, useState, type ReactNode } from "react";
import {
	Navigate,
	Outlet,
	Route,
	Routes,
	useLocation,
	useParams,
} from "react-router-dom";
import { useSelector } from "react-redux";
import { SWRConfig } from "swr";
import { useTranslation } from "react-i18next";
import { Box, Button, useMediaQuery, useTheme } from "@mui/material";
import type { RootState } from "@/Types/state";
import { useToast } from "@/Hooks/UseToast";
import { useIsAdmin, useIsSuperAdmin } from "@/Hooks/useIsAdmin";
import { ProtectedRoute } from "@/Components/routing/RouteProtected";
import { useAddWebsite, useHosted, useMe, useSites } from "@/saas/beacon/api";
import { ProviderSignIn } from "@/saas/ProviderSignIn";
import { brandAsBeacon } from "@/saas/beacon/i18n";
import { Shell } from "@/saas/beacon/Shell";
import { Note } from "@/saas/beacon/ui";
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
import { Taken, Websites } from "@/saas/beacon/pages/Websites";

// Checkmate's own sign-in pages: in hosted mode Beacon signs everyone in, so they never render
const SIGN_IN = ["/login", "/register", "/forgot-password", "/set-new-password"];
// Pages anyone may open, signed in or not (public status pages)
const OPEN = ["/status"];
const HOME = (
	<Navigate
		to="/beacon"
		replace
	/>
);
const under = (pathname: string, paths: string[]) =>
	paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
// In place of a page whose account or websites didn't load
const LoadFailed = () => <Note>{useTranslation().t("saas.beacon.loadFailed")}</Note>;

// A website's pages open only for one of the team's live websites; any other address goes home
const OwnSite = () => {
	const { hostname } = useParams();
	const { data: sites, error } = useSites();
	if (!sites) return error ? <LoadFailed /> : null;
	return sites.some((s) => s.hostname === hostname && s.state === "live") ? (
		<Outlet />
	) : (
		HOME
	);
};

// A team with no website has no dashboard, and connect owns setup: it opens straight away, in place of this page.
// Someone who can't add a website, or whose domain is on another account, is told that instead.
const OpenConnect = () => {
	const { t } = useTranslation();
	const isAdmin = useIsAdmin();
	const taken = useMe().data?.taken ?? [];
	const addWebsite = useAddWebsite();
	const [failed, setFailed] = useState(false);
	const started = useRef(false); // one connect session per visit
	const opens = isAdmin && !taken.length;
	useEffect(() => {
		if (!opens || started.current) return;
		started.current = true;
		void addWebsite.add(true).then((ok) => setFailed(!ok));
	}, [opens, addWebsite]);
	if (!isAdmin) return <Note>{t("saas.beacon.add.askAdmin")}</Note>;
	if (taken.length)
		return (
			<>
				<Taken />
				<Box>
					<Button
						variant="contained"
						disabled={addWebsite.loading}
						onClick={() => void addWebsite.add()}
					>
						{t("saas.beacon.nav.addWebsite")}
					</Button>
				</Box>
			</>
		);
	return failed ? <LoadFailed /> : null;
};

// No dashboard until connect has made the team's first website
const SiteGate = () => {
	const pathname = useLocation().pathname.toLowerCase(); // routes match any case, so the checks here do too
	const { data: me, error: meError } = useMe();
	const { data: sites, error } = useSites();
	if (!me || !sites) return meError || error ? <LoadFailed /> : null;
	const agencyHome = me.agency && !me.client; // an agency's own clients list needs no website
	if (agencyHome || sites.length) return <Outlet />;
	// one address for it, so no website's menu is drawn around it
	return pathname === "/beacon" ? <OpenConnect /> : HOME;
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
	const { data: me, error } = useMe();
	if (!me) return error ? <LoadFailed /> : null;
	return me.agency ? children : HOME;
};
const agency = (page: ReactNode) => <AgencyOnly>{page}</AgencyOnly>;

/**
 * Hosted mode's routes, around Checkmate's own. /beacon is the Beacon dashboard. A customer has no use for
 * Checkmate's screens, so a signed-in customer is sent to it; agencies and the operator keep them (Monitoring).
 * With hosted mode off this renders Checkmate's routes untouched.
 */
export const SaasRoutes = ({ children }: { children: ReactNode }) => {
	const hosted = useHosted();
	const pathname = useLocation().pathname.toLowerCase(); // routes match any case, so the checks here do too
	// a new page opens at its top, Beacon's and Checkmate's alike, not at the last page's scroll
	useEffect(() => {
		if (hosted) window.scrollTo(0, 0);
	}, [hosted, pathname]);
	// noSsr: measured on the first render, or a phone would be sent away before the query answers
	const phone = useMediaQuery(useTheme().breakpoints.down("md"), { noSsr: true });
	const signedIn = useSelector((state: RootState) => Boolean(state.auth.authToken));
	const superadmin = useIsSuperAdmin();
	const signIn = under(pathname, SIGN_IN);
	const open = signIn || under(pathname, OPEN);
	const me = useMe(Boolean(hosted && signedIn && !open));
	const { t } = useTranslation();
	const { toastError } = useToast();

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
	// upstream's Logs are the operator's (the server refuses anyone else their data), so a typed URL goes home too
	if (!superadmin && under(pathname, ["/logs"])) return HOME;
	if (pathname === "/beacon" || pathname.startsWith("/beacon/"))
		return (
			<ProtectedRoute>
				<Routes>
					<Route
						path="/beacon"
						element={
							// a read on any Beacon page that fails says so once, rather than leaving the page empty
							<SWRConfig
								value={{
									onError: () =>
										toastError(t("saas.beacon.loadFailed"), { toastId: "loadFailed" }),
								}}
							>
								<Shell />
							</SWRConfig>
						}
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
						element={HOME}
					/>
				</Routes>
			</ProtectedRoute>
		);
	if (pathname === "/") return HOME;
	if (!signedIn || superadmin) return children;
	if (!me.data) return me.error ? <LoadFailed /> : null; // not known yet: nothing, rather than a screen a customer can't use
	return me.data.agency || me.data.client ? children : HOME;
};
