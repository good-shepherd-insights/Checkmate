import { createHmac, timingSafeEqual } from "node:crypto";
import { Router, type Application } from "express";
import { z } from "zod";
import type { ApiServices } from "@/config/services.api.js";
import type { AuthMiddlewareLookup } from "@/api/routes/buildRouter.js";
import type { SaasConfig } from "@/saas/config.js";
import type { CustomersRepository } from "@/saas/customers/customer.repository.js";
import { createAgency } from "@/saas/beacon/agency.js";
import { createBeaconClient, createCrawlerReports } from "@/saas/beacon/beacon.client.js";
import { createGoogle } from "@/saas/beacon/google.js";
import { createSetup } from "@/saas/beacon/setup.js";
import { SiteModel } from "@/saas/beacon/site.model.js";
import { createSitesRouter } from "@/saas/beacon/sites.js";
import { createZitadelClient } from "@/saas/beacon/zitadel.client.js";
import { runAsSystem, runAsTeam } from "@/saas/tenantContext.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { AppError } from "@/utils/AppError.js";
import { MonitorModel } from "@/domain/monitors/monitor.model.js";
import { monitorErrors } from "@/domain/monitors/monitor.errors.js";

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
	const zitadel = createZitadelClient(config.zitadel, services.logger);
	const setup = createSetup(config, beacon, services, () => `${services.settingsService.getSettings().clientHost}/beacon/websites`);
	const crawlers = createCrawlerReports(beacon);
	const agency = createAgency(customers, zitadel, crawlers, services);

	// connect's events: no sign-in but connect's signature; only the session id is used, the rest is read back from connect
	app.post("/api/v1/saas/connect/webhook", async (req, res) => {
		if (!config.connect || !signedByConnect(config.connect.webhookSecret, req.get("connect-signature"), (req as { rawBody?: string }).rawBody))
			throw new AppError(saasErrors.badSignature, { service: "beaconConnect" });
		const { session } = webhookBody.parse(req.body);
		const done = await setup.onEvent(session.id);
		res.status(done ? 200 : 409).json({ success: done, msg: done ? "OK" : "Already in progress" });
	});

	const google = createGoogle(config.google, services);
	app.get("/api/v1/saas/google/callback", google.callback);
	app.use("/api/v1/saas/google", auth.jwt, google.router);
	app.use("/api/v1/saas/sites", auth.jwt, createSitesRouter(beacon, crawlers, setup, agency, services));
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
		for (const id of [monitorId, pagespeedMonitorId])
			// the guard scopes exists() to the customer's team
			if (id && !(known && (await runAsTeam(known.teamId, () => MonitorModel.exists({ _id: id })))))
				throw new AppError(monitorErrors.notFound, { message: `No monitor ${id} in the customer's team`, service: "beaconOperator" });
		const customer = known ?? (await runAsSystem(() => customers.findOrCreate(externalId)));
		const site = await runAsSystem(() =>
			SiteModel.findOneAndUpdate(
				{ hostname },
				{
					// with userId, provision turns on what is missing and is what marks a new site live; a live site is never taken down
					$setOnInsert: { teamId: customer.teamId, hostname, ...(userId && { state: "connecting" }) },
					$set: { ...(!userId && { state: "live" }), ...(monitorId && { monitorId }), ...(pagespeedMonitorId && { pagespeedMonitorId }) },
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
		const externalId = String(req.params.externalId);
		const agency = await runAsSystem(() => customers.find(agencyExternalId));
		if (!agency?.enabledFeatures.includes("agency") || agencyExternalId === externalId)
			throw new AppError(saasErrors.customerNotFound, { message: "No such agency", service: "beaconOperator" });
		const customer = await runAsSystem(() => customers.setAgency(externalId, agencyExternalId));
		res.json({ success: true, msg: "Agency linked", data: customer });
	});
};
