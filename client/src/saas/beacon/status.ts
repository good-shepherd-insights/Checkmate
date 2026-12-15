import { useTranslation } from "react-i18next";
import type { MonitorDetailsResponse } from "@/Types/Monitor";
import type { Tone } from "@/saas/beacon/ui";

// A website's state in words and a tone, from its Checkmate uptime monitor
export const useMonitorStatus = (
	monitorId: string | null | undefined,
	details: MonitorDetailsResponse | null
) => {
	const { t } = useTranslation();
	const status = details?.monitorData.monitor.status;
	if (!monitorId)
		return { tone: "quiet" as Tone, text: t("saas.beacon.status.noMonitor"), word: null };
	if (status === "up")
		return {
			tone: "up" as Tone,
			text: t("saas.beacon.status.up"),
			word: t("saas.beacon.status.upWord"),
		};
	if (status === "down")
		return {
			tone: "down" as Tone,
			text: t("saas.beacon.status.down"),
			word: t("saas.beacon.status.downWord"),
		};
	if (status === "paused")
		return {
			tone: "quiet" as Tone,
			text: t("saas.beacon.status.paused"),
			word: t("saas.beacon.status.pausedWord"),
		};
	return { tone: "quiet" as Tone, text: t("saas.beacon.status.pending"), word: null };
};
