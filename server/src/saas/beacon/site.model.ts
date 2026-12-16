import { Schema, model, type Types } from "mongoose";
import { saasErrors } from "@/saas/saas.errors.js";
import { AppError } from "@/utils/AppError.js";

const SiteStates = ["connecting", "live", "failed"] as const;
type SiteState = (typeof SiteStates)[number];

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

export const SiteModel = model<SiteDocument>("SaasSite", SiteSchema);
export type { SiteDocument };

// Who opened a connect session, until its domain is live: connect's API doesn't give the reference back. Gone after 7 days, as the session is.
export const ConnectSessionModel = model(
	"SaasConnectSession",
	new Schema({
		_id: String,
		teamId: { type: Schema.Types.ObjectId, required: true },
		userId: { type: Schema.Types.ObjectId, required: true },
		taken: String, // the hostname, when another team owns it: this team is told until the session expires
		createdAt: { type: Date, default: Date.now, expires: "7d" },
	}),
	"saas_connect_sessions"
);

/**
 * A live website of the current team, by hostname. The tenant guard scopes the lookup, so another team's site
 * answers the same 404 as one that doesn't exist: every Beacon or Google call on a hostname goes through this first.
 */
export const ownedHostname = async (hostname: string): Promise<string> => {
	const site = await SiteModel.findOne({ hostname, state: "live" }, { hostname: 1 }).lean();
	if (!site?.hostname) throw new AppError(saasErrors.siteNotFound, { service: "beaconSites" });
	return site.hostname;
};
