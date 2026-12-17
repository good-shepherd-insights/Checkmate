import {
	Activity,
	Bot,
	Building2,
	Ellipsis,
	FileText,
	Gauge,
	Globe,
	LayoutDashboard,
	AlertTriangle,
	Wifi,
	Search,
	House,
	Settings,
	Users,
	type LucideIcon,
} from "lucide-react";

type Link = { to: string; label: string; icon: LucideIcon; end?: boolean };
// phone: what the item becomes in a phone's tab bar, where there is room for fewer; false leaves it to More
export type NavItem = Link & { phone?: Link | false };

/**
 * The one list of Beacon's pages: a website's pages (Settings becomes More on a phone), or an agency's own.
 * The header and the phone's tab bar both render it.
 */
// Checkmate's monitoring screens, as the agency's tab and the bar above a client's pages both link them
export const MONITORING = { to: "/dashboard", label: "monitoring" } as const;

export const navFor = (hostname: string | undefined, agencyHome: boolean): NavItem[] => {
	if (agencyHome)
		return [
			{ to: "/beacon/clients", label: "clients", icon: Building2 },
			{ to: "/beacon/team", label: "team", icon: Users },
			{ ...MONITORING, icon: Activity },
		];
	if (!hostname) return [];
	const site = `/beacon/${hostname}`;
	return [
		{ to: site, label: "overview", icon: House, end: true },
		{ to: `${site}/uptime`, label: "uptime", icon: Activity },
		{ to: `${site}/pagespeed`, label: "pagespeed", icon: Gauge, phone: false },
		{ to: `${site}/pages`, label: "pages", icon: FileText },
		{ to: `${site}/crawlers`, label: "crawlers", icon: Bot },
		{ to: `${site}/google`, label: "google", icon: Search, phone: false },
		{
			to: `${site}/settings`,
			label: "settings",
			icon: Settings,
			phone: { to: `${site}/more`, label: "more", icon: Ellipsis },
		},
	];
};

// The phone's tab bar on Checkmate's monitoring screens; More lists the rest of Checkmate's own menu
export const MONITORING_MORE = "/monitoring/more";
export const monitoringNav: NavItem[] = [
	{ to: "/dashboard", label: "dashboard", icon: LayoutDashboard },
	{ to: "/uptime", label: "uptime", icon: Globe },
	{ to: "/incidents", label: "incidents", icon: AlertTriangle },
	{ to: "/status", label: "status", icon: Wifi },
	{ to: MONITORING_MORE, label: "more", icon: Ellipsis },
];
