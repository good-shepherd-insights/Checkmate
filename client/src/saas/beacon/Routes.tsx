import type { ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import type { RootState } from "@/Types/state";
import { ProtectedRoute } from "@/Components/routing/RouteProtected";
import { useHosted, useMe, useSites } from "@/saas/beacon/api";
import { Shell } from "@/saas/beacon/Shell";
import { Crawlers } from "@/saas/beacon/pages/Crawlers";
import { Google } from "@/saas/beacon/pages/Google";
import { More } from "@/saas/beacon/pages/More";
import { Overview } from "@/saas/beacon/pages/Overview";
import { PageSpeed } from "@/saas/beacon/pages/PageSpeed";
import { Pages } from "@/saas/beacon/pages/Pages";
import { Settings } from "@/saas/beacon/pages/Settings";
import { Uptime } from "@/saas/beacon/pages/Uptime";
import { Websites } from "@/saas/beacon/pages/Websites";
import { Welcome } from "@/saas/beacon/pages/Welcome";

// Pages anyone may open, signed in or not (sign-in, and public status pages)
const OPEN = ["/login", "/register", "/forgot-password", "/set-new-password", "/status"];

// /beacon: the agency's clients, the first website, or the welcome when there is none yet
const Home = () => {
	const me = useMe().data;
	const { data: sites, isLoading } = useSites();
	if (!me || isLoading) return null;
	if (me.agency && !me.client)
		return (
			<Navigate
				to="/beacon/clients"
				replace
			/>
		);
	const first = sites?.find((s) => s.hostname);
	return first ? (
		<Navigate
			to={`/beacon/${first.hostname}`}
			replace
		/>
	) : (
		<Welcome />
	);
};

/**
 * Hosted mode's routes, around Checkmate's own. /beacon is the Beacon dashboard. A customer has no use for
 * Checkmate's screens, so a signed-in customer is sent to it; agencies and the operator keep them (Monitoring).
 * With hosted mode off this renders Checkmate's routes untouched.
 */
export const SaasRoutes = ({ children }: { children: ReactNode }) => {
	const hosted = useHosted();
	const { pathname } = useLocation();
	const signedIn = useSelector((state: RootState) => Boolean(state.auth.authToken));
	const superadmin = useSelector(
		(state: RootState) => state.auth.user?.role?.includes("superadmin") ?? false
	);
	const open = OPEN.some((path) => pathname === path || pathname.startsWith(`${path}/`));
	const me = useMe(Boolean(hosted && signedIn && !open));

	if (hosted === null) return null; // not known yet: nothing, rather than a screen in the wrong theme
	if (!hosted || open) return children;
	if (pathname === "/beacon" || pathname.startsWith("/beacon/"))
		return (
			<ProtectedRoute>
				<Routes>
					<Route
						path="/beacon"
						element={<Shell />}
					>
						<Route
							index
							element={<Home />}
						/>
						<Route
							path="websites"
							element={<Websites />}
						/>
						<Route path=":hostname">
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
						</Route>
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
