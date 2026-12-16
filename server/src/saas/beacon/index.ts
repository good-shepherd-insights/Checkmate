import { Router, type Application } from "express";
import { z } from "zod";
import type { ApiServices } from "@/config/services.api.js";
import type { AuthMiddlewareLookup } from "@/api/routes/buildRouter.js";
import type { SaasConfig } from "@/saas/config.js";
import type { CustomersRepository } from "@/saas/customers/customer.repository.js";
import { createAgency } from "@/saas/beacon/agency.js";
import { createBeaconClient } from "@/saas/beacon/beacon.client.js";
import { createGoogle } from "@/saas/beacon/google.js";
import { createSetup } from "@/saas/beacon/setup.js";
import { SiteModel } from "@/saas/beacon/site.model.js";
import { createSitesRouter } from "@/saas/beacon/sites.js";
import { createZitadelClient } from "@/saas/beacon/zitadel.client.js";
import { runAsSystem, runAsTeam } from "@/saas/tenantContext.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { AppError } from "@/utils/AppError.js";

const webhookBody = z.object({ session: z.object({ id: z.string().min(1).max(64) }) });
const linkSiteBody = z.object({
	externalId: z.string().min(1).max(200),
	hostname: z.string().min(1).max(253),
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
	const zitadel = createZitadelClient(config.zitadel);
	const setup = createSetup(config, beacon, services, () => `${services.settingsService.getSettings().clientHost}/beacon`);
	const agency = createAgency(customers, zitadel, beacon, services);

	// connect's events: no sign-in, because only the session id is used and the rest is read back from connect
	app.post("/api/v1/saas/connect/webhook", async (req, res) => {
		const { session } = webhookBody.parse(req.body);
		const done = await setup.onEvent(session.id);
		res.status(done ? 200 : 409).json({ success: done, msg: done ? "OK" : "Already in progress" });
	});

	const google = createGoogle(config.google, services);
	app.get("/api/v1/saas/google/callback", google.callback);
	app.use("/api/v1/saas/google", auth.jwt, google.router);
	app.use("/api/v1/saas/sites", auth.jwt, createSitesRouter(beacon, setup, agency, services));
	app.use("/api/v1/saas", Router().use(["/me", "/agency", "/team"], auth.jwt), agency.router);

	if (!operator) return;
	// Link a website already on Beacon to a customer (one added before the dashboard existed)
	operator.post("/sites", async (req, res) => {
		const { externalId, hostname, monitorId, pagespeedMonitorId, userId } = linkSiteBody.parse(req.body);
		await beacon.get(hostname); // must exist on Beacon; every check runs before any write
		const known = await runAsSystem(() => customers.find(externalId));
		const linked = await runAsSystem(() => SiteModel.findOne({ hostname }, { teamId: 1 }).lean());
		if (linked && String(linked.teamId) !== known?.teamId)
			throw new AppError(saasErrors.siteTaken, { message: `${hostname} belongs to another customer`, service: "beaconOperator" });
		if (userId && !(known && (await runAsSystem(() => services.usersRepository.findIdInTeam(userId, known.teamId)))))
			throw new AppError(saasErrors.customerNotFound, { message: "That user is not in the customer's team", service: "beaconOperator" });
		const customer = known ?? (await runAsSystem(() => customers.findOrCreate(externalId)));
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
		if (site && userId) await runAsTeam(customer.teamId, () => setup.provision(site, customer.teamId, userId), userId);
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
