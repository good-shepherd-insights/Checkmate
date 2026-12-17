import type { Response as ExpressResponse } from "express";
import { z } from "zod";
import { isAllowed } from "@/api/middleware/isAllowed.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { AppError } from "@/utils/AppError.js";

const TIMEOUT_MS = 15_000;

// JSON over HTTP to a service Beacon relies on. A failure is a 502; the service and status go to the log, not the person.
export const callJson = async <T>(service: string, url: string, init: RequestInit & { token: string }): Promise<T> => {
	const { token, ...rest } = init;
	let res: Response;
	try {
		res = await fetch(url, {
			signal: AbortSignal.timeout(TIMEOUT_MS), // a caller may pass a longer one
			...rest,
			headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...rest.headers },
		});
	} catch (error) {
		throw new AppError(saasErrors.upstreamFailed, { service, details: { error } });
	}
	const text = await res.text();
	if (!res.ok) {
		throw new AppError(saasErrors.upstreamFailed, { service, details: { status: res.status, body: text.slice(0, 500) } });
	}
	return (text ? JSON.parse(text) : null) as T;
};

// The HTTP status a service answered, when callJson failed on its answer (not on reaching it)
export const answeredStatus = (error: unknown) => (error instanceof AppError ? error.details?.status : undefined);

// Checkmate's response shape; msg is shown to the person after a change, so it says what happened
export const send = (res: ExpressResponse, data: unknown, msg = "OK") => res.json({ success: true, msg, data });

// A website in a route's path, as every Beacon and Google route takes it
export const hostParam = z.object({ hostname: z.string().min(1).max(253) });

// Changes on Beacon routes are for a team's admins (and the operator), as on Checkmate's own routes
export const requireAdmin = isAllowed(["admin", "superadmin"]);

// shortcut: per process, and an expired entry is replaced on its next read but never swept; keys are bounded by team × site (× range for crawler reports)
// A failed load throws before anything is kept, so an error is asked again on the next visit
export type Remembered = Map<string, { value: unknown; until: number }>;
export const remember = async <T>(map: Remembered, key: string, ttlMs: number, load: () => Promise<T>): Promise<T> => {
	const hit = map.get(key);
	if (hit && hit.until > Date.now()) return hit.value as T;
	const value = await load();
	map.set(key, { value, until: Date.now() + ttlMs });
	return value;
};

// Runs fn on every item, at most `size` at a time, keeping the items' order
export const inBatches = async <T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> => {
	const out: R[] = [];
	for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
	return out;
};
