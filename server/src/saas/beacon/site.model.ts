import { Schema, model, type Types } from "mongoose";

// removed: taken off the dashboard; the row keeps the hostname this team's (site.repository.ts markRemoved)
const SiteStates = ["connecting", "live", "failed", "removed"] as const;
type SiteState = (typeof SiteStates)[number];

// A website's down alert is known by its name: setup makes it, and siteParts.plugin.ts keeps it from being deleted on its own
export const ALERT_PREFIX = "Down alert for ";
export const alertName = (hostname: string) => `${ALERT_PREFIX}${hostname}`;

/**
 * Which customer (team) owns which website: the one fact Beacon itself does not keep. A row is made only once connect
 * has proven the domain is theirs, so every row has its hostname. Everything else about the site is read live from
 * Beacon and Checkmate. teamId puts it under the tenant guard.
 */
interface SiteDocument {
	_id: Types.ObjectId;
	teamId: Types.ObjectId;
	userId?: Types.ObjectId; // who started adding it: the monitor and alert are made in their name
	hostname: string;
	state: SiteState;
	monitorId?: Types.ObjectId;
	pagespeedMonitorId?: Types.ObjectId;
	failure?: string; // the step that failed, for the operator; never shown to the customer
}

const SiteSchema = new Schema<SiteDocument>(
	{
		teamId: { type: Schema.Types.ObjectId, ref: "Team", required: true, index: true, immutable: true },
		userId: { type: Schema.Types.ObjectId, ref: "User", immutable: true },
		hostname: { type: String, required: true, unique: true },
		state: { type: String, enum: SiteStates, required: true },
		monitorId: { type: Schema.Types.ObjectId, ref: "Monitor" },
		pagespeedMonitorId: { type: Schema.Types.ObjectId, ref: "Monitor" },
		failure: { type: String },
	},
	{ timestamps: true, collection: "saas_sites" }
);

// connect sends domain.live for at most 7 days (connect/src/config.ts expireAfter); the row is made on the first one it gets
export const STUCK_AFTER_MS = 8 * 24 * 60 * 60 * 1000;

/**
 * The state the customer sees. A row still connecting past STUCK_AFTER_MS has no retry left, so it shows failed;
 * the row itself stays connecting, so a run that does come in can still finish it.
 */
export const shownState = (site: { _id: Types.ObjectId; state: SiteState }, now = Date.now()): SiteState =>
	site.state === "connecting" && now - site._id.getTimestamp().getTime() > STUCK_AFTER_MS ? "failed" : site.state;

export const SiteModel = model<SiteDocument>("SaasSite", SiteSchema);
export type { SiteDocument };

// Who opened a connect session, until its domain is live: connect's API doesn't give the reference back. Kept 30 days, past connect's
// own window (up to 7 days to go live, then 7 days of domain.live) and as long as connect keeps a finished session (connect/src/config.ts retainFor).
export const ConnectSessionModel = model(
	"SaasConnectSession",
	new Schema({
		_id: String,
		teamId: { type: Schema.Types.ObjectId, required: true },
		userId: { type: Schema.Types.ObjectId, required: true },
		url: String, // connect's page for it, to send the team back to the same session
		taken: String, // the hostname, when another team owns it: this team is told until the session expires
		runningUntil: Date, // setup's lease (connect-session.repository.ts lease)
		createdAt: { type: Date, default: Date.now, expires: "30d" }, // a change here is applied by syncIndexes at start: drop and rebuild
	}),
	"saas_connect_sessions"
);
