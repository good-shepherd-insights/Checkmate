import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import mongoose, { type Query } from "mongoose";
import { tenantScope } from "../../../src/saas/tenantScope.plugin.ts";
import { runAsSystem, runAsTeam } from "../../../src/saas/tenantContext.ts";
import { saasErrors } from "../../../src/saas/saas.errors.ts";

// The tenant guard must be on before the site model compiles, as saas/register.ts puts it in the app
mongoose.plugin(tenantScope);
const { SitesRepository } = await import("../../../src/saas/beacon/site.repository.ts");

const OWNER = new mongoose.Types.ObjectId();
const OTHER = new mongoose.Types.ObjectId();
const ROWS = [{ hostname: "owned.example", teamId: OWNER, state: "live" }];

// No database: the query runs its hooks (the guard adds the team), then this answers from ROWS by the filter it ended with
type Filter = Record<string, unknown> & { $and?: Record<string, unknown>[] };
const matches = (filter: Filter, row: Record<string, unknown>): boolean =>
	Object.entries(filter).every(([key, value]) =>
		key === "$and" ? (value as Filter[]).every((part) => matches(part, row)) : String(row[key]) === String(value)
	);
const proto = mongoose.Query.prototype as unknown as { _findOne: (this: Query<unknown, unknown>) => Promise<unknown> };
let findOne: ReturnType<typeof jest.spyOn>;
beforeAll(() => {
	findOne = jest.spyOn(proto, "_findOne").mockImplementation(async function (this: Query<unknown, unknown>) {
		return ROWS.find((row) => matches(this.getFilter() as Filter, row)) ?? null;
	});
});
afterAll(() => findOne.mockRestore());

describe("a website is served only to the team that owns it", () => {
	it("answers its owner", async () => {
		const sites = new SitesRepository();
		await expect(runAsTeam(String(OWNER), () => sites.ownedHostname("owned.example"))).resolves.toBe("owned.example");
	});

	it("answers another team as if the website did not exist", async () => {
		const sites = new SitesRepository();
		await expect(runAsTeam(String(OTHER), () => sites.ownedHostname("owned.example"))).rejects.toMatchObject({
			definition: saasErrors.siteNotFound,
		});
	});

	it("refuses to run with no team at all, rather than read every team's", async () => {
		const sites = new SitesRepository();
		await expect(sites.ownedHostname("owned.example")).rejects.toThrow("No tenant context");
	});

	it("lets system work, such as the operator's, see across teams", async () => {
		const sites = new SitesRepository();
		await expect(runAsSystem(() => sites.ownedHostname("owned.example"))).resolves.toBe("owned.example");
	});
});
