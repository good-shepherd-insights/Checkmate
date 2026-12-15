import { Link as RouterLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import { useSites, type Site } from "@/saas/beacon/api";
import { Card, Chip, DataTable, PageHead, type Tone } from "@/saas/beacon/ui";

const STATE: Record<Site["state"], { key: string; tone: Tone }> = {
	live: { key: "ready", tone: "up" },
	connecting: { key: "settingUp", tone: "quiet" },
	stalled: { key: "stalled", tone: "quiet" },
	expired: { key: "expired", tone: "quiet" },
	failed: { key: "failed", tone: "down" },
};

// Every website on the account, and how far each one's setup has got
export const Websites = () => {
	const { t } = useTranslation();
	const sites = useSites().data ?? [];
	return (
		<>
			<PageHead
				title={t("saas.beacon.websites.title")}
				sub={t("saas.beacon.websites.lead")}
			/>
			<Card
				scroll
				title={t("saas.beacon.websites.count", { count: sites.length })}
			>
				<DataTable
					rows={sites}
					rowKey={(s) => s.id}
					columns={[
						{
							label: t("saas.beacon.websites.website"),
							cell: (s) => s.hostname ?? t("saas.beacon.status.settingUp"),
						},
						{
							label: t("saas.beacon.websites.status"),
							cell: (s) => (
								<Chip tone={STATE[s.state].tone}>
									{t(`saas.beacon.status.${STATE[s.state].key}`)}
								</Chip>
							),
						},
						{
							label: t("saas.beacon.websites.open"),
							align: "right",
							cell: (s) =>
								s.hostname &&
								s.state === "live" && (
									<Button
										component={RouterLink}
										to={`/beacon/${s.hostname}`}
										variant="outlined"
										size="small"
									>
										{t("saas.beacon.websites.open")}
									</Button>
								),
						},
					]}
				/>
			</Card>
		</>
	);
};
