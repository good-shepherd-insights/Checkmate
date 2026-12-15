import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import Avatar from "@mui/material/Avatar";
import ButtonBase from "@mui/material/ButtonBase";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import { clearAuthState } from "@/Features/Auth/authSlice";
import type { RootState } from "@/Types/state";

// The signed-in person: who they are, and signing out (Beacon asks for a fresh sign-in next time)
export const AccountMenu = () => {
	const { t } = useTranslation();
	const dispatch = useDispatch();
	const navigate = useNavigate();
	const user = useSelector((state: RootState) => state.auth.user);
	const [anchor, setAnchor] = useState<HTMLElement | null>(null);
	const initials =
		`${user?.firstName?.[0] ?? ""}${user?.lastName?.[0] ?? ""}`.toUpperCase();
	return (
		<>
			<ButtonBase
				onClick={(e) => setAnchor(e.currentTarget)}
				aria-haspopup="menu"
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
					onClick={() => {
						dispatch(clearAuthState());
						navigate("/login");
					}}
				>
					{t("saas.beacon.nav.signOut")}
				</MenuItem>
			</Menu>
		</>
	);
};
