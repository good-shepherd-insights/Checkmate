import { Link as RouterLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { LAYOUT } from "@/Utils/Theme/constants";
import { usePost } from "@/Hooks/UseApi";
import { useIsAdmin } from "@/Hooks/useIsAdmin";
import { useSites } from "@/saas/beacon/api";
import { Card, Note, Split, Step } from "@/saas/beacon/ui";

// Adding a website: connect takes the domain, the server sets up the rest and the list polls until it is live
export const AddWebsite = () => {
	const { t } = useTranslation();
	const isAdmin = useIsAdmin();
	const { post, loading } = usePost<object, { url: string }>();
	const sites = useSites().data ?? [];
	const pending = sites.filter((s) => s.state !== "live").at(-1);
	const connect = async () => {
		const res = await post("/saas/sites", {});
		if (res?.data?.url) window.location.assign(res.data.url);
	};
	const stuck = pending && pending.state !== "connecting";
	const waiting = pending?.hostname ? "now" : "todo";

	return (
		<Split>
			<Card>
				<Typography variant="h1">{t("saas.beacon.add.title")}</Typography>
				<Typography variant="subtitle1">{t("saas.beacon.add.lead")}</Typography>
				{isAdmin ? (
					<Stack alignItems="flex-start">
						<Button
							variant="contained"
							disabled={loading}
							onClick={connect}
						>
							{t(stuck ? "saas.beacon.add.again" : "saas.beacon.add.connect")}
						</Button>
					</Stack>
				) : (
					<Note>{t("saas.beacon.add.askAdmin")}</Note>
				)}
				<Note>{t("saas.beacon.add.how")}</Note>
			</Card>
			{pending && (
				<Card>
					<Typography variant="h1">
						{pending.hostname
							? t("saas.beacon.add.settingUp", { hostname: pending.hostname })
							: t("saas.beacon.add.waitingDomain")}
					</Typography>
					<Typography variant="subtitle1">
						{t(`saas.beacon.add.state.${pending.state}`)}
					</Typography>
					<Stack gap={LAYOUT.MD}>
						<Step
							state={pending.hostname ? "done" : "now"}
							title={t("saas.beacon.add.domain")}
							note={pending.hostname ?? t("saas.beacon.add.domainNote")}
						/>
						<Step
							state={stuck ? "todo" : waiting}
							title={t("saas.beacon.add.change")}
							note={t("saas.beacon.add.changeNote")}
						/>
						<Step
							state="todo"
							title={t("saas.beacon.overview.pages")}
							note={t("saas.beacon.overview.pagesNote")}
						/>
						<Step
							state="todo"
							title={t("saas.beacon.overview.monitor")}
							note={t("saas.beacon.overview.monitorNote")}
						/>
					</Stack>
					<Button
						component={RouterLink}
						to="/beacon"
						variant="outlined"
					>
						{t("saas.beacon.add.dashboard")}
					</Button>
				</Card>
			)}
		</Split>
	);
};
