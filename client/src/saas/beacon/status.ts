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

// Lighthouse's bands. Both lower ones need a look and share the attention colour; their shape tells them apart.
export type Band = "good" | "needsWork" | "poor";
export const BAND_TONE: Record<Band, Tone> = {
	good: "up",
	needsWork: "attention",
	poor: "attention",
};

// A category score out of 100
export const scoreBand = (score: number): Band =>
	score >= 90 ? "good" : score >= 50 ? "needsWork" : "poor";

// Lighthouse's mobile thresholds for the lab metrics Checkmate keeps (numericValue: ms, CLS unitless)
export const METRICS = {
	lcp: { good: 2500, poor: 4000, unit: "s" },
	cls: { good: 0.1, poor: 0.25, unit: "" },
	tbt: { good: 200, poor: 600, unit: "ms" },
	fcp: { good: 1800, poor: 3000, unit: "s" },
	si: { good: 3387, poor: 5800, unit: "s" },
} as const;
export type Metric = keyof typeof METRICS;

export const metricBand = (metric: Metric, value: number): Band =>
	value <= METRICS[metric].good
		? "good"
		: value <= METRICS[metric].poor
			? "needsWork"
			: "poor";

// A threshold as Lighthouse writes it: 2.5 s, 200 ms, 0.1
export const formatMetric = (metric: Metric, value: number) => {
	const { unit } = METRICS[metric];
	if (unit === "s") return `${(value / 1000).toFixed(1)} s`;
	if (unit === "ms") return `${Math.round(value)} ms`;
	return String(value);
};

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
