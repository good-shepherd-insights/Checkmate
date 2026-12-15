import "./registerPlugins.ts";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { MonitorModel } from "../../src/domain/monitors/monitor.model.ts";
import { UserModel } from "../../src/domain/users/user.model.ts";
import { IncidentModel } from "../../src/domain/incidents/incident.model.ts";
import { JOB_TYPES, type Job, type JobType } from "../../src/domain/jobs/job.type.ts";
import type { JobHandlers } from "../../src/worker/worker.interface.ts";
import { scopeJobHandlers } from "../../src/saas/jobs.ts";
import { runAsSystem } from "../../src/saas/tenantContext.ts";

const A = new mongoose.Types.ObjectId().toString();
const B = new mongoose.Types.ObjectId().toString();
const monitorOf: Record<string, string> = {};
let mongod: MongoMemoryServer;

// Every job type gets the same probe: what can this job see, and can it write a record about another team's monitor
const seen: Record<string, string[]> = {};
const writes: Record<string, string> = {};
const handlers = scopeJobHandlers(
	Object.fromEntries(
		JOB_TYPES.map((type) => [
			type,
			async (job: Job) => {
				const key = `${type}:${job.refId}`;
				seen[key] = (await MonitorModel.find({}, { teamId: 1 }).lean()).map((monitor) => String(monitor.teamId));
				const other = job.refId === monitorOf.A ? monitorOf.B : monitorOf.A;
				writes[key] = await IncidentModel.create({ monitorId: other, teamId: job.refId === monitorOf.A ? A : B, status: true }).then(
					() => "saved",
					(error: { status?: number; message?: string }) => `refused ${error.status} ${error.message}`
				);
			},
		])
	) as JobHandlers
);
const run = (type: JobType, refId: string | null) => handlers[type]({ type, refId } as Job);

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await runAsSystem(async () => {
		for (const [key, teamId] of [
			["A", A],
			["B", B],
		] as const) {
			const user = await UserModel.create({ firstName: "F", lastName: "L", email: `${key}@jobs.test`, password: "x", role: ["admin"], teamId });
			const created = await MonitorModel.create({ teamId, userId: user._id, name: key, type: "http", url: "https://x.test", interval: 60_000 });
			monitorOf[key] = String(created._id);
		}
	});
}, 120_000);

afterAll(async () => {
	await runAsSystem(() => Promise.all([MonitorModel.deleteMany({}), UserModel.deleteMany({}), IncidentModel.deleteMany({})]));
	await mongoose.disconnect();
	await mongod.stop();
});

describe("background jobs of one customer", () => {
	it.each(["check", "evaluate", "geo-check"] as JobType[])(
		"%s: sees only its own monitor's team and cannot write about the other's",
		async (type) => {
			await run(type, monitorOf.B as string);
			expect(seen[`${type}:${monitorOf.B}`]).toEqual([B]);
			expect(writes[`${type}:${monitorOf.B}`]).toBe("refused 400 Unknown Monitor id");

			await run(type, monitorOf.A as string);
			expect(seen[`${type}:${monitorOf.A}`]).toEqual([A]);
			expect(writes[`${type}:${monitorOf.A}`]).toBe("refused 400 Unknown Monitor id");
		}
	);

	it("installation-wide jobs (no monitor) run across all teams", async () => {
		const global = JOB_TYPES.find((type) => !["check", "evaluate", "geo-check"].includes(type)) as JobType;
		await run(global, null);
		expect(seen[`${global}:null`]?.sort()).toEqual([A, B].sort());
	});
});
