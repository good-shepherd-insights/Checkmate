import { NotificationModel } from "@/domain/notifications/notification.model.js";
import { ALERT_PREFIX, alertName, SiteModel, type SiteDocument } from "@/saas/beacon/site.model.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { AppError } from "@/utils/AppError.js";

// saas_sites: which team owns which website. Under the tenant guard, so a caller sees its own team's rows unless it runs as system.
export class SitesRepository {
	/**
	 * A live website of the current team, by hostname. The tenant guard scopes the lookup, so another team's site
	 * answers the same 404 as one that doesn't exist: every Beacon or Google call on a hostname goes through this first.
	 */
	ownedHostname = async (hostname: string): Promise<string> => {
		const site = await SiteModel.findOne({ hostname, state: "live" }, { hostname: 1 }).lean();
		if (!site?.hostname) throw new AppError(saasErrors.siteNotFound, { service: "beaconSites" });
		return site.hostname;
	};

	list = () =>
		SiteModel.find({ state: { $ne: "removed" } }, { hostname: 1, state: 1, monitorId: 1, pagespeedMonitorId: 1 })
			.sort({ createdAt: 1 })
			.lean();

	liveOfTeams = (teamIds: string[]) => SiteModel.find({ teamId: { $in: teamIds }, state: "live" }, { teamId: 1, hostname: 1, monitorId: 1 }).lean();

	find = (hostname: string) => SiteModel.findOne({ hostname });

	ownerOf = (hostname: string) => SiteModel.findOne({ hostname }, { teamId: 1, state: 1, monitorId: 1, pagespeedMonitorId: 1 }).lean();

	exists = async (hostname: string): Promise<boolean> => (await SiteModel.exists({ hostname })) !== null;

	// The operator's link: with userId, provision turns on what is missing and is what marks a new site live; a live site is never taken down
	link = (hostname: string, teamId: string, ids: { userId?: string; monitorId?: string; pagespeedMonitorId?: string }) =>
		SiteModel.findOneAndUpdate(
			{ hostname },
			{
				$setOnInsert: { teamId, hostname, ...(ids.userId && { state: "connecting" }) },
				$set: {
					...(!ids.userId && { state: "live" }),
					...(ids.monitorId && { monitorId: ids.monitorId }),
					...(ids.pagespeedMonitorId && { pagespeedMonitorId: ids.pagespeedMonitorId }),
				},
			},
			{ upsert: true, new: true }
		);

	// unique hostname: one owner per website, so another team's hostname fails with a duplicate key (11000)
	claim = (hostname: string, teamId: string, userId: string) =>
		SiteModel.findOneAndUpdate({ hostname }, { $setOnInsert: { teamId, userId, hostname, state: "connecting" } }, { upsert: true, new: true });

	// set and markLive write only while the row keeps the state the run read: false when it changed meanwhile (removed)
	set = async (site: SiteDocument, fields: { monitorId?: string; pagespeedMonitorId?: string }): Promise<boolean> =>
		(await SiteModel.updateOne({ _id: site._id, state: site.state }, { $set: fields })).matchedCount === 1;

	markLive = async (site: SiteDocument): Promise<boolean> =>
		(await SiteModel.updateOne({ _id: site._id, state: site.state }, { $set: { state: "live" }, $unset: { failure: 1 } })).matchedCount === 1;

	// The row stays connecting: connect sends domain.live again, and the next run may finish it (shownState says when it can't)
	noteFailure = async (site: SiteDocument, failure: string): Promise<void> => {
		await SiteModel.updateOne({ _id: site._id, state: { $ne: "live" } }, { $set: { failure } });
	};

	// The row stays, so the hostname stays this team's: its own connect can add it again, another team's can't claim it
	markRemoved = async (site: SiteDocument): Promise<void> => {
		await SiteModel.updateOne({ _id: site._id }, { $set: { state: "removed" }, $unset: { monitorId: 1, pagespeedMonitorId: 1, failure: 1 } });
	};

	// Only the operator's link, when a removed website's domain has changed hands
	remove = async (hostname: string): Promise<void> => {
		await SiteModel.deleteOne({ hostname });
	};

	// Whether any of these monitors or alerts is one of the team's websites' own (a removed website keeps none)
	hasPart = async (kind: "monitor" | "alert", docs: { _id: unknown; notificationName?: string }[]): Promise<boolean> => {
		const kept = { state: { $ne: "removed" } };
		if (kind === "monitor") {
			const ids = docs.map((d) => d._id);
			return (await SiteModel.exists({ ...kept, $or: [{ monitorId: { $in: ids } }, { pagespeedMonitorId: { $in: ids } }] })) !== null;
		}
		const hostnames = docs.flatMap((d) => (d.notificationName?.startsWith(ALERT_PREFIX) ? [d.notificationName.slice(ALERT_PREFIX.length)] : []));
		return hostnames.length > 0 && (await SiteModel.exists({ ...kept, hostname: { $in: hostnames } })) !== null;
	};

	// The team's kept websites' monitors among these ids, each with its down alert's id (null: none, as a PageSpeed monitor)
	monitorParts = async (ids: unknown[]): Promise<Map<string, string | null>> => {
		const rows = await SiteModel.find(
			{ state: { $ne: "removed" }, $or: [{ monitorId: { $in: ids } }, { pagespeedMonitorId: { $in: ids } }] },
			{ hostname: 1, monitorId: 1, pagespeedMonitorId: 1 }
		).lean();
		if (rows.length === 0) return new Map();
		const alerts = await NotificationModel.find(
			{ notificationName: { $in: rows.map((r) => alertName(r.hostname)) } },
			{ notificationName: 1 }
		).lean();
		const alertOf = new Map(alerts.map((a) => [a.notificationName, String(a._id)]));
		const parts = new Map<string, string | null>();
		for (const row of rows) {
			if (row.monitorId) parts.set(String(row.monitorId), alertOf.get(alertName(row.hostname)) ?? null);
			if (row.pagespeedMonitorId) parts.set(String(row.pagespeedMonitorId), null);
		}
		return parts;
	};
}
