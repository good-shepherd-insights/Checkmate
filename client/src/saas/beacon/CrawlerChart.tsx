import { useTranslation } from "react-i18next";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { useFormatDate } from "@/Hooks/useFormatDate";
import { formatNumber } from "@/Utils/FormatUtils";
import type { Crawlers } from "@/saas/beacon/api";
import { Dot } from "@/saas/beacon/ui";
import { LAYOUT } from "@/Utils/Theme/constants";

const SERIES = ["search", "ai", "other"] as const;
const CHART_HEIGHT = 240;

// Crawler visits per day, stacked: search, AI, and everything else (social, tools, the rest)
export const CrawlerChart = ({ daily }: { daily: Crawlers["daily"] }) => {
	const { t } = useTranslation();
	const theme = useTheme();
	const formatDate = useFormatDate();
	const colour = (i: number) => theme.palette.chart.series[i];
	const rows = daily.map(({ day, requests: r }) => ({
		day,
		search: r.search ?? 0,
		ai: r.ai ?? 0,
		other: (r.social ?? 0) + (r.tool ?? 0) + (r.other ?? 0),
	}));
	return (
		<Stack gap={LAYOUT.SM}>
			<Stack
				direction="row"
				gap={LAYOUT.MD}
				flexWrap="wrap"
			>
				{SERIES.map((key, i) => (
					<Stack
						key={key}
						direction="row"
						alignItems="center"
						gap={LAYOUT.XXS}
					>
						<Dot colour={colour(i)} />
						<Typography variant="body2">
							{t(`saas.beacon.overview.series.${key}`)}
						</Typography>
					</Stack>
				))}
			</Stack>
			<ResponsiveContainer
				width="100%"
				height={CHART_HEIGHT}
			>
				<BarChart
					data={rows}
					margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
				>
					<XAxis
						dataKey="day"
						tickFormatter={(day: string) => formatDate(day, "dateShort")}
						ticks={rows.length ? [rows[0].day, rows[rows.length - 1].day] : []}
						interval="preserveStartEnd"
						tickLine={false}
						axisLine={{ stroke: theme.palette.divider }}
						tick={{
							fill: theme.palette.text.secondary,
							fontSize: theme.typography.body2.fontSize,
						}}
					/>
					<Tooltip
						cursor={{ fill: theme.palette.action.selected }}
						labelFormatter={(day: string) => formatDate(day, "date")}
						formatter={(value: number, name: string) => [
							formatNumber(value),
							t(`saas.beacon.overview.series.${name}`),
						]}
						contentStyle={{
							borderRadius: theme.shape.borderRadius,
							borderColor: theme.palette.divider,
						}}
					/>
					{SERIES.map((key, i) => (
						<Bar
							key={key}
							dataKey={key}
							stackId="visits"
							fill={colour(i)}
							isAnimationActive={false}
						/>
					))}
				</BarChart>
			</ResponsiveContainer>
		</Stack>
	);
};
