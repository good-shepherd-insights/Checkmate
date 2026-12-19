import { useMemo } from "react";
import { useHosted } from "@/saas/beacon/api";

// The Checkmate pieces still in reach in hosted mode, which is only the public status page (SaasRoutes sends every
// other Checkmate page to Beacon): its "Powered by Checkmate", and in its header Checkmate's links and update badge.
const HOSTED_HIDDEN = ["checkmateBrand", "poweredBy", "appVersion"];

// Upstream pieces to hide; empty when hosted mode is off. Known signed out too: public status pages are public.
export const useHiddenSections = (): Set<string> => {
	const hosted = useHosted();
	return useMemo(() => new Set(hosted ? HOSTED_HIDDEN : []), [hosted]);
};
