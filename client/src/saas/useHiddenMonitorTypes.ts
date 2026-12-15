import { useMemo } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "@/Types/state";
import { useGet } from "@/Hooks/UseApi";

interface Features {
	paidMonitorTypes: string[];
	enabledFeatures: string[] | null; // null: nothing restricted
}

// Paid monitor types the signed-in team has not switched on. Empty when hosted mode is off (the route does not exist).
export const useHiddenMonitorTypes = (): Set<string> => {
	const signedIn = useSelector((state: RootState) => Boolean(state.auth.authToken));
	const { data } = useGet<Features>(signedIn ? "/saas/features" : null, undefined, {
		shouldRetryOnError: false,
	});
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
export const isSectionHidden = (path: string, hidden: Set<string>) =>
	hidden.has(SECTION_TYPE[path] ?? "");
