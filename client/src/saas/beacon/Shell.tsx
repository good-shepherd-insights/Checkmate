import type { ReactNode } from "react";
import { Link as RouterLink, Outlet, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { HEADER_LINK_WIDTH, LAYOUT } from "@/Utils/Theme/constants";
import { fontWeights } from "@/Utils/Theme/Palette";
import { useMe } from "@/saas/beacon/api";
import { AccountMenu } from "@/saas/beacon/AccountMenu";
import { AgencyBar } from "@/saas/beacon/AgencyBar";
import { Nav } from "@/saas/beacon/Nav";
import { navFor } from "@/saas/beacon/navItems";
import { SiteSwitcher } from "@/saas/beacon/SiteSwitcher";
import mark from "@/saas/beacon/mark.svg";
import "@/saas/beacon/i18n";

const Logo = () => {
	const { t } = useTranslation();
	const theme = useTheme();
	return (
		<Stack
			component={RouterLink}
			to="/beacon"
			direction="row"
			alignItems="center"
			gap={LAYOUT.XS_PLUS}
			color={theme.palette.text.primary}
			sx={{ textDecoration: "none" }}
		>
			<Box
				component="img"
				src={mark}
				alt=""
				width={HEADER_LINK_WIDTH}
			/>
			<Typography
				fontSize={theme.typography.h2.fontSize}
				fontWeight={fontWeights.semibold}
				display={{ xs: "none", sm: "block" }}
			>
				{t("saas.beacon.brand")}
			</Typography>
		</Stack>
	);
};

/**
 * Every Beacon page sits in this: the header with the website menu and the pages of the current website (an
 * agency at home gets its own pages instead), and on a phone the same pages as a tab bar at the bottom.
 */
export const Shell = () => {
	const theme = useTheme();
	const { t } = useTranslation();
	const { hostname } = useParams();
	const me = useMe().data;
	const agencyHome = Boolean(me?.agency && !me.client);
	const nav = navFor(hostname, agencyHome);

	return (
		<Box
			minHeight="100vh"
			display="flex"
			flexDirection="column"
			bgcolor={theme.palette.background.default}
		>
			{me?.client && (
				<AgencyBar
					client={me.client.name ?? ""}
					agency={me.name ?? ""}
					home={me.homeTeamId}
					hostname={hostname}
				/>
			)}
			<Header>
				<Logo />
				{!agencyHome && <SiteSwitcher hostname={hostname} />}
				<Nav items={nav} />
				<Stack
					direction="row"
					gap={LAYOUT.SM}
					ml="auto"
					alignItems="center"
				>
					{!agencyHome && (
						<Box display={{ xs: "none", md: "block" }}>
							<Button
								variant="outlined"
								component={RouterLink}
								to="/beacon/add"
							>
								{t("saas.beacon.nav.addWebsite")}
							</Button>
						</Box>
					)}
					<AccountMenu />
				</Stack>
			</Header>
			<Container
				component="main"
				maxWidth="lg"
				sx={{ flex: 1 }}
			>
				<Stack
					gap={LAYOUT.XL}
					py={{ xs: LAYOUT.MD, md: LAYOUT.XXL }}
				>
					<Outlet />
				</Stack>
			</Container>
			<Nav
				items={nav}
				phone
			/>
		</Box>
	);
};

const Header = ({ children }: { children: ReactNode }) => {
	const theme = useTheme();
	return (
		<Box
			bgcolor={theme.palette.background.paper}
			borderBottom={`1px solid ${theme.palette.divider}`}
		>
			<Stack
				component={Container}
				maxWidth="lg"
				direction="row"
				alignItems="center"
				gap={{ xs: LAYOUT.SM, md: LAYOUT.XL }}
				py={{ xs: LAYOUT.SM, md: LAYOUT.MD }}
			>
				{children}
			</Stack>
		</Box>
	);
};
