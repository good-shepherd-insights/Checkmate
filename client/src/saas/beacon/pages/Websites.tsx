import { Link as RouterLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import type { Tone } from "@/saas/beacon/status";
import { useSites, type Site } from "@/saas/beacon/api";
import { DataTable } from "@/Components/design-elements";
import { Card, Chip, PageHead } from "@/saas/beacon/ui";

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
					data={sites}
					headers={[
						{
							id: "website",
							content: t("saas.beacon.websites.website"),
							render: (s) => s.hostname ?? t("saas.beacon.status.settingUp"),
						},
						{
							id: "status",
							align: "left",
							content: t("saas.beacon.websites.status"),
							render: (s) => (
								<Chip tone={STATE[s.state].tone}>
									{t(`saas.beacon.status.${STATE[s.state].key}`)}
								</Chip>
							),
						},
						{
							id: "open",
							content: t("saas.beacon.websites.open"),
							align: "right",
							render: (s) =>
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
