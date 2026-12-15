import { useState } from "react";
import { Link as RouterLink, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { LAYOUT } from "@/Utils/Theme/constants";
import { TextField } from "@/Components/inputs";
import { useDelete } from "@/Hooks/UseApi";
import { useSites } from "@/saas/beacon/api";
import { Narrow } from "@/saas/beacon/ui";

// An agency takes a client website off Beacon, after typing its domain: its monitors go, the client stays
export const RemoveWebsite = () => {
	const { t } = useTranslation();
	const navigate = useNavigate();
	const { hostname = "" } = useParams();
	const { refetch } = useSites();
	const { deleteFn, loading } = useDelete();
	const [typed, setTyped] = useState("");
	const remove = async () => {
		if (!(await deleteFn(`/saas/sites/${encodeURIComponent(hostname)}`))) return;
		await refetch();
		navigate("/beacon", { replace: true });
	};
	return (
		<Narrow title={t("saas.beacon.remove.title", { hostname })}>
			<Typography>{t("saas.beacon.remove.lead")}</Typography>
			<TextField
				fieldLabel={t("saas.beacon.remove.confirm")}
				value={typed}
				placeholder={hostname}
				onChange={(e) => setTyped(e.target.value)}
			/>
			<Stack
				direction="row"
				gap={LAYOUT.XS}
			>
				<Button
					variant="contained"
					color="error"
					disabled={loading || typed.trim() !== hostname}
					onClick={remove}
				>
					{t("saas.beacon.remove.button")}
				</Button>
				<Button
					variant="outlined"
					component={RouterLink}
					to={`/beacon/${hostname}/tools`}
				>
					{t("saas.beacon.remove.cancel")}
				</Button>
			</Stack>
		</Narrow>
	);
};
