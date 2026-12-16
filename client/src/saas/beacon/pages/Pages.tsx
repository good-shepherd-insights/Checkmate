import { useState } from "react";
import { DataTable, type Header } from "@/Components/design-elements";
import { Checkbox } from "@/Components/inputs";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import { formatNumber } from "@/Utils/FormatUtils";
import { formatMs } from "@/Utils/TimeUtils";
import { useFormatDate } from "@/Hooks/useFormatDate";
import { useCacheActions } from "@/saas/beacon/cache";
import { useIsAdmin } from "@/Hooks/useIsAdmin";
import { useSiteData, type Renders } from "@/saas/beacon/api";
import { usePageColumns, type PageRow } from "@/saas/beacon/columns";
import { Card, Note, PageHead } from "@/saas/beacon/ui";

const MAX_PATHS = 500; // recache takes at most this many (server sites.ts, recacheBody)

// Every page in the sitemap as crawlers get it, and the ways to have Beacon fetch pages fresh (admins only)
export const Pages = () => {
	const { t } = useTranslation();
	const formatDate = useFormatDate();
	const isAdmin = useIsAdmin();
	const { hostname = "" } = useParams();
	const { data: renders, refetch } = useSiteData<Renders>(hostname, "/renders");
	const cache = useCacheActions(hostname, refetch);
	const [chosen, setChosen] = useState<string[]>([]);
	// no select-all: Refresh all covers every page
	const choose: Header<PageRow> = {
		id: "choose",
		content: t("saas.beacon.pages.choose"),
		hideMobileLabel: true,
		render: (p) => (
			<Checkbox
				aria-label={t("saas.beacon.pages.choosePage", { path: p.path })}
				checked={chosen.includes(p.path)}
				onChange={(e) =>
					setChosen(
						e.target.checked
							? [...chosen, p.path]
							: chosen.filter((path) => path !== p.path)
					)
				}
			/>
		),
	};
	const columns: Header<PageRow>[] = [
		...(isAdmin ? [choose] : []),
		...usePageColumns(),
		{
			id: "renderTime",
			content: t("saas.beacon.pages.renderTime"),
			render: (p) => formatMs(p.ms),
			align: "right",
		},
	];

	return (
		<>
			<PageHead
				title={t("saas.beacon.pages.title")}
				sub={t("saas.beacon.pages.lead")}
				actions={
					isAdmin && (
						<>
							<Button
								variant="outlined"
								disabled={cache.busy || !chosen.length || chosen.length > MAX_PATHS}
								onClick={() =>
									void cache.refresh(chosen).then((res) => res && setChosen([]))
								}
							>
								{t("saas.beacon.pages.refreshChosen", { count: chosen.length })}
							</Button>
							{cache.buttons}
						</>
					)
				}
			/>
			<Card
				scroll
				title={
					renders &&
					t("saas.beacon.pages.count", {
						count: renders.sitemap_pages,
						pages: formatNumber(renders.sitemap_pages),
						read: renders.sitemap_read_at
							? formatDate(renders.sitemap_read_at, "dateTimeShort")
							: t("saas.beacon.pages.notRead"),
					})
				}
			>
				{renders && renders.waiting > 0 && (
					<Note>{t("saas.beacon.pages.waiting", { count: renders.waiting })}</Note>
				)}
				{renders && !renders.pages.length && (
					<Note>{t("saas.beacon.overview.noPages")}</Note>
				)}
				<DataTable
					data={(renders?.pages ?? []).map((p) => ({ ...p, id: p.path }))}
					headers={columns}
					isRowSelected={(p) => chosen.includes(p.path)}
				/>
				<Note>{t("saas.beacon.pages.note")}</Note>
			</Card>
		</>
	);
};
