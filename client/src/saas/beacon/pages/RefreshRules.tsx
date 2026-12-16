import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import { useTheme } from "@mui/material/styles";
import Stack from "@mui/material/Stack";
import { LAYOUT } from "@/Utils/Theme/constants";
import { TextField } from "@/Components/inputs";
import { usePatch } from "@/Hooks/UseApi";
import { siteApi, useSiteData, type BeaconSite } from "@/saas/beacon/api";
import { Card, Note, PageHead, Row } from "@/saas/beacon/ui";

type Rule = { prefix: string; hours: number };
const HOURS = { min: 1, max: 8760 }; // Beacon's limits: an hour to a year
const MAX_RULES = 100; // the server's limit
const DEFAULT_HOURS = 24;

const Hours = ({
	value,
	label,
	onChange,
}: {
	value: number;
	label: string;
	onChange: (hours: number) => void;
}) => {
	const theme = useTheme();
	return (
		<Box
			flex="none"
			width={theme.spacing(LAYOUT.XXL * 3)}
		>
			<TextField
				type="number"
				required
				value={value}
				// kept in range here: saving is a button, not a form, so the browser never checks min and max
				onChange={(e) =>
					onChange(Math.min(HOURS.max, Math.max(HOURS.min, Number(e.target.value))))
				}
				slotProps={{ htmlInput: { ...HOURS, "aria-label": label } }}
			/>
		</Box>
	);
};

// How often Beacon renders a client website's pages again: a default, and rules by path that override it
export const RefreshRules = () => {
	const { t } = useTranslation();
	const navigate = useNavigate();
	const { hostname = "" } = useParams();
	const { data: site } = useSiteData<BeaconSite>(hostname, "");
	const { patch, loading } = usePatch();
	const [hours, setHours] = useState(DEFAULT_HOURS);
	const [rules, setRules] = useState<Rule[]>([]);
	const [loaded, setLoaded] = useState(false);
	// copied once: a later reload of the site (the network coming back) must not wipe edits not yet saved
	useEffect(() => {
		if (!site?.recache || loaded) return;
		setHours(site.recache.hours);
		setRules(site.recache.rules);
		setLoaded(true);
	}, [site, loaded]);
	const change = (i: number, rule: Partial<Rule>) =>
		setRules(rules.map((r, j) => (i === j ? { ...r, ...rule } : r)));
	const save = async () => {
		const recache = { hours, rules: rules.filter((r) => r.prefix.startsWith("/")) };
		if (await patch(siteApi(hostname), { recache }))
			navigate(`/beacon/${hostname}/tools`);
	};

	return (
		<>
			<PageHead
				title={t("saas.beacon.rules.title")}
				sub={t("saas.beacon.rules.lead", { hostname })}
			/>
			<Card
				scroll
				title={t("saas.beacon.rules.schedule")}
			>
				<Row
					title={t("saas.beacon.rules.default")}
					note={t("saas.beacon.rules.defaultNote")}
				>
					<Hours
						value={hours}
						label={t("saas.beacon.rules.hours")}
						onChange={setHours}
					/>
				</Row>
				{rules.map((rule, i) => (
					<Stack
						key={i}
						direction={{ xs: "column", sm: "row" }}
						gap={LAYOUT.XS}
						alignItems={{ sm: "center" }}
					>
						<TextField
							required
							value={rule.prefix}
							placeholder={t("saas.beacon.rules.prefix")}
							onChange={(e) => change(i, { prefix: e.target.value })}
							slotProps={{
								htmlInput: {
									pattern: "/.*",
									"aria-label": t("saas.beacon.rules.prefix"),
								},
							}}
						/>
						<Hours
							value={rule.hours}
							label={t("saas.beacon.rules.hours")}
							onChange={(h) => change(i, { hours: h })}
						/>
						<Button
							variant="outlined"
							onClick={() => setRules(rules.filter((_, j) => j !== i))}
						>
							{t("saas.beacon.rules.remove")}
						</Button>
					</Stack>
				))}
				<Stack
					direction="row"
					gap={LAYOUT.XS}
				>
					<Button
						variant="outlined"
						disabled={rules.length >= MAX_RULES}
						onClick={() => setRules([...rules, { prefix: "/", hours: DEFAULT_HOURS }])}
					>
						{t("saas.beacon.rules.add")}
					</Button>
					<Button
						variant="contained"
						// not before the site's rules load: saving the defaults would replace them
						disabled={loading || !site}
						onClick={save}
					>
						{t("saas.beacon.rules.save")}
					</Button>
				</Stack>
				<Note>{t("saas.beacon.rules.note")}</Note>
			</Card>
		</>
	);
};
