import { LAYOUT } from "@/Utils/Theme/constants";
import { useMemo } from "react";
import { createTheme, type Theme } from "@mui/material/styles";
import { fontWeights, lightPalette } from "@/Utils/Theme/Palette";
// eslint-disable-next-line no-restricted-syntax -- builds a theme from Checkmate's, as Theme.ts does; not a component
import { theme as checkmateTheme } from "@/Utils/Theme/Theme";
import { useHosted } from "@/saas/beacon/api";
import { tokens as t } from "@/saas/beacon/tokens";

/**
 * Checkmate's own light theme, with style C's tokens in place of its colours, type and edges. Screens read
 * everything from here (palette, typography variants, spacing), never from tokens.ts.
 * Variants: h1 page title, h2 card title, h3 big number, subtitle1 lead line, body1 body, body2 small muted note.
 */
const beaconTheme = createTheme(
	checkmateTheme("light", {
		...lightPalette,
		primary: { main: t.gold, dark: t.goldHover, contrastText: t.ink },
		secondary: { main: t.quiet, contrastText: t.ink },
		background: { default: t.page, paper: t.paper },
		text: { primary: t.ink, secondary: t.muted, disabled: t.outline },
		divider: t.hairline,
		success: { main: t.up.mark, dark: t.up.text, contrastText: t.paper },
		error: { main: t.down.mark, dark: t.down.text, contrastText: t.paper },
		accent: t.ink,
		action: {
			...lightPalette.action,
			rowHover: t.page,
			controlHover: t.active,
			selected: t.active,
			selectedHover: t.active,
		},
		neutral: {
			...lightPalette.neutral,
			hairline: t.hairline,
			rowDivider: t.rowDivider,
			border: t.outline,
			borderHover: t.ink,
			hoverGreen: t.active,
			selectedGreen: t.active,
			sortedCell: t.page,
		},
		signal: {
			...lightPalette.signal,
			success: { bg: t.up.bg, text: t.up.text, border: t.up.bg, mark: t.up.mark },
			error: { bg: t.down.bg, text: t.down.text, border: t.down.bg, mark: t.down.mark },
			warning: {
				bg: t.attention.bg,
				text: t.attention.text,
				border: t.attention.bg,
				mark: t.attention.mark,
			},
			neutral: { bg: t.quiet, text: t.ink, border: t.quiet, mark: t.outline },
			info: { ...lightPalette.signal.info, mark: t.focus, text: t.focus },
		},
		chart: {
			...lightPalette.chart,
			series: [
				t.series.search,
				t.series.ai,
				t.series.other,
				...lightPalette.chart.series,
			],
		},
	}),
	{
		shape: { borderRadius: t.radius },
		typography: {
			fontFamily: t.sans,
			h1: {
				fontFamily: t.serif,
				fontWeight: t.headingWeight,
				fontSize: t.size.title,
				letterSpacing: "-0.02em",
				lineHeight: 1.1,
			},
			h2: {
				fontFamily: t.serif,
				fontWeight: t.headingWeight,
				fontSize: t.size.cardTitle,
				letterSpacing: "-0.01em",
				lineHeight: 1.3,
			},
			h3: {
				fontFamily: t.serif,
				fontWeight: t.headingWeight,
				fontSize: t.size.number,
				lineHeight: 1.1,
			},
			subtitle1: { fontSize: t.size.lead, color: t.muted, lineHeight: 1.4 },
			body1: { fontSize: t.size.body, lineHeight: 1.5 },
			body2: { fontSize: t.size.note, color: t.muted, lineHeight: 1.4 },
		},
		components: {
			MuiCssBaseline: {
				styleOverrides: {
					body: { fontFeatureSettings: '"tnum" 1' },
					// upstream's useToast cuts every toast to one line with an inline style, so on a phone a refusal loses its instruction
					".Toastify__toast": { whiteSpace: "normal !important" },
				},
			},
			MuiContainer: {
				styleOverrides: {
					// MUI's gutters are 2 and 3 spacing units, meant for 8px spacing; Checkmate's unit is 2px
					root: ({ theme }: { theme: Theme }) => ({
						paddingInline: theme.spacing(LAYOUT.MD),
						[theme.breakpoints.up("md")]: { paddingInline: theme.spacing(LAYOUT.XXL) },
					}),
					maxWidthLg: { "@media (min-width: 1200px)": { maxWidth: t.contentWidth } },
				},
			},
			MuiAvatar: {
				styleOverrides: {
					root: {
						width: t.control,
						height: t.control,
						backgroundColor: t.quiet,
						color: t.ink,
						fontSize: t.size.body,
						fontWeight: fontWeights.semibold,
					},
				},
			},
			MuiPaper: { styleOverrides: { root: { border: "none", boxShadow: t.shadow } } },
			// Checkmate's table hides overflow; wide tables scroll sideways instead of cutting columns
			MuiTableContainer: { styleOverrides: { root: { "&&": { overflowX: "auto" } } } },
			MuiTable: {
				styleOverrides: {
					// Checkmate's table styles its cells in sx; the extra class outranks that, so tables read as style C
					root: {
						"& th.MuiTableCell-head": {
							backgroundColor: t.paper,
							color: t.muted,
							textTransform: "none",
							letterSpacing: "normal",
							fontSize: t.size.note,
							borderBottom: `1px solid ${t.ink}`,
						},
						"& td.MuiTableCell-body": { color: t.ink, fontSize: t.size.body },
					},
				},
			},
			MuiButton: {
				styleOverrides: {
					root: {
						borderRadius: t.radius,
						textTransform: "none",
						boxShadow: "none",
						fontWeight: fontWeights.medium,
						fontSize: t.size.body,
						minHeight: t.control,
					},
					outlined: {
						color: t.ink,
						borderColor: t.outline,
						borderWidth: 1.5,
						backgroundColor: t.paper,
						"&:hover": { borderColor: t.ink, backgroundColor: t.paper },
						"&[aria-pressed=true]": {
							backgroundColor: t.ink,
							borderColor: t.ink,
							color: t.paper,
						},
					},
					contained: { "&:hover": { boxShadow: "none" } },
					text: {
						color: t.ink,
						minHeight: 0,
						"&:hover": { backgroundColor: "transparent", textDecoration: "underline" },
					},
				},
			},
		},
	}
);

let fontsAdded = false;
const addFonts = () => {
	if (fontsAdded) return;
	fontsAdded = true;
	document.head.appendChild(
		Object.assign(document.createElement("link"), { rel: "stylesheet", href: t.fontsUrl })
	);
};

/**
 * Hosted mode: style C for every screen, Beacon's and Checkmate's. Otherwise, and until it is known, Checkmate's
 * own (SaasRoutes shows nothing until then, so no screen paints in the wrong theme).
 */
export const useSaasTheme = (checkmate: Theme): Theme => {
	const hosted = useHosted();
	return useMemo(() => {
		if (!hosted) return checkmate;
		addFonts();
		return beaconTheme;
	}, [hosted, checkmate]);
};
