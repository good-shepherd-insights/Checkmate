import "./registerPlugins.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { MonitorModel } from "../../src/domain/monitors/monitor.model.ts";
import { UserModel } from "../../src/domain/users/user.model.ts";
import { TeamModel } from "../../src/domain/teams/team.model.ts";
import { CustomerModel } from "../../src/saas/customers/customer.model.ts";
import { CustomersRepository } from "../../src/saas/customers/customer.repository.ts";
import { runAsSystem, runAsTeam } from "../../src/saas/tenantContext.ts";

let mongod: MongoMemoryServer;
const customers = new CustomersRepository();
const userOf: Record<string, string> = {};
const monitor = (teamId: string, type: string) => ({
	teamId,
	userId: userOf[teamId],
	name: type,
	type,
	url: "https://example.test",
	interval: 60_000,
});

const addUser = async (teamId: string) => {
	const created = await runAsSystem(() =>
		UserModel.create({ firstName: "F", lastName: "L", email: `${teamId}@x.test`, password: "x", role: ["admin"], teamId })
	);
	userOf[teamId] = String(created._id);
};

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await runAsSystem(() => Promise.all([TeamModel.init(), CustomerModel.init(), MonitorModel.init()]));
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await runAsSystem(() =>
		Promise.all([TeamModel.deleteMany({}), CustomerModel.deleteMany({}), MonitorModel.deleteMany({}), UserModel.deleteMany({})])
	);
});

describe("paid monitor types", () => {
	it("blocks a customer's paid types until billing switches them on, by every way of creating a monitor", async () => {
		const { teamId } = await runAsSystem(() => customers.findOrCreate("acme"));
		await addUser(teamId);

		await expect(runAsTeam(teamId, () => MonitorModel.create(monitor(teamId, "docker")))).rejects.toMatchObject({ status: 403 });
		await expect(runAsTeam(teamId, () => MonitorModel.insertMany([monitor(teamId, "hardware")]))).rejects.toMatchObject({ status: 403 });
		// heartbeat auto-create runs as system: the gate goes by the monitor's team, not the caller
		await expect(runAsSystem(() => MonitorModel.create(monitor(teamId, "heartbeat")))).rejects.toMatchObject({ status: 403 });
		await runAsTeam(teamId, () => MonitorModel.create(monitor(teamId, "http")));

		await runAsSystem(() => customers.setEnabledFeatures("acme", ["docker"]));
		await runAsTeam(teamId, () => MonitorModel.create(monitor(teamId, "docker")));
		await expect(runAsTeam(teamId, () => MonitorModel.create(monitor(teamId, "hardware")))).rejects.toMatchObject({ status: 403 });
	});

	it("leaves a team with no customer (the operator's own) unrestricted", async () => {
		const teamId = new mongoose.Types.ObjectId().toString();
		await addUser(teamId);
		await runAsTeam(teamId, () => MonitorModel.create(monitor(teamId, "hardware")));
		expect(await runAsSystem(() => MonitorModel.countDocuments({}))).toBe(1);
	});

	it("lets billing switch features on before the customer's first sign-in, keyed by the provider's id", async () => {
		const set = await runAsSystem(() => customers.setEnabledFeatures("globex", ["heartbeat"]));
		const again = await runAsSystem(() => customers.findOrCreate("globex"));
		expect(again).toEqual(set);
		expect(await runAsSystem(() => customers.findEnabledFeatures(set.teamId))).toEqual(["heartbeat"]);
	});
});
