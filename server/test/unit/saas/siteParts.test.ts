import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import mongoose, { Schema, type Query } from "mongoose";
import { siteParts } from "../../../src/saas/beacon/siteParts.plugin.ts";
import { runAsSystem, runAsTeam } from "../../../src/saas/tenantContext.ts";
import { saasErrors } from "../../../src/saas/saas.errors.ts";

const TEAM = String(new mongoose.Types.ObjectId());
const SITE_MONITOR = new mongoose.Types.ObjectId();
const OWN_MONITOR = new mongoose.Types.ObjectId();

// A monitor-shaped model with the plugin; the site's parts are SITE_MONITOR only
const schema = new Schema({ teamId: Schema.Types.ObjectId, type: String, interval: Number });
schema.plugin(siteParts(async (kind, docs) => kind === "monitor" && docs.some((d) => String(d._id) === String(SITE_MONITOR))));
const Monitor = mongoose.model("SitePartsTestMonitor", schema);

// No database: find answers with the document the filter names, a delete answers that it deleted it
const proto = mongoose.Query.prototype as unknown as Record<"_find" | "_deleteOne", (this: Query<unknown, unknown>) => Promise<unknown>>;
const spies: ReturnType<typeof jest.spyOn>[] = [];
beforeAll(() => {
	spies.push(
		jest.spyOn(proto, "_find").mockImplementation(async function (this: Query<unknown, unknown>) {
			return [{ _id: (this.getFilter() as { _id: unknown })._id }];
		}),
		jest.spyOn(proto, "_deleteOne").mockImplementation(async () => ({ acknowledged: true, deletedCount: 1 }))
	);
});
afterAll(() => spies.forEach((spy) => spy.mockRestore()));

describe("a website's own monitor", () => {
	it("is refused to the team, so the site never looks live with nothing watching it", async () => {
		await expect(runAsTeam(TEAM, () => Monitor.deleteOne({ _id: SITE_MONITOR }))).rejects.toMatchObject({ definition: saasErrors.sitePart });
	});

	it("leaves the team's other monitors alone", async () => {
		await expect(runAsTeam(TEAM, () => Monitor.deleteOne({ _id: OWN_MONITOR }))).resolves.toMatchObject({ deletedCount: 1 });
	});

	it("is deleted when the website is removed, which runs as system", async () => {
		await expect(runAsSystem(() => Monitor.deleteOne({ _id: SITE_MONITOR }))).resolves.toMatchObject({ deletedCount: 1 });
	});
});
