import { Link as RouterLink, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import ButtonBase from "@mui/material/ButtonBase";
import { Icon } from "@/Components/design-elements";
import { ChevronRight } from "lucide-react";
import { useSignOut } from "@/saas/beacon/account";
import { useAddWebsite } from "@/saas/beacon/api";
import { navFor } from "@/saas/beacon/navItems";
import { Card, PageHead, Row } from "@/saas/beacon/ui";

// A phone's More tab: the pages its tab bar has no room for (navFor's list), adding a website and signing out
export const More = () => {
	const { t } = useTranslation();
	const { hostname = "" } = useParams();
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
			<Card title={t("saas.beacon.more.account")}>
				{row(t("saas.beacon.nav.signOut"), undefined, { onClick: signOut })}
			</Card>
		</>
	);
};
