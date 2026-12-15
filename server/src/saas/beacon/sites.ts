import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import type { ApiServices } from "@/config/services.api.js";
import type { BeaconClient } from "@/saas/beacon/beacon.client.js";
import { ownedHostname, SiteModel } from "@/saas/beacon/site.model.js";
import type { Setup } from "@/saas/beacon/setup.js";
import type { Agency } from "@/saas/beacon/agency.js";
import { send } from "@/saas/beacon/http.js";
import { AppError } from "@/utils/AppError.js";
import { middlewareErrors } from "@/api/middleware/middleware.errors.js";

const SERVICE_NAME = "beaconSites";

const hostParam = z.object({ hostname: z.string().min(1).max(253) });
const daysQuery = z.object({ days: z.coerce.number().int().min(1).max(366).default(30) });
const recacheBody = z.object({ paths: z.array(z.string().startsWith("/").max(2048)).min(1).max(500).optional() });
const settingsBody = z
	.object({
		recache: z
			.object({
				hours: z.number().min(1).max(8760),
				rules: z
					.array(z.object({ prefix: z.string().startsWith("/"), hours: z.number().min(1).max(8760) }))
					.max(100)
					.optional(),
			})
			.nullable(),
		shield: z.boolean(),
	})
	.partial()
	.strict();

const isAdmin = (req: Request) => req.user?.role?.some((role) => role === "admin" || role === "superadmin") ?? false;
export const requireAdmin: RequestHandler = (req, _res, next) =>
	next(isAdmin(req) ? undefined : new AppError(middlewareErrors.forbidden, { message: "Only an admin can change this", service: SERVICE_NAME }));

/**
 * The caller's websites, and Beacon for each one. A hostname is served only when the caller's team owns it
 * (saas_sites runs under the tenant guard), so every Beacon read and write below is on one of the caller's own sites.
 * Another team's site answers the same 404 as a site that doesn't exist.
 */
export const createSitesRouter = (beacon: BeaconClient, setup: Setup, agency: Agency, services: Pick<ApiServices, "monitorService">) => {
	const router = Router();

	const owned = (req: Request) => ownedHostname(hostParam.parse(req.params).hostname);

	router.get("/", async (_req, res) => {
		const sites = await SiteModel.find({}, { hostname: 1, state: 1, monitorId: 1, pagespeedMonitorId: 1 }).sort({ createdAt: 1 }).lean();
		send(
			res,
			sites.map((s) => ({
				id: String(s._id),
				hostname: s.hostname ?? null,
				state: s.state,
				monitorId: s.monitorId ? String(s.monitorId) : null,
				pagespeedMonitorId: s.pagespeedMonitorId ? String(s.pagespeedMonitorId) : null,
			}))
		);
	});

	// Add a website: returns connect's page for the browser
	router.post("/", requireAdmin, async (req, res) => {
		send(res, await setup.start(String(req.user?.teamId), String(req.user?.id), req.user?.email));
	});

	router.get("/:hostname", async (req, res) => send(res, await beacon.get(await owned(req))));
	router.get("/:hostname/check", async (req, res) => send(res, await beacon.check(await owned(req))));
	router.get("/:hostname/renders", async (req, res) => send(res, await beacon.renders(await owned(req))));
	router.get("/:hostname/crawlers", async (req, res) => {
		const hostname = await owned(req);
		send(res, await beacon.crawlers(hostname, daysQuery.parse(req.query).days));
	});

	router.post("/:hostname/purge", requireAdmin, async (req, res) => send(res, await beacon.purge(await owned(req)), "Cache cleared"));
	router.post("/:hostname/recache", requireAdmin, async (req, res) => {
		const hostname = await owned(req);
		send(res, await beacon.recache(hostname, recacheBody.parse(req.body ?? {}).paths), "Pages queued to refresh");
	});

	// Agency only, and never the badge: only the operator changes that (operator routes)
	router.patch("/:hostname", requireAdmin, agency.requireAgency, async (req, res) => {
		const hostname = await owned(req);
		send(res, await beacon.update(hostname, settingsBody.parse(req.body)), "Settings saved");
	});

	// Remove a website from Beacon's dashboard (agency only): its monitors go, the link goes. Beacon keeps serving it.
	router.delete("/:hostname", requireAdmin, agency.requireAgency, async (req, res) => {
		const hostname = await owned(req);
		const site = await SiteModel.findOne({ hostname });
		for (const monitorId of [site?.monitorId, site?.pagespeedMonitorId])
			if (monitorId) await services.monitorService.deleteMonitor({ teamId: String(req.user?.teamId), monitorId: String(monitorId) });
		await SiteModel.deleteOne({ hostname });
		send(res, { hostname }, "Website removed");
	});

	return router;
};
