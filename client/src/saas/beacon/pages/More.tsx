import { Link as RouterLink, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import ButtonBase from "@mui/material/ButtonBase";
import { Icon } from "@/Components/design-elements";
import { ChevronRight } from "lucide-react";
import { useSignOut } from "@/saas/beacon/account";
import { useAddWebsite } from "@/saas/beacon/api";
import { Card, PageHead, Row } from "@/saas/beacon/ui";

// A phone's More tab: the pages its tab bar has no room for
export const More = () => {
	const { t } = useTranslation();
	const { hostname = "" } = useParams();
	const signOut = useSignOut();
	const addWebsite = useAddWebsite();
	const link = (to: string, title: string, note?: string) => (
		<ButtonBase
			component={RouterLink}
			to={to}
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
				{link(
					`/beacon/${hostname}/pagespeed`,
					t("saas.beacon.nav.pagespeed"),
					t("saas.beacon.more.pagespeedNote")
				)}
				{link(
					`/beacon/${hostname}/google`,
					t("saas.beacon.nav.google"),
					t("saas.beacon.more.googleNote")
				)}
				{link(
					`/beacon/${hostname}/settings`,
					t("saas.beacon.nav.settings"),
					t("saas.beacon.more.settingsNote")
				)}
				{link("/beacon/websites", t("saas.beacon.nav.allWebsites"))}
				<ButtonBase
					disabled={addWebsite.loading}
					onClick={addWebsite.add}
					sx={{ display: "block", textAlign: "left" }}
				>
					<Row
						title={t("saas.beacon.nav.addWebsite")}
						note={t("saas.beacon.more.addNote")}
					>
						<Icon icon={ChevronRight} />
					</Row>
				</ButtonBase>
			</Card>
			<Card title={t("saas.beacon.more.account")}>
				<ButtonBase
					onClick={signOut}
					sx={{ display: "block", textAlign: "left" }}
				>
					<Row title={t("saas.beacon.nav.signOut")}>
						<Icon icon={ChevronRight} />
					</Row>
				</ButtonBase>
			</Card>
		</>
	);
};
