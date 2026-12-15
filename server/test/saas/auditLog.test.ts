import "./registerPlugins.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import express from "express";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createAuditChanges } from "../../src/saas/audit/auditChanges.ts";
import { AuditLogModel } from "../../src/saas/audit/audit-log.model.ts";
import MongoAuditLogsRepository from "../../src/saas/audit/audit-log.repository.mongo.ts";
import { AuditLogService } from "../../src/saas/audit/audit-log.service.ts";
import { runAsSystem, runAsTeam } from "../../src/saas/tenantContext.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const teamA = new mongoose.Types.ObjectId().toString();
const teamB = new mongoose.Types.ObjectId().toString();
const userA = new mongoose.Types.ObjectId().toString();

let mongod: MongoMemoryServer;
let service: AuditLogService;
let base: string;
let close: () => Promise<void>;

const waitForEntries = async (count: number) => {
	for (let i = 0; i < 50; i++) {
		if ((await runAsSystem(() => AuditLogModel.countDocuments({}))) >= count) return;
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
};

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	service = new AuditLogService(new MongoAuditLogsRepository(), createMockLogger() as never);

	const app = express();
	app.use(createAuditChanges(service));
	const router = express.Router();
	// stands in for authentication, which runs inside the router after the audit middleware
	router.use((req, _res, next) => {
		if (req.headers["x-team"]) req.user = { id: userA, teamId: req.headers["x-team"] } as never;
		next();
	});
	router.post("/:monitorId", (_req, res) => res.status(201).json({}));
	router.get("/:monitorId", (_req, res) => res.json({}));
	app.use("/monitors", router);
	const server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	close = () => new Promise((resolve) => server.close(() => resolve()));
}, 120_000);

afterAll(async () => {
	await close();
	await runAsSystem(() => AuditLogModel.deleteMany({}));
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await runAsSystem(() => AuditLogModel.deleteMany({}));
});

describe("audit log", () => {
	it("records a change by a signed-in caller under the caller's team, with the route pattern", async () => {
		await fetch(`${base}/monitors/abc?x=1`, { method: "POST", headers: { "x-team": teamA } });
		await waitForEntries(1);

		const page = await runAsTeam(teamA, () => service.getPage(0, 10, false));
		expect(page.count).toBe(1);
		expect(page.logs[0]).toMatchObject({ teamId: teamA, action: "POST /monitors/:monitorId", path: "/monitors/abc", status: 201, actorId: userA });
	});

	it("skips reads and callers without a team", async () => {
		await fetch(`${base}/monitors/abc`, { headers: { "x-team": teamA } });
		await fetch(`${base}/monitors/abc`, { method: "POST" });
		await new Promise((resolve) => setTimeout(resolve, 200));

		expect(await runAsSystem(() => AuditLogModel.countDocuments({}))).toBe(0);
	});

	it("shows a team only its own entries, and the operator every team's", async () => {
		await service.record({ teamId: teamA, action: "sign-in" });
		await service.record({ teamId: teamB, action: "sign-in" });

		expect((await runAsTeam(teamA, () => service.getPage(0, 10, false))).logs.map((l) => l.teamId)).toEqual([teamA]);
		expect((await runAsTeam(teamB, () => service.getPage(0, 10, true))).count).toBe(2);
	});
});
