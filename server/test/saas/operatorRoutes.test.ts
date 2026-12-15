import "./registerPlugins.ts";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import express, { Router, type RequestHandler } from "express";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { buildRouter, type AuthMiddlewareLookup } from "../../src/api/routes/buildRouter.ts";
import type { RouteTable } from "../../src/api/routes/defineRoutes.ts";
import { connectRoutes } from "../../src/api/routes/connectRoutes.ts";
import { diagnosticRoutes } from "../../src/api/routes/diagnosticRoutes.ts";
import { logRoutes } from "../../src/api/routes/logRoutes.ts";
import { queueRoutes } from "../../src/api/routes/queueRoutes.ts";
import { settingsRoutes } from "../../src/api/routes/settingsRoutes.ts";
import { requestAsSystem, wrapAuthLookup } from "../../src/saas/requestScope.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

// Upstream's installation-wide route tables, mounted at the prefixes config/routes.ts gives them
const OPERATOR_TABLES: [string, RouteTable<unknown>][] = [
	["/api/v1/connect", connectRoutes as RouteTable<unknown>],
	["/api/v1/diagnostic", diagnosticRoutes as RouteTable<unknown>],
	["/api/v1/queue", queueRoutes as RouteTable<unknown>],
	["/api/v1/logs", logRoutes as RouteTable<unknown>],
	["/api/v1/settings", settingsRoutes as RouteTable<unknown>],
];
const team = new mongoose.Types.ObjectId().toString();

// Stands in for upstream's JWT and API key checks: the caller is whoever the headers say
const identify =
	(viaKey: boolean): RequestHandler =>
	(req, _res, next) => {
		if (!req.headers["x-role"]) return next(Object.assign(new Error("Unauthorized"), { status: 401 }));
		req.user = { id: "u1", teamId: team, role: [String(req.headers["x-role"])] } as never;
		if (viaKey || req.headers["x-key"]) req.apiKey = { id: "k1" } as never;
		next();
	};

// Each route answers 200 once past auth and roles: a stub controller with every handler
const stubController = new Proxy({}, { get: () => ((_req, res) => res.json({ ok: true })) as RequestHandler });
const fill = (path: string) => path.replace(/:[A-Za-z]+/g, "x");
const routes = OPERATOR_TABLES.flatMap(([prefix, table]) =>
	table.routes.map((route) => ({ method: route.method.toUpperCase(), url: `${prefix}${fill(route.path)}`, upstreamRoles: route.roles }))
);
// Reading the settings stays open to a team's admin; everything else here is the operator's
const isTeamReadable = (route: { method: string; url: string }) => route.method === "GET" && route.url.startsWith("/api/v1/settings");

const MOUNTS = {
	"app.use(prefix, router)": (app: express.Express, lookup: AuthMiddlewareLookup) => {
		for (const [prefix, table] of OPERATOR_TABLES) app.use(prefix, buildRouter(table, stubController, lookup));
	},
	"nested under an /api/v1 router": (app: express.Express, lookup: AuthMiddlewareLookup) => {
		const api = Router();
		for (const [prefix, table] of OPERATOR_TABLES) api.use(prefix.replace("/api/v1", ""), buildRouter(table, stubController, lookup));
		app.use("/api/v1", api);
	},
};

const servers: { close: () => void }[] = [];
const bases: Record<string, string> = {};

beforeAll(() => {
	for (const [name, mount] of Object.entries(MOUNTS)) {
		const lookup = wrapAuthLookup({ jwt: identify(false), statusPage: identify(false), apiKey: () => [identify(true)] }, async () => null);
		const app = express();
		app.use(express.json());
		app.use(requestAsSystem);
		mount(app, lookup);
		app.use(handleErrors(createMockLogger() as never));
		const server = app.listen(0);
		servers.push(server);
		bases[name] = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	}
});

afterAll(() => {
	for (const server of servers) server.close();
});

const call = async (base: string, route: { method: string; url: string }, headers: Record<string, string>) =>
	(
		await fetch(`${base}${route.url}`, {
			method: route.method,
			headers: { "content-type": "application/json", ...headers },
			body: route.method === "GET" ? undefined : "{}",
		})
	).status;

describe.each(Object.keys(MOUNTS))("operator-only routes, %s", (mount) => {
	it("covers every installation-wide route", () => {
		expect(routes.length).toBeGreaterThanOrEqual(20);
	});

	it.each(routes.filter((route) => !isTeamReadable(route)).map((route) => [`${route.method} ${route.url}`, route]))(
		"%s refuses a customer's admin and a customer's API key",
		async (_name, route) => {
			expect(await call(bases[mount] as string, route, { "x-role": "admin" })).toBe(403);
			expect(await call(bases[mount] as string, route, { "x-role": "admin", "x-key": "1" })).toBe(403);
			expect(await call(bases[mount] as string, route, { "x-role": "superadmin" })).not.toBe(403);
		}
	);

	it("leaves reading the settings to a customer's admin", async () => {
		expect(await call(bases[mount] as string, { method: "GET", url: "/api/v1/settings/" }, { "x-role": "admin" })).toBe(200);
	});
});
