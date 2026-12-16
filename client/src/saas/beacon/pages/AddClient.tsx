import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { LAYOUT } from "@/Utils/Theme/constants";
import { TextField } from "@/Components/inputs";
import { usePost } from "@/Hooks/UseApi";
import { useAddWebsite, useSwitchTeam } from "@/saas/beacon/api";
import { Narrow } from "@/saas/beacon/ui";

// An agency adds a client: their own organization, with them as its admin; then, if wanted, straight to their domain
export const AddClient = () => {
	const { t } = useTranslation();
	const navigate = useNavigate();
	const switchTeam = useSwitchTeam();
	const addWebsite = useAddWebsite();
	const { post } = usePost<
		{ name: string; email: string; firstName: string; lastName: string },
		{ teamId: string }
	>();
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [firstName, setFirstName] = useState("");
	const [lastName, setLastName] = useState("");
	const [busy, setBusy] = useState(false);
	const create = async (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		const connect =
			(e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "connect";
		setBusy(true);
		const client = await post("/saas/agency/clients", {
			name: name.trim(),
			email: email.trim(),
			firstName: firstName.trim(),
			lastName: lastName.trim(),
		});
		setBusy(false);
		if (!client) return;
		if (connect) {
			// into the new client's team, then straight to connect for their first website
			if (await switchTeam(client.data.teamId, "/beacon")) await addWebsite.add();
		} else navigate("/beacon/clients");
	};
	return (
		<Narrow title={t("saas.beacon.addClient.title")}>
			<Typography>{t("saas.beacon.addClient.lead")}</Typography>
			<Stack
				component="form"
				onSubmit={create}
				gap={LAYOUT.MD}
			>
				<TextField
					required
					fieldLabel={t("saas.beacon.addClient.name")}
					value={name}
					onChange={(e) => setName(e.target.value)}
				/>
				<TextField
					required
					fieldLabel={t("common.form.name.option.firstName.label")}
					value={firstName}
					onChange={(e) => setFirstName(e.target.value)}
				/>
				<TextField
					required
					fieldLabel={t("common.form.name.option.lastName.label")}
					value={lastName}
					onChange={(e) => setLastName(e.target.value)}
				/>
				<TextField
					required
					type="email"
					fieldLabel={t("saas.beacon.addClient.email")}
					value={email}
					onChange={(e) => setEmail(e.target.value)}
				/>
				<Button
					type="submit"
					variant="contained"
					disabled={busy}
				>
					{t("saas.beacon.addClient.create")}
				</Button>
				<Button
					type="submit"
					value="connect"
					variant="outlined"
					disabled={busy}
				>
					{t("saas.beacon.addClient.createConnect")}
				</Button>
			</Stack>
		</Narrow>
	);
};
