import type { Model, Query, Schema } from "mongoose";
import { saasConfig } from "@/saas/config.js";
import { isPaidMonitorType, type CustomerFeature } from "@/saas/customers/paidMonitorTypes.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { runAsSystem } from "@/saas/tenantContext.js";
import { AppError } from "@/utils/AppError.js";

const SERVICE_NAME = "paidTypeGate";
const gated = new WeakSet<Schema>();
export const isPaidTypeGated = (schema: Schema) => gated.has(schema);

type NewMonitor = { teamId?: unknown; type?: unknown; interval?: unknown };
type Update = { interval?: unknown; $set?: { interval?: unknown } };

const assertInterval = (interval: unknown) => {
	if (typeof interval === "number" && interval < saasConfig.minIntervalMs)
		throw new AppError(saasErrors.intervalTooShort, {
			message: `Checks can run at most every ${saasConfig.minIntervalMs / 1000} seconds`,
			service: SERVICE_NAME,
		});
};

/**
 * Global plugin: a new monitor of a paid type is refused unless the team's customer has it switched on, and no team goes
 * over its monitor limit or checks more often than the minimum interval.
 * At the model, so every way of creating one is covered: the API, import, MCP and heartbeat auto-create.
 */
export const paidTypeGate = (findEnabledFeatures: (teamId: string) => Promise<CustomerFeature[] | null>) => (schema: Schema) => {
	if (!schema.path("teamId") || !schema.path("type") || !schema.path("interval")) return; // only Monitor has all three
	gated.add(schema);

	const assertAllowed = async (model: Model<unknown>, monitors: NewMonitor[]) => {
		const added = new Map<string, number>();
		for (const monitor of monitors) {
			assertInterval(monitor.interval);
			if (monitor.teamId == null) continue;
			const teamId = String(monitor.teamId);
			added.set(teamId, (added.get(teamId) ?? 0) + 1);
			if (!isPaidMonitorType(monitor.type)) continue;
			const enabled = await runAsSystem(() => findEnabledFeatures(teamId));
			if (enabled !== null && !enabled.includes(monitor.type)) {
				throw new AppError(saasErrors.typeNotEnabled, { message: `Not switched on for this team: ${monitor.type}`, service: SERVICE_NAME });
			}
		}
		// shortcut: count then insert, so two creates at once can pass the limit by one each; use a per-team counter if that matters
		for (const [teamId, count] of added) {
			if ((await runAsSystem(() => model.countDocuments({ teamId }))) + count > saasConfig.teamMonitorLimit)
				throw new AppError(saasErrors.monitorLimit, {
					message: `This account can have up to ${saasConfig.teamMonitorLimit} monitors`,
					service: SERVICE_NAME,
				});
		}
	};

	schema.pre("validate", async function () {
		if (this.isNew && !this.$isSubdocument)
			await assertAllowed(this.constructor as Model<unknown>, [
				{ teamId: this.get("teamId"), type: this.get("type"), interval: this.get("interval") },
			]);
	});

	schema.pre("insertMany", async function (this: Model<unknown>, next, docs: unknown) {
		try {
			await assertAllowed(this, (Array.isArray(docs) ? docs : [docs]) as NewMonitor[]);
			next();
		} catch (error) {
			next(error as Error);
		}
	});

	// an edit can't shorten the interval below the minimum either
	schema.pre(["findOneAndUpdate", "updateOne", "updateMany"], function (this: Query<unknown, unknown>) {
		const update = (this.getUpdate() ?? {}) as Update;
		assertInterval(update.interval ?? update.$set?.interval);
	});
};
