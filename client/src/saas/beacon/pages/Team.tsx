import { useTranslation } from "react-i18next";
import { useMe } from "@/saas/beacon/api";
import { TeamCard } from "@/saas/beacon/team";
import { PageHead } from "@/saas/beacon/ui";

// An agency's own people, who manage every client
export const Team = () => {
	const { t } = useTranslation();
	const agency = useMe().data?.name ?? "";
	return (
		<>
			<PageHead
				title={t("saas.beacon.team.title")}
				sub={t("saas.beacon.team.lead", { agency })}
			/>
			<TeamCard
				title={t("saas.beacon.team.people")}
				chooseRole
			/>
		</>
	);
};
