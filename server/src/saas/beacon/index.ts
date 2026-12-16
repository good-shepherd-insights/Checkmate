import { Router, type Application } from "express";
import { z } from "zod";
import type { ApiServices } from "@/config/services.api.js";
import type { AuthMiddlewareLookup } from "@/api/routes/buildRouter.js";
import type { SaasConfig } from "@/saas/config.js";
import type { CustomersRepository } from "@/saas/customers/customer.repository.js";
import { requireOperatorToken } from "@/saas/customers/customer.routes.js";
import { authApiLimiter } from "@/api/middleware/rateLimiter.js";
import { createAgency, newCustomer } from "@/saas/beacon/agency.js";
import { createBeaconClient } from "@/saas/beacon/beacon.client.js";
import { createGoogle } from "@/saas/beacon/google.js";
import { createSetup } from "@/saas/beacon/setup.js";
import { SiteModel } from "@/saas/beacon/site.model.js";
import { createSitesRouter } from "@/saas/beacon/sites.js";
import { createZitadelClient } from "@/saas/beacon/zitadel.client.js";
import { runAsSystem } from "@/saas/tenantContext.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { AppError } from "@/utils/AppError.js";

const webhookBody = z.object({ session: z.object({ id: z.string().min(1).max(64) }) });
const linkSiteBody = z.object({
	externalId: z.string().min(1).max(200),
	hostname: z.string().min(1).max(253),
	monitorId: z.string().optional(),
	pagespeedMonitorId: z.string().optional(),
});
const badgeBody = z.object({ credit: z.boolean(), credit_position: z.enum(["right", "left", "bottom"]).optional() }).strict();
const linkAgencyBody = z.object({ agencyExternalId: z.string().min(1).max(200) });
// Zitadel checks the password against its policy; the login checks it first, so a refusal here is rare
const signupBody = newCustomer.extend({ password: z.string().min(1).max(200) });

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
	const zitadel = createZitadelClient(config.zitadel);
	const setup = createSetup(config, beacon, services, () => `${services.settingsService.getSettings().clientHost}/beacon`);
	const agency = createAgency(customers, zitadel, beacon, services);

	// connect's events: no sign-in, because only the session id is used and the rest is read back from connect
	app.post("/api/v1/saas/connect/webhook", async (req, res) => {
		const { session } = webhookBody.parse(req.body);
		const done = await setup.onEvent(session.id);
		res.status(done ? 200 : 409).json({ success: done, msg: done ? "OK" : "Already in progress" });
	});

	/**
	 * Create account on the Beacon login: a new customer's own organization, with the person as its admin and their own
	 * password. Only the login calls it. Nothing is made before the checks pass, and a failed step removes the organization.
	 * The team is made at their first sign-in, as for every customer.
	 */
	// shortcut: every sign-up comes from the login's address, so authApiLimiter caps all sign-ups together at 15 a minute;
	// have the login pass the visitor's address before sign-ups get near that
	if (config.signupToken)
		app.post("/api/v1/saas/signup", authApiLimiter, requireOperatorToken(config.signupToken), async (req, res) => {
			const { name, password, ...admin } = signupBody.parse(req.body);
			if (await zitadel.emailTaken(admin.email)) throw new AppError(saasErrors.emailTaken, { service: "beaconSignup" });
			const orgId = await zitadel.createOrg(name);
			const userId = await zitadel.setUp(orgId, admin, password).catch(async (error: unknown) => {
				await zitadel.deleteOrg(orgId).catch((err: unknown) => services.logger.error({ err, orgId }, "Removing a half-made sign-up failed"));
				throw error;
			});
			res.status(201).json({ success: true, msg: "Account created", data: { organizationId: orgId, userId } });
		});

	const google = createGoogle(config.google, services);
	app.get("/api/v1/saas/google/callback", google.callback);
	app.use("/api/v1/saas/google", auth.jwt, google.router);
	app.use("/api/v1/saas/sites", auth.jwt, createSitesRouter(beacon, setup, agency, services));
	app.use("/api/v1/saas", Router().use(["/me", "/agency", "/team"], auth.jwt), agency.router);

	if (!operator) return;
	// Link a website already on Beacon to a customer (one added before the dashboard existed)
	operator.post("/sites", async (req, res) => {
		const { externalId, hostname, monitorId, pagespeedMonitorId } = linkSiteBody.parse(req.body);
		await beacon.get(hostname); // must exist on Beacon, checked before the customer is made
		const customer = await runAsSystem(() => customers.findOrCreate(externalId));
		const linked = await runAsSystem(() => SiteModel.findOne({ hostname }, { teamId: 1 }).lean());
		if (linked && String(linked.teamId) !== customer.teamId)
			throw new AppError(saasErrors.siteTaken, { message: `${hostname} belongs to another customer`, service: "beaconOperator" });
		const site = await runAsSystem(() =>
			SiteModel.findOneAndUpdate(
				{ hostname },
				{
					$setOnInsert: { teamId: customer.teamId, hostname },
					$set: { state: "live", ...(monitorId && { monitorId }), ...(pagespeedMonitorId && { pagespeedMonitorId }) },
				},
				{ upsert: true, new: true }
			)
		);
		res.json({ success: true, msg: "Website linked", data: { id: String(site?._id), teamId: customer.teamId } });
	});
	// The Powered by Beacon badge: customers and agencies can't change it, only the operator, and only on a linked site
	operator.patch("/sites/:hostname/badge", async (req, res) => {
		const hostname = String(req.params.hostname);
		const badge = badgeBody.parse(req.body);
		if (!(await runAsSystem(() => SiteModel.exists({ hostname })))) throw new AppError(saasErrors.siteNotFound, { service: "beaconOperator" });
		res.json({ success: true, msg: "Badge saved", data: await beacon.update(hostname, badge) });
	});
	operator.put("/customers/:externalId/agency", async (req, res) => {
		const { agencyExternalId } = linkAgencyBody.parse(req.body);
		const customer = await runAsSystem(() => customers.setAgency(String(req.params.externalId), agencyExternalId));
		res.json({ success: true, msg: "Agency linked", data: customer });
	});
};
