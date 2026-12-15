import type { Schema } from "mongoose";
import { isPaidMonitorType, type CustomerFeature } from "@/saas/customers/paidMonitorTypes.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { runAsSystem } from "@/saas/tenantContext.js";
import { AppError } from "@/utils/AppError.js";

const SERVICE_NAME = "paidTypeGate";
const gated = new WeakSet<Schema>();
export const isPaidTypeGated = (schema: Schema) => gated.has(schema);

type NewMonitor = { teamId?: unknown; type?: unknown };

/**
 * Global plugin: a new monitor of a paid type is refused unless the team's customer has it switched on.
 * At the model, so every way of creating one is covered: the API, import, MCP and heartbeat auto-create.
 */
export const paidTypeGate = (findEnabledFeatures: (teamId: string) => Promise<CustomerFeature[] | null>) => (schema: Schema) => {
	if (!schema.path("teamId") || !schema.path("type") || !schema.path("interval")) return; // only Monitor has all three
	gated.add(schema);

	const assertEnabled = async (monitors: NewMonitor[]) => {
		for (const monitor of monitors) {
			if (!isPaidMonitorType(monitor.type) || monitor.teamId == null) continue;
			const enabled = await runAsSystem(() => findEnabledFeatures(String(monitor.teamId)));
			if (enabled !== null && !enabled.includes(monitor.type)) {
				throw new AppError(saasErrors.typeNotEnabled, { message: `Not switched on for this team: ${monitor.type}`, service: SERVICE_NAME });
			}
		}
	};

	schema.pre("validate", async function () {
		if (this.isNew && !this.$isSubdocument) await assertEnabled([{ teamId: this.get("teamId"), type: this.get("type") }]);
	});

	schema.pre("insertMany", async function (next, docs: unknown) {
		try {
			await assertEnabled((Array.isArray(docs) ? docs : [docs]) as NewMonitor[]);
			next();
		} catch (error) {
			next(error as Error);
		}
	});
};
