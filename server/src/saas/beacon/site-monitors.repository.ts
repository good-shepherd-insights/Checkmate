import type { Types } from "mongoose";
import { MonitorModel } from "@/domain/monitors/monitor.model.js";
import { NotificationModel } from "@/domain/notifications/notification.model.js";

// Queries on Checkmate's monitors and alerts that its own repositories don't offer: a site's monitor or alert left by an earlier run,
// whether a monitor id exists, and what a site made (for its removal). Under the tenant guard, so each is the current team's.
export class SiteMonitorsRepository {
	findMade = (teamId: string, type: "http" | "pagespeed", name: string, url: string) =>
		MonitorModel.findOne({ teamId, type, name, url }, { _id: 1 }).lean();

	findAlert = (teamId: string, notificationName: string) => NotificationModel.findOne({ teamId, notificationName }, { _id: 1 }).lean();

	exists = async (monitorId: string): Promise<boolean> => (await MonitorModel.exists({ _id: monitorId })) !== null;

	// No date (no site row): nothing counts as the site's, as $gte: undefined would match every monitor
	madeSince = async (monitorId: Types.ObjectId, since: Date | undefined): Promise<boolean> =>
		since !== undefined && (await MonitorModel.exists({ _id: monitorId, createdAt: { $gte: since } })) !== null;

	removeAlertMadeSince = async (teamId: string, notificationName: string, since: Date): Promise<void> => {
		await NotificationModel.deleteOne({ teamId, notificationName, createdAt: { $gte: since } });
	};
}
