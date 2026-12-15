import { DataTable, type Header } from "@/Components/design-elements";
import { useState } from "react";
import { Link as RouterLink, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import { LAYOUT } from "@/Utils/Theme/constants";
import { formatNumber } from "@/Utils/FormatUtils";
import { useFormatDate } from "@/Hooks/useFormatDate";
import { useLazyGet, usePatch } from "@/Hooks/UseApi";
import { useIsAdmin } from "@/Hooks/useIsAdmin";
import { SwitchComponent } from "@/Components/inputs";
import {
	siteApi,
	useSiteData,
	useSiteHistory,
	type BeaconSite,
	type Check,
	type CrawlerRow,
	type Crawlers,
	type Renders,
} from "@/saas/beacon/api";
import { useCacheActions } from "@/saas/beacon/cache";
import { useCrawlerColumns } from "@/saas/beacon/columns";
import { Card, Chip, Note, PageHead, Row, Split } from "@/saas/beacon/ui";

const CRAWLER_DAYS = 30;
// What a change in the site's history was, from its route: "<METHOD> <last part of the route>"
const CHANGES = ["POST purge", "POST recache", "PATCH :hostname", "DELETE :hostname"];
const changeKey = (action: string) => {
	const [method, route = ""] = action.split(" ");
	const key = `${method} ${route.split("/").at(-1)}`;
	return CHANGES.includes(key) ? key.replace(" ", "_").replace(":", "") : "other";
};

// The rendered pages as a CSV file, built in the browser from what Beacon already sent
const downloadCsv = (hostname: string, pages: Renders["pages"]) => {
	const quote = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
	const lines = [
		["path", "rendered_at", "status", "ms"],
		...pages.map((p) => [p.path, p.rendered_at, p.status, p.ms]),
	].map((row) => row.map(quote).join(","));
	const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
	const a = Object.assign(document.createElement("a"), {
		href: url,
		download: `${hostname}-pages.csv`,
	});
	a.click();
	URL.revokeObjectURL(url);
};

/**
 * An agency's tools for one client website: how Beacon serves it, a live check, every crawler's numbers, its
 * change history, and the settings only an agency changes (refresh rules, blocking fake crawlers, removing it).
 */
export const SiteTools = () => {
	const { t } = useTranslation();
	const formatDate = useFormatDate();
	const isAdmin = useIsAdmin();
	const { hostname = "" } = useParams();
	const { data: site, refetch } = useSiteData<BeaconSite>(hostname, "");
	const { data: renders } = useSiteData<Renders>(hostname, "/renders");
	const { data: crawlers } = useSiteData<Crawlers>(
		hostname,
		`/crawlers?days=${CRAWLER_DAYS}`
	);
	const history = useSiteHistory(hostname).data;
	const cache = useCacheActions(hostname);
	const { get, loading: checking } = useLazyGet<Check>();
	const [check, setCheck] = useState<{ at: Date; result: Check } | null>(null);
	const { patch } = usePatch();
	const base = `/beacon/${hostname}/tools`;

	const runCheck = async () => {
		const res = await get(siteApi(hostname, "/check"));
		if (res) setCheck({ at: new Date(), result: res.data });
	};
	const setShield = async (shield: boolean) => {
		if (await patch(siteApi(hostname), { shield })) refetch();
	};
	const onOff = (on: boolean) => (
		<Chip tone={on ? "up" : "quiet"}>{t(`saas.beacon.tools.${on ? "on" : "off"}`)}</Chip>
	);
	const crawlerColumns: Header<CrawlerRow>[] = [
		...useCrawlerColumns(),
		...(["cached", "rendered", "origin", "error", "fake"] as const).map((key) => ({
			id: key,
			content: t(`saas.beacon.tools.crawler.${key}`),
			render: (r: CrawlerRow) => formatNumber(r[key] ?? 0),
			align: "right" as const,
		})),
	];

	return (
		<>
			<PageHead
				title={t("saas.beacon.tools.title")}
				sub={hostname}
				actions={
					<>
						<Button
							variant="outlined"
							disabled={checking}
							onClick={runCheck}
						>
							{t("saas.beacon.tools.checkNow")}
						</Button>
						{isAdmin && cache.buttons}
					</>
				}
			/>
			<Split wide>
				<Card
					scroll
					title={t("saas.beacon.tools.settings")}
				>
					{/* Two columns of settings on a desktop, so the page fits without scrolling */}
					<Box
						display="grid"
						gridTemplateColumns={{ md: "repeat(2, minmax(0, 1fr))" }}
						columnGap={LAYOUT.XL}
					>
						<Row
							title={t("saas.beacon.tools.hosting")}
							note={t("saas.beacon.tools.hostingNote")}
						>
							{site && <Chip tone="quiet">{site.hosting}</Chip>}
						</Row>
						<Row
							title={t("saas.beacon.tools.prerender")}
							note={t("saas.beacon.tools.prerenderNote")}
						>
							{site && onOff(site.prerender)}
						</Row>
						<Row
							title={t("saas.beacon.tools.schedule")}
							note={
								site?.recache
									? t("saas.beacon.tools.every", {
											count: site.recache.hours,
											rules: site.recache.rules.length,
										})
									: t("saas.beacon.tools.noSchedule")
							}
						>
							{isAdmin && (
								<Button
									variant="outlined"
									component={RouterLink}
									to={`${base}/rules`}
								>
									{t("saas.beacon.tools.editRules")}
								</Button>
							)}
						</Row>
						<Row
							title={t("saas.beacon.tools.shield")}
							note={t("saas.beacon.tools.shieldNote")}
						>
							{site && (
								<SwitchComponent
									checked={site.shield}
									disabled={!isAdmin}
									onChange={(e) => setShield(e.target.checked)}
									slotProps={{ input: { "aria-label": t("saas.beacon.tools.shield") } }}
								/>
							)}
						</Row>
						<Row
							title={t("saas.beacon.tools.badge")}
							note={t("saas.beacon.tools.badgeNote")}
						>
							{site && onOff(site.credit)}
						</Row>
						<Row
							title={t("saas.beacon.tools.export")}
							note={
								renders &&
								t("saas.beacon.tools.exportNote", { count: renders.pages.length })
							}
						>
							<Button
								variant="outlined"
								disabled={!renders?.pages.length}
								onClick={() => renders && downloadCsv(hostname, renders.pages)}
							>
								{t("saas.beacon.tools.download")}
							</Button>
						</Row>
						{isAdmin && (
							<Row
								title={t("saas.beacon.tools.remove")}
								note={t("saas.beacon.tools.removeNote")}
							>
								<Button
									variant="outlined"
									color="error"
									component={RouterLink}
									to={`${base}/remove`}
								>
									{t("saas.beacon.tools.removeButton")}
								</Button>
							</Row>
						)}
					</Box>
				</Card>
				<Card
					scroll
					title={t("saas.beacon.tools.lastCheck")}
					aside={
						check && <Note>{formatDate(check.at.toISOString(), "dateTimeShort")}</Note>
					}
				>
					{check?.result.checks.map((c) => (
						<Row
							key={c.visitor}
							title={t(`saas.beacon.tools.as.${c.visitor}`)}
							note={c.detail}
						>
							<Chip tone={c.passed ? "up" : "down"}>
								{t(`saas.beacon.tools.${c.passed ? "passed" : "failed"}`)}
							</Chip>
						</Row>
					))}
					<Note>{t("saas.beacon.tools.checkNote")}</Note>
				</Card>
			</Split>
			<Split wide>
				<Card
					scroll
					title={t("saas.beacon.tools.crawlers", { days: CRAWLER_DAYS })}
				>
					<DataTable
						data={(crawlers?.crawlers ?? []).map((r) => ({ ...r, id: r.crawler }))}
						headers={crawlerColumns}
					/>
				</Card>
				<Card
					scroll
					title={t("saas.beacon.tools.history")}
				>
					{history && !history.logs.length && (
						<Note>{t("saas.beacon.tools.noHistory")}</Note>
					)}
					<DataTable
						data={history?.logs ?? []}
						headers={[
							{
								align: "left",
								id: "when",
								content: t("saas.beacon.tools.when"),
								render: (l) => formatDate(l.createdAt, "dateTimeShort"),
							},
							{
								align: "left",
								id: "change",
								content: t("saas.beacon.tools.change"),
								render: (l) => t(`saas.beacon.tools.changes.${changeKey(l.action)}`),
							},
							{
								id: "result",
								content: t("saas.beacon.tools.result"),
								render: (l) => (
									<Chip tone={(l.status ?? 0) < 400 ? "up" : "down"}>
										{t(`saas.beacon.tools.${(l.status ?? 0) < 400 ? "ok" : "failed"}`)}
									</Chip>
								),
								align: "right",
							},
						]}
					/>
				</Card>
			</Split>
		</>
	);
};
