import { useState } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import { usePatch } from "@/Hooks/UseApi";
import { useIsAdmin } from "@/Hooks/useIsAdmin";
import { useMonitor, useNotifications, useSites } from "@/saas/beacon/api";
import { EmailForm, TeamCard } from "@/saas/beacon/team";
import { Card, Note, PageHead, RANGES, Row } from "@/saas/beacon/ui";

// Where the website's down alerts go, and who is on the account. Changes are for admins.
export const Settings = () => {
	const { t } = useTranslation();
	const isAdmin = useIsAdmin();
	const { hostname = "" } = useParams();
	const site = useSites().data?.find((s) => s.hostname === hostname);
	const monitor = useMonitor(site?.monitorId, RANGES[0]).data?.monitorData.monitor;
	const { data: channels, refetch } = useNotifications();
	const { patch } = usePatch();
	const [editing, setEditing] = useState(false);
	const alert = channels?.find(
		(c) => c.type === "email" && monitor?.notifications.includes(c.id)
	);

	const changeEmail = async (address: string) => {
		if (!alert) return;
		if (await patch(`/notifications/${alert.id}`, { type: "email", address })) {
			setEditing(false);
			refetch();
		}
	};

	return (
		<>
			<PageHead
				title={t("saas.beacon.settings.title")}
				sub={t("saas.beacon.settings.lead")}
			/>
			<Card title={t("saas.beacon.settings.alerts")}>
				{!site?.monitorId ? (
					<Note>{t("saas.beacon.status.noMonitor")}</Note>
				) : (
					<>
						<Row
							title={t("saas.beacon.settings.alertEmail")}
							note={alert?.address ?? t("saas.beacon.settings.noAlert")}
						>
							{alert && isAdmin && (
								<Button
									variant="outlined"
									onClick={() => setEditing(!editing)}
								>
									{t("saas.beacon.settings.changeEmail")}
								</Button>
							)}
						</Row>
						{editing && alert && (
							<EmailForm
								initial={alert.address}
								label={t("saas.beacon.settings.saveEmail")}
								onSave={changeEmail}
							/>
						)}
					</>
				)}
			</Card>
			<TeamCard title={t("saas.beacon.settings.team")} />
		</>
	);
};
