import NotFoundSvg from "@/assets/Images/sushi_404.svg?react";
import { Button } from "@/Components/inputs";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { useNavigate } from "react-router-dom";
import { useTheme } from "@mui/material";
import { useTranslation } from "react-i18next";
import { LAYOUT } from "@/Utils/Theme/constants";
import { useHiddenSections } from "@/saas/useHiddenMonitorTypes";

interface NotFoundProps {
	title?: string;
	desc?: string;
}

const NotFoundPage = ({ title, desc }: NotFoundProps) => {
	const navigate = useNavigate();
	const theme = useTheme();
	const { t } = useTranslation();
	const plain = useHiddenSections().has("notFoundDrawing");

	if (!title || title === "") {
		title = t(plain ? "saas.notFound" : "pages.notFound.title");
	}

	if (!desc || desc === "") {
		desc = t("pages.notFound.subtitle");
	}

	return (
		<Stack
			height="100vh"
			justifyContent="center"
		>
			<Stack
				gap={theme.spacing(LAYOUT.XXS)}
				alignItems="center"
			>
				<Box
					display={plain ? "none" : undefined}
					component={NotFoundSvg}
					role="img"
					aria-label="404"
					width="100%"
					maxHeight="25rem"
				/>
				<Typography
					component="h1"
					variant="h1"
				>
					{title}
				</Typography>
				<Typography variant="body1">{desc}</Typography>
				<Button
					variant="contained"
					color="primary"
					sx={{ mt: theme.spacing(LAYOUT.LG) }}
					onClick={() => navigate("/")}
				>
					{t("common.buttons.notFound")}
				</Button>
			</Stack>
		</Stack>
	);
};

export default NotFoundPage;
