import { useMemo } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "@/Types/state";
import { useGet } from "@/Hooks/UseApi";
import { adminDashboardCardKeys } from "@/Types/Dashboard";

interface Features {
	paidMonitorTypes: string[];
	enabledFeatures: string[] | null; // null: nothing restricted
}

// Hosted mode only: the route does not exist when it is off, so nothing is hidden
const useFeatures = () => {
	const signedIn = useSelector((state: RootState) => Boolean(state.auth.authToken));
	return useGet<Features>(signedIn ? "/saas/features" : null, undefined, {
		shouldRetryOnError: false,
	});
};

// Paid monitor types the signed-in team has not switched on
export const useHiddenMonitorTypes = (): Set<string> => {
	const { data } = useFeatures();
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
// and the 404 drawing. The installation's update badge, logs, queue, diagnostics and installation-wide settings
// tabs are the operator's only (the server refuses customers' settings writes: server/src/saas/requestScope.ts).
const HOSTED_HIDDEN = ["checkmateBrand", "starPrompt", "whatsNew", "notFoundDrawing"];
const OPERATOR_ONLY = [
	"logs",
	"appVersion",
	"about",
	"monitoring",
	"email",
	"integrations",
	"data",
	"connect",
];

// Upstream pieces to hide; empty when hosted mode is off (the features route does not exist)
export const useHiddenSections = (): Set<string> => {
	const { data, isLoading } = useFeatures();
	const superadmin = useSelector(
		(state: RootState) => state.auth.user?.role?.includes("superadmin") ?? false
	);
	return useMemo(
		() =>
			new Set(
				isLoading
					? ["whatsNew"] // held back until hosted mode is known, or it opens before it can be hidden
					: !data
						? []
						: superadmin
							? HOSTED_HIDDEN
							: [...HOSTED_HIDDEN, ...OPERATOR_ONLY, ...adminDashboardCardKeys]
			),
		[data, isLoading, superadmin]
	);
};
