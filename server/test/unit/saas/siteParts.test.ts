import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import mongoose, { Schema, type Query } from "mongoose";
import { siteParts } from "../../../src/saas/beacon/siteParts.plugin.ts";
import { runAsSystem, runAsTeam } from "../../../src/saas/tenantContext.ts";
import { saasErrors } from "../../../src/saas/saas.errors.ts";

const TEAM = String(new mongoose.Types.ObjectId());
const SITE_MONITOR = new mongoose.Types.ObjectId();
const OWN_MONITOR = new mongoose.Types.ObjectId();
const ALERT = new mongoose.Types.ObjectId();
const OTHER_ALERT = new mongoose.Types.ObjectId();
const URL = "https://site.example";

// A monitor-shaped model with the plugin; the site's only part is SITE_MONITOR, whose down alert is ALERT
const schema = new Schema({ teamId: Schema.Types.ObjectId, type: String, interval: Number, url: String, notifications: [Schema.Types.ObjectId] });
schema.plugin(
	siteParts({
		hasPart: async (kind, docs) => kind === "monitor" && docs.some((d) => String(d._id) === String(SITE_MONITOR)),
		monitorParts: async (ids) => new Map(ids.some((id) => String(id) === String(SITE_MONITOR)) ? [[String(SITE_MONITOR), String(ALERT)]] : []),
	})
);
const Monitor = mongoose.model("SitePartsTestMonitor", schema);

// No database: find answers with the monitor the filter names, as the site made it; every write answers that it was done
const proto = mongoose.Query.prototype as unknown as Record<string, (this: Query<unknown, unknown>) => Promise<unknown>>;
const spies: ReturnType<typeof jest.spyOn>[] = [];
beforeAll(() => {
	spies.push(
		jest.spyOn(proto, "_find").mockImplementation(async function (this: Query<unknown, unknown>) {
			return [{ _id: (this.getFilter() as { _id: unknown })._id, type: "http", url: URL }];
		}),
		...["_deleteOne", "_updateMany", "_findOneAndUpdate"].map((op) => jest.spyOn(proto, op).mockImplementation(async () => ({ acknowledged: true })))
	);
});
afterAll(() => spies.forEach((spy) => spy.mockRestore()));

const asTeam = <T>(fn: () => Promise<T>) => runAsTeam(TEAM, fn);
const refused = { definition: saasErrors.sitePart };

describe("a website's own monitor", () => {
	it("can't be deleted by the team, so the site never looks live with nothing watching it", async () => {
		await expect(asTeam(() => Monitor.deleteOne({ _id: SITE_MONITOR }))).rejects.toMatchObject(refused);
	});

	it("is deleted when the website is removed, which runs as system", async () => {
		await expect(runAsSystem(() => Monitor.deleteOne({ _id: SITE_MONITOR }))).resolves.toBeDefined();
	});

	it("can't be pointed at another address, or lose its down alert", async () => {
		await expect(asTeam(() => Monitor.findOneAndUpdate({ _id: SITE_MONITOR }, { $set: { url: "https://elsewhere.example" } }))).rejects.toMatchObject(
			refused
		);
		await expect(asTeam(() => Monitor.updateMany({ _id: SITE_MONITOR }, { $pull: { notifications: { $in: [ALERT] } } }))).rejects.toMatchObject(
			refused
		);
		await expect(asTeam(() => Monitor.updateMany({ _id: SITE_MONITOR }, { $set: { notifications: [OTHER_ALERT] } }))).rejects.toMatchObject(refused);
	});

	it("takes an edit that sends its address and alert back unchanged, and other alerts", async () => {
		await expect(
			asTeam(() => Monitor.findOneAndUpdate({ _id: SITE_MONITOR }, { $set: { url: URL, notifications: [ALERT, OTHER_ALERT] } }))
		).resolves.toBeDefined();
		await expect(asTeam(() => Monitor.updateMany({ _id: SITE_MONITOR }, { $pull: { notifications: OTHER_ALERT } }))).resolves.toBeDefined();
	});

	it("leaves the team's other monitors alone", async () => {
		await expect(asTeam(() => Monitor.deleteOne({ _id: OWN_MONITOR }))).resolves.toBeDefined();
		await expect(asTeam(() => Monitor.findOneAndUpdate({ _id: OWN_MONITOR }, { $set: { url: "https://elsewhere.example" } }))).resolves.toBeDefined();
	});
});
