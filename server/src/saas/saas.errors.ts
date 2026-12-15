import type { ErrorDefinition } from "@/utils/AppError.js";

export const saasErrors = {
	signInWithProvider: { status: 401, description: "This account signs in with its provider" },
	typeNotEnabled: { status: 403, description: "This monitor type is not switched on for this team" },
	operatorOnly: { status: 403, description: "Only the operator can do this" },
	operatorTokenInvalid: { status: 401, description: "Invalid operator token" },
	siteNotFound: { status: 404, description: "Website not found" },
	agencyOnly: { status: 404, description: "Not found" }, // a customer can't tell agency routes exist
	clientNotFound: { status: 404, description: "Client not found" },
	notConfigured: { status: 503, description: "This part of Beacon is not set up on this server" },
	upstreamFailed: { status: 502, description: "A service Beacon relies on did not answer" },
} satisfies Record<string, ErrorDefinition>;
