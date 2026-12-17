import { describe, expect, it } from "@jest/globals";
import type { IDToken } from "openid-client";
import { OidcService } from "../../../src/saas/oidc/oidc.service.ts";
import { oidcErrors } from "../../../src/saas/oidc/oidc.errors.ts";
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
