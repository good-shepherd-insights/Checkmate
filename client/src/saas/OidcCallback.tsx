import { useEffect } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { LAYOUT } from "@/Utils/Theme/constants";
import { setAuthState } from "@/Features/Auth/authSlice";
import type { User } from "@/Types/User";
import "@/saas/i18n";

// The server's sign-in callback lands here with the session token in the URL fragment. The token carries the
// user (as the password login's does), so no extra request is needed.
const userOf = (token: string): User => {
	const payload = token.split(".")[1] ?? "";
	const bytes = Uint8Array.from(
		atob(payload.replace(/-/g, "+").replace(/_/g, "/")),
		(char) => char.charCodeAt(0)
	);
	return JSON.parse(new TextDecoder().decode(bytes)) as User;
};

const OidcCallback = () => {
	const dispatch = useDispatch();
	const navigate = useNavigate();
	const { t } = useTranslation();
	const theme = useTheme();

	useEffect(() => {
		const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
		window.history.replaceState(null, "", window.location.pathname); // the token leaves the address bar and history
		try {
			if (!token) throw new Error("no token");
			dispatch(
				setAuthState({ success: true, msg: "", data: { token, user: userOf(token) } })
			);
			navigate("/dashboard", { replace: true });
		} catch {
			navigate("/login?signInError=401", { replace: true });
		}
	}, [dispatch, navigate]);

	return (
		<Typography p={theme.spacing(LAYOUT.MD)}>{t("saas.signIn.signingIn")}</Typography>
	);
};

export default OidcCallback;
