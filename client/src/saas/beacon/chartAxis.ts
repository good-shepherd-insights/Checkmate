import type { Theme } from "@mui/material/styles";

// The date axis every Beacon chart draws: only the first and last day, in the theme's muted text
export const dateAxis = (
	theme: Theme,
	format: (date: string) => string,
	first?: string,
	last?: string
) => ({
	tickFormatter: format,
	ticks: first && last ? [first, last] : [],
	interval: "preserveStartEnd" as const,
	tickLine: false,
	axisLine: { stroke: theme.palette.divider },
	tick: { fill: theme.palette.text.secondary, fontSize: theme.typography.body2.fontSize },
});
