import { Box } from "@mui/material";
import { type Header } from "@/Components/design-elements";
import { useTranslation } from "react-i18next";
import { formatNumber } from "@/Utils/FormatUtils";
import { useFormatDate } from "@/Hooks/useFormatDate";
import type { CrawlerRow, Renders } from "@/saas/beacon/api";
import { Chip } from "@/saas/beacon/ui";

// The crawler and page columns every Beacon table starts from; a full page adds its own after them, with wrapping headers so nine columns fit
type CrawlerCount = "cached" | "rendered" | "origin" | "error" | "fake";
export const useCrawlerColumns = (extra: CrawlerCount[] = []): Header<CrawlerRow>[] => {
	const { t } = useTranslation();
	return [
		{
			align: "left",
			id: "crawler",
			content: t("saas.beacon.overview.crawler"),
			render: (r) => r.crawler,
		},
		{
			align: "left",
			id: "type",
			content: t("saas.beacon.overview.type"),
			render: (r) => t(`saas.beacon.overview.kind.${r.kind}`),
		},
		{
			id: "visitsCol",
			content: t("saas.beacon.overview.visitsCol"),
			render: (r) => formatNumber(r.requests),
			align: "right",
		},
		{
			id: "pagesSeen",
			content: t("saas.beacon.overview.pagesSeen"),
			render: (r) => formatNumber(r.pages),
			align: "right",
		},
		...extra.map((key) => ({
			id: key,
			content: <Box whiteSpace="normal">{t(`saas.beacon.tools.crawler.${key}`)}</Box>,
			render: (r: CrawlerRow) => formatNumber(r[key] ?? 0),
			align: "right" as const,
		})),
	];
};

export type PageRow = Renders["pages"][number];
export const usePageColumns = (): Header<PageRow>[] => {
	const { t } = useTranslation();
	const formatDate = useFormatDate();
	return [
		{
			align: "left",
			id: "page",
			content: t("saas.beacon.overview.page"),
			render: (p) => p.path,
		},
		{
			align: "left",
			id: "lastRefreshed",
			content: t("saas.beacon.overview.lastRefreshed"),
			render: (p) => formatDate(p.rendered_at, "dateTimeShort"),
		},
		{
			align: "left",
			id: "result",
			content: t("saas.beacon.overview.result"),
			render: (p) => (
				<Chip tone={p.status < 400 ? "up" : "down"}>
					{t(`saas.beacon.overview.${p.status < 400 ? "pageReady" : "pageFailed"}`)}
				</Chip>
			),
		},
	];
};
