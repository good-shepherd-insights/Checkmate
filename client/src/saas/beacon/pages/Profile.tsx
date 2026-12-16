import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import type { RootState } from "@/Types/state";
import { useSignInStatus } from "@/saas/beacon/api";
import { Card, Grid, PageHead, Row } from "@/saas/beacon/ui";

// The signed-in person as the session knows them; the password is changed on the login, which owns it
export const Profile = () => {
	const { t } = useTranslation();
	const user = useSelector((state: RootState) => state.auth.user);
	const { passwordUrl } = useSignInStatus();
	return (
		<>
			<PageHead
				title={t("saas.beacon.nav.profile")}
				sub={t("saas.beacon.profile.lead")}
			/>
			<Grid columns={2}>
				<Card title={t("saas.beacon.profile.details")}>
					<Row
						title={t("saas.beacon.profile.name")}
						note={`${user?.firstName ?? ""} ${user?.lastName ?? ""}`.trim()}
					/>
					<Row
						title={t("saas.beacon.profile.email")}
						note={user?.email}
					/>
				</Card>
				<Card title={t("saas.beacon.profile.signIn")}>
					<Row title={t("saas.beacon.profile.password")}>
						{passwordUrl && user?.email && (
							<Button
								variant="outlined"
								href={`${passwordUrl}?loginName=${encodeURIComponent(user.email)}`}
							>
								{t("saas.beacon.profile.changePassword")}
							</Button>
						)}
					</Row>
				</Card>
			</Grid>
		</>
	);
};
