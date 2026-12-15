import { useTranslation } from "react-i18next";
import { formatNumber } from "@/Utils/FormatUtils";
import { useFormatDate } from "@/Hooks/useFormatDate";
import type { CrawlerRow, Renders } from "@/saas/beacon/api";
import { Chip, type Column } from "@/saas/beacon/ui";

// The crawler and page columns every Beacon table starts from; a full page adds its own after them
export const useCrawlerColumns = (): Column<CrawlerRow>[] => {
	const { t } = useTranslation();
	return [
		{ label: t("saas.beacon.overview.crawler"), cell: (r) => r.crawler },
		{
			label: t("saas.beacon.overview.type"),
			cell: (r) => t(`saas.beacon.overview.kind.${r.kind}`),
			phone: false,
		},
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
	];
};

export type PageRow = Renders["pages"][number];
export const usePageColumns = (): Column<PageRow>[] => {
	const { t } = useTranslation();
	const formatDate = useFormatDate();
	return [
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
					{t(`saas.beacon.overview.${p.status < 400 ? "pageReady" : "pageFailed"}`)}
				</Chip>
			),
		},
	];
};
