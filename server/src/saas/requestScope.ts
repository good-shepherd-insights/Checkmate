import type { NextFunction, Request, RequestHandler, Response } from "express";
import rateLimit from "express-rate-limit";
import { tooManyRequests } from "@/api/middleware/rateLimiter.js";
import { middlewareErrors } from "@/api/middleware/middleware.errors.js";
import type { AuthMiddlewareLookup } from "@/api/routes/buildRouter.js";
import { saasConfig } from "@/saas/config.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { statusPageErrors } from "@/domain/status-pages/status-page.errors.js";
import { runAsSystem, runAsTeam } from "@/saas/tenantContext.js";
import { AppError } from "@/utils/AppError.js";
import { MS_PER_MINUTE } from "@/utils/time.js";

const SERVICE_NAME = "saasRequestScope";

// Installation-wide routes: only the operator (superadmin), never a customer's admin
const OPERATOR_PREFIXES = ["/api/v1/connect", "/api/v1/diagnostic", "/api/v1/queue", "/api/v1/logs"];
const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);
const isOperatorRoute = (req: Request) => {
	// Express matches routes whatever the letters' case: /API/v1/Logs reaches the logs route, so it must be refused here too
	const path = (req.originalUrl.split("?")[0] ?? "").toLowerCase();
	// deleting a user here leaves their sign-in, which remakes them: people are removed at /api/v1/saas/team/members
	const userDelete = req.method === "DELETE" && (under(path, "/api/v1/auth/users") || under(path, "/api/v1/auth/user"));
	return OPERATOR_PREFIXES.some((prefix) => under(path, prefix)) || (under(path, "/api/v1/settings") && req.method !== "GET") || userDelete;
};

const operatorOnly: RequestHandler = (req, _res, next) => {
	if (isOperatorRoute(req) && !req.user?.role?.includes("superadmin")) {
		return next(new AppError(saasErrors.operatorOnly, { service: SERVICE_NAME }));
	}
	next();
};

// shortcut: the default in-memory store counts per process; use a shared store before running several API processes
const teamRateLimitKey = (req: Request): string => `team:${req.user?.teamId}`;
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

// An agency working in a client's team (homeTeamId) is checked on every request, so moving the client away ends it at once
const stillClient =
	(isClientOf: (teamId: string, agencyTeamId: string) => Promise<boolean>): RequestHandler =>
	(req, _res, next) => {
		const homeTeamId = (req.user as { homeTeamId?: string } | undefined)?.homeTeamId;
		const teamId = String(req.user?.teamId);
		if (!homeTeamId || homeTeamId === teamId) return next();
		runAsSystem(() => isClientOf(teamId, homeTeamId)).then(
			(allowed) =>
				next(
					allowed ? undefined : new AppError(middlewareErrors.unauthenticated, { message: "No longer this agency's client", service: SERVICE_NAME })
				),
			next
		);
	};

// Authentication runs as system (it finds the key or user across teams); everything after it runs as the caller's team
export const afterAuthAsTeam =
	(auth: RequestHandler, then: RequestHandler[] = []): RequestHandler =>
	(req, res, next) =>
		auth(req, res, (error?: unknown) => {
			if (error) return next(error);
			const teamId = req.user?.teamId;
			if (!teamId)
				return next(new AppError(middlewareErrors.unauthenticated, { message: "No team on the authenticated user", service: SERVICE_NAME }));
			return runAsTeam(String(teamId), () => runChain([operatorOnly, teamApiLimiter, ...then], req, res, next), req.user?.id);
		});

// A status page runs as its own team, published or not, so it can only ever show that team's monitors.
// An unpublished page is for its own team only. Every refusal is the same "not found" as for a page that does not
// exist, so nobody can tell an unpublished page is there.
const statusPageScope =
	(
		auth: RequestHandler,
		findPageTeam: (url: string) => Promise<string | null>,
		isClientOf: (teamId: string, agencyTeamId: string) => Promise<boolean>
	): RequestHandler =>
	async (req, res, next) => {
		const notFound = () => next(new AppError(statusPageErrors.notFound, { service: SERVICE_NAME }));
		const pageTeam = await findPageTeam(String(req.params.url ?? ""));
		return auth(req, res, (error?: unknown) => {
			if (error || !pageTeam) return notFound();
			const viewerTeam = req.user?.teamId;
			if (viewerTeam && String(viewerTeam) !== pageTeam) return notFound();
			return stillClient(isClientOf)(req, res, (stale?: unknown) => (stale ? notFound() : runAsTeam(pageTeam, next)));
		});
	};

export const wrapAuthLookup = (
	lookup: AuthMiddlewareLookup,
	findPageTeam: (url: string) => Promise<string | null>,
	isClientOf: (teamId: string, agencyTeamId: string) => Promise<boolean>
): AuthMiddlewareLookup => ({
	jwt: afterAuthAsTeam(lookup.jwt, [stillClient(isClientOf)]),
	statusPage: statusPageScope(lookup.statusPage, findPageTeam, isClientOf),
	apiKey: (scope) => {
		const [auth, ...rest] = lookup.apiKey(scope);
		return auth ? [afterAuthAsTeam(auth, rest)] : rest;
	},
});
