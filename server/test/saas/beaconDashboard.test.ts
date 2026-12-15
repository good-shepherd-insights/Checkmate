import { STUB_PORT } from "./beaconEnv.ts";
import "../../src/saas/register.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import express from "express";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../../src/app.ts";
import { initializeControllers } from "../../src/config/controllers.ts";
import { buildApi } from "../../src/config/services.api.ts";
import { buildShared } from "../../src/config/services.shared.ts";
import { SettingsService } from "../../src/domain/app-settings/app-settings.service.ts";
import { validateEnv } from "../../src/config/envValidation.ts";
import { JobScheduler } from "../../src/worker/worker.job-scheduler.ts";
import { UserModel } from "../../src/domain/users/user.model.ts";
import { CustomersRepository } from "../../src/saas/customers/customer.repository.ts";
import { SiteModel } from "../../src/saas/beacon/site.model.ts";
import { runAsSystem, runAsTeam } from "../../src/saas/tenantContext.ts";
import { NotificationModel } from "../../src/domain/notifications/notification.model.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const JWT_SECRET = "beacon-dashboard-test-secret";
const OPERATOR = `Bearer ${process.env.SAAS_OPERATOR_TOKEN}`;

// Every call that reaches Beacon or connect: proves what the dashboard did (and didn't) send
const calls: string[] = [];
let connectStatus = "pending";
let stub: Server;
let mongod: MongoMemoryServer;
let server: Server;
let base: string;
const tokens: Record<string, string> = {};
const teams: Record<string, string> = {};

const api = async (token: string, method: string, path: string, body?: unknown) => {
	const res = await fetch(`${base}/api/v1/saas${path}`, {
		method,
		headers: { authorization: token.startsWith("Bearer") ? token : `Bearer ${token}`, "content-type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	return { status: res.status, body: (await res.json().catch(() => null)) as { data?: Record<string, unknown> } | null };
};

beforeAll(async () => {
	const fake = express();
	fake.use(express.json());
	fake.all("/beacon/{*rest}", (req, res) => {
		calls.push(`${req.method} ${req.originalUrl.replace("/beacon", "")}`);
		res.json({ daily: [{ day: "2026-12-14", requests: { search: 3, ai: 2 } }], crawlers: [] });
	});
	fake.post("/connect/v1/sessions", (_req, res) =>
		res.status(201).json({ id: `s${calls.length}`, url: "https://connect.test/s/1", status: "needs_domain" })
	);
	fake.get("/connect/v1/sessions/:id", (req, res) => {
		calls.push(`connect GET ${req.params.id}`);
		res.json({ id: req.params.id, domain: "new.test", status: connectStatus });
	});
	fake.post("/zitadel/v2/organizations/_search", (req, res) => res.json({ result: [{ name: `Org ${req.body.queries[0].idQuery.id}` }] }));
	stub = fake.listen(STUB_PORT);

	mongod = await MongoMemoryServer.create();
	Object.assign(process.env, {
		DB_CONNECTION_STRING: mongod.getUri(),
		JWT_SECRET,
		CLIENT_HOST: "http://localhost",
		TELEMETRY_ENABLED: "false",
		QUEUE_PRIMARY_PROCESSES: "false",
	});
	const logger = createMockLogger() as never;
	const env = validateEnv(logger);
	const settingsService = new SettingsService(env);
	await runAsSystem(async () => {
		const shared = await buildShared({ logger, envSettings: settingsService.getSettings(), settingsService, encryptionKeys: [] });
		const scheduler = new JobScheduler(
			shared.jobsRepository,
			shared.queueWorkersRepository,
			shared.monitorsRepository,
			"all",
			logger,
			shared.workerId,
			false
		);
		const services = buildApi(shared, scheduler);
		const app = createApp({
			apiServices: services,
			controllers: initializeControllers(services),
			envSettings: settingsService.getSettings(),
			frontendPath: "/nonexistent",
			openApiSpec: {},
		});
		server = app.listen(0);
		base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

		const customers = new CustomersRepository();
		for (const name of ["a", "b", "agency", "other-agency"]) {
			const customer = await customers.findOrCreate(name);
			teams[name] = customer.teamId;
			const user = await UserModel.create({
				firstName: "F",
				lastName: "L",
				email: `${name}@x.test`,
				password: "x",
				role: ["admin"],
				teamId: customer.teamId,
				isVerified: true,
			});
			tokens[name] = jwt.sign({ id: String(user._id), email: `${name}@x.test`, teamId: customer.teamId, role: ["admin"] }, JWT_SECRET, {
				expiresIn: "1h",
			});
		}
		await customers.setEnabledFeatures("agency", ["agency"]);
		await customers.setEnabledFeatures("other-agency", ["agency"]);
		await customers.setAgency("a", "agency");
	});
	expect((await api(OPERATOR, "POST", "/operator/sites", { externalId: "a", hostname: "a.test" })).status).toBe(200);
	expect((await api(OPERATOR, "POST", "/operator/sites", { externalId: "b", hostname: "b.test" })).status).toBe(200);
});

afterAll(async () => {
	for (const s of [server, stub]) {
		s?.closeAllConnections();
		s?.close();
	}
	await mongoose.disconnect();
	await mongod?.stop();
});

beforeEach(() => {
	calls.length = 0;
});

describe("a customer's websites", () => {
	it("lists only the caller's own", async () => {
		const { body } = await api(tokens.a, "GET", "/sites");
		expect((body?.data as unknown as { hostname: string }[]).map((s) => s.hostname)).toEqual(["a.test"]);
	});

	it("reads Beacon for its own site, and answers 404 without calling Beacon for another customer's", async () => {
		expect((await api(tokens.a, "GET", "/sites/a.test/crawlers?days=7")).status).toBe(200);
		expect(calls).toEqual(["GET /sites/a.test/crawlers?days=7"]);
		calls.length = 0;
		for (const [method, path] of [
			["GET", "/sites/b.test/crawlers"],
			["POST", "/sites/b.test/purge"],
			["PATCH", "/sites/b.test"],
			["DELETE", "/sites/b.test"],
		]) {
			expect((await api(tokens.a, method, path, method === "PATCH" ? { credit: true } : undefined)).status).toBe(404);
		}
		expect(calls).toEqual([]);
	});

	it("leaves the badge to the operator: a customer can't change settings, the operator only on a linked site", async () => {
		expect((await api(tokens.a, "PATCH", "/sites/a.test", { credit: false })).status).toBe(404);
		expect((await api(OPERATOR, "PATCH", "/operator/sites/a.test/badge", { credit: false })).status).toBe(200);
		expect((await api(OPERATOR, "PATCH", "/operator/sites/unlinked.test/badge", { credit: false })).status).toBe(404);
		expect(calls).toEqual(["PATCH /sites/a.test"]);
	});
});

describe("agencies", () => {
	it("hides agency routes from a customer", async () => {
		expect((await api(tokens.a, "GET", "/agency/clients")).status).toBe(404);
	});

	it("lists its own clients only", async () => {
		const { body } = await api(tokens.agency, "GET", "/agency/clients");
		expect((body?.data as unknown as { teamId: string }[]).map((c) => c.teamId)).toEqual([teams.a]);
		expect(((await api(tokens["other-agency"], "GET", "/agency/clients")).body?.data as unknown as unknown[]).length).toBe(0);
	});

	it("switches only into its own clients' teams, and back", async () => {
		expect((await api(tokens.agency, "POST", "/me/team", { teamId: teams.b })).status).toBe(404);
		expect((await api(tokens["other-agency"], "POST", "/me/team", { teamId: teams.a })).status).toBe(404);
		expect((await api(tokens.a, "POST", "/me/team", { teamId: teams.agency })).status).toBe(404);

		const switched = (await api(tokens.agency, "POST", "/me/team", { teamId: teams.a })).body?.data?.token as string;
		expect(jwt.decode(switched)).toMatchObject({ teamId: teams.a, homeTeamId: teams.agency });
		// as the agency, inside the client's team: the client's site, with the agency's settings
		expect((await api(switched, "PATCH", "/sites/a.test", { shield: true })).status).toBe(200);
		expect((await api(switched, "GET", "/sites/b.test")).status).toBe(404);
		// from the client's team, no hop to another client, and back home drops homeTeamId
		expect((await api(switched, "POST", "/me/team", { teamId: teams.b })).status).toBe(404);
		const back = (await api(switched, "POST", "/me/team", { teamId: teams.agency })).body?.data?.token as string;
		expect(jwt.decode(back)).not.toHaveProperty("homeTeamId");
	});
});

describe("an agency user working in a client's team", () => {
	const userOf = (name: string) => (jwt.decode(tokens[name]) as { id: string }).id;

	it("creates a monitor there under their own id, once switched into a linked client", async () => {
		const switched = (await api(tokens.agency, "POST", "/me/team", { teamId: teams.a })).body?.data?.token as string;
		const res = await fetch(`${base}/api/v1/monitors`, {
			method: "POST",
			headers: { authorization: `Bearer ${switched}`, "content-type": "application/json" },
			body: JSON.stringify({ name: "agency-made", type: "http", url: "https://a.test", interval: 60_000 }),
		});
		expect(res.status).toBe(200);
	});

	it("names only themselves: another user's id stays refused, in the client's team and outside it", async () => {
		const save = (teamId: string, actorId: string, userId: string) =>
			runAsTeam(
				teamId,
				() => NotificationModel.create({ userId, type: "webhook", notificationName: "n", address: "https://a.test/hook" } as never),
				actorId
			);
		await expect(save(teams.a, userOf("agency"), userOf("agency"))).resolves.toBeTruthy();
		await expect(save(teams.a, userOf("agency"), userOf("b"))).rejects.toThrow("Unknown User id");
		await expect(save(teams.a, userOf("agency"), userOf("other-agency"))).rejects.toThrow("Unknown User id");
		// without a session in the client's team (no actor), the agency's id is just another team's id
		await expect(
			runAsTeam(teams.a, () =>
				NotificationModel.create({ userId: userOf("agency"), type: "webhook", notificationName: "n", address: "https://a.test/hook" } as never)
			)
		).rejects.toThrow("Unknown User id");
	});
});

describe("adding a website", () => {
	it("acts on what connect says, not on what the event says", async () => {
		const { body } = await api(tokens.a, "POST", "/sites");
		const site = await runAsSystem(() => SiteModel.findById(body?.data?.id));
		const sessionId = site?.connectSessionId as string;

		// unknown session: nothing happens
		expect(
			(
				await fetch(`${base}/api/v1/saas/connect/webhook`, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ type: "domain.live", session: { id: "forged" } }),
				})
			).status
		).toBe(200);
		expect(calls).toEqual([]);

		// a "live" event while connect says stalled: the site is stalled and nothing is added to Beacon
		connectStatus = "stalled";
		await fetch(`${base}/api/v1/saas/connect/webhook`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ type: "domain.live", session: { id: sessionId } }),
		});
		expect(calls).toEqual([`connect GET ${sessionId}`]);
		expect((await runAsSystem(() => SiteModel.findById(site?._id)))?.state).toBe("stalled");
	});
});
