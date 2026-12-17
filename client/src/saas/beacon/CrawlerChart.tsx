import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { useFormatDate } from "@/Hooks/useFormatDate";
import { formatNumber } from "@/Utils/FormatUtils";
import type { Crawlers } from "@/saas/beacon/api";
import { Dot } from "@/Components/design-elements";
import { LAYOUT } from "@/Utils/Theme/constants";
import { dateAxis } from "@/saas/beacon/chartAxis";

const SERIES = ["search", "ai", "other"] as const;
const CHART_HEIGHT = 240;

// Crawler visits per day, stacked: search, AI, and everything else (social, tools, the rest)
// fill: on a desktop the chart takes the height its card is given (a card with scroll), instead of a fixed one
export const CrawlerChart = ({
	daily,
	fill = false,
}: {
	daily: Crawlers["daily"];
	fill?: boolean;
}) => {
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
	const counts = SERIES.map(
		(key) =>
			`${t(`saas.beacon.overview.series.${key}`)} ${formatNumber(rows.reduce((n, r) => n + r[key], 0))}`
	).join(", ");
	return (
		<Stack
			gap={LAYOUT.SM}
			flex={1}
			minHeight={0}
		>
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
						<Dot
							color={colour(i)}
							size="md"
						/>
						<Typography variant="body2">
							{t(`saas.beacon.overview.series.${key}`)}
						</Typography>
					</Stack>
				))}
			</Stack>
			<Box
				flex={{ md: 1 }}
				minHeight={{ md: 0 }}
				height={fill ? { xs: CHART_HEIGHT, md: "auto" } : CHART_HEIGHT}
				role="img"
				aria-label={t("saas.beacon.overview.chartSummary", {
					from: formatDate(rows[0]?.day, "date"),
					to: formatDate(rows.at(-1)?.day, "date"),
					counts,
				})}
			>
				<ResponsiveContainer
					width="100%"
					height="100%"
				>
					<BarChart
						data={rows}
						margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
					>
						<XAxis
							dataKey="day"
							{...dateAxis(
								theme,
								(day) => formatDate(day, "dateShort"),
								rows[0]?.day,
								rows.at(-1)?.day
							)}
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
			</Box>
		</Stack>
	);
};
