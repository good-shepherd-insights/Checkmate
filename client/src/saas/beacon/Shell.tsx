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
import { useAddWebsite, useMe, useSites } from "@/saas/beacon/api";
import { AccountMenu } from "@/saas/beacon/AccountMenu";
import { AgencyBar } from "@/saas/beacon/AgencyBar";
import { Nav } from "@/saas/beacon/Nav";
import { Page } from "@/saas/beacon/ui";
import { navFor, type NavItem } from "@/saas/beacon/navItems";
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
			aria-label={t("saas.beacon.brand")}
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
	const addWebsite = useAddWebsite();
	const { t } = useTranslation();
	const { hostname } = useParams();
	const me = useMe().data;
	const agencyHome = Boolean(me?.agency && !me.client);
	const hasSites = Boolean(useSites().data?.length); // with none, the page itself is the domain box (Welcome)
	const nav = navFor(hostname, agencyHome);

	return (
		<Frame
			nav={nav}
			top={
				<>
					<AgencyBar hostname={hostname} />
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
							{!agencyHome && hasSites && (
								<Box display={{ xs: "none", md: "block" }}>
									<Button
										variant="outlined"
										disabled={addWebsite.loading}
										onClick={() => void addWebsite.add()}
									>
										{t("saas.beacon.nav.addWebsite")}
									</Button>
								</Box>
							)}
							<AccountMenu />
						</Stack>
					</Header>
				</>
			}
		>
			{/* A desktop page fills what is left under the header (see Page); this scrolls only if it cannot fit */}
			<Box
				flex={1}
				minHeight={0}
				overflow={{ md: "auto" }}
				display="flex"
				flexDirection="column"
				sx={{ "& > main": { flex: 1, minHeight: 0 } }}
			>
				<Container
					component="main"
					maxWidth="lg"
				>
					<Page>
						<Outlet />
					</Page>
				</Container>
			</Box>
		</Frame>
	);
};

// Beacon's pages and Checkmate's monitoring screens on a phone: top bar (sticky on a phone), the page, the phone's tab bar
export const Frame = ({
	top,
	nav,
	children,
}: {
	top: ReactNode;
	nav: NavItem[];
	children: ReactNode;
}) => {
	const theme = useTheme();
	return (
		<Box
			minHeight="100vh"
			height={{ md: "100vh" }}
			display="flex"
			flexDirection="column"
			bgcolor={theme.palette.background.default}
		>
			<Box
				position={{ xs: "sticky", md: "static" }}
				top={0}
				zIndex={theme.zIndex.appBar}
			>
				{top}
			</Box>
			{children}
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
