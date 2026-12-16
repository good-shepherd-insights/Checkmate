import { MonitorModel } from "@/domain/monitors/monitor.model.js";
import { NotificationModel } from "@/domain/notifications/notification.model.js";

// Lookups on Checkmate's monitors and alerts that its own repositories don't offer: a site's monitor or alert left by an earlier run,
// and whether a monitor id exists. Under the tenant guard, so each is the current team's.
export class SiteMonitorsRepository {
	findMade = (teamId: string, type: "http" | "pagespeed", name: string, url: string) =>
		MonitorModel.findOne({ teamId, type, name, url }, { _id: 1 }).lean();

	findAlert = (teamId: string, notificationName: string) => NotificationModel.findOne({ teamId, notificationName }, { _id: 1 }).lean();

	exists = async (monitorId: string): Promise<boolean> => (await MonitorModel.exists({ _id: monitorId })) !== null;
}
