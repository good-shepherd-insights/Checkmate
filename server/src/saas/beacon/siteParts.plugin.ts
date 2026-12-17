import type { Query, Schema } from "mongoose";
import { saasErrors } from "@/saas/saas.errors.js";
import { currentTenant } from "@/saas/tenantContext.js";
import { AppError } from "@/utils/AppError.js";

type Part = { _id: unknown; notificationName?: string; url?: unknown; type?: unknown };
type PartKind = "monitor" | "alert";
type Update = Record<string, unknown> & { $set?: Record<string, unknown>; $pull?: Record<string, unknown> };
export type SiteChecks = {
	hasPart: (kind: PartKind, docs: Part[]) => Promise<boolean>;
	// the team's websites' monitors among these ids, each with its down alert's id (null: it has none, as PageSpeed)
	monitorParts: (ids: unknown[]) => Promise<Map<string, string | null>>;
};

// What a site's monitor checks, and the alert's name that ties it to the site (site.model.ts alertName)
const MONITOR_LOCKED = ["url", "type"];
const ALERT_LOCKED = ["notificationName"];

const refuse = () => new AppError(saasErrors.sitePart, { service: "siteParts" });
const inTeam = () => {
	const ctx = currentTenant();
	return ctx !== undefined && !("system" in ctx);
};
// A field the update gives, whether at the top level or in $set
const given = (update: Update, field: string) => update.$set?.[field] ?? update[field];
// Whether the update leaves this notification on the monitor: not replaced by a list without it, not pulled
const keeps = (update: Update, alertId: string) => {
	const list = given(update, "notifications");
	if (Array.isArray(list) && !list.map(String).includes(alertId)) return false;
	const pulled = update.$pull?.notifications;
	const gone = pulled === undefined ? [] : ((pulled as { $in?: unknown[] }).$in ?? [pulled]);
	return !gone.map(String).includes(alertId);
};

/**
 * Global plugin: while a team works, a website's own uptime and PageSpeed monitors and its down alert can't be deleted
 * on their own, or the site would look live with nothing watching it. Removing the website deletes them, as system (setup.ts).
 * Nor can a team change what such a monitor checks (url, type), take its alert off it, or rename the alert.
 * At the model, so every way in is covered: the API, API keys and MCP.
 */
export const siteParts = (checks: SiteChecks) => (schema: Schema) => {
	const kind: PartKind | null =
		schema.path("teamId") && schema.path("type") && schema.path("interval") ? "monitor" : schema.path("notificationName") ? "alert" : null;
	if (!kind) return;
	const locked = kind === "monitor" ? MONITOR_LOCKED : ALERT_LOCKED;

	schema.pre(["deleteOne", "deleteMany", "findOneAndDelete"], async function (this: Query<unknown, unknown>) {
		if (!inTeam()) return;
		const docs = await this.model.find(this.getFilter(), { _id: 1, notificationName: 1 }).lean<Part[]>();
		if (docs.length > 0 && (await checks.hasPart(kind, docs))) throw refuse();
	});

	schema.pre(["findOneAndUpdate", "updateOne", "updateMany"], async function (this: Query<unknown, unknown>) {
		const update = (this.getUpdate() ?? {}) as Update;
		const relinks = kind === "monitor" && (given(update, "notifications") !== undefined || update.$pull?.notifications !== undefined);
		if (!inTeam() || !(relinks || locked.some((field) => given(update, field) !== undefined))) return; // most edits stop here, with no query
		const docs = await this.model.find(this.getFilter(), { _id: 1, url: 1, type: 1, notificationName: 1 }).lean<Part[]>();
		// an edit that sends a current value back changes nothing
		const changes = (doc: Part) =>
			locked.some((field) => given(update, field) !== undefined && String(given(update, field)) !== String(doc[field as keyof Part]));
		if (kind === "alert") {
			const changed = docs.filter(changes);
			if (changed.length > 0 && (await checks.hasPart("alert", changed))) throw refuse();
			return;
		}
		const parts = await checks.monitorParts(docs.map((doc) => doc._id));
		for (const doc of docs) {
			if (!parts.has(String(doc._id))) continue;
			const alertId = parts.get(String(doc._id));
			if (changes(doc) || (alertId && !keeps(update, alertId))) throw refuse();
		}
	});
};
