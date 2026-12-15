import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import { fontWeights } from "@/Utils/Theme/Palette";
import { alpha, useTheme, type Theme } from "@mui/material/styles";
import { useTranslation } from "react-i18next";
import { PLACEHOLDER } from "@/Utils/FormatUtils";
import { BADGE_HEIGHT, LAYOUT, SPACING, STATUS_DOT_SIZE } from "@/Utils/Theme/constants";
import { BAND_TONE, scoreBand, type Band } from "@/saas/beacon/status";

// Beacon's building blocks: one card, one KPI, one status chip, one table. Every screen is made of these and the
// theme, on a phone too (the same components, laid out by breakpoint). Numbers in sx are theme spacing units.

export const Card = ({
	title,
	aside,
	scroll = false,
	children,
}: {
	title?: ReactNode;
	aside?: ReactNode;
	// On a desktop the card keeps the height its row gives it and its body scrolls (a table's header stays put)
	scroll?: boolean;
	children?: ReactNode;
}) => (
	<Stack
		component={Paper}
		p={{ xs: LAYOUT.MD, md: LAYOUT.XL }}
		gap={LAYOUT.SM}
		minWidth={0}
		minHeight={0}
	>
		{(title || aside) && (
			<Stack
				direction="row"
				justifyContent="space-between"
				alignItems="baseline"
				flexWrap="wrap"
				gap={LAYOUT.SM}
				flex="none"
			>
				{title && <Typography variant="h2">{title}</Typography>}
				{aside}
			</Stack>
		)}
		{scroll ? (
			<Stack
				gap={LAYOUT.SM}
				flex={1}
				minHeight={0}
				overflow={{ md: "auto" }}
			>
				{children}
			</Stack>
		) : (
			children
		)}
	</Stack>
);

/**
 * A page's body. On a desktop it fills the window under the header and never scrolls: its last row takes the
 * height left, and scrolling cards in it scroll inside. A phone scrolls the page as usual.
 */
export const Page = ({ children }: { children: ReactNode }) => (
	<Stack
		gap={LAYOUT.MD}
		py={{ xs: LAYOUT.MD, md: LAYOUT.LG }}
		height="100%"
		sx={{
			"& > *": { flexShrink: 0 },
			"& > :last-child": { md: { flex: 1, minHeight: 0 } },
		}}
	>
		{children}
	</Stack>
);

export const PageHead = ({
	title,
	sub,
	actions,
}: {
	title: ReactNode;
	sub?: ReactNode;
	actions?: ReactNode;
}) => (
	<Stack
		direction="row"
		flexWrap="wrap"
		justifyContent="space-between"
		alignItems="flex-end"
		gap={LAYOUT.MD}
	>
		<Stack
			gap={LAYOUT.XS}
			minWidth={0}
		>
			<Typography
				variant="h1"
				sx={{ overflowWrap: "anywhere" }}
			>
				{title}
			</Typography>
			{sub && (
				<Typography
					variant="subtitle1"
					component="div"
					display="flex"
					alignItems="center"
					gap={LAYOUT.XS}
				>
					{sub}
				</Typography>
			)}
		</Stack>
		{actions && (
			<Stack
				direction="row"
				flexWrap="wrap"
				gap={LAYOUT.XS}
			>
				{actions}
			</Stack>
		)}
	</Stack>
);

// Columns that fit: four KPIs across on a desktop, two on a phone
export const Grid = ({
	columns = 4,
	children,
}: {
	columns?: 1 | 2 | 3 | 4;
	children: ReactNode;
}) => (
	<Box
		display="grid"
		gap={LAYOUT.MD}
		gridTemplateColumns={{
			// Only the four KPIs pair up on a phone; card grids stack
			xs: columns === 4 ? "repeat(2, minmax(0, 1fr))" : "1fr",
			md: `repeat(${columns}, minmax(0, 1fr))`,
		}}
		gridAutoRows={{ md: "minmax(0, 1fr)" }}
	>
		{children}
	</Box>
);

// Two cards side by side on a desktop (wide: the first spans two of three columns), stacked on a phone
export const Split = ({
	wide = false,
	children,
}: {
	wide?: boolean;
	children: ReactNode;
}) => (
	<Box
		display="grid"
		gap={LAYOUT.MD}
		gridTemplateColumns={{
			xs: "minmax(0, 1fr)",
			md: wide ? "minmax(0, 2fr) minmax(0, 1fr)" : "repeat(2, minmax(0, 1fr))",
		}}
		gridAutoRows={{ md: "minmax(0, 1fr)" }}
	>
		{children}
	</Box>
);

export const Kpi = ({
	label,
	value,
	note,
}: {
	label: string;
	value: ReactNode;
	note?: ReactNode;
}) => (
	<Stack
		component={Paper}
		p={{ xs: LAYOUT.MD, md: LAYOUT.LG }}
		gap={LAYOUT.XS}
	>
		<Typography variant="body2">{label}</Typography>
		<Typography variant="h3">{value ?? PLACEHOLDER}</Typography>
		{note && (
			<Typography
				variant="body2"
				component="div"
			>
				{note}
			</Typography>
		)}
	</Stack>
);

export type Tone = "up" | "down" | "attention" | "quiet";
const SIGNAL = {
	up: "success",
	down: "error",
	attention: "warning",
	quiet: "neutral",
} as const;
const toneOf = (theme: Theme, tone: Tone) => theme.palette.signal[SIGNAL[tone]];

// Status is never colour alone: always the word, and a dot
export const Chip = ({ tone, children }: { tone: Tone; children: ReactNode }) => {
	const theme = useTheme();
	const c = toneOf(theme, tone);
	return (
		<Box
			component="span"
			display="inline-flex"
			alignItems="center"
			gap={LAYOUT.XXS}
			px={LAYOUT.XS}
			py={SPACING.SM}
			borderRadius={`${theme.shape.borderRadius}px`}
			bgcolor={c.bg}
			color={c.text}
			fontWeight={fontWeights.medium}
			whiteSpace="nowrap"
			fontSize={theme.typography.body2.fontSize}
		>
			<Dot tone={tone} />
			{children}
		</Box>
	);
};

// A status dot in a tone's colour, or a chart series' colour (a legend)
export const Dot = ({ tone, colour }: { tone?: Tone; colour?: string }) => {
	const theme = useTheme();
	return (
		<Box
			component="span"
			width={STATUS_DOT_SIZE}
			height={STATUS_DOT_SIZE}
			borderRadius="50%"
			bgcolor={colour ?? toneOf(theme, tone ?? "quiet").mark}
			flex="none"
		/>
	);
};

export const RANGES = [
	{ days: 7, key: "days7", checkmate: "week" },
	{ days: 30, key: "days30", checkmate: "month" },
	{ days: 365, key: "year", checkmate: "year" },
] as const;
export type Range = (typeof RANGES)[number];

// A row of buttons of which one is on: the date range, a list's filter
export const Segmented = <T,>({
	label,
	options,
	value,
	onChange,
}: {
	label: string;
	options: { value: T; label: string }[];
	value: T;
	onChange: (value: T) => void;
}) => (
	<Box
		display="grid"
		gridTemplateColumns={{
			xs: `repeat(${options.length}, 1fr)`,
			md: `repeat(${options.length}, auto)`,
		}}
		gap={LAYOUT.XS}
		role="group"
		aria-label={label}
		width={{ xs: "100%", md: "auto" }}
	>
		{options.map((o) => (
			<Button
				key={o.label}
				variant="outlined"
				aria-pressed={o.value === value}
				onClick={() => onChange(o.value)}
				sx={{ whiteSpace: "nowrap" }}
			>
				{o.label}
			</Button>
		))}
	</Box>
);

export const RangePicker = ({
	value,
	onChange,
}: {
	value: Range;
	onChange: (r: Range) => void;
}) => {
	const { t } = useTranslation();
	return (
		<Segmented
			label={t("saas.beacon.range.label")}
			options={RANGES.map((r) => ({
				value: r as Range,
				label: t(`saas.beacon.range.${r.key}`),
			}))}
			value={value}
			onChange={onChange}
		/>
	);
};

// A column: phone: false leaves it out on a phone, where the table keeps only what fits
export type Column<R> = {
	label: string;
	cell: (row: R) => ReactNode;
	align?: "right";
	phone?: boolean;
};

export const DataTable = <R,>({
	columns,
	rows,
	rowKey,
}: {
	columns: Column<R>[];
	rows: R[];
	rowKey: (row: R) => string;
}) => {
	const theme = useTheme();
	const display = (c: Column<R>) =>
		c.phone === false ? { xs: "none", md: "table-cell" } : undefined;
	return (
		<Box
			overflow="auto"
			flex={{ md: "0 1 auto" }}
			minHeight={0}
		>
			<Table
				size="small"
				stickyHeader
				sx={{
					"& th": {
						bgcolor: theme.palette.background.paper,
						color: theme.palette.text.secondary,
						fontWeight: fontWeights.medium,
						borderBottom: `1px solid ${theme.palette.text.primary}`,
						whiteSpace: "nowrap",
					},
					"& td": {
						borderBottom: `1px solid ${theme.palette.neutral.rowDivider}`,
						py: LAYOUT.XS_PLUS,
					},
					"& tr:last-of-type td": { borderBottom: "none" },
				}}
			>
				<TableHead>
					<TableRow>
						{columns.map((c) => (
							<TableCell
								key={c.label}
								align={c.align}
								sx={{ display: display(c) }}
							>
								{c.label}
							</TableCell>
						))}
					</TableRow>
				</TableHead>
				<TableBody>
					{rows.map((row) => (
						<TableRow key={rowKey(row)}>
							{columns.map((c) => (
								<TableCell
									key={c.label}
									align={c.align}
									sx={{ display: display(c) }}
								>
									{c.cell(row)}
								</TableCell>
							))}
						</TableRow>
					))}
				</TableBody>
			</Table>
		</Box>
	);
};

// A checklist row: done, in progress or not yet
export const Step = ({
	state,
	title,
	note,
}: {
	state: "done" | "now" | "todo";
	title: string;
	note?: ReactNode;
}) => {
	const theme = useTheme();
	const { t } = useTranslation();
	const look =
		state === "done"
			? { bgcolor: theme.palette.success.main, color: theme.palette.success.contrastText }
			: state === "now"
				? {
						border: `2px solid ${theme.palette.signal.info.mark}`,
						color: theme.palette.signal.info.mark,
					}
				: { bgcolor: theme.palette.secondary.main, color: theme.palette.text.secondary };
	return (
		<Stack
			direction="row"
			gap={LAYOUT.SM}
			alignItems="flex-start"
		>
			<Box
				aria-label={t(`saas.beacon.step.${state}`)}
				role="img"
				width={BADGE_HEIGHT}
				height={BADGE_HEIGHT}
				flex="none"
				borderRadius="50%"
				display="flex"
				alignItems="center"
				justifyContent="center"
				{...look}
			>
				✓
			</Box>
			<Stack gap={SPACING.SM}>
				<Typography fontWeight={fontWeights.semibold}>{title}</Typography>
				{note && <Typography variant="body2">{note}</Typography>}
			</Stack>
		</Stack>
	);
};

// A settings or menu row: what it is on the left, its control on the right
export const Row = ({
	title,
	note,
	children,
}: {
	title: string;
	note?: ReactNode;
	children?: ReactNode;
}) => {
	const theme = useTheme();
	return (
		<Stack
			direction="row"
			alignItems="center"
			justifyContent="space-between"
			gap={LAYOUT.MD}
			py={LAYOUT.XS}
			borderBottom={`1px solid ${theme.palette.divider}`}
		>
			<Stack
				gap={SPACING.SM}
				minWidth={0}
			>
				<Typography fontWeight={fontWeights.medium}>{title}</Typography>
				{note && (
					<Typography
						variant="body2"
						sx={{ overflowWrap: "anywhere" }}
					>
						{note}
					</Typography>
				)}
			</Stack>
			{children}
		</Stack>
	);
};

export const Note = ({ children }: { children: ReactNode }) => (
	<Typography variant="body2">{children}</Typography>
);

// A legend: each item's mark (a Dot, a BandMark) and its words
export const Legend = ({
	items,
}: {
	items: { key: string; mark: ReactNode; label: string }[];
}) => (
	<Stack
		direction="row"
		flexWrap="wrap"
		gap={LAYOUT.MD}
	>
		{items.map((item) => (
			<Stack
				key={item.key}
				direction="row"
				alignItems="center"
				gap={LAYOUT.XXS}
			>
				{item.mark}
				<Typography variant="body2">{item.label}</Typography>
			</Stack>
		))}
	</Stack>
);

const MARK = 10; // a band mark's box, as on Google's PageSpeed report

// Google's band shapes: a circle for Good, a square for Needs improvement, a triangle for Poor
export const BandMark = ({ band }: { band: Band }) => {
	const theme = useTheme();
	const c = toneOf(theme, BAND_TONE[band]);
	return (
		<svg
			width={MARK}
			height={MARK}
			viewBox="0 0 10 10"
			aria-hidden="true"
			style={{ flex: "none" }}
		>
			{band === "good" && (
				<circle
					cx="5"
					cy="5"
					r="5"
					fill={c.mark}
				/>
			)}
			{band === "needsWork" && (
				<rect
					x="0.5"
					y="0.5"
					width="9"
					height="9"
					fill={c.bg}
					stroke={c.mark}
				/>
			)}
			{band === "poor" && (
				<path
					d="M5 0.6 9.6 9.4H0.4z"
					fill={c.mark}
				/>
			)}
		</svg>
	);
};

// A band in words, with its shape: never colour alone
export const BandLabel = ({ band }: { band: Band }) => {
	const theme = useTheme();
	const { t } = useTranslation();
	return (
		<Box
			component="span"
			display="inline-flex"
			alignItems="center"
			gap={LAYOUT.XXS}
			color={toneOf(theme, BAND_TONE[band]).text}
			fontWeight={fontWeights.medium}
			fontSize={theme.typography.body2.fontSize}
			whiteSpace="nowrap"
		>
			<BandMark band={band} />
			{t(`saas.beacon.pagespeed.band.${band}`)}
		</Box>
	);
};

const GAUGE = { size: 72, compact: 56, stroke: 6 };

// A score out of 100 as a ring in its band's colour, Google style; dashed and empty before the first test
export const ScoreGauge = ({
	score,
	compact = false,
}: {
	score?: number;
	compact?: boolean;
}) => {
	const theme = useTheme();
	const size = compact ? GAUGE.compact : GAUGE.size;
	const r = (size - GAUGE.stroke) / 2;
	const round = 2 * Math.PI * r;
	const band = score === undefined ? null : BAND_TONE[scoreBand(score)];
	const c = band && toneOf(theme, band);
	return (
		<svg
			width={size}
			height={size}
			viewBox={`0 0 ${size} ${size}`}
			aria-hidden="true"
		>
			<circle
				cx={size / 2}
				cy={size / 2}
				r={r}
				fill={c ? c.bg : "none"}
				stroke={theme.palette.divider}
				strokeWidth={GAUGE.stroke}
				strokeDasharray={c ? undefined : "2 3"}
			/>
			{c && score !== undefined && (
				<circle
					cx={size / 2}
					cy={size / 2}
					r={r}
					fill="none"
					stroke={c.mark}
					strokeWidth={GAUGE.stroke}
					strokeLinecap="round"
					strokeDasharray={`${(score / 100) * round} ${round}`}
					transform={`rotate(-90 ${size / 2} ${size / 2})`}
				/>
			)}
			<text
				x="50%"
				y="50%"
				dy=".35em"
				textAnchor="middle"
				fontFamily={theme.typography.h3.fontFamily}
				fontWeight={theme.typography.h3.fontWeight}
				fontSize={compact ? theme.typography.h2.fontSize : theme.typography.h3.fontSize}
				fill={theme.palette.text.primary}
			>
				{score === undefined ? PLACEHOLDER : Math.round(score)}
			</text>
		</svg>
	);
};

const BAR = { height: 8, poorReach: 1.6, marker: 6 }; // the bar runs to 1.6 times the poor threshold, as on Google's report

// Where a measurement sits against its Good and Poor thresholds: three segments, a marker, the two thresholds
export const ThresholdBar = ({
	value,
	good,
	poor,
	format,
}: {
	value: number;
	good: number;
	poor: number;
	format: (n: number) => string;
}) => {
	const theme = useTheme();
	const max = poor * BAR.poorReach;
	const at = (n: number) => `${Math.min(100, (n / max) * 100)}%`;
	const okay = toneOf(theme, "up");
	const attention = toneOf(theme, "attention");
	const segment = { height: BAR.height, borderRadius: `${theme.shape.borderRadius}px` };
	return (
		<Box
			position="relative"
			pt={LAYOUT.SM}
			aria-hidden="true"
		>
			<Stack
				direction="row"
				gap={SPACING.SM}
			>
				<Box
					{...segment}
					width={at(good)}
					bgcolor={okay.mark}
				/>
				<Box
					{...segment}
					width={`calc(${at(poor)} - ${at(good)})`}
					bgcolor={attention.bg}
					border={`1px solid ${alpha(attention.mark, 0.45)}`}
				/>
				<Box
					{...segment}
					flex={1}
					bgcolor={attention.mark}
				/>
			</Stack>
			<Box
				position="absolute"
				top={0}
				left={at(value)}
				width={0}
				height={0}
				borderLeft={`${BAR.marker}px solid transparent`}
				borderRight={`${BAR.marker}px solid transparent`}
				borderTop={`${BAR.height}px solid ${theme.palette.text.primary}`}
				sx={{ transform: "translateX(-50%)" }}
			/>
			<Box
				position="relative"
				height={theme.typography.body2.fontSize}
				mt={LAYOUT.XXS}
			>
				{[good, poor].map((n) => (
					<Typography
						key={n}
						variant="body2"
						position="absolute"
						left={at(n)}
						sx={{ transform: "translateX(-50%)" }}
					>
						{format(n)}
					</Typography>
				))}
			</Box>
		</Box>
	);
};

// A single card in the middle of the page, for a page that is one form or one message: Welcome, Add client, Remove
export const Narrow = ({
	title,
	children,
}: {
	title: ReactNode;
	children: ReactNode;
}) => (
	<Box
		width="100%"
		maxWidth={{ md: "50%" }}
		mx="auto"
	>
		<Card>
			<Typography
				variant="h1"
				component="h1"
			>
				{title}
			</Typography>
			{children}
		</Card>
	</Box>
);
