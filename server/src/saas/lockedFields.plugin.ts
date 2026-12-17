import type { Query, Schema } from "mongoose";
import { saasConfig } from "@/saas/config.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { currentTenant } from "@/saas/tenantContext.js";
import { AppError, type ErrorDefinition } from "@/utils/AppError.js";

const SERVICE_NAME = "lockedFields";

const inTeam = () => {
	const ctx = currentTenant();
	return ctx !== undefined && !("system" in ctx);
};

type Update = Record<string, unknown> & { $set?: Record<string, unknown>; $setOnInsert?: Record<string, unknown> };
const valueIn = (update: Update, field: string) => update[field] ?? update.$set?.[field] ?? update.$setOnInsert?.[field];

// A customer working in a team may not set the field (onCreate: not even on a new document); system may
const lock = (schema: Schema, field: string, error: ErrorDefinition, onCreate: boolean) => {
	const refuse = () => new AppError(error, { service: SERVICE_NAME });

	schema.pre("validate", function () {
		if (inTeam() && (onCreate || !this.isNew) && this.isModified(field) && this.get(field)) throw refuse();
	});

	schema.pre(["findOneAndUpdate", "updateOne", "updateMany"], async function (this: Query<unknown, unknown>) {
		const value = valueIn((this.getUpdate() ?? {}) as Update, field);
		if (!inTeam() || !value) return;
		// an edit that sends the current value back changes nothing
		const current = await this.model.findOne(this.getFilter(), { [field]: 1 }).lean<Record<string, unknown>>();
		if (current?.[field] !== value) throw refuse();
	});
};

/**
 * Global plugin: fields a customer may not change while working in a team.
 * With a sign-in provider, a user's email is the provider's (sign-in copies it, as system): changed here, unproved,
 * it could hold another person's address and refuse their first sign-in.
 * A status page's custom domain: nothing proves the customer owns it, so the first team to claim a domain would get
 * that business's visitors. shortcut: off in hosted mode; add a DNS ownership check to turn it on.
 */
export const lockedFields = (schema: Schema) => {
	if (schema.path("customDomain") && schema.path("url")) lock(schema, "customDomain", saasErrors.customDomainOff, true);
	if (saasConfig.oidc && schema.path("email") && schema.path("password") && schema.path("role"))
		lock(schema, "email", saasErrors.emailFromProvider, false);
};
