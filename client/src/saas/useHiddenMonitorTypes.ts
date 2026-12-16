import { useMemo } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "@/Types/state";
import { useGet } from "@/Hooks/UseApi";
import { adminDashboardCardKeys } from "@/Types/Dashboard";
import { useHosted } from "@/saas/beacon/api";

interface Features {
	paidMonitorTypes: string[];
	enabledFeatures: string[] | null; // null: nothing restricted
}

// Hosted mode only: the route does not exist when it is off, so nothing is hidden
const useFeatures = () => {
	const signedIn = useSelector((state: RootState) => Boolean(state.auth.authToken));
	return useGet<Features>(signedIn ? "/saas/features" : null, undefined, {
		shouldRetryOnError: false,
	}).data;
};

// Paid monitor types the signed-in team has not switched on
export const useHiddenMonitorTypes = (): Set<string> => {
	const data = useFeatures();
	return useMemo(() => {
		const enabled = data?.enabledFeatures;
		return new Set(
			enabled
				? (data?.paidMonitorTypes ?? []).filter((type) => !enabled.includes(type))
				: []
		);
	}, [data]);
};

// Checkmate's own pieces Beacon replaces in hosted mode: its logo and name, the GitHub promo, the "What's new" popup
// the 404 drawing and the public status page's "Powered by Checkmate". The installation's update badge, logs, queue, diagnostics and installation-wide settings
// tabs are the operator's only (the server refuses customers' settings writes: server/src/saas/requestScope.ts).
const HOSTED_HIDDEN = [
	"checkmateBrand",
	"starPrompt",
	"whatsNew",
	"notFoundDrawing",
	"poweredBy",
	"account/password", // sign-in is the provider's
	"account/team", // people join through Beacon's Team and Clients
	"customDomain", // status pages: off until a domain's ownership is checked (server/src/saas/lockedFields.plugin.ts)
];
const OPERATOR_ONLY = [
	"logs",
	"appVersion",
	"about",
	"monitoring",
	"email",
	"integrations",
	"data",
	"connect",
	"showURL", // the one server setting on General; with it hidden, nothing left there for Save to send
];

// Upstream pieces to hide; empty when hosted mode is off. Known signed out too (public status pages, the 404), and
// before any upstream page renders: SaasRoutes waits for it.
export const useHiddenSections = (): Set<string> => {
	const hosted = useHosted();
	const superadmin = useSelector(
		(state: RootState) => state.auth.user?.role?.includes("superadmin") ?? false
	);
	return useMemo(
		() =>
			new Set(
				!hosted
					? []
					: superadmin
						? HOSTED_HIDDEN
						: [...HOSTED_HIDDEN, ...OPERATOR_ONLY, ...adminDashboardCardKeys]
			),
		[hosted, superadmin]
	);
};
