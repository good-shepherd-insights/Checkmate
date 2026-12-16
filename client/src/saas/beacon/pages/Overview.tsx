import { DataTable, Dot } from "@/Components/design-elements";
import { toneOf } from "@/saas/beacon/status";
import { useTheme } from "@mui/material/styles";
import { useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import { formatNumber, formatPercentage } from "@/Utils/FormatUtils";
import { formatDuration } from "@/Utils/TimeUtils";
import { LAYOUT } from "@/Utils/Theme/constants";
import {
	useMonitor,
	useGoogle,
	usePageSpeed,
	useSiteData,
	useSite,
	visitsOf,
	pagesReady,
	type Crawlers,
	type Renders,
} from "@/saas/beacon/api";
import {
	Card,
	Grid,
	Kpi,
	PageHead,
	RangePicker,
	RANGES,
	Step,
	Note,
	type Range,
} from "@/saas/beacon/ui";
import { CrawlerChart } from "@/saas/beacon/CrawlerChart";
import { PageSpeedCard } from "@/saas/beacon/pagespeed";
import { useCrawlerColumns, usePageColumns } from "@/saas/beacon/columns";
import { useMonitorStatus } from "@/saas/beacon/status";

const TOP = 5;

// One website at a glance: is it up, who crawls it, and are its pages ready for them
export const Overview = () => {
	const theme = useTheme();
	const { t } = useTranslation();
	const crawlerColumns = useCrawlerColumns();
	const pageColumns = usePageColumns();
	const { hostname, site } = useSite();
	const [range, setRange] = useState<Range>(RANGES[1]);
	const { data: monitor } = useMonitor(site?.monitorId, range);
	const { data: crawlers } = useSiteData<Crawlers>(
		hostname,
		`/crawlers?days=${range.days}`
	);
	const { data: renders } = useSiteData<Renders>(hostname, "/renders");
	const { data: pagespeed } = usePageSpeed(site?.pagespeedMonitorId, range);
	const { data: google } = useGoogle();
	const status = useMonitorStatus(site?.monitorId, monitor);
	const ready = pagesReady(renders);
	const top = [...(crawlers?.crawlers ?? [])].sort((a, b) => b.requests - a.requests);

	return (
		<>
			<PageHead
				title={hostname}
				sub={
					<>
						<Dot
							color={toneOf(theme, status.tone).mark}
							size="md"
						/>
						{status.text}
						{monitor?.monitorStats?.lastCheckTimestamp
							? ` ${t("saas.beacon.status.checked", { when: formatDuration(Date.now() - monitor.monitorStats.lastCheckTimestamp, { relative: true, long: true }) })}`
							: ""}
					</>
				}
				actions={
					<RangePicker
						value={range}
						onChange={setRange}
					/>
				}
			/>
			<Grid>
				<Kpi
					label={t("saas.beacon.overview.uptime")}
					value={
						monitor?.monitorData.groupedChecks.length
							? formatPercentage(monitor.monitorData.groupedUptimePercentage)
							: null
					}
					note={
						site?.monitorId
							? t("saas.beacon.overview.uptimeNote")
							: t("saas.beacon.status.noMonitor")
					}
				/>
				<Kpi
					label={t("saas.beacon.overview.visits")}
					value={crawlers ? formatNumber(visitsOf(crawlers.daily)) : null}
					note={t("saas.beacon.overview.visitsNote")}
				/>
				<Kpi
					label={t("saas.beacon.overview.aiVisits")}
					value={crawlers ? formatNumber(visitsOf(crawlers.daily, ["ai"])) : null}
					note={t("saas.beacon.overview.aiVisitsNote")}
				/>
				<Kpi
					label={t("saas.beacon.overview.pagesReady")}
					value={
						renders
							? t("saas.beacon.overview.pagesReadyValue", {
									ready: formatNumber(ready),
									total: formatNumber(renders.sitemap_pages),
								})
							: null
					}
					note={t("saas.beacon.overview.pagesReadyNote")}
				/>
			</Grid>
			{/* The two lower rows share the height left on a desktop */}
			<Stack
				gap={LAYOUT.MD}
				sx={{ "& > *": { md: { flex: 1, minHeight: 0 } } }}
			>
				<Grid columns="wide">
					<Card
						scroll
						title={t("saas.beacon.overview.perDay")}
					>
						{crawlers &&
							(visitsOf(crawlers.daily) ? (
								<CrawlerChart
									daily={crawlers.daily}
									fill
								/>
							) : (
								<Note>{t("saas.beacon.overview.noVisits")}</Note>
							))}
					</Card>
					<PageSpeedCard
						hostname={hostname}
						data={pagespeed}
					/>
				</Grid>
				<Grid columns={3}>
					<Card
						scroll
						title={t("saas.beacon.overview.topCrawlers")}
						aside={
							<Button
								component={RouterLink}
								to={`/beacon/${hostname}/crawlers`}
								variant="text"
							>
								{t("saas.beacon.overview.seeAll")}
							</Button>
						}
					>
						<DataTable
							emptyViewText={crawlers ? t("saas.beacon.overview.noVisits") : undefined}
							data={top.slice(0, TOP).map((r) => ({ ...r, id: r.crawler }))}
							headers={crawlerColumns.slice(0, 3)}
						/>
					</Card>
					<Card
						scroll
						title={t("saas.beacon.overview.pagesReady")}
						aside={
							renders?.pages.length ? (
								<Button
									component={RouterLink}
									to={`/beacon/${hostname}/pages`}
									variant="text"
								>
									{t("saas.beacon.overview.seeAllCount", { count: renders.pages.length })}
								</Button>
							) : null
						}
					>
						<DataTable
							emptyViewText={renders ? t("saas.beacon.overview.noPages") : undefined}
							data={(renders?.pages ?? [])
								.slice(0, TOP)
								.map((p) => ({ ...p, id: p.path }))}
							headers={[pageColumns[0], pageColumns[2]]}
						/>
						<Note>{t("saas.beacon.overview.refreshNote")}</Note>
					</Card>
					<Card
						scroll
						title={t("saas.beacon.overview.setup")}
					>
						<Stack gap={LAYOUT.MD}>
							<Step
								state="done"
								title={t("saas.beacon.overview.domain")}
								note={t("saas.beacon.overview.domainNote")}
							/>
							<Step
								state={site?.monitorId ? "done" : "todo"}
								title={t("saas.beacon.overview.monitor")}
								note={t("saas.beacon.overview.monitorNote")}
							/>
							<Step
								state={
									renders && ready === renders.sitemap_pages && ready ? "done" : "now"
								}
								title={t("saas.beacon.overview.pagesReady")}
								note={t("saas.beacon.overview.pagesNote")}
							/>
							<Step
								state={google?.email ? "done" : "todo"}
								title={t("saas.beacon.overview.google")}
								note={t("saas.beacon.overview.googleNote")}
							/>
						</Stack>
						{google?.available && !google.email && (
							<Button
								component={RouterLink}
								to={`/beacon/${hostname}/google`}
								variant="contained"
							>
								{t("saas.beacon.google.connect")}
							</Button>
						)}
					</Card>
				</Grid>
			</Stack>
		</>
	);
};
