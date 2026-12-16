import type { Response as ExpressResponse } from "express";
import { isAllowed } from "@/api/middleware/isAllowed.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { AppError } from "@/utils/AppError.js";

const TIMEOUT_MS = 15_000;

// JSON over HTTP to a service Beacon relies on. A failure is a 502 that names the service, never its token or body.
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
		throw new AppError(saasErrors.upstreamFailed, { message: `${service} did not answer`, service, details: { error } });
	}
	const text = await res.text();
	if (!res.ok) {
		throw new AppError(saasErrors.upstreamFailed, {
			message: `${service} answered ${res.status}`,
			service,
			details: { status: res.status, body: text.slice(0, 500) },
		});
	}
	return (text ? JSON.parse(text) : null) as T;
};

// The HTTP status a service answered, when callJson failed on its answer (not on reaching it)
export const answeredStatus = (error: unknown) => (error instanceof AppError ? error.details?.status : undefined);

// Checkmate's response shape; msg is shown to the person after a change, so it says what happened
export const send = (res: ExpressResponse, data: unknown, msg = "OK") => res.json({ success: true, msg, data });

// Changes on Beacon routes are for a team's admins (and the operator), as on Checkmate's own routes
export const requireAdmin = isAllowed(["admin", "superadmin"]);
