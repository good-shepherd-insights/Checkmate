import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useAddWebsite } from "@/saas/beacon/api";
import { Narrow, Step } from "@/saas/beacon/ui";
import { LAYOUT } from "@/Utils/Theme/constants";

// A customer with no website yet: what happens, and the one thing to do
export const Welcome = () => {
	const { t } = useTranslation();
	const addWebsite = useAddWebsite();
	return (
		<Narrow title={t("saas.beacon.welcome.title")}>
			<Typography variant="subtitle1">{t("saas.beacon.welcome.lead")}</Typography>
			<Stack
				gap={LAYOUT.MD}
				py={LAYOUT.XS}
			>
				<Step
					state="todo"
					title={t("saas.beacon.welcome.domain")}
					note={t("saas.beacon.welcome.domainNote")}
				/>
				<Step
					state="todo"
					title={t("saas.beacon.welcome.setup")}
					note={t("saas.beacon.welcome.setupNote")}
				/>
				<Step
					state="todo"
					title={t("saas.beacon.welcome.google")}
					note={t("saas.beacon.welcome.googleNote")}
				/>
			</Stack>
			<Box>
				<Button
					variant="contained"
					disabled={addWebsite.loading}
					onClick={addWebsite.add}
				>
					{t("saas.beacon.welcome.button")}
				</Button>
			</Box>
		</Narrow>
	);
};
