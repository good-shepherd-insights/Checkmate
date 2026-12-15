import { useState } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import { formatNumber } from "@/Utils/FormatUtils";
import { formatMs } from "@/Utils/TimeUtils";
import { useFormatDate } from "@/Hooks/useFormatDate";
import { usePost } from "@/Hooks/UseApi";
import { useIsAdmin } from "@/Hooks/useIsAdmin";
import { useSiteData, type Renders } from "@/saas/beacon/api";
import { usePageColumns, type PageRow } from "@/saas/beacon/columns";
import { Card, DataTable, Note, PageHead, type Column } from "@/saas/beacon/ui";

// Every page in the sitemap as crawlers get it, and the ways to have Beacon fetch pages fresh (admins only)
export const Pages = () => {
	const { t } = useTranslation();
	const formatDate = useFormatDate();
	const isAdmin = useIsAdmin();
	const { hostname = "" } = useParams();
	const { data: renders, refetch } = useSiteData<Renders>(hostname, "/renders");
	const { post } = usePost();
	const [busy, setBusy] = useState<string | null>(null);
	const base = `/saas/sites/${encodeURIComponent(hostname)}`;
	const act = async (key: string, path: string, body: object = {}) => {
		setBusy(key);
		await post(path, body);
		setBusy(null);
		refetch();
	};
	const refresh: Column<PageRow> = {
		label: t("saas.beacon.pages.refresh"),
		cell: (p) => (
			<Button
				variant="outlined"
				size="small"
				disabled={busy !== null}
				onClick={() => act(p.path, `${base}/recache`, { paths: [p.path] })}
			>
				{t("saas.beacon.pages.refresh")}
			</Button>
		),
		align: "right",
	};
	const columns: Column<PageRow>[] = [
		...usePageColumns(),
		{
			label: t("saas.beacon.pages.renderTime"),
			cell: (p) => formatMs(p.ms),
			align: "right",
			phone: false,
		},
		...(isAdmin ? [refresh] : []),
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
								disabled={busy !== null}
								onClick={() => act("purge", `${base}/purge`)}
							>
								{t("saas.beacon.pages.clearCache")}
							</Button>
							<Button
								variant="contained"
								disabled={busy !== null}
								onClick={() => act("all", `${base}/recache`)}
							>
								{t("saas.beacon.pages.refreshAll")}
							</Button>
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
					rows={renders?.pages ?? []}
					rowKey={(p) => p.path}
					columns={columns}
				/>
				<Note>{t("saas.beacon.pages.note")}</Note>
			</Card>
		</>
	);
};
