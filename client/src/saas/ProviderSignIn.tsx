import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import { useDispatch } from "react-redux";
import { useNavigate, useSearchParams } from "react-router-dom";
import { setAuthState } from "@/Features/Auth/authSlice";
import { BASE_URL } from "@/Utils/ApiClient";
import type { User } from "@/Types/User";
import { useSignInStatus } from "@/saas/beacon/api";
import { Card } from "@/saas/beacon/ui";
import { LAYOUT } from "@/Utils/Theme/constants";
import "@/saas/beacon/i18n";

// The server's oidc.errors.ts names with a text of their own; any other failure gets the general one
const KNOWN_ERRORS = [
	"signInFailed",
	"noCustomer",
	"otherCustomer",
	"emailInUse",
	"emailUnverified",
];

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
// Set while this tab is signed in through Beacon; finding it on /login means the user just logged out
const ID_TOKEN = "beacon.idToken";

/**
 * Hosted mode's /login, /register, /forgot-password and /set-new-password (SaasRoutes renders this in their place):
 * Checkmate's own forms never show, the operator's included. It goes straight to Beacon, which signs a live Beacon
 * session in without a screen; after a logout it ends the Beacon session first, so the logout sticks. It shows a
 * screen only to say why the last try failed. The server's sign-in callback returns here with the session token in
 * the URL fragment.
 */
export const ProviderSignIn = () => {
	const { t } = useTranslation();
	const dispatch = useDispatch();
	const navigate = useNavigate();
	const [params] = useSearchParams();
	const { hosted, logoutUrl } = useSignInStatus();
	// Read once: the first effect clears the fragment, and a re-render must not take that for a logout
	const [fragment] = useState(() => new URLSearchParams(window.location.hash.slice(1)));
	const token = fragment.get("token");
	const idToken = fragment.get("idToken");
	const error = params.get("signInError");
	const redirect = hosted && !token && !error;

	useEffect(() => {
		if (!token) return;
		window.history.replaceState(null, "", window.location.pathname); // the token leaves the address bar and history
		try {
			dispatch(
				setAuthState({ success: true, msg: "", data: { token, user: userOf(token) } })
			);
			if (idToken) sessionStorage.setItem(ID_TOKEN, idToken);
			navigate("/beacon", { replace: true });
		} catch {
			navigate("/login?signInError=signInFailed", { replace: true });
		}
	}, [token, idToken, dispatch, navigate]);

	useEffect(() => {
		if (!redirect) return;
		const loggedOut = sessionStorage.getItem(ID_TOKEN);
		sessionStorage.removeItem(ID_TOKEN);
		// replace: Back from Beacon doesn't land here again
		window.location.replace(
			loggedOut && logoutUrl
				? `${logoutUrl}&id_token_hint=${encodeURIComponent(loggedOut)}`
				: START
		);
	}, [redirect, logoutUrl]);

	if (!error) return null; // on its way to Beacon
	return (
		<Box
			width="100%"
			maxWidth={440}
			mx="auto"
			my={LAYOUT.XL}
		>
			<Card>
				<Typography
					variant="h1"
					component="h1"
				>
					{t("saas.signIn.error.title")}
				</Typography>
				<Typography variant="subtitle1">
					{t(`saas.signIn.error.${KNOWN_ERRORS.includes(error) ? error : "other"}`)}
				</Typography>
				<Box>
					<Button
						variant="contained"
						href={START}
					>
						{t("saas.signIn.button")}
					</Button>
					{/* the provider would sign the same account in again: this is how to switch accounts */}
					{logoutUrl && (
						<Button
							variant="text"
							href={logoutUrl}
						>
							{t("saas.beacon.nav.signOut")}
						</Button>
					)}
				</Box>
			</Card>
		</Box>
	);
};
