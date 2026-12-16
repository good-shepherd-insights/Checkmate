import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useAddWebsite } from "@/saas/beacon/api";
import { Narrow, Step } from "@/saas/beacon/ui";
import { LAYOUT } from "@/Utils/Theme/constants";
import { TextField } from "@/Components/inputs";

// A customer with no website yet: what happens, and the one thing to do
export const Welcome = () => {
	const { t } = useTranslation();
	const addWebsite = useAddWebsite();
	const [domain, setDomain] = useState("");
	const connect = (e: FormEvent) => {
		e.preventDefault();
		void addWebsite.addDomain(domain.trim());
	};
	return (
		<Narrow title={t("saas.beacon.welcome.title")}>
			<Typography variant="subtitle1">{t("saas.beacon.welcome.lead")}</Typography>
			<Stack
				gap={LAYOUT.MD}
				py={LAYOUT.XS}
			>
				<Step
					state="todo"
					title={t("saas.beacon.welcome.domain")}
					note={t("saas.beacon.welcome.domainNote")}
				/>
				<Step
					state="todo"
					title={t("saas.beacon.welcome.setup")}
					note={t("saas.beacon.welcome.setupNote")}
				/>
				<Step
					state="todo"
					title={t("saas.beacon.welcome.google")}
					note={t("saas.beacon.welcome.googleNote")}
				/>
			</Stack>
			<Stack
				component="form"
				onSubmit={connect}
				direction={{ xs: "column", sm: "row" }}
				gap={LAYOUT.XS}
			>
				<Box flex={1}>
					<TextField
						required
						value={domain}
						onChange={(e) => setDomain(e.target.value)}
						placeholder={t("saas.beacon.welcome.domainPlaceholder")}
						slotProps={{
							htmlInput: { "aria-label": t("saas.beacon.welcome.domainLabel") },
						}}
					/>
				</Box>
				<Button
					type="submit"
					variant="contained"
					disabled={addWebsite.loading || !domain.trim()}
				>
					{t("saas.beacon.welcome.connect")}
				</Button>
			</Stack>
		</Narrow>
	);
};
