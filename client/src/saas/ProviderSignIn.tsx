import { useEffect } from "react";
import Box from "@mui/material/Box";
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

const START = `${BASE_URL}/auth/oidc/start`;
// Hides the page's own password form: customers sign in only through Beacon
const hideForm = { display: "contents", "&& ~ *": { display: "none" } }; // &&: beats MUI's own one-class display rules

/**
 * Hosted mode has no sign-in page of its own: /login goes straight to Beacon. It stays only to show why the last
 * try failed, and at /login?operator for the operator's password login. Nothing when hosted mode is off.
 * The server's sign-in callback returns here with the session token in the URL fragment.
 */
export const ProviderSignIn = () => {
	const { t } = useTranslation();
	const dispatch = useDispatch();
	const navigate = useNavigate();
	const [params] = useSearchParams();
	const { data, isLoading } = useGet<{ enabled: boolean }>("/auth/oidc", undefined, {
		shouldRetryOnError: false,
	});
	const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
	const error = params.get("signInError");
	const operator = params.has("operator");
	const redirect = data?.enabled && !token && !error && !operator;

	useEffect(() => {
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
	}, [token, dispatch, navigate]);

	useEffect(() => {
		if (redirect) window.location.replace(START); // replace: Back from Beacon doesn't land here again
	}, [redirect]);

	if (operator || (!isLoading && !data?.enabled)) return null;
	return (
		<Box sx={hideForm}>
			{error && (
				<>
					<NoticeBanner severity="error">
						<strong>{t("saas.signIn.error.title")}</strong>
						<br />
						{t(`saas.signIn.error.${KNOWN_ERRORS.includes(error) ? error : "other"}`)}
					</NoticeBanner>
					<Button
						variant="contained"
						href={START}
					>
						{t("saas.signIn.button")}
					</Button>
				</>
			)}
		</Box>
	);
};
