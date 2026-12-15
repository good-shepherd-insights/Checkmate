import type { ErrorDefinition } from "@/utils/AppError.js";

export const saasErrors = {
	signInWithProvider: { status: 401, description: "This account signs in with its provider" },
	typeNotEnabled: { status: 403, description: "This monitor type is not switched on for this team" },
	operatorOnly: { status: 403, description: "Only the operator can do this" },
	operatorTokenInvalid: { status: 401, description: "Invalid operator token" },
} satisfies Record<string, ErrorDefinition>;
