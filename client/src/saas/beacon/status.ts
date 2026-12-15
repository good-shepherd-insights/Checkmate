import { useTranslation } from "react-i18next";
import type { MonitorDetailsResponse, PageSpeedDetailsResponse } from "@/Types/Monitor";
import type { CheckSnapshot } from "@/Types/Check";
import type { Theme } from "@mui/material/styles";

export type Tone = "up" | "down" | "attention" | "quiet";
const SIGNAL = {
	up: "success",
	down: "error",
	attention: "warning",
	quiet: "neutral",
} as const;
export const toneOf = (theme: Theme, tone: Tone) => theme.palette.signal[SIGNAL[tone]];

// A monitor's state as a tone; anything but up and down (paused, still waiting) is quiet
const STATE_TONE: Partial<Record<string, Tone>> = { up: "up", down: "down" };
export const statusTone = (status: string | null | undefined): Tone =>
	STATE_TONE[status ?? ""] ?? "quiet";

/**
 * A website's state in words and a tone, from its Checkmate uptime monitor: text is the sentence, word the chip's
 * label (null while there is no verdict yet). The Overview, Uptime and the agency's Clients list all use it.
 */
export const useStatusWords = () => {
	const { t } = useTranslation();
	return (hasMonitor: boolean, status: string | null | undefined) => {
		if (!hasMonitor)
			return {
				tone: "quiet" as Tone,
				text: t("saas.beacon.status.noMonitor"),
				word: null,
			};
		const known = status === "up" || status === "down" || status === "paused";
		return {
			tone: statusTone(status),
			text: t(`saas.beacon.status.${known ? status : "pending"}`),
			word: known ? t(`saas.beacon.status.${status}Word`) : null,
		};
	};
};
export const useMonitorStatus = (
	monitorId: string | null | undefined,
	details: MonitorDetailsResponse | null
) => useStatusWords()(Boolean(monitorId), details?.monitorData.monitor.status);

// Lighthouse's bands. Both lower ones need a look and share the attention colour; their shape tells them apart.
export type Band = "good" | "needsWork" | "poor";
export const BAND_TONE: Record<Band, Tone> = {
	good: "up",
	needsWork: "attention",
	poor: "attention",
};

// A category score out of 100: Good from 90, Needs improvement from 50
export const SCORE = { good: 90, poor: 50 } as const;
export const scoreBand = (score: number): Band =>
	score >= SCORE.good ? "good" : score >= SCORE.poor ? "needsWork" : "poor";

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
