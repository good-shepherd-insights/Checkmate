import { describe, expect, it, jest } from "@jest/globals";
import { paidTypeGate } from "../../../src/saas/customers/paidTypeGate.plugin.ts";
import { createAgencyService } from "../../../src/saas/beacon/agency.service.ts";
import { sessionSeconds } from "../../../src/saas/config.ts";

// No database: the plugin's hooks on a stand-in schema, and the agency service with stand-in Zitadel and repositories
type Hook = (this: unknown, ...args: unknown[]) => unknown;
const gate = (existing: number) => {
	const hooks: Record<string, Hook> = {};
	const schema = {
		path: () => true,
		pre: (names: string | string[], hook: Hook) => [names].flat().forEach((name) => (hooks[name] = hook)),
	};
	paidTypeGate(async () => null)(schema as never);
	const run = (name: string, self: unknown, ...args: unknown[]) => {
		const hook = hooks[name];
		if (!hook) throw new Error(`no ${name} hook`);
		return hook.call(self, ...args);
	};
	const model = { countDocuments: async () => existing };
	const monitor = (interval: number) => ({ teamId: "t1", type: "http", interval });
	return {
		create: (interval = 60_000) =>
			run("validate", {
				isNew: true,
				$isSubdocument: false,
				constructor: model,
				get: (key: "teamId" | "type" | "interval") => monitor(interval)[key],
			}),
		insert: (count: number) =>
			new Promise((resolve, reject) =>
				run(
					"insertMany",
					model,
					(error?: Error) => (error ? reject(error) : resolve(undefined)),
					Array.from({ length: count }, () => monitor(60_000))
				)
			),
		edit: (update: unknown) => () => run("updateOne", { getUpdate: () => update }),
	};
};

describe("monitor limit and shortest interval", () => {
	it("allows the 50th monitor and refuses the 51st", async () => {
		await expect(gate(49).create()).resolves.toBeUndefined();
		await expect(gate(50).create()).rejects.toMatchObject({ status: 403 });
	});

	it("refuses an import that would pass the limit", async () => {
		await expect(gate(49).insert(1)).resolves.toBeUndefined();
		await expect(gate(49).insert(2)).rejects.toMatchObject({ status: 403 });
	});

	it("refuses checks more often than every 60 seconds, on create and on edit", async () => {
		await expect(gate(0).create(59_999)).rejects.toMatchObject({ status: 400 });
		expect(gate(0).edit({ $set: { interval: 1000 } })).toThrow(expect.objectContaining({ status: 400 }));
		expect(gate(0).edit({ interval: 1000 })).toThrow(expect.objectContaining({ status: 400 }));
		expect(gate(0).edit({ $set: { interval: 60_000 } })).not.toThrow();
	});
});

describe("removing a team member", () => {
	const setUp = (localUserId: string | null) => {
		const zitadel = {
			members: async () => [{ userId: "200", name: "", email: "", admin: false }],
			deleteUser: jest.fn(async (_userId: string) => undefined),
		};
		const identities = { findUserIdBySubject: async () => localUserId, unlink: jest.fn(async () => undefined) };
		const usersRepository = { deleteById: jest.fn(async (_id: string) => undefined) };
		const customers = { findByTeam: async () => ({ externalId: "org1" }) };
		const service = createAgencyService(
			customers as never,
			{} as never,
			{} as never,
			zitadel as never,
			{} as never,
			identities as never,
			{
				usersRepository,
				logger: { error: jest.fn() },
			} as never
		);
		return { remove: (memberId: string) => service.removeMember("t1", "caller", memberId), zitadel, usersRepository };
	};

	it("refuses someone outside the caller's organization", async () => {
		const { remove, zitadel } = setUp("u2");
		await expect(remove("999")).rejects.toMatchObject({ status: 404 });
		expect(zitadel.deleteUser).not.toHaveBeenCalled();
	});

	it("refuses removing yourself", async () => {
		const { remove, zitadel } = setUp("caller");
		await expect(remove("200")).rejects.toMatchObject({ status: 409 });
		expect(zitadel.deleteUser).not.toHaveBeenCalled();
	});

	it("deletes the sign-in first, then the user here", async () => {
		const { remove, zitadel, usersRepository } = setUp("u2");
		await remove("200");
		expect(zitadel.deleteUser).toHaveBeenCalledWith("200");
		expect(usersRepository.deleteById).toHaveBeenCalledWith("u2");
		const [signInGone] = zitadel.deleteUser.mock.invocationCallOrder;
		const [userGone] = usersRepository.deleteById.mock.invocationCallOrder;
		expect(signInGone).toBeLessThan(userGone ?? 0);
	});

	it("deletes only the sign-in of someone who never signed in", async () => {
		const { remove, zitadel, usersRepository } = setUp(null);
		await remove("200");
		expect(zitadel.deleteUser).toHaveBeenCalledWith("200");
		expect(usersRepository.deleteById).not.toHaveBeenCalled();
	});
});

describe("hosted mode's session length", () => {
	it.each([
		["1h", 3600],
		["30m", 1800],
		["90s", 90],
		["2h", 7200],
		[undefined, Infinity],
		["99d", Infinity],
		["1 hour", Infinity],
	])("reads %s as %s seconds", (ttl, seconds) => expect(sessionSeconds(ttl)).toBe(seconds));
});
