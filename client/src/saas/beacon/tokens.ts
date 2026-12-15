// Beacon style C (the approved design board): the one place its colours, type and edges are set.
// The MUI theme is built from these, so Beacon's screens and Checkmate's restyled screens share them.
export const tokens = {
	ink: "#16140f",
	muted: "#5f5a52",
	page: "#fbf8f2",
	paper: "#ffffff",
	hairline: "#e8e1d4",
	rowDivider: "#efede8",
	active: "#f3ede2", // the current nav item
	quiet: "#f2f0ec",
	outline: "#8f897f",
	gold: "#ffb612", // the logo and the one primary action only
	goldHover: "#e5a10f",
	up: { mark: "#1f8a57", bg: "#e6f4ec", text: "#1a6b45" },
	down: { mark: "#8f0d22", bg: "#f9e3e6", text: "#8f0d22" },
	attention: { mark: "#a63a12", bg: "#fdeae2", text: "#a63a12" }, // needs a look, but nothing is down (PageSpeed bands)
	focus: "#2b519c",
	series: { search: "#2b519c", ai: "#bf7b00", other: "#008971" }, // validated chart palette
	radius: 3,
	// Type sizes in px, from the board: page title, card title, big number, lead line, body, small note
	size: { title: 30, cardTitle: 18, number: 30, lead: 16, body: 14, note: 13 },
	headingWeight: 700, // the serif headings and big numbers
	control: 40, // height of buttons and pickers
	contentWidth: 1328, // 1280 of content, with the page gutters either side
	shadow: "0 1px 2px rgba(22,20,15,.06), 0 4px 16px rgba(22,20,15,.05)",
	serif: "'Source Serif 4', Georgia, serif",
	sans: "Inter, system-ui, sans-serif",
	wordmark: "Onest, system-ui, sans-serif",
	fontsUrl:
		"https://fonts.googleapis.com/css2?family=Source+Serif+4:opsz,wght@8..60,600;8..60,700&family=Inter:wght@400;500;600;700&family=Onest:wght@600&display=swap",
} as const;
