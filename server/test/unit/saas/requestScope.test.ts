import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { AddressInfo } from "node:net";
import { afterAuthAsTeam } from "../../../src/saas/requestScope.ts";

// Stands in for upstream's sign-in: the caller is a team's admin, or the operator with x-operator
const signedIn: RequestHandler = (req, _res, next) => {
	req.user = { id: "u1", teamId: "6b218652f30a8c56a0877aa5", role: [req.headers["x-operator"] ? "superadmin" : "admin"] } as never;
	next();
};
const answer: ErrorRequestHandler = (error: { status?: number }, _req, res, _next) => {
	res.status(error.status ?? 500).json({});
};

// No database: hosted mode's scope in front of a route that answers 200 for any path
let base = "";
let close = () => {};
beforeAll(async () => {
	const app = express();
	app.use(afterAuthAsTeam(signedIn));
	app.use((_req, res) => res.json({ ok: true }));
	app.use(answer);
	const server = app.listen(0);
	await new Promise((resolve) => server.once("listening", resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	close = () => server.close();
});
afterAll(() => close());

const status = async (method: string, path: string, operator = false) =>
	(await fetch(base + path, { method, headers: operator ? { "x-operator": "1" } : {} })).status;

describe("installation-wide routes are the operator's", () => {
	it.each([
		["GET", "/api/v1/logs"],
		["GET", "/api/v1/queue/jobs"],
		["POST", "/api/v1/connect/backups"],
		["GET", "/api/v1/diagnostic/system"],
		["PATCH", "/api/v1/settings"],
		["GET", "/api/v1/logs/"],
		// Express routes match any case, so these reach the same routes
		["GET", "/API/v1/Logs"],
		["GET", "/api/v1/QUEUE/jobs"],
		["PATCH", "/Api/V1/Settings"],
		// deleting a user leaves their sign-in: people are removed through Beacon's team route
		["DELETE", "/api/v1/auth/users/u2"],
		["DELETE", "/api/v1/auth/user"],
		["DELETE", "/api/v1/auth/user/"],
	])("refuses a team's admin: %s %s", async (method, path) => {
		expect(await status(method, path)).toBe(403);
	});

	it("lets the operator in", async () => {
		expect(await status("GET", "/API/v1/Logs", true)).toBe(200);
	});

	it("leaves a team's own routes and reading the settings to the team", async () => {
		expect(await status("GET", "/api/v1/settings")).toBe(200);
		expect(await status("GET", "/api/v1/monitors")).toBe(200);
		expect(await status("GET", "/api/v1/logsheet")).toBe(200); // a prefix match needs the slash
		expect(await status("GET", "/api/v1/auth/users/u2")).toBe(200);
	});
});
