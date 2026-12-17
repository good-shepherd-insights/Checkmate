import mongoose, { Types, type Query, type Schema } from "mongoose";
import { middlewareErrors } from "@/api/middleware/middleware.errors.js";
import { currentTenant } from "@/saas/tenantContext.js";
import { AppError } from "@/utils/AppError.js";

const SERVICE_NAME = "referenceGuard";

// Not checked: written only by the server itself (jobs already scoped to the monitor's team, on the hot path of every
// check; the audit log, whose ids come from the authenticated caller)
const JOB_WRITTEN = new Set(["Check", "GeoCheck", "CheckRollup", "MonitorStats", "DockerLog", "Dlq", "AuditLog"]);

// Paths that hold ids of other documents (one id or an array of ids), except the team itself
const referencePaths = (schema: Schema): Map<string, string> => {
	const refs = new Map<string, string>();
	schema.eachPath((path, type) => {
		const options = type.options as { ref?: unknown };
		const caster = (type as unknown as { caster?: { options?: { ref?: unknown } } }).caster;
		const ref = options.ref ?? caster?.options?.ref;
		if (typeof ref === "string" && ref !== "Team") refs.set(path, ref);
	});
	return refs;
};

const toIds = (value: unknown): string[] => {
	const values = Array.isArray(value) ? value : value && typeof value === "object" && "$each" in value ? (value.$each as unknown[]) : [value];
	return values.filter((id) => id != null && Types.ObjectId.isValid(String(id))).map(String);
};

// Every id must name a document the current team can see. An id of another team's document and an id that exists
// nowhere get the same answer, so a refusal never tells one team that another's document exists.
// The signed-in user may name themselves: an agency's user works in its clients' teams under their own id
const assertVisible = async (ref: string, ids: string[]) => {
	const ctx = currentTenant();
	const actorId = ctx && "actorId" in ctx ? ctx.actorId : undefined;
	const unique = [...new Set(ids)].filter((id) => !(ref === "User" && id === actorId));
	if (unique.length === 0) return;
	const found = await mongoose.model(ref).countDocuments({ _id: { $in: unique } });
	if (found !== unique.length) throw new AppError(middlewareErrors.invalidRequest, { message: `Unknown ${ref} id`, service: SERVICE_NAME });
};

const inTeam = () => {
	const ctx = currentTenant();
	return ctx !== undefined && !("system" in ctx);
};

/**
 * Global plugin: while a team is working, a document it saves may only point at documents of that same team.
 * Without it, team A could save a status page, maintenance window or monitor that lists team B's ids.
 */
export const referenceGuard = (schema: Schema) => {
	const refs = referencePaths(schema);
	if (refs.size === 0) return;

	schema.pre("validate", async function () {
		const modelName = (this.constructor as { modelName?: string }).modelName ?? "";
		if (this.$isSubdocument || JOB_WRITTEN.has(modelName) || !inTeam()) return;
		for (const [path, ref] of refs) {
			if (this.isNew || this.isModified(path)) await assertVisible(ref, toIds(this.get(path)));
		}
	});

	schema.pre("insertMany", async function (next, docs: unknown) {
		try {
			if (!JOB_WRITTEN.has(this.modelName) && inTeam()) {
				for (const doc of (Array.isArray(docs) ? docs : [docs]) as Record<string, unknown>[]) {
					for (const [path, ref] of refs)
						await assertVisible(
							ref,
							toIds(path.split(".").reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], doc))
						);
				}
			}
			next();
		} catch (error) {
			next(error as Error);
		}
	});

	schema.pre(["findOneAndUpdate", "updateOne", "updateMany"], async function (this: Query<unknown, unknown>) {
		if (JOB_WRITTEN.has(this.model.modelName) || !inTeam()) return;
		const update = (this.getUpdate() ?? {}) as Record<string, Record<string, unknown> | unknown>;
		const sources = [update, update.$set, update.$push, update.$addToSet, update.$setOnInsert].filter(
			(part) => part && typeof part === "object"
		) as Record<string, unknown>[];
		for (const [path, ref] of refs) {
			for (const source of sources) if (path in source) await assertVisible(ref, toIds(source[path]));
		}
	});
};
