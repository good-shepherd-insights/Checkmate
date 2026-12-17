import mongoose, { Types, type MongooseQueryMiddleware, type Query, type Schema } from "mongoose";
import { AppError, internalError } from "@/utils/AppError.js";
import { currentTenant } from "@/saas/tenantContext.js";
import { isPaidTypeGated } from "@/saas/customers/paidTypeGate.plugin.js";

const SERVICE_NAME = "tenantScope";

const QUERY_OPS: MongooseQueryMiddleware[] = [
	"countDocuments",
	"distinct",
	"find",
	"findOne",
	"findOneAndReplace",
	"findOneAndUpdate",
	"replaceOne",
	"updateMany",
	"updateOne",
	"deleteMany",
	"deleteOne",
	"findOneAndDelete",
];

const fail = (message: string) => new AppError(internalError, { message, service: SERVICE_NAME });

// The caller's team, or null when running as system. No context at all is a bug: throw rather than leak.
const scopeTeam = (what: string): Types.ObjectId | null => {
	const ctx = currentTenant();
	if (!ctx) throw fail(`No tenant context for ${what}`);
	return "system" in ctx ? null : new Types.ObjectId(ctx.teamId);
};

const stampOrCheck = (
	doc: { get(path: string): unknown; set(path: string, value: unknown): unknown },
	path: string,
	team: Types.ObjectId,
	what: string
) => {
	const current = doc.get(path);
	if (current == null) doc.set(path, team);
	else if (!team.equals(String(current))) throw fail(`${what} names another team`);
};

const guarded = new WeakMap<Schema, string>();

// The signed-in user reads and edits their own record from any team they work in (an agency's user in a client's
// team), as referenceGuard lets them name themselves; deleting it stays scoped
const OWN_USER_OPS = new Set(["find", "findOne", "findOneAndUpdate", "updateOne"]);
const isOwnUser = (query: Query<unknown, unknown>) => {
	const ctx = currentTenant();
	const filter = query.getFilter();
	return (
		query.model.modelName === "User" &&
		OWN_USER_OPS.has(String((query as { op?: string }).op)) &&
		ctx !== undefined &&
		"actorId" in ctx &&
		Object.keys(filter).length === 1 &&
		String(filter._id) === ctx.actorId
	);
};

// Refuse to start when a model that holds a team compiled before the plugin was registered
export const assertSaasPluginsApplied = () => {
	const missing = mongoose.modelNames().filter((name) => {
		const schema = mongoose.model(name).schema;
		return !guarded.has(schema) && (name === "Team" || schema.path("teamId") || schema.path("metadata.teamId"));
	});
	if (missing.length > 0) throw new Error(`Tenant guard missing on ${missing.join(", ")}: import @/saas/register.js before any model`);
	if (guarded.get(mongoose.model("Team").schema) !== "_id") throw new Error("Tenant guard did not recognise the Team model");
	if (!isPaidTypeGated(mongoose.model("Monitor").schema)) throw new Error("Paid monitor type gate missing on Monitor");
};

// Where a model keeps its team: the field, the time-series metadata field, or the id of Team itself
const teamPath = (schema: Schema): string | null => {
	if (schema.path("teamId")) return "teamId";
	if (schema.path("metadata.teamId")) return "metadata.teamId";
	if (schema.path("email") && schema.path("heartbeatKeyHash")) return "_id"; // Team
	return null;
};

/**
 * Registered as a global Mongoose plugin, so every model that holds a team is scoped to the current team,
 * upstream models added later included. Models without a team path are left alone.
 */
export const tenantScope = (schema: Schema) => {
	const path = teamPath(schema);
	if (!path) return;
	guarded.set(schema, path);

	schema.pre(QUERY_OPS, function (this: Query<unknown, unknown>) {
		const team = scopeTeam(`${this.model.modelName}.${(this as { op?: string }).op}`);
		// $and, not where(): a filter naming another team must match nothing, never be rewritten to ours
		if (team && !isOwnUser(this)) this.and([{ [path]: team }]);
	});

	schema.pre("estimatedDocumentCount", function () {
		if (scopeTeam(`${this.model.modelName}.estimatedDocumentCount`)) throw fail("estimatedDocumentCount cannot be scoped to a team");
	});

	schema.pre("aggregate", function () {
		const team = scopeTeam(`${this.model().modelName}.aggregate`);
		if (team) this.pipeline().unshift({ $match: { [path]: team } });
	});

	// validate, not save: it runs first, so a stamped team satisfies `required`; save always validates
	schema.pre("validate", function () {
		if (this.$isSubdocument) return;
		const team = scopeTeam(`${(this.constructor as { modelName?: string }).modelName}.save`);
		if (!team) return;
		if (path === "_id") {
			if (this.isNew) throw fail("Creating a team needs system context");
			if (!team.equals(this._id as Types.ObjectId)) throw fail("Saving another team");
			return;
		}
		stampOrCheck(this, path, team, "Document");
	});

	schema.pre("insertMany", function (next, docs: unknown) {
		const team = scopeTeam(`${this.modelName}.insertMany`);
		if (!team) return next();
		if (path === "_id") return next(fail("Creating a team needs system context"));
		try {
			for (const doc of Array.isArray(docs) ? docs : [docs]) {
				// path is "teamId" or "metadata.teamId": stamp the team on the object that holds it
				const keys = path.split(".");
				const field = keys.pop() as string;
				let holder = doc as Record<string, unknown>;
				for (const key of keys) holder = (holder[key] ??= {}) as Record<string, unknown>;
				if (holder[field] == null) holder[field] = team;
				else if (!team.equals(String(holder[field]))) throw fail("Inserted document names another team");
			}
			next();
		} catch (error) {
			next(error as Error);
		}
	});

	// shortcut: bulkWrite is unused today, so it is system-only; scope its ops here if a team path ever needs it
	schema.pre("bulkWrite", function () {
		if (scopeTeam(`${this.modelName}.bulkWrite`)) throw fail("bulkWrite needs system context");
	});
};
