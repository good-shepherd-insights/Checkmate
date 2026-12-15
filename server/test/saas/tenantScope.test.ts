import "./registerPlugins.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose, { Schema } from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { TagModel } from "../../src/domain/tags/tag.model.ts";
import { TeamModel } from "../../src/domain/teams/team.model.ts";
import { assertSaasPluginsApplied } from "../../src/saas/tenantScope.plugin.ts";
import { runAsSystem, runAsTeam } from "../../src/saas/tenantContext.ts";

// A time-series style model: the team lives at metadata.teamId
const MetaModel = mongoose.model("TenantScopeMeta", new Schema({ metadata: { teamId: Schema.Types.ObjectId }, value: Number }));

const A = new mongoose.Types.ObjectId().toString();
const B = new mongoose.Types.ObjectId().toString();
let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await runAsSystem(async () => {
		await TagModel.deleteMany({});
		await MetaModel.deleteMany({});
		await TagModel.create([
			{ teamId: A, name: "a-tag" },
			{ teamId: B, name: "b-tag" },
		]);
		await MetaModel.create([
			{ metadata: { teamId: A }, value: 1 },
			{ metadata: { teamId: B }, value: 2 },
		]);
	});
});

describe("tenantScope", () => {
	it("throws when no tenant is set", async () => {
		await expect(TagModel.find({})).rejects.toThrow(/No tenant context/);
		await expect(TagModel.aggregate([{ $match: {} }])).rejects.toThrow(/No tenant context/);
		await expect(TagModel.create({ teamId: A, name: "x" })).rejects.toThrow(/No tenant context/);
	});

	it("reads only the current team", async () => {
		const names = await runAsTeam(A, async () => (await TagModel.find({}).lean()).map((t) => t.name));
		expect(names).toEqual(["a-tag"]);
		expect(await runAsTeam(A, () => TagModel.countDocuments({}))).toBe(1);
		expect(await runAsTeam(A, () => TagModel.distinct("name"))).toEqual(["a-tag"]);
	});

	it("never rewrites a filter that names another team", async () => {
		expect(await runAsTeam(A, () => TagModel.find({ teamId: B }).lean())).toEqual([]);
		const bTag = await runAsSystem(() => TagModel.findOne({ teamId: B }).lean());
		expect(await runAsTeam(A, () => TagModel.findById(bTag?._id).lean())).toBeNull();
	});

	it("scopes updates and deletes", async () => {
		await runAsTeam(A, () => TagModel.updateMany({}, { color: "#000000" }));
		await runAsTeam(A, () => TagModel.deleteMany({ name: "b-tag" }));
		const all = await runAsSystem(() => TagModel.find({}).sort({ name: 1 }).lean());
		expect(all.map((t) => [t.name, t.color])).toEqual([
			["a-tag", "#000000"],
			["b-tag", "#13715B"],
		]);
	});

	it("scopes aggregates", async () => {
		const rows = await runAsTeam(B, () => TagModel.aggregate([{ $group: { _id: null, n: { $sum: 1 } } }]));
		expect(rows[0].n).toBe(1);
	});

	it("stamps the team on inserts and refuses another team", async () => {
		const created = await runAsTeam(A, () => TagModel.create({ name: "new" } as never));
		expect(String(created.teamId)).toBe(A);
		await expect(runAsTeam(A, () => TagModel.create({ teamId: B, name: "sneaky" }))).rejects.toThrow(/another team/);
		await expect(runAsTeam(A, () => TagModel.insertMany([{ teamId: B, name: "sneaky" }]))).rejects.toThrow(/another team/);
		const many = await runAsTeam(A, () => TagModel.insertMany([{ name: "m" } as never]));
		expect(String(many[0].teamId)).toBe(A);
	});

	it("works on a nested team path", async () => {
		expect(await runAsTeam(A, () => MetaModel.find({}).lean()).then((r) => r.map((d) => d.value))).toEqual([1]);
		const doc = await runAsTeam(B, () => MetaModel.create({ value: 3 }));
		expect(String(doc.metadata?.teamId)).toBe(B);
	});

	it("keeps a team to itself on the Team model", async () => {
		const [teamA, teamB] = await runAsSystem(() => TeamModel.create([{ email: `${A}@t.test` }, { email: `${B}@t.test` }]));
		try {
			const visible = await runAsTeam(String(teamA._id), () => TeamModel.find({ _id: { $in: [teamA._id, teamB._id] } }).lean());
			expect(visible.map((t) => String(t._id))).toEqual([String(teamA._id)]);
			await expect(runAsTeam(String(teamA._id), () => TeamModel.create({ email: "x@t.test" }))).rejects.toThrow(/system context/);
		} finally {
			await runAsSystem(() => TeamModel.deleteMany({ _id: { $in: [teamA._id, teamB._id] } }));
		}
	});

	it("lets system see every team", async () => {
		expect(await runAsSystem(() => TagModel.countDocuments({}))).toBe(2);
	});

	it("passes the startup check once every model holding a team is guarded", async () => {
		await import("../../src/domain/monitors/monitor.model.ts");
		expect(() => assertSaasPluginsApplied()).not.toThrow();
	});
});
