import { useState } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Typography from "@mui/material/Typography";
import { useFormatDate } from "@/Hooks/useFormatDate";
import { PLACEHOLDER } from "@/Utils/FormatUtils";
import type { CheckAudits } from "@/Types/Check";
import { usePageSpeed, useSites } from "@/saas/beacon/api";
import { ScoreChip, ScoreTrend } from "@/saas/beacon/pagespeed";
import { CATEGORIES, latestOf } from "@/saas/beacon/status";
import {
	Card,
	DataTable,
	Grid,
	Kpi,
	Note,
	PageHead,
	RangePicker,
	RANGES,
	type Range,
} from "@/saas/beacon/ui";

// The lab measurements Checkmate keeps from each Lighthouse run; TBT stands in for INP, which needs real visitors
const AUDITS = [
	"lcp",
	"cls",
	"tbt",
	"fcp",
	"si",
] as const satisfies readonly (keyof CheckAudits)[];

// How fast the home page loads and how well it is built, from the site's PageSpeed monitor
export const PageSpeed = () => {
	const { t } = useTranslation();
	const formatDate = useFormatDate();
	const { hostname = "" } = useParams();
	const [range, setRange] = useState<Range>(RANGES[1]);
	const site = useSites().data?.find((s) => s.hostname === hostname);
	const { data } = usePageSpeed(site?.pagespeedMonitorId, range);
	const latest = latestOf(data);
	const strategy = t(
		`saas.beacon.pagespeed.strategy.${data?.monitorData.monitor.strategy ?? "mobile"}`
	);
	const lead = t("saas.beacon.pagespeed.lead", { hostname, strategy });

	if (!latest)
		return (
			<>
				<PageHead
					title={t("saas.beacon.pagespeed.title")}
					sub={lead}
				/>
				<Card title={t("saas.beacon.pagespeed.newTitle")}>
					<Typography>
						{t(
							site?.pagespeedMonitorId
								? "saas.beacon.pagespeed.newLead"
								: "saas.beacon.pagespeed.noMonitor"
						)}
					</Typography>
				</Card>
				<Grid>
					{CATEGORIES.map((c) => (
						<Kpi
							key={c}
							label={t(`saas.beacon.pagespeed.${c}`)}
							value={null}
							note={t("saas.beacon.pagespeed.notMeasured")}
						/>
					))}
				</Grid>
			</>
		);

	const checks = data?.monitorData.groupedChecks ?? [];
	return (
		<>
			<PageHead
				title={t("saas.beacon.pagespeed.title")}
				sub={`${lead} ${t("saas.beacon.pagespeed.checked", { when: formatDate(latest.createdAt, "dateTimeShort") })}`}
				actions={
					<RangePicker
						value={range}
						onChange={setRange}
					/>
				}
			/>
			<Grid>
				{CATEGORIES.map((c) => {
					const score = latest[c] ?? 0;
					return (
						<Kpi
							key={c}
							label={t(`saas.beacon.pagespeed.${c}`)}
							value={t("saas.beacon.pagespeed.outOf", { score: Math.round(score) })}
							note={<ScoreChip score={score} />}
						/>
					);
				})}
			</Grid>
			<Card title={t("saas.beacon.pagespeed.measurements")}>
				<DataTable
					rows={AUDITS.filter((a) => latest.audits?.[a])}
					rowKey={(a) => a}
					columns={[
						{
							label: t("saas.beacon.pagespeed.measurement"),
							cell: (a) => t(`saas.beacon.pagespeed.audit.${a}.name`),
						},
						{
							label: t("saas.beacon.pagespeed.result"),
							cell: (a) => latest.audits?.[a]?.displayValue ?? PLACEHOLDER,
						},
						{
							label: t("saas.beacon.pagespeed.rating"),
							cell: (a) => <ScoreChip score={(latest.audits?.[a]?.score ?? 0) * 100} />,
						},
						{
							label: t("saas.beacon.pagespeed.meaning"),
							cell: (a) => t(`saas.beacon.pagespeed.audit.${a}.meaning`),
							phone: false,
						},
					]}
				/>
				<Note>{t("saas.beacon.pagespeed.labNote")}</Note>
			</Card>
			<Card title={t("saas.beacon.pagespeed.overTime")}>
				<Note>{t("saas.beacon.pagespeed.overTimeNote")}</Note>
				<Grid>
					{CATEGORIES.map((c) => (
						<ScoreTrend
							key={c}
							category={c}
							checks={checks}
							now={latest[c]}
						/>
					))}
				</Grid>
			</Card>
		</>
	);
};
