import {
	Activity,
	Bot,
	Building2,
	Ellipsis,
	FileText,
	Gauge,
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
export const navFor = (hostname: string | undefined, agencyHome: boolean): NavItem[] => {
	if (agencyHome)
		return [
			{ to: "/beacon/clients", label: "clients", icon: Building2 },
			{ to: "/beacon/team", label: "team", icon: Users },
			{ to: "/dashboard", label: "monitoring", icon: Activity },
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
