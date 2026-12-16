import { useState } from "react";
import { useSelector } from "react-redux";
import { Link as RouterLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Avatar from "@mui/material/Avatar";
import ButtonBase from "@mui/material/ButtonBase";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import type { RootState } from "@/Types/state";
import { useSignOut } from "@/saas/beacon/api";

// The signed-in person: who they are, and signing out (Beacon asks for a fresh sign-in next time)
export const AccountMenu = () => {
	const { t } = useTranslation();
	const signOut = useSignOut();
	const user = useSelector((state: RootState) => state.auth.user);
	const [anchor, setAnchor] = useState<HTMLElement | null>(null);
	const initials = (
		`${user?.firstName?.[0] ?? ""}${user?.lastName?.[0] ?? ""}` || user?.email?.[0]
	)?.toUpperCase();
	return (
		<>
			<ButtonBase
				onClick={(e) => setAnchor(e.currentTarget)}
				aria-haspopup="menu"
				aria-expanded={Boolean(anchor)}
				aria-label={t("saas.beacon.nav.account")}
				sx={{ borderRadius: "50%" }}
			>
				<Avatar src={user?.avatarImage}>{initials}</Avatar>
			</ButtonBase>
			<Menu
				anchorEl={anchor}
				open={Boolean(anchor)}
				onClose={() => setAnchor(null)}
				anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
				transformOrigin={{ vertical: "top", horizontal: "right" }}
			>
				<MenuItem disabled>{user?.email}</MenuItem>
				<MenuItem
					component={RouterLink}
					to="/beacon/profile"
					onClick={() => setAnchor(null)}
				>
					{t("saas.beacon.nav.profile")}
				</MenuItem>
				<MenuItem onClick={signOut}>{t("saas.beacon.nav.signOut")}</MenuItem>
			</Menu>
		</>
	);
};
