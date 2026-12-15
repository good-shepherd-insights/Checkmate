import { useState } from "react";
import { Link as RouterLink, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import { formatNumber, formatPercentage } from "@/Utils/FormatUtils";
import { formatDuration } from "@/Utils/TimeUtils";
import { useFormatDate } from "@/Hooks/useFormatDate";
import { LAYOUT } from "@/Utils/Theme/constants";
import {
	useMonitor,
	useSiteData,
	useSites,
	visitsOf,
	pagesReady,
	type CrawlerRow,
	type Crawlers,
	type Renders,
} from "@/saas/beacon/api";
import {
	Card,
	Chip,
	DataTable,
	Dot,
	Grid,
	Kpi,
	PageHead,
	RangePicker,
	RANGES,
	Split,
	Step,
	Note,
	type Range,
} from "@/saas/beacon/ui";
import { CrawlerChart } from "@/saas/beacon/CrawlerChart";
import { useMonitorStatus } from "@/saas/beacon/status";

const TOP = 5;

// One website at a glance: is it up, who crawls it, and are its pages ready for them
export const Overview = () => {
	const { t } = useTranslation();
	const formatDate = useFormatDate();
	const { hostname = "" } = useParams();
	const [range, setRange] = useState<Range>(RANGES[1]);
	const site = useSites().data?.find((s) => s.hostname === hostname);
	const { data: monitor } = useMonitor(site?.monitorId, range);
	const { data: crawlers } = useSiteData<Crawlers>(
		hostname,
		`/crawlers?days=${range.days}`
	);
	const { data: renders } = useSiteData<Renders>(hostname, "/renders");
	const status = useMonitorStatus(site?.monitorId, monitor);
	const ready = pagesReady(renders);
	const top = [...(crawlers?.crawlers ?? [])].sort((a, b) => b.requests - a.requests);
	const kind = (row: CrawlerRow) => t(`saas.beacon.overview.kind.${row.kind}`);

	return (
		<>
			<PageHead
				title={hostname}
				sub={
					<>
						<Dot tone={status.tone} />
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
						monitor ? formatPercentage(monitor.monitorData.groupedUptimePercentage) : null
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
			<Split wide>
				<Card title={t("saas.beacon.overview.perDay")}>
					{crawlers &&
						(visitsOf(crawlers.daily) ? (
							<CrawlerChart daily={crawlers.daily} />
						) : (
							<Note>{t("saas.beacon.overview.noVisits")}</Note>
						))}
				</Card>
				<Card title={t("saas.beacon.overview.setup")}>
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
							state={renders && ready === renders.sitemap_pages && ready ? "done" : "now"}
							title={t("saas.beacon.overview.pages")}
							note={t("saas.beacon.overview.pagesNote")}
						/>
					</Stack>
				</Card>
			</Split>
			<Split>
				<Card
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
						rows={top.slice(0, TOP)}
						rowKey={(r) => r.crawler}
						columns={[
							{ label: t("saas.beacon.overview.crawler"), cell: (r) => r.crawler },
							{ label: t("saas.beacon.overview.type"), cell: kind, phone: false },
							{
								label: t("saas.beacon.overview.visitsCol"),
								cell: (r) => formatNumber(r.requests),
								align: "right",
							},
							{
								label: t("saas.beacon.overview.pagesSeen"),
								cell: (r) => formatNumber(r.pages),
								align: "right",
								phone: false,
							},
						]}
					/>
				</Card>
				<Card
					title={t("saas.beacon.overview.pagesReady")}
					aside={
						renders && (
							<Button
								component={RouterLink}
								to={`/beacon/${hostname}/pages`}
								variant="text"
							>
								{t("saas.beacon.overview.seeAllCount", { count: renders.pages.length })}
							</Button>
						)
					}
				>
					{renders && !renders.pages.length && (
						<Note>{t("saas.beacon.overview.noPages")}</Note>
					)}
					<DataTable
						rows={(renders?.pages ?? []).slice(0, TOP)}
						rowKey={(p) => p.path}
						columns={[
							{ label: t("saas.beacon.overview.page"), cell: (p) => p.path },
							{
								label: t("saas.beacon.overview.lastRefreshed"),
								cell: (p) => formatDate(p.rendered_at, "dateTimeShort"),
								phone: false,
							},
							{
								label: t("saas.beacon.overview.result"),
								cell: (p) => (
									<Chip tone={p.status < 400 ? "up" : "down"}>
										{t(
											`saas.beacon.overview.${p.status < 400 ? "pageReady" : "pageFailed"}`
										)}
									</Chip>
								),
							},
						]}
					/>
					<Note>{t("saas.beacon.overview.refreshNote")}</Note>
				</Card>
			</Split>
		</>
	);
};
