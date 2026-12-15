import { useState, type ReactNode } from "react";
import { HEADER_LINK_WIDTH, LAYOUT, SPACING } from "@/Utils/Theme/constants";
import { Icon } from "@/Components/design-elements";
import { fontWeights } from "@/Utils/Theme/Palette";
import {
	Link as RouterLink,
	NavLink,
	Outlet,
	useNavigate,
	useParams,
} from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { Trans, useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Avatar from "@mui/material/Avatar";
import ButtonBase from "@mui/material/ButtonBase";
import Divider from "@mui/material/Divider";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import {
	Activity,
	ChevronDown,
	Ellipsis,
	FileText,
	House,
	Bot,
	Users,
	Building2,
} from "lucide-react";
import { clearAuthState } from "@/Features/Auth/authSlice";
import type { RootState } from "@/Types/state";
import { useMe, useSites, useSwitchTeam } from "@/saas/beacon/api";
import mark from "@/saas/beacon/mark.svg";
import "@/saas/beacon/i18n";

type NavItem = { to: string; label: string; icon: typeof House; end?: boolean };

// The pages of one website, and an agency's own pages
const siteNav = (hostname: string): NavItem[] => [
	{ to: `/beacon/${hostname}`, label: "overview", icon: House, end: true },
	{ to: `/beacon/${hostname}/uptime`, label: "uptime", icon: Activity },
	{ to: `/beacon/${hostname}/pages`, label: "pages", icon: FileText },
	{ to: `/beacon/${hostname}/crawlers`, label: "crawlers", icon: Bot },
];
const agencyNav: NavItem[] = [
	{ to: "/beacon/clients", label: "clients", icon: Building2 },
	{ to: "/beacon/team", label: "team", icon: Users },
];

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

// The website menu: every website on the account, all of them at once, or a new one
const SiteSwitcher = ({ hostname }: { hostname?: string }) => {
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
					.filter((s) => s.hostname)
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
				<MenuItem onClick={() => go("/beacon/add")}>
					{t("saas.beacon.nav.addWebsite")}
				</MenuItem>
			</Menu>
		</>
	);
};

const AccountMenu = () => {
	const { t } = useTranslation();
	const dispatch = useDispatch();
	const navigate = useNavigate();
	const user = useSelector((state: RootState) => state.auth.user);
	const [anchor, setAnchor] = useState<HTMLElement | null>(null);
	const initials =
		`${user?.firstName?.[0] ?? ""}${user?.lastName?.[0] ?? ""}`.toUpperCase();
	return (
		<>
			<ButtonBase
				onClick={(e) => setAnchor(e.currentTarget)}
				aria-haspopup="menu"
				aria-label={t("saas.beacon.nav.account")}
				sx={{ borderRadius: "50%" }}
			>
				<Avatar src={user?.avatarImage}>{initials}</Avatar>
			</ButtonBase>
			<Menu
				anchorEl={anchor}
				open={Boolean(anchor)}
				onClose={() => setAnchor(null)}
				anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
				transformOrigin={{ vertical: "top", horizontal: "right" }}
			>
				<MenuItem disabled>{user?.email}</MenuItem>
				<MenuItem
					onClick={() => {
						dispatch(clearAuthState());
						navigate("/login");
					}}
				>
					{t("saas.beacon.nav.signOut")}
				</MenuItem>
			</Menu>
		</>
	);
};

// An agency working in a client's team: who they are viewing, and the way back
const AgencyBar = ({
	client,
	agency,
	home,
	hostname,
}: {
	client: string;
	agency: string;
	home: string;
	hostname?: string;
}) => {
	const { t } = useTranslation();
	const theme = useTheme();
	const switchTeam = useSwitchTeam();
	const link = {
		color: theme.palette.background.paper,
		fontSize: "inherit",
		minHeight: 0,
		p: 0,
		"&:hover": { textDecoration: "underline" },
	};
	return (
		<Stack
			direction="row"
			flexWrap="wrap"
			alignItems="center"
			justifyContent="space-between"
			gap={LAYOUT.XS}
			px={{ xs: LAYOUT.MD, md: LAYOUT.XXL }}
			py={LAYOUT.XS}
			bgcolor={theme.palette.text.primary}
			color={theme.palette.background.paper}
		>
			<Typography fontSize="inherit">
				<Trans
					i18nKey="saas.beacon.nav.viewing"
					values={{ client, agency }}
					components={{ b: <b /> }}
				/>
			</Typography>
			<Stack
				direction="row"
				gap={LAYOUT.MD}
			>
				{hostname && (
					<Button
						component={RouterLink}
						to={`/beacon/${hostname}/tools`}
						sx={link}
					>
						{t("saas.beacon.nav.siteTools")}
					</Button>
				)}
				<Button
					component={RouterLink}
					to="/dashboard"
					sx={link}
				>
					{t("saas.beacon.nav.monitoring")}
				</Button>
				<Button
					onClick={() => switchTeam(home, "/beacon/clients")}
					sx={link}
				>
					{t("saas.beacon.nav.backToClients")}
				</Button>
			</Stack>
		</Stack>
	);
};

const TopLink = ({ item }: { item: NavItem }) => {
	const { t } = useTranslation();
	const theme = useTheme();
	return (
		<Box
			component={NavLink}
			to={item.to}
			end={item.end}
			px={LAYOUT.MD}
			py={LAYOUT.XS}
			borderRadius={`${theme.shape.borderRadius}px`}
			color={theme.palette.text.secondary}
			fontWeight={fontWeights.medium}
			sx={{
				textDecoration: "none",
				"&.active": {
					color: theme.palette.text.primary,
					fontWeight: fontWeights.semibold,
					bgcolor: theme.palette.action.selected,
				},
			}}
		>
			{t(`saas.beacon.nav.${item.label}`)}
		</Box>
	);
};

// A phone's tab bar: the same pages, at the bottom
const TabLink = ({ item }: { item: NavItem }) => {
	const { t } = useTranslation();
	const theme = useTheme();
	return (
		<Box
			component={NavLink}
			to={item.to}
			end={item.end}
			flex={1}
			display="flex"
			flexDirection="column"
			alignItems="center"
			gap={LAYOUT.XXS}
			py={LAYOUT.XS}
			color={theme.palette.text.secondary}
			fontSize={theme.typography.body2.fontSize}
			sx={{
				textDecoration: "none",
				"&.active": {
					color: theme.palette.text.primary,
					fontWeight: fontWeights.semibold,
				},
				"&.active svg": { bgcolor: theme.palette.action.selected },
			}}
		>
			<Box
				component={Icon}
				icon={item.icon}
				px={LAYOUT.SM}
				py={SPACING.SM}
				boxSizing="content-box"
				borderRadius={theme.spacing(LAYOUT.MD)}
			/>
			{t(`saas.beacon.nav.${item.label}`)}
		</Box>
	);
};

const Bar = ({ children }: { children: ReactNode }) => {
	const theme = useTheme();
	return (
		<Box
			bgcolor={theme.palette.background.paper}
			borderBottom={`1px solid ${theme.palette.divider}`}
		>
			<Stack
				direction="row"
				alignItems="center"
				gap={{ xs: LAYOUT.SM, md: LAYOUT.XL }}
				px={{ xs: LAYOUT.MD, md: LAYOUT.XXL }}
				py={{ xs: LAYOUT.SM, md: LAYOUT.MD }}
				maxWidth={theme.breakpoints.values.xl}
				mx="auto"
			>
				{children}
			</Stack>
		</Box>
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
	const isAgencyHome = Boolean(me?.agency && !me.client);
	const nav = isAgencyHome
		? agencyNav
		: hostname
			? [
					...siteNav(hostname),
					{ to: `/beacon/${hostname}/settings`, label: "settings", icon: Ellipsis },
				]
			: [];
	const tabs = isAgencyHome
		? agencyNav
		: hostname
			? [...siteNav(hostname), { to: "/beacon/more", label: "more", icon: Ellipsis }]
			: [];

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
			<Bar>
				<Logo />
				{!isAgencyHome && <SiteSwitcher hostname={hostname} />}
				<Stack
					component="nav"
					aria-label={t("saas.beacon.nav.label")}
					direction="row"
					gap={LAYOUT.XXS}
					display={{ xs: "none", md: "flex" }}
					flex={1}
				>
					{nav.map((item) => (
						<TopLink
							key={item.to}
							item={item}
						/>
					))}
				</Stack>
				<Stack
					direction="row"
					gap={LAYOUT.SM}
					ml="auto"
					alignItems="center"
					display={{ xs: "none", md: "flex" }}
				>
					{!isAgencyHome && (
						<Button
							variant="outlined"
							component={RouterLink}
							to="/beacon/add"
						>
							{t("saas.beacon.nav.addWebsite")}
						</Button>
					)}
					<AccountMenu />
				</Stack>
			</Bar>
			<Stack
				component="main"
				flex={1}
				width="100%"
				gap={LAYOUT.XL}
				px={{ xs: LAYOUT.MD, md: LAYOUT.XXL }}
				py={{ xs: LAYOUT.MD, md: LAYOUT.XXL }}
				maxWidth={theme.breakpoints.values.xl}
				mx="auto"
			>
				<Outlet />
			</Stack>
			{tabs.length > 0 && (
				<Stack
					component="nav"
					aria-label={t("saas.beacon.nav.label")}
					direction="row"
					display={{ xs: "flex", md: "none" }}
					position="sticky"
					bottom={0}
					bgcolor={theme.palette.background.paper}
					borderTop={`1px solid ${theme.palette.divider}`}
					zIndex={theme.zIndex.appBar}
				>
					{tabs.map((item) => (
						<TabLink
							key={item.to}
							item={item}
						/>
					))}
				</Stack>
			)}
		</Box>
	);
};
