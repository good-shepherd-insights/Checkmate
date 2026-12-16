import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import { useTheme } from "@mui/material/styles";
import { ChevronDown } from "lucide-react";
import { Icon } from "@/Components/design-elements";
import { useAddWebsite, useSites } from "@/saas/beacon/api";

// The website menu: every website on the account, all of them at once, or a new one
export const SiteSwitcher = ({ hostname }: { hostname?: string }) => {
	const addWebsite = useAddWebsite();
	const { t } = useTranslation();
	const theme = useTheme();
	const navigate = useNavigate();
	const sites = useSites().data ?? [];
	const [anchor, setAnchor] = useState<HTMLElement | null>(null);
	const go = (to: string) => {
		setAnchor(null);
		navigate(to);
	};
	if (!sites.length) return null;
	return (
		<>
			<Button
				variant="outlined"
				endIcon={<Icon icon={ChevronDown} />}
				onClick={(e) => setAnchor(e.currentTarget)}
				aria-haspopup="menu"
				aria-expanded={Boolean(anchor)}
				aria-label={t("saas.beacon.nav.chooseWebsite")}
				sx={{
					bgcolor: theme.palette.background.default,
					borderColor: theme.palette.divider,
					borderWidth: 1,
					minWidth: 0,
					maxWidth: { xs: "60vw", md: "none" },
				}}
			>
				<Box
					component="span"
					overflow="hidden"
					textOverflow="ellipsis"
					whiteSpace="nowrap"
				>
					{hostname ?? t("saas.beacon.nav.allWebsites")}
				</Box>
			</Button>
			<Menu
				anchorEl={anchor}
				open={Boolean(anchor)}
				onClose={() => setAnchor(null)}
			>
				{sites
					.filter((s) => s.state === "live")
					.map((s) => (
						<MenuItem
							key={s.id}
							selected={s.hostname === hostname}
							onClick={() => go(`/beacon/${s.hostname}`)}
						>
							{s.hostname}
						</MenuItem>
					))}
				{sites.length > 1 && (
					<MenuItem onClick={() => go("/beacon/websites")}>
						{t("saas.beacon.nav.allWebsites")}
					</MenuItem>
				)}
				<Divider />
				<MenuItem
					disabled={addWebsite.loading}
					onClick={() => {
						setAnchor(null);
						void addWebsite.add();
					}}
				>
					{t("saas.beacon.nav.addWebsite")}
				</MenuItem>
			</Menu>
		</>
	);
};
