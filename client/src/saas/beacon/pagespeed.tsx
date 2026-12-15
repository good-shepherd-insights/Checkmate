import type { ReactNode } from "react";
import { Link as RouterLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import {
	Line,
	LineChart,
	ReferenceLine,
	ResponsiveContainer,
	XAxis,
	YAxis,
} from "recharts";
import { LAYOUT } from "@/Utils/Theme/constants";
import { PLACEHOLDER } from "@/Utils/FormatUtils";
import { useFormatDate } from "@/Hooks/useFormatDate";
import type {
	CheckSnapshot,
	ILighthouseAudit,
	PageSpeedGroupedCheck,
} from "@/Types/Check";
import type { PageSpeedDetailsResponse } from "@/Types/Monitor";
import { dateAxis } from "@/saas/beacon/chartAxis";
import {
	CATEGORIES,
	formatMetric,
	latestOf,
	METRICS,
	metricBand,
	scoreBand,
	type Band,
	type Metric,
} from "@/saas/beacon/status";
import {
	BandLabel,
	BandMark,
	Card,
	Legend,
	Note,
	ScoreGauge,
	ThresholdBar,
} from "@/saas/beacon/ui";

const GOOD = 90;
const TREND_HEIGHT = 72;
const BANDS: Band[] = ["poor", "needsWork", "good"];

// The score bands' key: 0–49 Poor, 50–89 Needs improvement, 90–100 Good
export const ScoreLegend = () => {
	const { t } = useTranslation();
	return (
		<Legend
			items={BANDS.map((band) => ({
				key: band,
				mark: <BandMark band={band} />,
				label: t(`saas.beacon.pagespeed.range.${band}`),
			}))}
		/>
	);
};

// The four category scores as gauges; compact on Overview, where each has its name only
export const ScoreGauges = ({
	latest,
	compact = false,
}: {
	latest?: CheckSnapshot;
	compact?: boolean;
}) => {
	const { t } = useTranslation();
	return (
		<Box
			display="grid"
			gridTemplateColumns={{
				xs: `repeat(${compact ? 4 : 2}, minmax(0, 1fr))`,
				sm: "repeat(4, minmax(0, 1fr))",
			}}
			gap={LAYOUT.XS}
		>
			{CATEGORIES.map((c) => {
				const score = latest?.[c];
				return (
					<Stack
						key={c}
						alignItems="center"
						textAlign="center"
						gap={LAYOUT.XXS}
					>
						<ScoreGauge
							score={score}
							compact={compact}
						/>
						<Typography variant={compact ? "body2" : "body1"}>
							{t(`saas.beacon.pagespeed.${c}`)}
						</Typography>
						{!compact &&
							(score === undefined ? (
								<Typography variant="body2">
									{t("saas.beacon.pagespeed.notMeasured")}
								</Typography>
							) : (
								<BandLabel band={scoreBand(score)} />
							))}
					</Stack>
				);
			})}
		</Box>
	);
};

// One lab measurement: what it is, where it sits against Google's thresholds, its value and band
export const MetricRow = ({
	metric,
	audit,
}: {
	metric: Metric;
	audit: ILighthouseAudit;
}) => {
	const { t } = useTranslation();
	const value = audit.numericValue;
	return (
		<Box
			display="grid"
			gridColumn="1 / -1"
			gridTemplateColumns={{ xs: "minmax(0, 1fr) auto", md: "subgrid" }}
			alignItems="center"
			columnGap={LAYOUT.MD}
			rowGap={LAYOUT.XS}
			py={LAYOUT.XS}
		>
			<Stack minWidth={0}>
				<Typography>{t(`saas.beacon.pagespeed.audit.${metric}.name`)}</Typography>
				<Typography variant="body2">
					{t(`saas.beacon.pagespeed.audit.${metric}.meaning`)}
				</Typography>
			</Stack>
			<Typography
				variant="h2"
				textAlign="right"
				order={{ md: 3 }}
			>
				{audit.displayValue ?? PLACEHOLDER}
			</Typography>
			{value !== undefined && (
				<>
					<Box
						gridColumn={{ xs: "1 / -1", md: "auto" }}
						order={{ md: 2 }}
					>
						<ThresholdBar
							value={value}
							good={METRICS[metric].good}
							poor={METRICS[metric].poor}
							format={(n) => formatMetric(metric, n)}
						/>
					</Box>
					<Box order={{ md: 4 }}>
						<BandLabel band={metricBand(metric, value)} />
					</Box>
				</>
			)}
		</Box>
	);
};

// The measurement rows share one set of columns, so every bar starts and ends in line
export const MetricRows = ({ children }: { children: ReactNode }) => (
	<Box
		display="grid"
		gridTemplateColumns={{ md: "minmax(0, 1fr) minmax(0, 1fr) auto auto" }}
		columnGap={LAYOUT.MD}
	>
		{children}
	</Box>
);

// One category's score over the period, with the line where Good starts
export const ScoreTrend = ({
	category,
	checks,
	now,
}: {
	category: (typeof CATEGORIES)[number];
	checks: PageSpeedGroupedCheck[];
	now?: number;
}) => {
	const { t } = useTranslation();
	const theme = useTheme();
	const formatDate = useFormatDate();
	return (
		<Stack gap={LAYOUT.XXS}>
			<Stack
				direction="row"
				justifyContent="space-between"
			>
				<Typography>{t(`saas.beacon.pagespeed.${category}`)}</Typography>
				{now !== undefined && (
					<Typography variant="body2">
						{t("saas.beacon.pagespeed.now", { score: Math.round(now) })}
					</Typography>
				)}
			</Stack>
			<ResponsiveContainer
				width="100%"
				height={TREND_HEIGHT}
			>
				<LineChart
					data={checks}
					margin={{ top: 4, right: 0, bottom: 0, left: 0 }}
				>
					<XAxis
						dataKey="bucketDate"
						{...dateAxis(
							theme,
							(d) => formatDate(d, "dateShort"),
							checks[0]?.bucketDate,
							checks.at(-1)?.bucketDate
						)}
					/>
					<YAxis
						hide
						domain={[0, 100]}
					/>
					<ReferenceLine
						y={GOOD}
						stroke={theme.palette.divider}
						strokeDasharray="4 4"
					/>
					<Line
						dataKey={category}
						stroke={theme.palette.chart.series[0]}
						dot={false}
						strokeWidth={2}
						isAnimationActive={false}
					/>
				</LineChart>
			</ResponsiveContainer>
		</Stack>
	);
};

// Overview's PageSpeed card: the four gauges, and a link to the details
export const PageSpeedCard = ({
	hostname,
	data,
}: {
	hostname: string;
	data: PageSpeedDetailsResponse | null;
}) => {
	const { t } = useTranslation();
	const formatDate = useFormatDate();
	const latest = latestOf(data);
	return (
		<Card
			scroll
			title={t("saas.beacon.pagespeed.title")}
			aside={
				<Button
					component={RouterLink}
					to={`/beacon/${hostname}/pagespeed`}
					variant="text"
				>
					{t("saas.beacon.pagespeed.details")}
				</Button>
			}
		>
			<ScoreGauges
				latest={latest}
				compact
			/>
			<Note>
				{latest
					? t("saas.beacon.pagespeed.cardNote", {
							when: formatDate(latest.createdAt, "dateTimeShort"),
						})
					: t("saas.beacon.pagespeed.notYet")}
			</Note>
		</Card>
	);
};
