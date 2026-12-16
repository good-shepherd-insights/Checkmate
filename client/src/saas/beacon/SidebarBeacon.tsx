import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { ArrowLeft } from "lucide-react";
import { Icon, Tooltip } from "@/Components/design-elements";
import useSidebar from "@/Hooks/useSidebar";
import { LAYOUT, SPACING } from "@/Utils/Theme/constants";
import { useMe, useSwitchTeam } from "@/saas/beacon/api";
import mark from "@/saas/beacon/mark.svg";
import "@/saas/beacon/i18n";

// Beacon's pieces of Checkmate's own sidebar, shown in hosted mode (Components/sidebar)
export const BeaconMark = () => (
	<Box
		component="img"
		src={mark}
		alt=""
		width="100%"
		height="100%"
	/>
);

// An agency working in a client's team gets back to its clients, as AgencyBar does on Beacon's pages
export const BackToClients = () => {
	const { t } = useTranslation();
	const theme = useTheme();
	const { collapsed, itemInset } = useSidebar();
	const me = useMe().data;
	const switchTeam = useSwitchTeam();
	if (!me?.client) return null;
	const label = t("saas.beacon.nav.backToClients");
	return (
		<Tooltip
			title={collapsed ? label : ""}
			placement="right"
		>
			<ListItemButton
				onClick={() => switchTeam(me.homeTeamId, "/beacon/clients")}
				// NavItem's own row, without its docs card; not grown, or it pushes the menu up out of view
				sx={{
					flexGrow: 0,
					height: 32,
					gap: theme.spacing(LAYOUT.XS),
					mx: theme.spacing(LAYOUT.SM),
					px: theme.spacing(SPACING.MD),
					pl: theme.spacing(itemInset),
					borderRadius: theme.shape.borderRadius,
				}}
			>
				<ListItemIcon sx={{ minWidth: 0 }}>
					<Icon icon={ArrowLeft} />
				</ListItemIcon>
				{!collapsed && <Typography>{label}</Typography>}
			</ListItemButton>
		</Tooltip>
	);
};
