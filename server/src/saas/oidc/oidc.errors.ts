import type { ErrorDefinition } from "@/utils/AppError.js";

export const oidcErrors = {
	notConfigured: { status: 404, description: "Sign-in provider is not configured" },
	signInFailed: { status: 401, description: "Sign-in with the provider failed" },
	noCustomer: { status: 403, description: "The sign-in provider named no customer for this account" },
	otherCustomer: { status: 403, description: "This account already belongs to another customer" },
	notOperator: { status: 403, description: "This provider account is listed as the operator, but there is no operator (superadmin) account yet" },
	emailInUse: { status: 409, description: "This email is already used by another account" },
	emailUnverified: { status: 403, description: "The sign-in provider has not verified this account's email address" },
} satisfies Record<string, ErrorDefinition>;
