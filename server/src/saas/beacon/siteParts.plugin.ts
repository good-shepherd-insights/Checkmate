import type { Query, Schema } from "mongoose";
import { saasErrors } from "@/saas/saas.errors.js";
import { currentTenant } from "@/saas/tenantContext.js";
import { AppError } from "@/utils/AppError.js";

type Part = { _id: unknown; notificationName?: string };
type PartKind = "monitor" | "alert";

/**
 * Global plugin: while a team works, a website's own uptime and PageSpeed monitors and its down alert can't be deleted
 * on their own, or the site would look live with nothing watching it. Removing the website deletes them, as system (setup.ts).
 * At the model, so every way of deleting is covered: the API, API keys and MCP.
 */
export const siteParts = (hasPart: (kind: PartKind, docs: Part[]) => Promise<boolean>) => (schema: Schema) => {
	const kind: PartKind | null =
		schema.path("teamId") && schema.path("type") && schema.path("interval") ? "monitor" : schema.path("notificationName") ? "alert" : null;
	if (!kind) return;
	schema.pre(["deleteOne", "deleteMany", "findOneAndDelete"], async function (this: Query<unknown, unknown>) {
		const ctx = currentTenant();
		if (!ctx || "system" in ctx) return;
		const docs = await this.model.find(this.getFilter(), { _id: 1, notificationName: 1 }).lean<Part[]>();
		if (docs.length > 0 && (await hasPart(kind, docs))) throw new AppError(saasErrors.sitePart, { service: "siteParts" });
	});
};
