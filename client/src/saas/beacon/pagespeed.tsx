import { Link as RouterLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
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
import { useFormatDate } from "@/Hooks/useFormatDate";
import type { PageSpeedGroupedCheck } from "@/Types/Check";
import { PLACEHOLDER } from "@/Utils/FormatUtils";
import type { PageSpeedDetailsResponse } from "@/Types/Monitor";
import { dateAxis } from "@/saas/beacon/chartAxis";
import { CATEGORIES, latestOf, scoreBand } from "@/saas/beacon/status";
import { Card, Chip, Grid, Note } from "@/saas/beacon/ui";

const GOOD = 90;
const TREND_HEIGHT = 96;

export const ScoreChip = ({ score }: { score: number }) => {
	const { t } = useTranslation();
	const band = scoreBand(score);
	return <Chip tone={band.tone}>{t(`saas.beacon.pagespeed.band.${band.key}`)}</Chip>;
};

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
		<Stack gap={LAYOUT.XS}>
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

// Overview's PageSpeed card: the four scores in a row, and a link to the details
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
			<Grid>
				{CATEGORIES.map((c) => {
					const score = latest?.[c];
					return (
						<Stack
							key={c}
							gap={LAYOUT.XXS}
						>
							<Typography variant="body2">{t(`saas.beacon.pagespeed.${c}`)}</Typography>
							<Stack
								direction="row"
								alignItems="center"
								gap={LAYOUT.XS}
							>
								<Typography variant="h3">
									{score === undefined ? PLACEHOLDER : Math.round(score)}
								</Typography>
								{score !== undefined && <ScoreChip score={score} />}
							</Stack>
						</Stack>
					);
				})}
			</Grid>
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
