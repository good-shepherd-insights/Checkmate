import type { NextFunction, Request, RequestHandler, Response } from "express";
import rateLimit from "express-rate-limit";
import { tooManyRequests } from "@/api/middleware/rateLimiter.js";
import { middlewareErrors } from "@/api/middleware/middleware.errors.js";
import type { AuthMiddlewareLookup } from "@/api/routes/buildRouter.js";
import { saasConfig } from "@/saas/config.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { runAsSystem, runAsTeam } from "@/saas/tenantContext.js";
import { AppError } from "@/utils/AppError.js";
import { MS_PER_MINUTE } from "@/utils/time.js";

const SERVICE_NAME = "saasRequestScope";

// Installation-wide routes: only the operator (superadmin), never a customer's admin
const OPERATOR_PREFIXES = ["/api/v1/connect", "/api/v1/diagnostic", "/api/v1/queue", "/api/v1/logs"];
const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);
const isOperatorRoute = (req: Request) => {
	const path = req.originalUrl.split("?")[0] ?? "";
	return OPERATOR_PREFIXES.some((prefix) => under(path, prefix)) || (under(path, "/api/v1/settings") && req.method !== "GET");
};

const operatorOnly: RequestHandler = (req, _res, next) => {
	if (isOperatorRoute(req) && !req.user?.role?.includes("superadmin")) {
		return next(new AppError(saasErrors.operatorOnly, { service: SERVICE_NAME }));
	}
	next();
};

// shortcut: the default in-memory store counts per process; use a shared store before running several API processes
export const teamRateLimitKey = (req: Request): string => `team:${req.user?.teamId}`;
const teamApiLimiter = rateLimit({
	windowMs: MS_PER_MINUTE,
	limit: () => saasConfig.teamApiLimitPerMinute,
	standardHeaders: true,
	legacyHeaders: false,
	keyGenerator: teamRateLimitKey,
	handler: tooManyRequests,
});

const runChain = (handlers: RequestHandler[], req: Request, res: Response, next: NextFunction) => {
	const step = (index: number) => (error?: unknown) => {
		if (error) return next(error);
		const handler = handlers[index];
		if (!handler) return next();
		return handler(req, res, step(index + 1));
	};
	return step(0)();
};

// Every request starts as system: until it authenticates it only looks things up by a public key (sign-in, pings, status pages)
export const requestAsSystem: RequestHandler = (_req, _res, next) => runAsSystem(next);

// Authentication runs as system (it finds the key or user across teams); everything after it runs as the caller's team
export const afterAuthAsTeam =
	(auth: RequestHandler, then: RequestHandler[] = []): RequestHandler =>
	(req, res, next) =>
		auth(req, res, (error?: unknown) => {
			if (error) return next(error);
			const teamId = req.user?.teamId;
			if (!teamId)
				return next(new AppError(middlewareErrors.unauthenticated, { message: "No team on the authenticated user", service: SERVICE_NAME }));
			return runAsTeam(String(teamId), () => runChain([operatorOnly, teamApiLimiter, ...then], req, res, next));
		});

// A public status page stays system; a signed-in viewer of an unpublished page sees it only within their own team
const statusPageScope =
	(auth: RequestHandler): RequestHandler =>
	(req, res, next) =>
		auth(req, res, (error?: unknown) => {
			if (error) return next(error);
			return req.user?.teamId ? runAsTeam(String(req.user.teamId), next) : next();
		});

export const wrapAuthLookup = (lookup: AuthMiddlewareLookup): AuthMiddlewareLookup => ({
	jwt: afterAuthAsTeam(lookup.jwt),
	statusPage: statusPageScope(lookup.statusPage),
	apiKey: (scope) => {
		const [auth, ...rest] = lookup.apiKey(scope);
		return auth ? [afterAuthAsTeam(auth, rest)] : rest;
	},
});
