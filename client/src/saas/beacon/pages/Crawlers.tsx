import { DataTable } from "@/Components/design-elements";
import { useState } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { formatNumber } from "@/Utils/FormatUtils";
import { useSiteData, visitsOf, type Crawlers as CrawlerData } from "@/saas/beacon/api";
import { CrawlerChart } from "@/saas/beacon/CrawlerChart";
import { useCrawlerColumns } from "@/saas/beacon/columns";
import { Card, Note, PageHead, RangePicker, RANGES, type Range } from "@/saas/beacon/ui";

// Which crawlers read the site over a period, per day and one by one
export const Crawlers = () => {
	const { t } = useTranslation();
	const { hostname = "" } = useParams();
	const [range, setRange] = useState<Range>(RANGES[1]);
	const { data } = useSiteData<CrawlerData>(hostname, `/crawlers?days=${range.days}`);
	const columns = [
		...useCrawlerColumns(),
		{
			id: "cached",
			content: t("saas.beacon.crawlers.cached"),
			render: (r: CrawlerData["crawlers"][number]) => formatNumber(r.cached),
			align: "right" as const,
		},
	];

	return (
		<>
			<PageHead
				title={t("saas.beacon.crawlers.title")}
				sub={t("saas.beacon.crawlers.lead")}
				actions={
					<RangePicker
						value={range}
						onChange={setRange}
					/>
				}
			/>
			<Card title={t("saas.beacon.crawlers.perDay")}>
				{data &&
					(visitsOf(data.daily) ? (
						<CrawlerChart daily={data.daily} />
					) : (
						<Note>{t("saas.beacon.overview.noVisits")}</Note>
					))}
			</Card>
			<Card
				scroll
				title={t("saas.beacon.crawlers.every")}
			>
				<DataTable
					data={(data?.crawlers ?? []).map((r) => ({ ...r, id: r.crawler }))}
					headers={columns}
				/>
			</Card>
		</>
	);
};
