import { Router, type Request } from "express";
import { z } from "zod";
import type { ApiServices } from "@/config/services.api.js";
import type { BeaconClient, CrawlerReports } from "@/saas/beacon/beacon.client.js";
import type { SitesRepository } from "@/saas/beacon/site.repository.js";
import { alertName, type Setup } from "@/saas/beacon/setup.js";
import type { Agency } from "@/saas/beacon/agency.js";
import { requireAdmin, send } from "@/saas/beacon/http.js";
import { AppError } from "@/utils/AppError.js";
import { NotificationModel } from "@/domain/notifications/notification.model.js";
import { MonitorModel } from "@/domain/monitors/monitor.model.js";

const hostParam = z.object({ hostname: z.string().min(1).max(253) });
// The domain the person typed in Beacon; connect cleans and checks it, then opens with it in its box
const addBody = z.object({ domain: z.string().trim().min(1).max(2048).optional() });
const daysQuery = z.object({ days: z.coerce.number().int().min(1).max(366).default(30) });
const recacheBody = z.object({ paths: z.array(z.string().startsWith("/").max(2048)).min(1).max(500).optional() });
const settingsBody = z
	.object({
		recache: z
			.object({
				hours: z.number().min(1).max(8760),
				rules: z
					.array(z.object({ prefix: z.string().startsWith("/").max(2048), hours: z.number().min(1).max(8760) }))
					.max(100)
					.optional(),
			})
			.nullable(),
		shield: z.boolean(),
	})
	.partial()
	.strict();

/**
 * The caller's websites, and Beacon for each one. A hostname is served only when the caller's team owns it
 * (saas_sites runs under the tenant guard), so every Beacon read and write below is on one of the caller's own sites.
 * Another team's site answers the same 404 as a site that doesn't exist.
 */
export const createSitesRouter = (
	beacon: BeaconClient,
	crawlers: CrawlerReports,
	setup: Setup,
	agency: Agency,
	sites: SitesRepository,
	services: ApiServices
) => {
	const router = Router();

	const owned = (req: Request) => sites.ownedHostname(hostParam.parse(req.params).hostname);

	router.get("/", async (_req, res) => {
		send(
			res,
			(await sites.list()).map((s) => ({
				id: String(s._id),
				hostname: s.hostname,
				state: s.state,
				monitorId: s.monitorId ? String(s.monitorId) : null,
				pagespeedMonitorId: s.pagespeedMonitorId ? String(s.pagespeedMonitorId) : null,
			}))
		);
	});

	// Add a website: returns connect's page for the browser
	router.post("/", requireAdmin, async (req, res) => {
		const { domain } = addBody.parse(req.body ?? {});
		send(res, await setup.start(String(req.user?.teamId), String(req.user?.id), req.user?.email, domain));
	});

	router.get("/:hostname", async (req, res) => send(res, await beacon.get(await owned(req))));
	router.get("/:hostname/check", async (req, res) => send(res, await beacon.check(await owned(req))));
	router.get("/:hostname/renders", async (req, res) => send(res, await beacon.renders(await owned(req))));
	router.get("/:hostname/crawlers", async (req, res) => {
		const hostname = await owned(req);
		send(res, await crawlers(String(req.user?.teamId), hostname, daysQuery.parse(req.query).days));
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
		const teamId = String(req.user?.teamId);
		const site = await sites.find(hostname);
		for (const monitorId of [site?.monitorId, site?.pagespeedMonitorId]) {
			if (!monitorId) continue;
			// setup may adopt the team's own older monitor for this site: only monitors made with or after the site go, older ones are just unlinked
			if (!(await MonitorModel.exists({ _id: monitorId, createdAt: { $gte: site?._id.getTimestamp() } }))) continue;
			await services.monitorService.deleteMonitor({ teamId, monitorId: String(monitorId) }).catch((error: unknown) => {
				if (!(error instanceof AppError && error.status === 404)) throw error; // already deleted in Checkmate
			});
		}
		// deleteMonitor leaves notifications: the site's down alert goes by its name (found on a retry too), and like the monitors
		// only if made with or after the site, so a team's own notification of that name is kept (no site row: no date, so none goes)
		if (site) await NotificationModel.deleteOne({ teamId, notificationName: alertName(hostname), createdAt: { $gte: site._id.getTimestamp() } });
		await sites.remove(hostname);
		send(res, { hostname }, "Website removed");
	});

	return router;
};
