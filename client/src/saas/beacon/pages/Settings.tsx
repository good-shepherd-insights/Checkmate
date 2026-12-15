import { useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import { useTheme } from "@mui/material/styles";
import { LAYOUT } from "@/Utils/Theme/constants";
import { SwitchComponent, TextField } from "@/Components/inputs";
import { usePatch, usePost } from "@/Hooks/UseApi";
import { useIsAdmin } from "@/Hooks/useIsAdmin";
import {
	useMembers,
	useMonitor,
	useNotifications,
	useSiteData,
	useSites,
	type BeaconSite,
} from "@/saas/beacon/api";
import { Card, DataTable, Note, PageHead, RANGES, Row } from "@/saas/beacon/ui";

// One email field and its button: changing the alert address and inviting someone both use it
const EmailForm = ({
	initial = "",
	label,
	onSave,
}: {
	initial?: string;
	label: string;
	onSave: (email: string) => Promise<unknown>;
}) => {
	const [email, setEmail] = useState(initial);
	const [busy, setBusy] = useState(false);
	const submit = async (e: FormEvent) => {
		e.preventDefault();
		setBusy(true);
		await onSave(email.trim());
		setBusy(false);
	};
	return (
		<Stack
			component="form"
			onSubmit={submit}
			direction={{ xs: "column", sm: "row" }}
			gap={LAYOUT.XS}
			alignItems={{ xs: "stretch", sm: "center" }}
		>
			<TextField
				type="email"
				required
				autoFocus
				value={email}
				onChange={(e) => setEmail(e.target.value)}
				placeholder={label}
				slotProps={{ htmlInput: { "aria-label": label } }}
			/>
			<Button
				type="submit"
				variant="outlined"
				disabled={busy || !email.trim()}
			>
				{label}
			</Button>
		</Stack>
	);
};

// The website's badge, where its down alerts go, and who is on the account. Changes are for admins.
export const Settings = () => {
	const { t } = useTranslation();
	const theme = useTheme();
	const isAdmin = useIsAdmin();
	const { hostname = "" } = useParams();
	const site = useSites().data?.find((s) => s.hostname === hostname);
	const { data: beacon, refetch: refetchBeacon } = useSiteData<BeaconSite>(hostname, "");
	const monitor = useMonitor(site?.monitorId, RANGES[0]).data?.monitorData.monitor;
	const { data: channels, refetch: refetchChannels } = useNotifications();
	const { data: members, refetch: refetchMembers } = useMembers();
	const { patch } = usePatch();
	const { post } = usePost();
	const [editing, setEditing] = useState<"email" | "invite" | null>(null);
	const alert = channels?.find(
		(c) => c.type === "email" && monitor?.notifications.includes(c.id)
	);

	const setBadge = async (credit: boolean) => {
		await patch(`/saas/sites/${encodeURIComponent(hostname)}`, { credit });
		refetchBeacon();
	};
	const changeEmail = async (address: string) => {
		if (!alert) return;
		if (await patch(`/notifications/${alert.id}`, { type: "email", address })) {
			setEditing(null);
			refetchChannels();
		}
	};
	const invite = async (email: string) => {
		if (await post("/saas/team/members", { email, admin: false })) {
			setEditing(null);
			refetchMembers();
		}
	};
	const toggle = (which: "email" | "invite", label: string) =>
		isAdmin && (
			<Button
				variant="outlined"
				onClick={() => setEditing(editing === which ? null : which)}
			>
				{label}
			</Button>
		);

	return (
		<>
			<PageHead
				title={t("saas.beacon.settings.title")}
				sub={t("saas.beacon.settings.lead")}
			/>
			<Card title={t("saas.beacon.settings.website")}>
				<Row
					title={t("saas.beacon.settings.badge")}
					note={t("saas.beacon.settings.badgeNote")}
				>
					{beacon && (
						<SwitchComponent
							checked={beacon.credit}
							disabled={!isAdmin}
							onChange={(_, on) => setBadge(on)}
							// on is green, as on the board: gold is kept for the logo and the main button
							sx={{
								"& .Mui-checked + .MuiSwitch-track": {
									backgroundColor: theme.palette.success.main,
								},
							}}
							slotProps={{ input: { "aria-label": t("saas.beacon.settings.badge") } }}
						/>
					)}
				</Row>
			</Card>
			<Card title={t("saas.beacon.settings.alerts")}>
				{!site?.monitorId ? (
					<Note>{t("saas.beacon.status.noMonitor")}</Note>
				) : (
					<>
						<Row
							title={t("saas.beacon.settings.alertEmail")}
							note={alert?.address ?? t("saas.beacon.settings.noAlert")}
						>
							{alert && toggle("email", t("saas.beacon.settings.changeEmail"))}
						</Row>
						{editing === "email" && alert && (
							<EmailForm
								initial={alert.address}
								label={t("saas.beacon.settings.saveEmail")}
								onSave={changeEmail}
							/>
						)}
					</>
				)}
			</Card>
			<Card title={t("saas.beacon.settings.team")}>
				<DataTable
					rows={members ?? []}
					rowKey={(m) => m.userId}
					columns={[
						{ label: t("saas.beacon.settings.name"), cell: (m) => m.name },
						{
							label: t("saas.beacon.settings.email"),
							cell: (m) => m.email,
							phone: false,
						},
						{
							label: t("saas.beacon.settings.role"),
							cell: (m) => t(`saas.beacon.settings.${m.admin ? "admin" : "member"}`),
						},
					]}
				/>
				<Stack alignItems="flex-start">
					{toggle("invite", t("saas.beacon.settings.invite"))}
				</Stack>
				{editing === "invite" && (
					<EmailForm
						label={t("saas.beacon.settings.sendInvite")}
						onSave={invite}
					/>
				)}
			</Card>
		</>
	);
};
