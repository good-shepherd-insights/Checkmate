import { Link as RouterLink, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import ButtonBase from "@mui/material/ButtonBase";
import { Icon } from "@/Components/design-elements";
import { ChevronRight } from "lucide-react";
import { useSignOut } from "@/saas/beacon/account";
import { useAddWebsite, useBackToClients, useMe } from "@/saas/beacon/api";
import { monitoringNav, navFor } from "@/saas/beacon/navItems";
import { getMenu } from "@/Components/sidebar/Menu";
import { useHiddenSections } from "@/saas/useHiddenMonitorTypes";
import type { RootState } from "@/Types/state";
import { Card, PageHead, Row } from "@/saas/beacon/ui";

// A phone's More tab: the pages its tab bar has no room for, adding a website and signing out. On Checkmate's
// monitoring screens the pages are the rest of Checkmate's own menu, as its sidebar shows them.
export const More = ({ monitoring }: { monitoring?: boolean }) => {
	const { t } = useTranslation();
	const { hostname = "" } = useParams();
	const roles = useSelector((state: RootState) => state.auth.user?.role) ?? [];
	const hidden = useHiddenSections();
	const back = useBackToClients();
	const inClient = Boolean(useMe().data?.client); // there the agency bar on top has the way back
	const inTabBar = monitoringNav.map((item) => item.to);
	const signOut = useSignOut();
	const addWebsite = useAddWebsite();
	const row = (
		title: string,
		note: string | undefined,
		go: { to: string } | { onClick: () => void; disabled?: boolean }
	) => (
		<ButtonBase
			key={title}
			{...("to" in go ? { component: RouterLink, to: go.to } : go)}
			sx={{ display: "block", textAlign: "left" }}
		>
			<Row
				title={title}
				note={note}
			>
				<Icon icon={ChevronRight} />
			</Row>
		</ButtonBase>
	);
	return (
		<>
			<PageHead title={t("saas.beacon.nav.more")} />
			{monitoring ? (
				<Card title={t("saas.beacon.more.monitoring")}>
					{getMenu(t, roles)
						.flatMap((group) => group.items)
						.filter(
							(item) => !hidden.has(item.path) && !inTabBar.includes(`/${item.path}`)
						)
						.map((item) => row(item.name, undefined, { to: `/${item.path}` }))}
					{back &&
						!inClient &&
						row(t("saas.beacon.nav.backToClients"), undefined, {
							onClick: () => void back(),
						})}
				</Card>
			) : (
				<Card title={t("saas.beacon.more.website")}>
					{navFor(hostname, false)
						.filter((item) => item.phone !== undefined)
						.map((item) =>
							row(
								t(`saas.beacon.nav.${item.label}`),
								t(`saas.beacon.more.${item.label}Note`),
								item
							)
						)}
					{row(t("saas.beacon.nav.allWebsites"), undefined, { to: "/beacon/websites" })}
					{row(t("saas.beacon.nav.addWebsite"), t("saas.beacon.more.addNote"), {
						onClick: () => void addWebsite.add(),
						disabled: addWebsite.loading,
					})}
				</Card>
			)}
			<Card title={t("saas.beacon.more.account")}>
				{row(t("saas.beacon.nav.signOut"), undefined, { onClick: signOut })}
			</Card>
		</>
	);
};
