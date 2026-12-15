import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import { useTheme } from "@mui/material/styles";
import type { NavItem } from "@/saas/beacon/navItems";
import { Icon } from "@/Components/design-elements";
import { LAYOUT, SPACING } from "@/Utils/Theme/constants";
import { fontWeights } from "@/Utils/Theme/Palette";

// The header's links on a desktop, or the tab bar at the bottom of a phone
export const Nav = ({ items, phone }: { items: NavItem[]; phone?: boolean }) => {
	const { t } = useTranslation();
	const theme = useTheme();
	const active = {
		color: theme.palette.text.primary,
		fontWeight: fontWeights.semibold,
	};
	if (!items.length) return null;
	return (
		<Stack
			component="nav"
			aria-label={t("saas.beacon.nav.label")}
			direction="row"
			gap={phone ? 0 : LAYOUT.XXS}
			flex={phone ? undefined : 1}
			display={phone ? { xs: "flex", md: "none" } : { xs: "none", md: "flex" }}
			{...(phone && {
				position: "sticky",
				bottom: 0,
				bgcolor: theme.palette.background.paper,
				borderTop: `1px solid ${theme.palette.divider}`,
				zIndex: theme.zIndex.appBar,
			})}
		>
			{items.map((item) => {
				const link = phone && item.phone !== undefined ? item.phone : item;
				if (!link) return null;
				return (
					<Box
						key={link.to}
						component={NavLink}
						to={link.to}
						end={link.end}
						display="flex"
						alignItems="center"
						color={theme.palette.text.secondary}
						fontWeight={fontWeights.medium}
						borderRadius={`${theme.shape.borderRadius}px`}
						{...(phone
							? {
									flex: 1,
									flexDirection: "column",
									gap: LAYOUT.XXS,
									py: LAYOUT.XS,
									fontSize: theme.typography.body2.fontSize,
								}
							: { px: LAYOUT.MD, py: LAYOUT.XS })}
						sx={{
							textDecoration: "none",
							"&.active": phone
								? active
								: { ...active, bgcolor: theme.palette.action.selected },
							"&.active svg": { bgcolor: theme.palette.action.selected },
						}}
					>
						{phone && (
							<Box
								component={Icon}
								icon={link.icon}
								px={LAYOUT.SM}
								py={SPACING.SM}
								boxSizing="content-box"
								borderRadius={theme.spacing(LAYOUT.MD)}
							/>
						)}
						{t(`saas.beacon.nav.${link.label}`)}
					</Box>
				);
			})}
		</Stack>
	);
};
