import { Link as RouterLink } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { LAYOUT } from "@/Utils/Theme/constants";
import { useSwitchTeam } from "@/saas/beacon/api";

// An agency working in a client's team: who they are viewing, and the way back
export const AgencyBar = ({
	client,
	agency,
	home,
	hostname,
}: {
	client: string;
	agency: string;
	home: string;
	hostname?: string;
}) => {
	const { t } = useTranslation();
	const theme = useTheme();
	const switchTeam = useSwitchTeam();
	const link = {
		color: theme.palette.background.paper,
		fontSize: "inherit",
		minHeight: 0,
		p: 0,
		"&:hover": { textDecoration: "underline" },
	};
	return (
		<Stack
			direction="row"
			flexWrap="wrap"
			alignItems="center"
			justifyContent="space-between"
			gap={LAYOUT.XS}
			px={{ xs: LAYOUT.MD, md: LAYOUT.XXL }}
			py={LAYOUT.XS}
			bgcolor={theme.palette.text.primary}
			color={theme.palette.background.paper}
		>
			<Typography fontSize="inherit">
				<Trans
					i18nKey="saas.beacon.nav.viewing"
					values={{ client, agency }}
					components={{ b: <b /> }}
				/>
			</Typography>
			<Stack
				direction="row"
				gap={LAYOUT.MD}
			>
				{hostname && (
					<Button
						component={RouterLink}
						to={`/beacon/${hostname}/tools`}
						sx={link}
					>
						{t("saas.beacon.nav.siteTools")}
					</Button>
				)}
				<Button
					component={RouterLink}
					to="/dashboard"
					sx={link}
				>
					{t("saas.beacon.nav.monitoring")}
				</Button>
				<Button
					onClick={() => switchTeam(home, "/beacon/clients")}
					sx={link}
				>
					{t("saas.beacon.nav.backToClients")}
				</Button>
			</Stack>
		</Stack>
	);
};
