import Divider from "@mui/material/Divider";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/Components/inputs";
import { NoticeBanner } from "@/Components/design-elements";
import { useGet } from "@/Hooks/UseApi";
import { BASE_URL } from "@/Utils/ApiClient";
import "@/saas/i18n";

const KNOWN_ERRORS = ["401", "403", "409"];

// "Sign in with Beacon" above the password form, and why the last try failed. Nothing when hosted mode or the provider is off.
export const ProviderSignIn = () => {
	const theme = useTheme();
	const { t } = useTranslation();
	const [params] = useSearchParams();
	const { data } = useGet<{ enabled: boolean }>("/auth/oidc", undefined, {
		shouldRetryOnError: false,
	});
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
