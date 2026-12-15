import { useTranslation } from "react-i18next";
import type { MonitorDetailsResponse, PageSpeedDetailsResponse } from "@/Types/Monitor";
import type { CheckSnapshot } from "@/Types/Check";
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

// Lighthouse's bands for a score out of 100; both lower bands need a look, neither means down
export const scoreBand = (
	score: number
): { tone: Tone; key: "good" | "needsWork" | "poor" } =>
	score >= 90
		? { tone: "up", key: "good" }
		: score >= 50
			? { tone: "attention", key: "needsWork" }
			: { tone: "attention", key: "poor" };

// Lighthouse's four categories, in the order Google shows them
export const CATEGORIES = [
	"performance",
	"accessibility",
	"bestPractices",
	"seo",
] as const;

// The newest Lighthouse result (Checkmate keeps recent checks oldest first)
export const latestOf = (
	data: PageSpeedDetailsResponse | null
): CheckSnapshot | undefined => data?.monitorData.monitor.recentChecks?.at(-1);
