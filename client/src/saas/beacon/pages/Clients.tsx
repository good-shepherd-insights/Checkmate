import { DataTable } from "@/Components/design-elements";
import { useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import { LAYOUT } from "@/Utils/Theme/constants";
import { formatNumber, formatPercentage, PLACEHOLDER } from "@/Utils/FormatUtils";
import { TextField } from "@/Components/inputs";
import { useIsAdmin } from "@/Hooks/useIsAdmin";
import { useClients, useSwitchTeam, type ClientRow } from "@/saas/beacon/api";
import { useStatusWords } from "@/saas/beacon/status";
import { Card, Chip, Grid, Kpi, PageHead, Segmented } from "@/saas/beacon/ui";

type Website = ClientRow["websites"][number];
type Line = { client: ClientRow; site: Website | null };

// An agency's home: every client's websites, their uptime and crawler visits, and the way into each client's dashboard
export const Clients = () => {
	const { t } = useTranslation();
	const isAdmin = useIsAdmin();
	const switchTeam = useSwitchTeam();
	const statusWords = useStatusWords();
	const { data: clients } = useClients();
	const [query, setQuery] = useState("");
	const [attention, setAttention] = useState(false);

	// One line per website; a client with none still gets one, so it can be opened
	const lines: Line[] = (clients ?? []).flatMap((client): Line[] =>
		client.websites.length
			? client.websites.map((site) => ({ client, site }))
			: [{ client, site: null }]
	);
	const down = lines.filter((l) => l.site?.status === "down");
	const q = query.trim().toLowerCase();
	const shown = (attention ? down : lines).filter(
		(l) =>
			!q || `${l.client.name ?? ""} ${l.site?.hostname ?? ""}`.toLowerCase().includes(q)
	);
	const websites = lines.filter((l) => l.site).length;
	const visits = lines.reduce((sum, l) => sum + (l.site?.crawlerVisits ?? 0), 0);

	return (
		<>
			<PageHead
				title={t("saas.beacon.clients.title")}
				sub={t("saas.beacon.clients.lead")}
				actions={
					isAdmin && (
						<Button
							variant="contained"
							component={RouterLink}
							to="/beacon/clients/add"
						>
							{t("saas.beacon.clients.add")}
						</Button>
					)
				}
			/>
			<Grid>
				<Kpi
					label={t("saas.beacon.clients.clients")}
					value={clients ? formatNumber(clients.length) : PLACEHOLDER}
				/>
				<Kpi
					label={t("saas.beacon.clients.websites")}
					value={clients ? formatNumber(websites) : PLACEHOLDER}
				/>
				<Kpi
					label={t("saas.beacon.clients.downNow")}
					value={clients ? formatNumber(down.length) : PLACEHOLDER}
				/>
				<Kpi
					label={t("saas.beacon.clients.visits")}
					value={
						clients && !lines.some((l) => l.site && l.site.crawlerVisits == null)
							? formatNumber(visits)
							: PLACEHOLDER
					}
				/>
			</Grid>
			<Card scroll>
				<Stack
					direction={{ xs: "column", md: "row" }}
					justifyContent="space-between"
					alignItems={{ md: "center" }}
					gap={LAYOUT.XS}
				>
					<Box
						flex={1}
						maxWidth={{ md: "50%" }}
					>
						<TextField
							type="search"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							placeholder={t("saas.beacon.clients.search")}
							slotProps={{ htmlInput: { "aria-label": t("saas.beacon.clients.search") } }}
						/>
					</Box>
					<Segmented
						label={t("saas.beacon.clients.filter")}
						options={[
							{
								value: false,
								label: t("saas.beacon.clients.all", { count: lines.length }),
							},
							{
								value: true,
								label: t("saas.beacon.clients.attention", { count: down.length }),
							},
						]}
						value={attention}
						onChange={setAttention}
					/>
				</Stack>
				<DataTable
					emptyViewText={
						clients && !clients.length ? t("saas.beacon.clients.none") : undefined
					}
					data={shown.map((l) => ({
						...l,
						id: `${l.client.teamId} ${l.site?.hostname ?? ""}`,
					}))}
					headers={[
						{
							id: "client",
							content: t("saas.beacon.clients.client"),
							render: (l) => l.client.name,
						},
						{
							align: "left",
							id: "website",
							content: t("saas.beacon.clients.website"),
							render: (l) => l.site?.hostname ?? t("saas.beacon.clients.noWebsite"),
						},
						{
							align: "left",
							id: "status",
							content: t("saas.beacon.clients.status"),
							render: (l) => {
								if (!l.site) return null;
								const state = statusWords(true, l.site.status);
								return (
									<Chip tone={state.tone}>
										{l.site.status
											? (state.word ?? t("saas.beacon.clients.waiting"))
											: t("saas.beacon.clients.noMonitor")}
									</Chip>
								);
							},
						},
						{
							id: "uptime",
							content: t("saas.beacon.clients.uptime"),
							render: (l) =>
								l.site?.uptime == null ? PLACEHOLDER : formatPercentage(l.site.uptime),
							align: "right",
						},
						{
							id: "visitsCol",
							content: t("saas.beacon.clients.visitsCol"),
							render: (l) =>
								l.site?.crawlerVisits == null
									? PLACEHOLDER
									: formatNumber(l.site.crawlerVisits),
							align: "right",
						},
						{
							id: "open",
							content: t("saas.beacon.clients.open"),
							render: (l) => (
								<Button
									variant="outlined"
									size="small"
									aria-label={
										l.client.name
											? t("saas.beacon.clients.openFor", { client: l.client.name })
											: undefined
									}
									onClick={() =>
										switchTeam(
											l.client.teamId,
											l.site?.hostname ? `/beacon/${l.site.hostname}` : "/beacon"
										)
									}
								>
									{t("saas.beacon.clients.open")}
								</Button>
							),
							align: "right",
						},
					]}
				/>
			</Card>
		</>
	);
};
