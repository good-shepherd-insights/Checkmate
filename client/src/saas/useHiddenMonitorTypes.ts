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

// Sidebar sections that exist only for a paid monitor type
const SECTION_TYPE: Record<string, string> = {
	infrastructure: "hardware",
	docker: "docker",
};

// Sidebar paths and dashboard cards to hide: sections of paid types not switched on, and, for customers, the
// installation's own logs, queue and diagnostics (operator only in hosted mode)
export const useHiddenSections = (): Set<string> => {
	const data = useFeatures();
	const hiddenTypes = useHiddenMonitorTypes();
	const superadmin = useSelector(
		(state: RootState) => state.auth.user?.role?.includes("superadmin") ?? false
	);
	return useMemo(() => {
		const paths = Object.keys(SECTION_TYPE).filter((path) =>
			hiddenTypes.has(SECTION_TYPE[path] ?? "")
		);
		if (data && !superadmin) paths.push("logs", ...adminDashboardCardKeys);
		return new Set(paths);
	}, [data, hiddenTypes, superadmin]);
};
