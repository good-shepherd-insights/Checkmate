import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { TextField } from "@/Components/inputs";
import { useAddWebsite } from "@/saas/beacon/api";
import { Narrow, Step } from "@/saas/beacon/ui";
import { Taken } from "@/saas/beacon/pages/Websites";
import { LAYOUT } from "@/Utils/Theme/constants";

// A customer with no website yet: one box for their domain, which connect opens with, and what happens after it
export const Welcome = () => {
	const { t } = useTranslation();
	const addWebsite = useAddWebsite();
	const [domain, setDomain] = useState("");
	const connect = (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		void addWebsite.add(domain.trim() || undefined); // empty: connect asks for it itself
	};
	return (
		<Narrow title={t("saas.beacon.welcome.title")}>
			<Typography variant="subtitle1">{t("saas.beacon.welcome.lead")}</Typography>
			<Taken />
			<Stack
				component="form"
				onSubmit={connect}
				direction={{ xs: "column", sm: "row" }}
				gap={LAYOUT.XS}
			>
				<TextField
					required
					autoFocus
					autoComplete="url"
					placeholder={t("saas.beacon.welcome.placeholder")}
					slotProps={{
						htmlInput: {
							"aria-label": t("saas.beacon.welcome.domain"),
							inputMode: "url",
						},
					}}
					value={domain}
					onChange={(e) => setDomain(e.target.value)}
				/>
				<Button
					type="submit"
					variant="contained"
					disabled={addWebsite.loading}
				>
					{t("saas.beacon.welcome.button")}
				</Button>
			</Stack>
			<Divider />
			<Stack
				component="ol"
				aria-label={t("saas.beacon.welcome.steps")}
				direction={{ xs: "column", md: "row" }}
				gap={LAYOUT.MD}
				m={0}
				p={0}
				sx={{ listStyle: "none" }}
			>
				<Stack
					component="li"
					flex={1}
				>
					<Step
						state="now"
						title={t("saas.beacon.welcome.domain")}
						note={t("saas.beacon.welcome.domainNote")}
					/>
				</Stack>
				<Stack
					component="li"
					flex={1}
				>
					<Step
						state="todo"
						title={t("saas.beacon.welcome.change")}
						note={t("saas.beacon.welcome.changeNote")}
					/>
				</Stack>
				<Stack
					component="li"
					flex={1}
				>
					<Step
						state="todo"
						title={t("saas.beacon.welcome.live")}
						note={t("saas.beacon.welcome.liveNote")}
					/>
				</Stack>
			</Stack>
		</Narrow>
	);
};
