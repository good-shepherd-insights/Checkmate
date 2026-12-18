import { describe, expect, it } from "@jest/globals";
import type { IDToken } from "openid-client";
import { OidcService } from "../../../src/saas/oidc/oidc.service.ts";
import { oidcErrors } from "../../../src/saas/oidc/oidc.errors.ts";
import { privately } from "../../../src/saas/oidc/privately.ts";
import type { OidcConfig } from "../../../src/saas/config.ts";
import type { ILogger } from "../../../src/utils/logger/logger.ts";
import { createMockLogger } from "../../helpers/createMockLogger.ts";

// An ID token that carries the whole profile, so the user info endpoint is never called; no database, no provider
const setup = () => {
	const service = new OidcService(null, {} as never, {} as never, {} as never, {} as never, {} as never, createMockLogger() as unknown as ILogger);
	const personOf = (claims: Record<string, unknown>) =>
		service["personOf"]({ sub: "s", email: "a@example.test", given_name: "A", family_name: "B", ...claims } as unknown as IDToken, "");
	return { personOf };
};

describe("OidcService sign-in email", () => {
	it("refuses an email the provider sent no verified flag for", async () => {
		const { personOf } = setup();
		await expect(personOf({})).rejects.toMatchObject({ definition: oidcErrors.emailUnverified });
	});

	it("refuses an email the provider has not verified", async () => {
		const { personOf } = setup();
		await expect(personOf({ email_verified: false })).rejects.toMatchObject({ definition: oidcErrors.emailUnverified });
	});

	it("takes a verified email", async () => {
		const { personOf } = setup();
		await expect(personOf({ email_verified: true })).resolves.toEqual({ email: "a@example.test", firstName: "A", lastName: "B" });
	});
});

describe("OidcService customer", () => {
	const customerOf = (claims: Record<string, unknown>) => {
		const config: OidcConfig = {
			issuer: "https://login.example.test",
			clientId: "c",
			clientSecret: undefined,
			redirectUri: "https://app.example.test/callback",
			tenantClaim: "org",
			roleClaim: undefined,
			adminRole: "admin",
			operatorSubjects: [],
			refusedTenants: ["admin-org"],
			postLogoutRedirectUri: undefined,
			scopes: "openid",
			privateUrl: undefined,
		};
		const service = new OidcService(
			config,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			createMockLogger() as unknown as ILogger
		);
		return () => service["customerOf"]({ sub: "s", ...claims } as unknown as IDToken);
	};

	it("takes the organization the provider names", () => {
		expect(customerOf({ org: "customer-org" })()).toBe("customer-org");
	});

	it("refuses a refused tenant, such as the provider's own admin organization", () => {
		expect(customerOf({ org: "admin-org" })).toThrow(expect.objectContaining({ definition: oidcErrors.noCustomer }));
	});

	it("refuses an account with no organization", () => {
		expect(customerOf({})).toThrow(expect.objectContaining({ definition: oidcErrors.noCustomer }));
	});
});

describe("privately", () => {
	it("sends a call to the provider's public origin to its private address, naming the public origin", () => {
		const route = privately("https://login.example.test", "http://127.0.0.1:8096/");
		expect(route("https://login.example.test/oauth/v2/token?x=1")).toEqual({
			url: "http://127.0.0.1:8096/oauth/v2/token?x=1",
			headers: { "x-forwarded-host": "login.example.test", "x-forwarded-proto": "https" },
		});
	});

	it("leaves any other origin alone, even one that starts with the provider's name", () => {
		const route = privately("https://login.example.test", "http://127.0.0.1:8096");
		expect(route("https://login.example.test.evil.test/oauth/v2/token")).toEqual({
			url: "https://login.example.test.evil.test/oauth/v2/token",
			headers: {},
		});
		expect(route("https://accounts.google.com/o/oauth2/auth")).toEqual({ url: "https://accounts.google.com/o/oauth2/auth", headers: {} });
	});

	it("changes nothing without a private address", () => {
		expect(privately("https://login.example.test", undefined)("https://login.example.test/oauth/v2/token")).toEqual({
			url: "https://login.example.test/oauth/v2/token",
			headers: {},
		});
	});
});
