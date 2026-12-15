import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import * as client from "openid-client";
import { OidcService } from "../../src/saas/oidc/oidc.service.ts";
import { CustomerModel } from "../../src/saas/customers/customer.model.ts";
import { CustomersRepository } from "../../src/saas/customers/customer.repository.ts";
import { IdentityModel } from "../../src/saas/oidc/identity.model.ts";
import { IdentitiesRepository } from "../../src/saas/oidc/identity.repository.ts";
import { createSignInGuard } from "../../src/saas/signInGuard.ts";
import { TeamModel } from "../../src/domain/teams/team.model.ts";
import { UserModel } from "../../src/domain/users/user.model.ts";
import MongoUserRepository from "../../src/domain/users/user.repository.mongo.ts";
import { UserService } from "../../src/domain/users/user.service.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const JWT_SECRET = "test-secret";
const CLIENT_ID = "checkmate";
const TENANT_CLAIM = "urn:test:customer";
const ROLE_CLAIM = "urn:test:roles";
const REDIRECT_URI = "https://checkmate.test/api/v1/auth/oidc/callback";

// A minimal OpenID provider: discovery, JWKS and a token endpoint that hands out the ID token queued for a code
const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const codes = new Map<string, Record<string, unknown>>();
let issuer = "";
const provider = http.createServer((req, res) => {
	const send = (body: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
	if (req.url === "/.well-known/openid-configuration") {
		return send({
			issuer,
			authorization_endpoint: `${issuer}/authorize`,
			token_endpoint: `${issuer}/token`,
			jwks_uri: `${issuer}/jwks`,
			response_types_supported: ["code"],
			subject_types_supported: ["public"],
			id_token_signing_alg_values_supported: ["RS256"],
			code_challenge_methods_supported: ["S256"],
		});
	}
	if (req.url === "/jwks") return send({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }] });
	if (req.url === "/token") {
		let body = "";
		req.on("data", (chunk) => (body += chunk));
		req.on("end", () => {
			const claims = codes.get(new URLSearchParams(body).get("code") ?? "");
			if (!claims) return res.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ error: "invalid_grant" }));
			const idToken = jwt.sign(claims, privateKey, { algorithm: "RS256", keyid: "k1", issuer, audience: CLIENT_ID, expiresIn: "5m" });
			send({ access_token: "at", token_type: "Bearer", id_token: idToken });
		});
		return;
	}
	res.writeHead(404).end();
});

const settings = () => ({ jwtSecret: JWT_SECRET, jwtTTL: "1h" });
const oidcConfig = () => ({
	issuer,
	clientId: CLIENT_ID,
	clientSecret: "s3cret",
	redirectUri: REDIRECT_URI,
	tenantClaim: TENANT_CLAIM,
	roleClaim: ROLE_CLAIM,
	adminRole: "admin",
	operatorSubjects: ["op-1"],
	scopes: "openid email profile",
});

let mongod: MongoMemoryServer;
const auditLogService = { record: async () => {}, getPage: async () => ({ logs: [], count: 0 }) };
let service: OidcService;
let users: MongoUserRepository;
let userService: UserService;
let identities: IdentitiesRepository;

beforeAll(async () => {
	await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
	issuer = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await Promise.all([TeamModel.init(), UserModel.init(), CustomerModel.init(), IdentityModel.init()]);
	const settingsService = { getSettings: settings } as never;
	users = new MongoUserRepository();
	userService = new UserService({ jwt, usersRepository: users, settingsService, logger: createMockLogger() } as never);
	identities = new IdentitiesRepository();
	const insecureDiscovery = ((server: URL, id: string, secret?: string) =>
		client.discovery(server, id, secret, undefined, { execute: [client.allowInsecureRequests] })) as typeof client.discovery;
	service = new OidcService(
		oidcConfig(),
		settingsService,
		new CustomersRepository(),
		identities,
		users,
		userService,
		auditLogService,
		createMockLogger() as never,
		insecureDiscovery
	);
}, 120_000);

afterAll(async () => {
	await Promise.all([TeamModel, UserModel, CustomerModel, IdentityModel].map((model) => (model as typeof TeamModel).deleteMany({})));
	await mongoose.disconnect();
	await mongod.stop();
	await new Promise((resolve) => provider.close(resolve));
});

beforeEach(async () => {
	codes.clear();
	await Promise.all([TeamModel, UserModel, CustomerModel, IdentityModel].map((model) => (model as typeof TeamModel).deleteMany({})));
});

// Starts a sign-in, lets the provider "authenticate" the user with these claims, and returns the callback inputs
const signIn = async (claims: Record<string, unknown>, tamper: (q: URLSearchParams, nonce: string) => void = () => {}) => {
	const { redirectTo, pending } = await service.start();
	const auth = new URL(redirectTo);
	const nonce = auth.searchParams.get("nonce") as string;
	const code = crypto.randomUUID();
	codes.set(code, { nonce, ...claims });
	const callback = new URLSearchParams({ code, state: auth.searchParams.get("state") as string });
	tamper(callback, nonce);
	return { query: callback.toString(), pending };
};
const finish = async (claims: Record<string, unknown>, tamper?: (q: URLSearchParams, nonce: string) => void) => {
	const { query, pending } = await signIn(claims, tamper);
	const { token, idToken } = await service.finish(query, pending);
	expect(idToken).toBeTruthy(); // kept by the client to end the provider session on logout
	return token;
};
const ada = { sub: "ada-1", email: "ada@acme.test", given_name: "Ada", family_name: "L", [TENANT_CLAIM]: "acme" };

describe("Sign in with the OIDC provider", () => {
	it("sends the browser to the provider with PKCE, state and nonce", async () => {
		const { redirectTo } = await service.start();
		const url = new URL(redirectTo);
		expect(url.origin + url.pathname).toBe(`${issuer}/authorize`);
		expect(url.searchParams.get("code_challenge_method")).toBe("S256");
		expect(url.searchParams.has("prompt")).toBe(false); // a live provider session signs in without a screen
		for (const p of ["state", "nonce", "code_challenge"]) expect(url.searchParams.get(p)).toBeTruthy();
		expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT_URI);
		expect(url.searchParams.get("scope")).toBe("openid email profile");
	});

	it("makes one team per customer on first sign-in, and reuses it", async () => {
		const first = jwt.verify(await finish(ada), JWT_SECRET) as Record<string, unknown>;
		const second = jwt.verify(await finish(ada), JWT_SECRET) as Record<string, unknown>;
		const bob = jwt.verify(await finish({ ...ada, sub: "bob-1", email: "bob@acme.test" }), JWT_SECRET) as Record<string, unknown>;

		const customers = await CustomerModel.find({}).lean();
		expect(customers.map((c) => c.externalId)).toEqual(["acme"]);
		expect(await TeamModel.countDocuments({})).toBe(1);
		const teamId = String(customers[0]?.teamId);
		expect([first.teamId, second.teamId, bob.teamId]).toEqual([teamId, teamId, teamId]);
		expect(first.id).toBe(second.id);
		expect(await UserModel.countDocuments({})).toBe(2);
	});

	it("keeps customers apart", async () => {
		const a = jwt.verify(await finish(ada), JWT_SECRET) as Record<string, unknown>;
		const b = jwt.verify(await finish({ ...ada, sub: "eve-1", email: "eve@globex.test", [TENANT_CLAIM]: "globex" }), JWT_SECRET) as Record<
			string,
			unknown
		>;
		expect(a.teamId).not.toBe(b.teamId);
	});

	it("takes the role from the provider on every sign-in, and never makes a superadmin", async () => {
		const asAdmin = jwt.verify(await finish({ ...ada, [ROLE_CLAIM]: { admin: { acme: "acme.test" } } }), JWT_SECRET) as Record<string, unknown>;
		expect(asAdmin.role).toEqual(["admin"]);
		const demoted = jwt.verify(await finish({ ...ada, [ROLE_CLAIM]: ["user"] }), JWT_SECRET) as Record<string, unknown>;
		expect(demoted.role).toEqual(["user"]);
		const sneaky = jwt.verify(await finish({ ...ada, [ROLE_CLAIM]: "superadmin" }), JWT_SECRET) as Record<string, unknown>;
		expect(sneaky.role).toEqual(["user"]);
	});

	it("refuses a callback that does not match the sign-in it started", async () => {
		await expect(finish(ada, (q) => q.set("state", "forged"))).rejects.toMatchObject({ status: 401 });
		await expect(finish({ ...ada, nonce: "replayed" })).rejects.toMatchObject({ status: 401 });
		const { query } = await signIn(ada);
		await expect(service.finish(query, undefined)).rejects.toMatchObject({ status: 401 });
		await expect(service.finish(query, jwt.sign({ state: "x", nonce: "y", verifier: "z" }, "not-our-secret"))).rejects.toMatchObject({ status: 401 });
		expect(await UserModel.countDocuments({})).toBe(0);
	});

	it("refuses an account with no customer", async () => {
		const { [TENANT_CLAIM]: _customer, ...noCustomer } = ada;
		await expect(finish(noCustomer)).rejects.toMatchObject({ status: 403 });
	});

	it("refuses an account that moved to another customer", async () => {
		await finish(ada);
		await expect(finish({ ...ada, [TENANT_CLAIM]: "globex" })).rejects.toMatchObject({ status: 403 });
	});

	it("refuses password sign-in and recovery for provider accounts, and leaves password accounts alone", async () => {
		await finish(ada);
		const guard = createSignInGuard(users, identities, auditLogService, false);
		const res = { on: () => {} } as never;
		await expect(guard.passwordSignIn({ body: { email: ada.email } } as never, res, () => {})).rejects.toMatchObject({ status: 401 });
		await expect(guard.recovery({ body: { email: ada.email } } as never, res, () => {})).rejects.toMatchObject({ status: 401 });

		await UserModel.create({
			firstName: "P",
			lastName: "W",
			email: "pw@acme.test",
			password: "x",
			role: ["user"],
			teamId: new mongoose.Types.ObjectId(),
		});
		let passed = false;
		await guard.passwordSignIn({ body: { email: "pw@acme.test" } } as never, res, () => (passed = true));
		expect(passed).toBe(true);
	});

	it("signs the listed operator account in as the superadmin, whatever its email or customer", async () => {
		const op = await UserModel.create({
			firstName: "O",
			lastName: "P",
			email: "op@host.test",
			password: "x",
			role: ["superadmin"],
			teamId: new mongoose.Types.ObjectId(),
		});
		const signedIn = jwt.verify(await finish({ ...ada, sub: "op-1" }), JWT_SECRET) as Record<string, unknown>;
		expect([signedIn.id, signedIn.role]).toEqual([String(op._id), ["superadmin"]]);
		expect(await CustomerModel.countDocuments({})).toBe(0); // no customer team made for the operator
	});

	it("refuses the listed operator account when there is no superadmin yet, and never makes an unlisted one superadmin", async () => {
		await expect(finish({ sub: "op-1", email: "op@host.test" })).rejects.toMatchObject({ status: 403 });
		await UserModel.create({
			firstName: "O",
			lastName: "P",
			email: "op@host.test",
			password: "x",
			role: ["superadmin"],
			teamId: new mongoose.Types.ObjectId(),
		});
		const notListed = jwt.verify(await finish({ ...ada, sub: "someone" }), JWT_SECRET) as Record<string, unknown>;
		expect(notListed.role).toEqual(["user"]);
	});

	it("with the provider on, refuses every password sign-in and recovery, and registering once an operator exists", async () => {
		const guard = createSignInGuard(users, identities, auditLogService, true);
		const res = { on: () => {} } as never;
		let registered = false;
		await guard.register({ body: {} } as never, res, () => (registered = true));
		expect(registered).toBe(true); // the first account, the operator's
		await UserModel.create({
			firstName: "O",
			lastName: "P",
			email: "op@host.test",
			password: "x",
			role: ["superadmin"],
			teamId: new mongoose.Types.ObjectId(),
		});
		await expect(guard.passwordSignIn({ body: { email: "op@host.test" } } as never, res, () => {})).rejects.toMatchObject({ status: 401 });
		await expect(guard.recovery({ body: { email: "op@host.test" } } as never, res, () => {})).rejects.toMatchObject({ status: 401 });
		await expect(guard.register({ body: {} } as never, res, () => {})).rejects.toMatchObject({ status: 401 });
	});
});
