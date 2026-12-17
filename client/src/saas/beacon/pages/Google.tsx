import { DataTable } from "@/Components/design-elements";
import { useState, type ReactNode } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { LAYOUT } from "@/Utils/Theme/constants";
import { Dialog } from "@/Components/inputs";
import { formatNumber, formatPercentage, PLACEHOLDER } from "@/Utils/FormatUtils";
import { useFormatDate } from "@/Hooks/useFormatDate";
import { useDelete, useLazyGet } from "@/Hooks/UseApi";
import { useIsAdmin } from "@/Hooks/useIsAdmin";
import {
	useGoogle,
	useGoogleSite,
	useInspections,
	useSiteData,
	type Renders,
} from "@/saas/beacon/api";
import { Card, Grid, Kpi, Narrow, Note, PageHead } from "@/saas/beacon/ui";

// saasErrors.googleLost (the refresh token stopped working) and googleNoProperty
const LOST = 409;
const NO_PROPERTY = 404;

// Google Search Console for one website: searches, sitemaps and whether each page is indexed. Read only.
export const Google = () => {
	const { t } = useTranslation();
	const formatDate = useFormatDate();
	const isAdmin = useIsAdmin();
	const { hostname = "" } = useParams();
	const [search] = useSearchParams();
	const { data: status, refetch } = useGoogle();
	const connected = Boolean(status?.email);
	const { data: site, error } = useGoogleSite(hostname, connected);
	const { data: renders } = useSiteData<Renders>(site ? hostname : undefined, "/renders");
	const { data: pages, error: inspectError } = useInspections(
		hostname,
		renders?.pages.map((p) => p.path)
	);
	const { get } = useLazyGet<{ url: string }>();
	const { deleteFn, loading: disconnecting } = useDelete();
	const [confirming, setConfirming] = useState(false);
	const connect = async () => {
		// with credentials, so an API on another origin of the same site still stores the cookie that binds the callback to this browser
		const res = await get(`/saas/google/start?hostname=${encodeURIComponent(hostname)}`, {
			withCredentials: true,
		});
		if (res?.data.url) window.location.assign(res.data.url);
	};
	const disconnect = async () => {
		await deleteFn("/saas/google");
		setConfirming(false);
		refetch();
	};
	const outcome = search.get("google");
	const notice = outcome && outcome !== "connected" && (
		<Note>
			{t(`saas.beacon.google.${outcome === "cancelled" ? "cancelled" : "failed"}`)}
		</Note>
	);
	const connectButton = (label: string) =>
		isAdmin ? (
			<Button
				variant="contained"
				onClick={connect}
			>
				{label}
			</Button>
		) : (
			<Note>{t("saas.beacon.google.askAdmin")}</Note>
		);

	if (!status) return null;
	if (!status.available)
		return (
			<>
				<PageHead title={t("saas.beacon.nav.google")} />
				<Note>{t("saas.beacon.google.unavailable")}</Note>
			</>
		);
	if (!connected)
		return (
			<Narrow title={t("saas.beacon.google.connect")}>
				<Typography variant="subtitle1">{t("saas.beacon.google.connectLead")}</Typography>
				<Note>{t("saas.beacon.google.readOnly")}</Note>
				{notice}
				<Stack alignItems="flex-start">
					{connectButton(t("saas.beacon.google.connect"))}
				</Stack>
			</Narrow>
		);

	const head = (sub: string, actions?: ReactNode) => (
		<PageHead
			title={t("saas.beacon.nav.google")}
			sub={sub}
			actions={actions}
		/>
	);
	if (error?.response?.status === LOST)
		return (
			<>
				{head(t("saas.beacon.google.lead"))}
				<Card>
					<Stack
						direction={{ xs: "column", md: "row" }}
						justifyContent="space-between"
						alignItems={{ xs: "flex-start", md: "center" }}
						gap={LAYOUT.MD}
					>
						<Typography>{t("saas.beacon.google.lost")}</Typography>
						{connectButton(t("saas.beacon.google.connectAgain"))}
					</Stack>
				</Card>
			</>
		);

	// one connection serves every website on the account, so it is asked first
	const disconnectButton = isAdmin && (
		<>
			<Button
				variant="outlined"
				onClick={() => setConfirming(true)}
			>
				{t("saas.beacon.google.disconnect")}
			</Button>
			<Dialog
				open={confirming}
				title={t("saas.beacon.google.disconnectTitle")}
				content={t("saas.beacon.google.disconnectBody")}
				confirmText={t("saas.beacon.google.disconnect")}
				confirmColor="error"
				onConfirm={disconnect}
				onCancel={() => setConfirming(false)}
				loading={disconnecting}
			/>
		</>
	);
	if (error)
		return (
			<>
				{head(
					t("saas.beacon.google.connectedAs", { email: status.email }),
					disconnectButton
				)}
				<Note>
					{t(
						`saas.beacon.google.${error.response?.status === NO_PROPERTY ? "noProperty" : "failed"}`
					)}
				</Note>
			</>
		);

	const totals = site?.totals;
	return (
		<>
			{head(
				t("saas.beacon.google.connectedAs", { email: status.email }),
				disconnectButton
			)}
			{notice}
			{/* On a desktop the two rows share the window's height; each card scrolls inside */}
			<Box
				display="grid"
				gap={LAYOUT.MD}
				gridTemplateRows={{ md: "repeat(2, minmax(0, 1fr))" }}
				minHeight={0}
			>
				<Grid columns="wide">
					<Card
						scroll
						title={t("saas.beacon.google.search", { days: site?.days ?? "" })}
					>
						<Grid>
							<Kpi
								label={t("saas.beacon.google.clicks")}
								value={totals ? formatNumber(totals.clicks) : null}
							/>
							<Kpi
								label={t("saas.beacon.google.impressions")}
								value={totals ? formatNumber(totals.impressions) : null}
							/>
							<Kpi
								label={t("saas.beacon.google.ctr")}
								value={
									totals
										? totals.impressions
											? formatPercentage(totals.ctr)
											: PLACEHOLDER
										: null
								}
							/>
							<Kpi
								label={t("saas.beacon.google.position")}
								value={totals ? (totals.position?.toFixed(1) ?? PLACEHOLDER) : null}
							/>
						</Grid>
						<DataTable
							emptyViewText={
								site && !site.searches.length
									? t("saas.beacon.google.noSearches")
									: undefined
							}
							data={(site?.searches ?? []).map((r) => ({ ...r, id: r.query }))}
							headers={[
								{
									id: "topSearches",
									content: t("saas.beacon.google.topSearches"),
									render: (r) => r.query,
								},
								{
									id: "clicks",
									content: t("saas.beacon.google.clicks"),
									render: (r) => formatNumber(r.clicks),
									align: "right",
								},
								{
									id: "impressions",
									content: t("saas.beacon.google.impressions"),
									render: (r) => formatNumber(r.impressions),
									align: "right",
								},
							]}
						/>
					</Card>
					<Card
						scroll
						title={t("saas.beacon.google.sitemaps")}
					>
						<DataTable
							emptyViewText={
								site && !site.sitemaps.length
									? t("saas.beacon.google.noSitemaps")
									: undefined
							}
							data={(site?.sitemaps ?? []).map((s) => ({ ...s, id: s.path }))}
							headers={[
								{
									id: "sitemap",
									content: t("saas.beacon.google.sitemap"),
									// a full address has no spaces: it wraps anywhere, so all four columns fit the card
									render: (s) => <Box sx={{ overflowWrap: "anywhere" }}>{s.path}</Box>,
								},
								{
									align: "left",
									id: "lastRead",
									content: (
										<Box whiteSpace="normal">{t("saas.beacon.google.lastRead")}</Box>
									),
									render: (s) =>
										s.pending
											? t("saas.beacon.google.pending")
											: s.lastRead
												? formatDate(s.lastRead, "dateShort")
												: PLACEHOLDER,
								},
								{
									id: "errors",
									content: t("saas.beacon.google.errors"),
									render: (s) => formatNumber(s.errors),
									align: "right",
								},
								{
									id: "warnings",
									content: t("saas.beacon.google.warnings"),
									render: (s) => formatNumber(s.warnings),
									align: "right",
								},
							]}
						/>
					</Card>
				</Grid>
				<Card
					scroll
					title={t("saas.beacon.google.indexed")}
				>
					<DataTable
						emptyViewText={
							// with no pages nothing is asked of Google, so there is nothing to wait for
							!renders
								? undefined
								: !renders.pages.length
									? t("saas.beacon.overview.noPages")
									: !pages && !inspectError
										? t("saas.beacon.google.checking")
										: undefined
						}
						data={(pages ?? []).map((p) => ({ ...p, id: p.path }))}
						headers={[
							{
								id: "page",
								content: t("saas.beacon.overview.page"),
								render: (p) => p.path,
							},
							{
								align: "left",
								id: "inGoogle",
								content: t("saas.beacon.google.inGoogle"),
								render: (p) =>
									t(`saas.beacon.google.${p.verdict === "PASS" ? "yes" : "no"}`),
							},
							{
								align: "left",
								id: "status",
								content: t("saas.beacon.google.status"),
								render: (p) => p.coverage ?? PLACEHOLDER,
							},
							{
								align: "left",
								id: "lastCrawl",
								content: t("saas.beacon.google.lastCrawl"),
								render: (p) =>
									p.lastCrawl ? formatDate(p.lastCrawl, "dateShort") : PLACEHOLDER,
							},
							{
								align: "left",
								id: "crawledAs",
								content: t("saas.beacon.google.crawledAs"),
								render: (p) =>
									p.crawledAs
										? t(`saas.beacon.google.as.${p.crawledAs}`, {
												defaultValue: PLACEHOLDER,
											})
										: PLACEHOLDER,
							},
						]}
					/>
				</Card>
			</Box>
		</>
	);
};
