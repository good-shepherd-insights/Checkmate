import "./registerPlugins.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import express, { type RequestHandler } from "express";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { TagModel } from "../../src/domain/tags/tag.model.ts";
import { requestAsSystem, wrapAuthLookup } from "../../src/saas/requestScope.ts";
import { runAsSystem } from "../../src/saas/tenantContext.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const A = new mongoose.Types.ObjectId().toString();
const B = new mongoose.Types.ObjectId().toString();
let mongod: MongoMemoryServer;
let base: string;
let close: () => Promise<void>;

// Stands in for upstream's JWT check: the caller is whoever the headers say
const fakeAuth: RequestHandler = (req, _res, next) => {
	if (!req.headers["x-team"]) return next(Object.assign(new Error("Unauthorized"), { status: 401 }));
	req.user = { id: "u1", teamId: req.headers["x-team"], role: [req.headers["x-role"] ?? "admin"] } as never;
	next();
};
const tagNames: RequestHandler = async (_req, res) => {
	res.json((await TagModel.find({}).sort({ name: 1 }).lean()).map((tag) => tag.name));
};

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	// a published page needs no login; a signed-in viewer (unpublished page) arrives with their user set
	const statusPage: RequestHandler = (req, res, next) => (req.headers["x-team"] ? fakeAuth(req, res, next) : next());
	const auth = wrapAuthLookup({ jwt: fakeAuth, statusPage, apiKey: () => [fakeAuth] }, async () => B);

	const app = express();
	app.use(requestAsSystem);
	app.get("/api/v1/tags", auth.jwt, tagNames);
	app.get("/api/v1/tags/by-key", ...auth.apiKey(null), tagNames);
	app.get("/api/v1/public", tagNames); // no login: system, e.g. sign-in or a heartbeat ping
	app.get("/api/v1/status-page/:url", auth.statusPage, tagNames);
	app.get("/api/v1/logs", auth.jwt, (_req, res) => res.json("logs"));
	app.patch("/api/v1/settings", auth.jwt, (_req, res) => res.json("saved"));
	app.get("/api/v1/settings", auth.jwt, (_req, res) => res.json("settings"));
	app.use(handleErrors(createMockLogger() as never));
	const server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	close = () => new Promise((resolve) => server.close(() => resolve()));
}, 120_000);

afterAll(async () => {
	await close();
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await runAsSystem(async () => {
		await TagModel.deleteMany({});
		await TagModel.create([
			{ teamId: A, name: "a-tag" },
			{ teamId: B, name: "b-tag" },
		]);
	});
});

const get = async (path: string, headers: Record<string, string> = {}, method = "GET") => {
	const res = await fetch(`${base}${path}`, { method, headers });
	return { status: res.status, body: (await res.json()) as unknown };
};

describe("request scope in hosted mode", () => {
	it("runs a signed-in request as the caller's team, by JWT or API key", async () => {
		expect((await get("/api/v1/tags", { "x-team": A })).body).toEqual(["a-tag"]);
		expect((await get("/api/v1/tags/by-key", { "x-team": B })).body).toEqual(["b-tag"]);
	});

	it("runs a request with no login as system", async () => {
		expect((await get("/api/v1/public")).body).toEqual(["a-tag", "b-tag"]);
	});

	it("runs a status page as its own team, and hides an unpublished one from other teams", async () => {
		expect((await get("/api/v1/status-page/x")).body).toEqual(["b-tag"]); // the page is B's, so it shows only B's data
		expect((await get("/api/v1/status-page/x", { "x-team": B })).body).toEqual(["b-tag"]);
		expect((await get("/api/v1/status-page/x", { "x-team": A })).status).toBe(404); // the page is B's
	});

	it("keeps installation-wide routes for the operator", async () => {
		expect((await get("/api/v1/logs", { "x-team": A, "x-role": "admin" })).status).toBe(403);
		expect((await get("/api/v1/logs", { "x-team": A, "x-role": "superadmin" })).status).toBe(200);
		expect((await get("/api/v1/settings", { "x-team": A, "x-role": "admin" }, "PATCH")).status).toBe(403);
		expect((await get("/api/v1/settings", { "x-team": A, "x-role": "admin" })).status).toBe(200);
	});
});
