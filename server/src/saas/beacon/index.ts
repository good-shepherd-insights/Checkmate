import { createHmac, timingSafeEqual } from "node:crypto";
import { Router, type Application } from "express";
import { z } from "zod";
import type { ApiServices } from "@/config/services.api.js";
import type { AuthMiddlewareLookup } from "@/api/routes/buildRouter.js";
import type { SaasConfig } from "@/saas/config.js";
import type { CustomersRepository } from "@/saas/customers/customer.repository.js";
import { createAgency } from "@/saas/beacon/agency.js";
import { createAgencyService } from "@/saas/beacon/agency.service.js";
import { createBeaconClient, createCrawlerReports } from "@/saas/beacon/beacon.client.js";
import { createGoogle } from "@/saas/beacon/google.js";
import { createSetup } from "@/saas/beacon/setup.js";
import { SitesRepository } from "@/saas/beacon/site.repository.js";
import { ConnectSessionsRepository } from "@/saas/beacon/connect-session.repository.js";
import { SiteMonitorsRepository } from "@/saas/beacon/site-monitors.repository.js";
import { createSitesRouter } from "@/saas/beacon/sites.js";
import { IdentitiesRepository } from "@/saas/oidc/identity.repository.js";
import { createZitadelClient } from "@/saas/beacon/zitadel.client.js";
import { runAsSystem } from "@/saas/tenantContext.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { hostParam } from "@/saas/beacon/http.js";
import { AppError } from "@/utils/AppError.js";

const webhookBody = z.object({ session: z.object({ id: z.string().min(1).max(64) }) });
// connect's header is "t=<unix seconds>,v1=<hex HMAC-SHA256 of `${t}.${body}`>"; one older than 5 minutes is a replay
const signedByConnect = (secret: string, header: string | undefined, body: string | undefined) => {
	const { t, v1 } = Object.fromEntries((header ?? "").split(",").map((part) => part.split("=")));
	if (body === undefined || !v1 || !(Math.abs(Date.now() / 1000 - Number(t)) <= 300)) return false;
	const expected = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
	return v1.length === expected.length && timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
};
const linkSiteBody = z.object({
	externalId: z.string().min(1).max(200),
	hostname: hostParam.shape.hostname,
	monitorId: z.string().optional(),
	pagespeedMonitorId: z.string().optional(),
	userId: z.string().optional(), // the Checkmate user whose email gets the down alert: given, any missing monitor is turned on
});
const badgeBody = z.object({ credit: z.boolean(), credit_position: z.enum(["right", "left", "bottom"]).optional() }).strict();
const linkAgencyBody = z.object({ agencyExternalId: z.string().min(1).max(200) });

/**
 * The Beacon dashboard's server side: the customer's websites (Beacon), adding one (connect), and agencies (Zitadel).
 * Mounted under /api/v1/saas by the hosted mode.
 */
export const mountBeacon = (
	app: Application,
	config: SaasConfig,
	services: ApiServices,
	auth: AuthMiddlewareLookup,
	customers: CustomersRepository,
	operator: Router | null // the operator API's router, its token already checked
) => {
	const beacon = createBeaconClient(config.beacon);
	const sites = new SitesRepository();
	const sessions = new ConnectSessionsRepository();
	const monitors = new SiteMonitorsRepository();
	const zitadel = createZitadelClient(config.zitadel, services.logger);
	const setup = createSetup(
		config,
		beacon,
		sites,
		sessions,
		monitors,
		customers,
		services,
		() => `${services.settingsService.getSettings().clientHost}/beacon/websites`
	);
	const crawlers = createCrawlerReports(beacon);
	const agencyService = createAgencyService(customers, sites, sessions, zitadel, crawlers, new IdentitiesRepository(), services);
	const agency = createAgency(agencyService);

	// connect's events: no sign-in but connect's signature; only the session id is used, the rest is read back from connect
	app.post("/api/v1/saas/connect/webhook", async (req, res) => {
		if (!config.connect || !signedByConnect(config.connect.webhookSecret, req.get("connect-signature"), (req as { rawBody?: string }).rawBody))
			throw new AppError(saasErrors.badSignature, { service: "beaconConnect" });
		const { session } = webhookBody.parse(req.body);
		const done = await setup.onEvent(session.id);
		res.status(done ? 200 : 409).json({ success: done, msg: done ? "OK" : "Already in progress" });
	});

	const google = createGoogle(config.google, sites, services);
	app.get("/api/v1/saas/google/callback", google.callback);
	app.use("/api/v1/saas/google", auth.jwt, google.router);
	app.use("/api/v1/saas/sites", auth.jwt, createSitesRouter(beacon, crawlers, setup, agency, sites));
	app.use("/api/v1/saas", Router().use(["/me", "/agency", "/team"], auth.jwt), agency.router);

	if (!operator) return;
	// Link a website already on Beacon to a customer (one added before the dashboard existed)
	operator.post("/sites", async (req, res) => {
		res.json({ success: true, msg: "Website linked", data: await setup.link(linkSiteBody.parse(req.body)) });
	});
	// The Powered by Beacon badge: customers and agencies can't change it, only the operator, and only on a linked site
	operator.patch("/sites/:hostname/badge", async (req, res) => {
		const { hostname } = hostParam.parse(req.params);
		const badge = badgeBody.parse(req.body);
		await runAsSystem(() => sites.ownedHostname(hostname)); // a live site of any team, else 404: never one that is unlinked or removed
		res.json({ success: true, msg: "Badge saved", data: await beacon.update(hostname, badge) });
	});
	operator.put("/customers/:externalId/agency", async (req, res) => {
		const { agencyExternalId } = linkAgencyBody.parse(req.body);
		const externalId = String(req.params.externalId);
		const customer = await agencyService.linkAgency(externalId, agencyExternalId);
		res.json({ success: true, msg: "Agency linked", data: customer });
	});
};
