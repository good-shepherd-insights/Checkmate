import { useState } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { LAYOUT } from "@/Utils/Theme/constants";
import { useFormatDate } from "@/Hooks/useFormatDate";
import { usePageSpeed, useSites } from "@/saas/beacon/api";
import {
	MetricRow,
	MetricRows,
	ScoreGauges,
	ScoreLegend,
	ScoreTrend,
} from "@/saas/beacon/pagespeed";
import { CATEGORIES, latestOf, METRICS, type Metric } from "@/saas/beacon/status";
import {
	BandMark,
	Card,
	Legend,
	Note,
	PageHead,
	RangePicker,
	RANGES,
	Split,
	type Range,
} from "@/saas/beacon/ui";

const METRIC_ORDER = Object.keys(METRICS) as Metric[];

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
	const scores = (
		<Card
			title={t("saas.beacon.pagespeed.scores")}
			aside={<ScoreLegend />}
		>
			<ScoreGauges latest={latest} />
		</Card>
	);

	if (!latest)
		return (
			<>
				<PageHead
					title={t("saas.beacon.pagespeed.title")}
					sub={lead}
				/>
				{/* One block, so the page's last-child stretch leaves both cards at their own height */}
				<Stack gap={LAYOUT.MD}>
					<Card title={t("saas.beacon.pagespeed.newTitle")}>
						<Typography>
							{t(
								site?.pagespeedMonitorId
									? "saas.beacon.pagespeed.newLead"
									: "saas.beacon.pagespeed.noMonitor"
							)}
						</Typography>
					</Card>
					{scores}
				</Stack>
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
			<Split wide>
				<Stack
					gap={LAYOUT.MD}
					minHeight={0}
				>
					{scores}
					<Card
						scroll
						title={t("saas.beacon.pagespeed.measurements")}
						aside={
							<Legend
								items={[
									...(["good", "needsWork", "poor"] as const).map((band) => ({
										key: band,
										mark: <BandMark band={band} />,
										label: t(`saas.beacon.pagespeed.band.${band}`),
									})),
									{ key: "you", mark: "▾", label: t("saas.beacon.pagespeed.yourPage") },
								]}
							/>
						}
					>
						<MetricRows>
							{METRIC_ORDER.map((m) => {
								const audit = latest.audits?.[m];
								return (
									audit && (
										<MetricRow
											key={m}
											metric={m}
											audit={audit}
										/>
									)
								);
							})}
						</MetricRows>
						<Note>{t("saas.beacon.pagespeed.labNote", { strategy })}</Note>
					</Card>
				</Stack>
				<Card
					scroll
					title={t("saas.beacon.pagespeed.overTime")}
				>
					<Note>{t("saas.beacon.pagespeed.overTimeNote")}</Note>
					{CATEGORIES.map((c) => (
						<ScoreTrend
							key={c}
							category={c}
							checks={checks}
							now={latest[c]}
						/>
					))}
				</Card>
			</Split>
		</>
	);
};
