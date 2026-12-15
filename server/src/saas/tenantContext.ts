import { AsyncLocalStorage } from "node:async_hooks";

// Which team the current request or job works for. "system" is the explicit, greppable
// way to work across teams (startup, migrations, global jobs, lookups by a public key).
// actorId: the signed-in user, who may belong to another team (an agency working in a client's team)
export type TenantContext = { teamId: string; actorId?: string } | { system: true };

const store = new AsyncLocalStorage<TenantContext>();

// fn is awaited inside the context: a Mongoose query only runs when awaited, so returning one must not escape it
export const runAsTeam = <T>(teamId: string, fn: () => T | PromiseLike<T>, actorId?: string): Promise<T> =>
	store.run({ teamId, actorId }, async () => await fn());
export const runAsSystem = <T>(fn: () => T | PromiseLike<T>): Promise<T> => store.run({ system: true }, async () => await fn());

export const currentTenant = (): TenantContext | undefined => store.getStore();
