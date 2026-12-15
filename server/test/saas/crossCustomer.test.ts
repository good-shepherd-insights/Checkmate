import "./enableSaas.ts";
import "../../src/saas/register.ts";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import http, { type Server } from "node:http";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../../src/app.ts";
import { initializeControllers } from "../../src/config/controllers.ts";
import { buildApi } from "../../src/config/services.api.ts";
import { buildShared } from "../../src/config/services.shared.ts";
import { SettingsService } from "../../src/domain/app-settings/app-settings.service.ts";
import { validateEnv } from "../../src/config/envValidation.ts";
import { JobScheduler } from "../../src/worker/worker.job-scheduler.ts";
import { MonitorModel } from "../../src/domain/monitors/monitor.model.ts";
import { TagModel } from "../../src/domain/tags/tag.model.ts";
import { NotificationModel } from "../../src/domain/notifications/notification.model.ts";
import { IncidentModel } from "../../src/domain/incidents/incident.model.ts";
import { MaintenanceWindowModel } from "../../src/domain/maintenance-windows/maintenance-window.model.ts";
import { StatusPageModel } from "../../src/domain/status-pages/status-page.model.ts";
import { ProxyModel } from "../../src/domain/proxies/proxy.model.ts";
import { InviteModel } from "../../src/domain/invites/invite.model.ts";
import { UserModel } from "../../src/domain/users/user.model.ts";
import { CustomersRepository } from "../../src/saas/customers/customer.repository.ts";
import { runAsSystem, runAsTeam } from "../../src/saas/tenantContext.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";
import { authRoutes } from "../../src/api/routes/authRoutes.ts";
import { monitorRoutes } from "../../src/api/routes/monitorRoutes.ts";
import { checkRoutes } from "../../src/api/routes/checkRoutes.ts";
import { geoCheckRoutes } from "../../src/api/routes/geoCheckRoutes.ts";
import { inviteRoutes } from "../../src/api/routes/inviteRoutes.ts";
import { maintenanceWindowRoutes } from "../../src/api/routes/maintenanceWindowRoutes.ts";
import { statusPageRoutes } from "../../src/api/routes/statusPageRoutes.ts";
import { notificationRoutes } from "../../src/api/routes/notificationRoutes.ts";
import { tagRoutes } from "../../src/api/routes/tagRoutes.ts";
import { incidentRoutes } from "../../src/api/routes/incidentRoutes.ts";
import { proxyRoutes } from "../../src/api/routes/proxyRoutes.ts";
import { egressRoutes } from "../../src/api/routes/egressRoutes.ts";
import { teamRoutes } from "../../src/api/routes/teamRoutes.ts";
import { apiKeyRoutes } from "../../src/api/routes/apiKeyRoutes.ts";
import type { RouteTable } from "../../src/api/routes/defineRoutes.ts";

const JWT_SECRET = "cross-customer-test-secret";
const MARK = "customer-b-private";

// Every customer-facing route table, at the prefix config/routes.ts mounts it on
const TABLES: [string, RouteTable<unknown>][] = (
	[
		["/api/v1/auth", authRoutes],
		["/api/v1/monitors", monitorRoutes],
		["/api/v1/checks", checkRoutes],
		["/api/v1/geo-checks", geoCheckRoutes],
		["/api/v1/invite", inviteRoutes],
		["/api/v1/maintenance-window", maintenanceWindowRoutes],
		["/api/v1/status-page", statusPageRoutes],
		["/api/v1/notifications", notificationRoutes],
		["/api/v1/tags", tagRoutes],
		["/api/v1/incidents", incidentRoutes],
		["/api/v1/proxies", proxyRoutes],
		["/api/v1/egress", egressRoutes],
		["/api/v1/teams", teamRoutes],
		["/api/v1/api-keys", apiKeyRoutes],
	] as [string, RouteTable<unknown>][]
).filter(([, table]) => table.routes.some((route) => (route.auth ?? table.auth) !== "none"));

let mongod: MongoMemoryServer;
let server: Server;
let base: string;
let tokenA: string;
const tokenTeamA = () => (jwt.decode(tokenA) as { teamId: string }).teamId;
const b: Record<string, string> = {};
const bCollections = ["monitors", "tags", "notifications", "incidents", "maintenancewindows", "statuspages", "proxies", "invites", "users", "teams"];
// Nothing of A's may point at B's data after A's requests: a cross-customer write would show up here
const aPointingAtB = async () => {
	const ids = Object.entries(b)
		.filter(([key]) => key !== "team")
		.map(([, id]) => id);
	const found: string[] = [];
	for (const name of bCollections.filter((name) => name !== "teams")) {
		const docs = await mongoose.connection
			.collection(name)
			.find({ teamId: new mongoose.Types.ObjectId(tokenTeamA()) })
			.toArray();
		for (const doc of docs) if (ids.some((id) => JSON.stringify(doc).includes(id))) found.push(`${name} ${String(doc._id)}`);
	}
	return found;
};
const snapshotB = async () => {
	const out: Record<string, unknown[]> = {};
	for (const name of bCollections) {
		const filter = name === "teams" ? { _id: new mongoose.Types.ObjectId(b.team) } : { teamId: new mongoose.Types.ObjectId(b.team) };
		out[name] = await mongoose.connection.collection(name).find(filter).sort({ _id: 1 }).toArray();
	}
	return JSON.stringify(out);
};

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	Object.assign(process.env, {
		DB_CONNECTION_STRING: mongod.getUri(),
		JWT_SECRET,
		CLIENT_HOST: "http://localhost",
		TELEMETRY_ENABLED: "false",
		QUEUE_PRIMARY_PROCESSES: "false",
		MCP_ENABLED: "true",
	});
	const logger = createMockLogger() as never;
	const env = validateEnv(logger);
	const settingsService = new SettingsService(env);
	const envSettings = settingsService.getSettings();

	await runAsSystem(async () => {
		const shared = await buildShared({ logger, envSettings, settingsService, encryptionKeys: [] });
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
			envSettings,
			frontendPath: "/nonexistent",
			openApiSpec: {},
		});
		server = app.listen(0);
		base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

		const customers = new CustomersRepository();
		const [a, bc] = [await customers.findOrCreate("customer-a"), await customers.findOrCreate("customer-b")];
		b.team = bc.teamId;
		const user = (teamId: string, email: string) =>
			UserModel.create({ firstName: "F", lastName: "L", email, password: "x", role: ["admin"], teamId, isVerified: true });
		const userA = await user(a.teamId, "a@a.test");
		const userB = await user(bc.teamId, "b@b.test");
		b.user = String(userB._id);
		tokenA = jwt.sign({ id: String(userA._id), email: "a@a.test", teamId: a.teamId, role: ["admin"] }, JWT_SECRET, { expiresIn: "1h" });
	});

	await runAsTeam(b.team, async () => {
		const monitor = await MonitorModel.create({ userId: b.user, name: MARK, type: "http", url: "https://b.example.test", interval: 60_000 } as never);
		b.monitor = String(monitor._id);
		b.tag = String((await TagModel.create({ name: MARK } as never))._id);
		b.notification = String(
			(await NotificationModel.create({ userId: b.user, type: "webhook", notificationName: MARK, address: "https://b.example.test/hook" } as never))
				._id
		);
		b.incident = String((await IncidentModel.create({ monitorId: b.monitor, startTime: new Date() } as never))._id);
		b.maintenance = String(
			(
				await MaintenanceWindowModel.create({
					name: MARK,
					monitorId: b.monitor,
					active: true,
					start: new Date(),
					end: new Date(Date.now() + 3_600_000),
				} as never)
			)._id
		);
		const page = await StatusPageModel.create({
			userId: b.user,
			type: ["uptime"],
			companyName: MARK,
			url: "customer-b-page",
			timezone: "UTC",
			monitors: [b.monitor],
			isPublished: false,
		} as never);
		b.statusPage = String(page._id);
		b.proxy = String((await ProxyModel.create({ name: MARK, protocol: "http", host: "proxy.b.example.test", port: 8080 } as never))._id);
		b.invite = String((await InviteModel.create({ email: "invitee@b.test", role: ["user"], token: MARK } as never))._id);
	});
}, 300_000);

afterAll(async () => {
	server?.close();
	await mongoose.disconnect();
	await mongod.stop();
});

// Path parameters filled with customer B's ids, so every request from customer A aims at B's data
const ID_BY_PREFIX: Record<string, keyof typeof b> = {
	"/api/v1/notifications": "notification",
	"/api/v1/tags": "tag",
	"/api/v1/maintenance-window": "maintenance",
	"/api/v1/status-page": "statusPage",
	"/api/v1/proxies": "proxy",
	"/api/v1/invite": "invite",
	"/api/v1/incidents": "incident",
	"/api/v1/monitors": "monitor",
	"/api/v1/checks": "monitor",
	"/api/v1/geo-checks": "monitor",
};
const fill = (prefix: string, path: string, ids: Record<string, string | undefined>) =>
	path
		.replace(":monitorId", ids.monitor as string)
		.replace(":incidentId", ids.incident as string)
		.replace(":userId", ids.user as string)
		.replace(":url", ids.page as string)
		.replace(":teamId", ids.team as string)
		.replace(":id", (ids[ID_BY_PREFIX[prefix] ?? "monitor"] ?? ids.monitor) as string)
		.replace(/:[A-Za-z]+/g, "x");

// The same request aimed at B's ids, and at ids that exist nowhere
const requests = () => {
	const unknownId = () => new mongoose.Types.ObjectId().toString();
	const nowhere: Record<string, string> = Object.fromEntries(Object.keys(b).map((key) => [key, unknownId()]));
	nowhere.page = "no-such-page";
	return TABLES.flatMap(([prefix, table]) =>
		table.routes
			.filter((route) => (route.auth ?? table.auth) !== "none")
			.map((route) => ({
				method: route.method.toUpperCase(),
				url: `${prefix}${fill(prefix, route.path, { ...b, page: "customer-b-page" })}`,
				control: `${prefix}${fill(prefix, route.path, nowhere)}`,
				controlIds: nowhere,
			}))
	);
};

let requestCount = 0;
// Each request from its own loopback address: upstream's per-IP limits must not make two equal requests differ
const send = (method: string, url: string, authorization: string, body?: unknown) =>
	new Promise<{ status: number; text: string }>((resolve, reject) => {
		requestCount += 1;
		const payload = body === undefined ? undefined : JSON.stringify(body);
		const req = http.request(
			`${base}${url}`,
			{
				method,
				localAddress: `127.0.${Math.floor(requestCount / 250) % 250}.${(requestCount % 250) + 2}`,
				headers: { authorization, "content-type": "application/json", accept: "application/json, text/event-stream" },
			},
			(res) => {
				let text = "";
				res.on("data", (chunk) => (text += chunk));
				res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
			}
		);
		req.on("error", reject);
		req.end(payload);
	});

let keyA = "";
beforeAll(async () => {
	// upstream creates its settings row on its first read, and two first reads can race (E11000): get past that first
	for (let i = 0; i < 5 && (await send("GET", "/api/v1/egress/", `Bearer ${tokenA}`)).status !== 200; i++);
	const created = await send("POST", "/api/v1/api-keys", `Bearer ${tokenA}`, { name: "a-key", scopes: ["*:read", "*:write"] });
	keyA = created.text.match(/ckm_[A-Za-z0-9_-]+/)?.[0] ?? "";
	expect(keyA).not.toBe("");
});

const body = (monitorId: string) => ({ name: `pwned-${new mongoose.Types.ObjectId()}`, monitorIds: [monitorId], monitors: [monitorId] });

describe("one customer cannot reach another's data", () => {
	it.each([
		["a signed-in admin", () => `Bearer ${tokenA}`],
		["an API key", () => `Bearer ${keyA}`],
	])(
		"on any route, as %s: B's data looks exactly like data that does not exist, and stays unchanged",
		async (_who, credential) => {
			const before = await snapshotB();
			const failures: string[] = [];
			const list = requests();
			expect(list.length).toBeGreaterThan(80);

			for (const request of list) {
				const aimed = await send(request.method, request.url, credential(), request.method === "GET" ? undefined : body(b.monitor as string));
				const control = await send(
					request.method,
					request.control,
					credential(),
					request.method === "GET" ? undefined : body(request.controlIds.monitor as string)
				);
				if (aimed.status !== control.status) {
					failures.push(`${request.method} ${request.url} -> ${aimed.status}, but ${control.status} for an unknown id: ${aimed.text.slice(0, 150)}`);
				}
				if (aimed.text.includes(MARK)) failures.push(`${request.method} ${request.url} -> ${aimed.status} returned B's data`);
			}

			expect(failures).toEqual([]);
			expect(await snapshotB()).toBe(before);
			expect(await aPointingAtB()).toEqual([]);
		},
		600_000
	);

	it("through the AI (MCP) endpoint: every tool aimed at B's ids answers as for unknown ids", async () => {
		const call = async (name: string, args: Record<string, unknown>) =>
			(await send("POST", "/api/v1/mcp", `Bearer ${keyA}`, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })).text;
		const tools = (await send("POST", "/api/v1/mcp", `Bearer ${keyA}`, { jsonrpc: "2.0", id: 1, method: "tools/list" })).text;
		const names = [...new Set([...tools.matchAll(/"name":"([a-z_]+)"/g)].map((match) => match[1] as string))];
		expect(names.length).toBeGreaterThan(5);
		const before = await snapshotB();
		const unknown = new mongoose.Types.ObjectId().toString();
		const args = (id: string) => ({ monitorId: id, id, incidentId: id, notificationId: id, monitorIds: [id], dateRange: "week" });
		for (const name of names) {
			const aimed = await call(name, args(b.monitor as string));
			const control = await call(name, args(unknown));
			expect(aimed.includes(MARK)).toBe(false);
			expect(aimed.replaceAll(b.monitor as string, "<id>")).toBe(control.replaceAll(unknown, "<id>"));
		}
		expect(await snapshotB()).toBe(before);
	}, 600_000);

	it("on public status pages: a page shows only its own team's monitors", async () => {
		// A's published page that lists B's monitor (as if someone forged the list): the public view must not show it
		await mongoose.connection.collection("statuspages").insertOne({
			userId: new mongoose.Types.ObjectId(),
			teamId: new mongoose.Types.ObjectId(tokenTeamA()),
			type: ["uptime"],
			companyName: "a-page",
			url: "customer-a-page",
			timezone: "UTC",
			monitors: [new mongoose.Types.ObjectId(b.monitor)],
			isPublished: true,
		});
		const page = await send("GET", "/api/v1/status-page/customer-a-page?type=uptime", "");
		expect(page.text.includes(MARK)).toBe(false);
	});
});
