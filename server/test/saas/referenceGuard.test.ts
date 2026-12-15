import "./registerPlugins.ts";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { MonitorModel } from "../../src/domain/monitors/monitor.model.ts";
import { UserModel } from "../../src/domain/users/user.model.ts";
import { TagModel } from "../../src/domain/tags/tag.model.ts";
import { StatusPageModel } from "../../src/domain/status-pages/status-page.model.ts";
import { MaintenanceWindowModel } from "../../src/domain/maintenance-windows/maintenance-window.model.ts";
import { runAsSystem, runAsTeam } from "../../src/saas/tenantContext.ts";

const A = new mongoose.Types.ObjectId().toString();
const B = new mongoose.Types.ObjectId().toString();
const users: Record<string, string> = {};
let mongod: MongoMemoryServer;
const ids: Record<string, string> = {};
const monitor = (teamId: string, extra: Record<string, unknown> = {}) => ({
	teamId,
	userId: teamId === A ? users.A : users.B,
	name: "m",
	type: "http",
	url: "https://x.test",
	interval: 60_000,
	...extra,
});

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await runAsSystem(async () => {
		for (const [key, teamId] of [
			["A", A],
			["B", B],
		] as const) {
			users[key] = String(
				(await UserModel.create({ firstName: "F", lastName: "L", email: `${key}@x.test`, password: "x", role: ["admin"], teamId }))._id
			);
		}
		ids.tagA = String((await TagModel.create({ teamId: A, name: "a" }))._id);
		ids.tagB = String((await TagModel.create({ teamId: B, name: "b" }))._id);
		ids.monitorA = String((await MonitorModel.create(monitor(A)))._id);
		ids.monitorB = String((await MonitorModel.create(monitor(B)))._id);
	});
}, 120_000);

afterAll(async () => {
	await runAsSystem(() =>
		Promise.all([TagModel.deleteMany({}), MonitorModel.deleteMany({}), StatusPageModel.deleteMany({}), MaintenanceWindowModel.deleteMany({})])
	);
	await mongoose.disconnect();
	await mongod.stop();
});

const unknown = () => new mongoose.Types.ObjectId().toString();
const refusal = async (write: () => Promise<unknown>) =>
	write().then(
		() => "saved",
		(error: { status?: number; message?: string }) => `${error.status} ${error.message?.replace(/[a-f0-9]{24}/g, "<id>")}`
	);

describe("a team's documents point only at its own documents", () => {
	it("refuses another team's id exactly as it refuses an id that exists nowhere, on create", async () => {
		const withB = await refusal(() => runAsTeam(A, () => MonitorModel.create(monitor(A, { tags: [ids.tagA, ids.tagB] }))));
		const withUnknown = await refusal(() => runAsTeam(A, () => MonitorModel.create(monitor(A, { tags: [ids.tagA, unknown()] }))));
		expect(withB).toMatch(/^400/);
		expect(withB).toBe(withUnknown);
		expect(await refusal(() => runAsTeam(A, () => MonitorModel.create(monitor(A, { tags: [ids.tagA] }))))).toBe("saved");
	});

	it("refuses it on update, insertMany and in lists of ids", async () => {
		expect(await refusal(() => runAsTeam(A, () => MonitorModel.updateOne({ _id: ids.monitorA }, { $set: { tags: [ids.tagB] } })))).toMatch(/^400/);
		expect(
			await refusal(() => runAsTeam(A, () => MonitorModel.findOneAndUpdate({ _id: ids.monitorA }, { $addToSet: { tags: { $each: [ids.tagB] } } })))
		).toMatch(/^400/);
		expect(await refusal(() => runAsTeam(A, () => MonitorModel.insertMany([monitor(A, { tags: [ids.tagB] })])))).toMatch(/^400/);
		const page = { userId: users.A, type: ["uptime"], companyName: "p", url: "p-1", timezone: "UTC" };
		expect(await refusal(() => runAsTeam(A, () => StatusPageModel.create({ ...page, monitors: [ids.monitorB] })))).toMatch(/^400/);
		expect(await refusal(() => runAsTeam(A, () => MaintenanceWindowModel.create({ name: "w", monitorIds: [ids.monitorB], active: true })))).toMatch(
			/^400/
		);
	});

	it("leaves system work alone", async () => {
		expect(await refusal(() => runAsSystem(() => MonitorModel.create(monitor(A, { tags: [ids.tagB] }))))).toBe("saved");
	});
});
