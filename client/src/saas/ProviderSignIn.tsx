import { useEffect } from "react";
import Divider from "@mui/material/Divider";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { useTranslation } from "react-i18next";
import { useDispatch } from "react-redux";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/Components/inputs";
import { NoticeBanner } from "@/Components/design-elements";
import { setAuthState } from "@/Features/Auth/authSlice";
import { useGet } from "@/Hooks/UseApi";
import { BASE_URL } from "@/Utils/ApiClient";
import type { User } from "@/Types/User";
import "@/saas/i18n";

const KNOWN_ERRORS = ["401", "403", "409"];

// The token carries the user, as the password login's does, so no extra request is needed
const userOf = (token: string): User => {
	const payload = token.split(".")[1] ?? "";
	const bytes = Uint8Array.from(
		atob(payload.replace(/-/g, "+").replace(/_/g, "/")),
		(char) => char.charCodeAt(0)
	);
	return JSON.parse(new TextDecoder().decode(bytes)) as User;
};

/**
 * "Sign in with Beacon" above the password form, and why the last try failed. Nothing when hosted mode or the
 * provider is off. The server's sign-in callback returns here with the session token in the URL fragment.
 */
export const ProviderSignIn = () => {
	const theme = useTheme();
	const { t } = useTranslation();
	const dispatch = useDispatch();
	const navigate = useNavigate();
	const [params] = useSearchParams();
	const { data } = useGet<{ enabled: boolean }>("/auth/oidc", undefined, {
		shouldRetryOnError: false,
	});

	useEffect(() => {
		const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
		if (!token) return;
		window.history.replaceState(null, "", window.location.pathname); // the token leaves the address bar and history
		try {
			dispatch(
				setAuthState({ success: true, msg: "", data: { token, user: userOf(token) } })
			);
			navigate("/dashboard", { replace: true });
		} catch {
			navigate("/login?signInError=401", { replace: true });
		}
	}, [dispatch, navigate]);

	if (!data?.enabled) return null;
	const error = params.get("signInError");
	return (
		<>
			{error && (
				<NoticeBanner severity="error">
					<strong>{t("saas.signIn.error.title")}</strong>
					<br />
					{t(`saas.signIn.error.${KNOWN_ERRORS.includes(error) ? error : "other"}`)}
				</NoticeBanner>
			)}
			<Button
				variant="contained"
				href={`${BASE_URL}/auth/oidc/start`}
			>
				{t("saas.signIn.button")}
			</Button>
			<Divider>
				<Typography color={theme.palette.text.secondary}>
					{t("saas.signIn.or")}
				</Typography>
			</Divider>
		</>
	);
};
