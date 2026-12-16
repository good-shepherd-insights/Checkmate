import { DataTable } from "@/Components/design-elements";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";
import { useTheme } from "@mui/material/styles";
import { LAYOUT } from "@/Utils/Theme/constants";
import { formatNumber, formatPercentage } from "@/Utils/FormatUtils";
import { formatDuration, formatMs } from "@/Utils/TimeUtils";
import { useFormatDate } from "@/Hooks/useFormatDate";
import { useIncidents, useMonitor, useSite } from "@/saas/beacon/api";
import {
	Card,
	Grid,
	Kpi,
	Note,
	PageHead,
	RangePicker,
	RANGES,
	type Range,
} from "@/saas/beacon/ui";

const BAR_HEIGHT = 40;

// The website monitor over a period: how often it was up, how fast, and every time it went down
export const Uptime = () => {
	const { t } = useTranslation();
	const theme = useTheme();
	const formatDate = useFormatDate();
	const { site } = useSite();
	const [range, setRange] = useState<Range>(RANGES[1]);
	const { data: details } = useMonitor(site?.monitorId, range);
	const { data: incidents } = useIncidents(site?.monitorId, range);
	const data = details?.monitorData;
	// before the first check the server's 0 % and 0 ms mean nothing measured
	const checked = data?.groupedChecks.length ? data : null;
	const down = new Set(data?.groupedDownChecks.map((b) => b.bucketDate));
	const buckets = [
		...new Set(
			[...(data?.groupedUpChecks ?? []), ...(data?.groupedDownChecks ?? [])].map(
				(b) => b.bucketDate
			)
		),
	].sort();
	const note = t("saas.beacon.range.note", {
		label: t(`saas.beacon.range.${range.key}`),
	});

	return (
		<>
			<PageHead
				title={t("saas.beacon.uptime.title")}
				sub={t("saas.beacon.uptime.lead")}
				actions={
					<RangePicker
						value={range}
						onChange={setRange}
					/>
				}
			/>
			{!site?.monitorId && <Note>{t("saas.beacon.status.noMonitor")}</Note>}
			<Grid>
				<Kpi
					label={t("saas.beacon.overview.uptime")}
					value={checked && formatPercentage(checked.groupedUptimePercentage)}
					note={note}
				/>
				<Kpi
					label={t("saas.beacon.uptime.response")}
					value={checked && formatMs(checked.groupedAvgResponseTime)}
					note={note}
				/>
				<Kpi
					label={t("saas.beacon.uptime.checks")}
					value={
						data
							? formatNumber(data.groupedChecks.reduce((n, b) => n + b.totalChecks, 0))
							: null
					}
					note={note}
				/>
				<Kpi
					label={t("saas.beacon.uptime.incidents")}
					value={incidents ? formatNumber(incidents.count) : null}
					note={note}
				/>
			</Grid>
			<Card title={t("saas.beacon.uptime.perPeriod")}>
				<Box
					display="flex"
					gap={LAYOUT.XXS}
					height={BAR_HEIGHT}
					{...(buckets.length > 0 && {
						role: "img",
						"aria-label": t("saas.beacon.uptime.barsSummary", {
							from: formatDate(buckets[0], "date"),
							to: formatDate(buckets.at(-1), "date"),
							down: down.size,
							total: buckets.length,
						}),
					})}
				>
					{buckets.map((bucket) => (
						<Tooltip
							key={bucket}
							title={`${formatDate(bucket, "date")}: ${t(`saas.beacon.status.${down.has(bucket) ? "downWord" : "upWord"}`)}`}
						>
							<Box
								flex={1}
								borderRadius={`${theme.shape.borderRadius}px`}
								bgcolor={
									down.has(bucket) ? theme.palette.error.main : theme.palette.success.main
								}
							/>
						</Tooltip>
					))}
				</Box>
				{buckets.length > 0 && (
					<Stack
						direction="row"
						justifyContent="space-between"
					>
						<Note>{formatDate(buckets[0], "dateShort")}</Note>
						<Note>{formatDate(buckets[buckets.length - 1], "dateShort")}</Note>
					</Stack>
				)}
				{data && !buckets.length && <Note>{t("saas.beacon.uptime.noChecks")}</Note>}
			</Card>
			<Card
				scroll
				title={t("saas.beacon.uptime.incidents")}
			>
				<DataTable
					emptyViewText={incidents ? t("saas.beacon.uptime.noIncidents") : undefined}
					data={incidents?.incidents ?? []}
					headers={[
						{
							id: "started",
							content: t("saas.beacon.uptime.started"),
							render: (i) => formatDate(i.startTime, "dateTimeShort"),
						},
						{
							align: "left",
							id: "ended",
							content: t("saas.beacon.uptime.ended"),
							render: (i) =>
								i.endTime
									? formatDate(i.endTime, "dateTimeShort")
									: t("saas.beacon.uptime.ongoing"),
						},
						{
							align: "left",
							id: "lasted",
							content: t("saas.beacon.uptime.lasted"),
							render: (i) =>
								formatDuration(
									new Date(i.endTime ?? Date.now()).getTime() -
										new Date(i.startTime).getTime()
								),
						},
						{
							align: "left",
							id: "reason",
							content: t("saas.beacon.uptime.reason"),
							render: (i) =>
								i.message ||
								(i.statusCode
									? t("saas.beacon.uptime.status", { code: i.statusCode })
									: t("saas.beacon.uptime.noResponse")),
						},
					]}
				/>
			</Card>
		</>
	);
};
