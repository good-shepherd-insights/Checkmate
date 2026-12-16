import { Link as RouterLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import type { Tone } from "@/saas/beacon/status";
import { useMe, useSites, type Site } from "@/saas/beacon/api";
import { DataTable } from "@/Components/design-elements";
import { Card, Chip, Note, PageHead } from "@/saas/beacon/ui";

const STATE: Record<Site["state"], { key: string; tone: Tone }> = {
	live: { key: "ready", tone: "up" },
	connecting: { key: "settingUp", tone: "quiet" },
	failed: { key: "failed", tone: "attention" },
};

// Websites connect proved but another account already has; nothing was added for them
export const Taken = () => {
	const { t } = useTranslation();
	return useMe().data?.taken.map((hostname) => (
		<Note key={hostname}>{t("saas.beacon.add.taken", { hostname })}</Note>
	));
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
			<Taken />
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
							render: (s) => s.hostname,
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
