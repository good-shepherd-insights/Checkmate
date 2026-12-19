import type { ErrorDefinition } from "@/utils/AppError.js";

export const saasErrors = {
	signInWithProvider: { status: 401, description: "This account signs in with its provider" },
	emailFromProvider: { status: 403, description: "Your email comes from your sign-in account. Change it there." },
	monitorLimit: { status: 403, description: "This account has reached its monitor limit" },
	intervalTooShort: { status: 400, description: "Checks can't run that often" },
	typeNotEnabled: { status: 403, description: "This monitor type is not switched on for this team" },
	operatorOnly: { status: 403, description: "Only the operator can do this" },
	operatorTokenInvalid: { status: 401, description: "Invalid operator token" },
	badSignature: { status: 401, description: "Invalid signature" },
	siteNotFound: { status: 404, description: "Website not found" },
	siteTaken: { status: 409, description: "This website is already on another Beacon account." },
	// the toast every monitor and notification screen shows (UseApi toasts the server's msg), for a delete or an edit alike
	sitePart: {
		status: 409,
		description: "This is part of your website on Beacon, so it can't be changed or deleted on its own. Remove the website instead.",
	},
	siteMonitorSet: { status: 409, description: "This website already has a different monitor of that kind" },
	agencyOnly: { status: 404, description: "Not found" }, // a customer can't tell agency routes exist
	memberNotFound: { status: 404, description: "Team member not found" },
	cannotRemoveSelf: { status: 409, description: "You can't remove yourself" },
	clientNotFound: { status: 404, description: "Client not found" },
	customerNotFound: { status: 404, description: "Customer not found" },
	emailTaken: { status: 409, description: "That email already has an account. Use a different email." },
	nameTaken: { status: 409, description: "That business name is already registered. Use a different name." },
	notConfigured: { status: 503, description: "This part of Beacon is not set up on this server" },
	googleNotConnected: { status: 404, description: "Google is not connected" },
	googleLost: { status: 409, description: "Google stopped sharing data; connect again" },
	googleNoProperty: { status: 404, description: "This Google account has no Search Console property for the website" },
	upstreamFailed: { status: 502, description: "A service Beacon relies on did not answer" },
	customDomainOff: { status: 403, description: "Custom domains for status pages are not available yet" },
	historyKept: { status: 403, description: "Check history is kept on Beacon and can't be cleared" },
	retentionConfirm: { status: 409, description: "Shorter retention deletes older history for every customer. Send it again with ?confirm=retention" },
} satisfies Record<string, ErrorDefinition>;
