/**
 * Hosted (SaaS) mode: everything that turns Checkmate into a multi-customer service lives in this folder.
 * Upstream code calls only the hooks exported here; with SAAS_ENABLED unset each hook is a no-op or a pass-through.
 */
import { Router, type Application, type RequestHandler } from "express";
import { createVerifyMcpApiKey } from "@/api/middleware/verifyMcpApiKey.js";
import type { JobHandlers } from "@/worker/worker.interface.js";
import { scopeJobHandlers } from "@/saas/jobs.js";
import { guardNotifiers, guardProbes } from "@/saas/privateNetworkGuard.js";
import type { IProviderRegistry } from "@/service/networkProviders/providerRegistry.js";
import { createBrandShell } from "@/saas/brandShell.js";
import { authApiLimiter } from "@/api/middleware/rateLimiter.js";
import { buildRouter, type AuthMiddlewareLookup } from "@/api/routes/buildRouter.js";
import type { ApiServices } from "@/config/services.api.js";
import { AuditLogService } from "@/saas/audit/audit-log.service.js";
import MongoAuditLogsRepository from "@/saas/audit/audit-log.repository.mongo.js";
import AuditLogController from "@/saas/audit/audit-log.controller.js";
import { auditLogRoutes } from "@/saas/audit/audit-log.routes.js";
import { createAuditChanges } from "@/saas/audit/auditChanges.js";
import { saasConfig } from "@/saas/config.js";
import { CustomersRepository } from "@/saas/customers/customer.repository.js";
import { createFeaturesHandler, createOperatorRouter } from "@/saas/customers/customer.routes.js";
import { mountBeacon } from "@/saas/beacon/index.js";
import { IdentitiesRepository } from "@/saas/oidc/identity.repository.js";
import OidcController from "@/saas/oidc/oidc.controller.js";
import { oidcRoutes } from "@/saas/oidc/oidc.routes.js";
import { OidcService } from "@/saas/oidc/oidc.service.js";
import { createSignInGuard } from "@/saas/signInGuard.js";
import { afterAuthAsTeam, requestAsSystem, wrapAuthLookup } from "@/saas/requestScope.js";
import { runAsSystem } from "@/saas/tenantContext.js";
import { assertSaasPluginsApplied } from "@/saas/tenantScope.plugin.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { AppError } from "@/utils/AppError.js";

// What the settings screens a customer or agency reaches read: retention, whether a PageSpeed key is set, the URL toggle, the save version
const CUSTOMER_SETTINGS = ["checkTTL", "rollupTTL", "pagespeedKeySet", "showURL", "updatedAt"];

export const saas = {
	// index.ts: startup (connect, migrations, job seeding, worker loops) works across teams
	runStartup: <T>(start: () => Promise<T>): Promise<T> => (saasConfig.enabled ? runAsSystem(start) : start()),

	// config/services.worker.ts: each job runs as its monitor's team, or as system
	scopeJobHandlers: (handlers: JobHandlers): JobHandlers => (saasConfig.enabled ? scopeJobHandlers(handlers) : handlers),

	// config/services.worker.ts and services.shared.ts: customers' checks and alerts reach only public addresses
	guardProbes: (registry: IProviderRegistry): IProviderRegistry => (saasConfig.enabled ? guardProbes(registry) : registry),
	guardNotifiers: <T extends Record<string, object>>(providers: T): T => (saasConfig.enabled ? guardNotifiers(providers) : providers),

	// app.ts, before express.static: the HTML shell, link previews included, says Beacon
	brandShell: (frontendPath: string, services: ApiServices): RequestHandler =>
		saasConfig.enabled
			? createBrandShell(frontendPath, services.settingsService.getSettings().clientHost, services.statusPagesRepository, services.logger)
			: (_req, _res, next) => next(),

	// config/services.shared.ts: every email says Beacon, not Checkmate; each template is rebranded once, as it compiles
	brandTemplates: <T>(compile: (source: string) => T) =>
		saasConfig.enabled ? (source: string) => compile(source.replaceAll("Checkmate", "Beacon")) : compile,

	/**
	 * config/routes.ts, before upstream's routers. Wraps upstream's auth lookup IN PLACE, so every router built
	 * from it binds the caller's team after authentication, then mounts the hosted-only routes.
	 */
	mount: (app: Application, services: ApiServices, lookup: AuthMiddlewareLookup) => {
		if (!saasConfig.enabled) return;
		assertSaasPluginsApplied();
		// Hosted behind a tunnel or reverse proxy on this host or its private network: take the visitor's address from it,
		// or every visitor shares the proxy's address and its per-address limits
		app.set("trust proxy", "loopback, uniquelocal");
		const findPageTeam = (url: string) =>
			services.statusPagesRepository.findByUrl(url).then(
				(page) => String(page.teamId),
				() => null
			);
		const customers = new CustomersRepository();
		Object.assign(lookup, wrapAuthLookup({ ...lookup }, findPageTeam, customers.isClientOf));
		const auth = lookup;

		// a request is system until it authenticates
		app.use(requestAsSystem);
		// MCP authenticates outside the lookup: authenticate here first, so the whole MCP request runs as the key's team
		app.all("/api/v1/mcp", afterAuthAsTeam(createVerifyMcpApiKey(services.apiKeysService)));

		const { logger, settingsService, usersRepository, userService } = services;
		const identities = new IdentitiesRepository();
		const auditLogService = new AuditLogService(new MongoAuditLogsRepository(), logger);
		const signInGuard = createSignInGuard(usersRepository, identities, saasConfig.oidc !== null);
		const oidcService = new OidcService(saasConfig.oidc, settingsService, customers, identities, usersRepository, userService, logger);

		// Only the website actions the Change history card shows are recorded: cache, refresh, settings, removal
		app.use("/api/v1/saas/sites", createAuditChanges(auditLogService));
		app.post("/api/v1/auth/login", signInGuard.password);
		app.post("/api/v1/auth/recovery/request", signInGuard.password);
		app.post("/api/v1/auth/register", signInGuard.register);
		// The operator's settings (mail server, egress targets, thresholds) are not the customers': they get only what their screens read
		app.get("/api/v1/settings", (req, res, next) => {
			const json = res.json.bind(res);
			res.json = (body: { data?: { settings?: Record<string, unknown> } }) =>
				json(
					req.user?.role?.includes("superadmin") || !body?.data?.settings
						? body
						: { ...body, data: { ...body.data, settings: Object.fromEntries(CUSTOMER_SETTINGS.map((key) => [key, body.data?.settings?.[key]])) } }
				);
			next();
		});
		// Shorter retention deletes every customer's older history at once, so the operator has to ask for it by name
		app.patch("/api/v1/settings", auth.jwt, async (req, _res, next) => {
			const now = await settingsService.getDBSettings();
			const body = (req.body ?? {}) as Record<string, unknown>;
			const shorter = (["checkTTL", "rollupTTL"] as const).some((key) => typeof body[key] === "number" && body[key] < now[key]);
			next(shorter && req.query.confirm !== "retention" ? new AppError(saasErrors.retentionConfirm, { service: "settings" }) : undefined);
		});
		// Clearing check history deletes a team's records at once: customers and agencies can't, only the operator
		app.delete(["/api/v1/checks/team", "/api/v1/checks/:monitorId"], auth.jwt, (req, _res, next) =>
			next(req.user?.role?.includes("superadmin") ? undefined : new AppError(saasErrors.historyKept, { service: "checks" }))
		);
		// upstream invites end at that same register page: people join through the provider (Team, Clients), never a Checkmate invite
		app.use("/api/v1/invite", signInGuard.register);
		app.use(
			"/api/v1/auth/oidc",
			// every page asks GET /auth/oidc whether hosted mode is on: only the sign-in steps count against the auth limit
			(req, res, next) => (req.method === "GET" && req.path === "/" ? next() : authApiLimiter(req, res, next)),
			buildRouter(oidcRoutes, new OidcController(oidcService, saasConfig.oidc, settingsService, logger), auth)
		);

		const team = Router();
		team.get("/features", auth.jwt, createFeaturesHandler(customers));
		app.use("/api/v1/saas", team);
		// mounted at its table's prefix, as config/routes.ts does: buildRouter adds only the route paths
		app.use(`/api/v1/saas${auditLogRoutes.prefix}`, buildRouter(auditLogRoutes, new AuditLogController(auditLogService), auth));
		const operator = saasConfig.operatorToken ? createOperatorRouter(customers, saasConfig.operatorToken) : null;
		if (operator) app.use("/api/v1/saas/operator", operator);
		mountBeacon(app, saasConfig, services, auth, customers, operator);
	},
};
