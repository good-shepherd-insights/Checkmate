import { Schema, model, type Types } from "mongoose";

export const SiteStates = ["connecting", "stalled", "expired", "live", "failed"] as const;
export type SiteState = (typeof SiteStates)[number];

/**
 * Which customer (team) owns which website: the one fact Beacon itself does not keep. A row is made when a customer
 * starts adding a website, and gets its hostname only from connect, once connect has proven the domain is theirs.
 * Everything else about the site is read live from Beacon and Checkmate. teamId puts it under the tenant guard.
 */
interface SiteDocument {
	_id: Types.ObjectId;
	teamId: Types.ObjectId;
	userId?: Types.ObjectId; // who started adding it: the monitor and alert are made in their name
	connectSessionId?: string;
	hostname?: string;
	state: SiteState;
	monitorId?: Types.ObjectId;
	failure?: string; // the step that failed, for the operator; never shown to the customer
}

const SiteSchema = new Schema<SiteDocument>(
	{
		teamId: { type: Schema.Types.ObjectId, ref: "Team", required: true, index: true, immutable: true },
		userId: { type: Schema.Types.ObjectId, ref: "User", immutable: true },
		connectSessionId: { type: String, unique: true, sparse: true, immutable: true },
		hostname: { type: String, unique: true, sparse: true },
		state: { type: String, enum: SiteStates, required: true },
		monitorId: { type: Schema.Types.ObjectId, ref: "Monitor" },
		failure: { type: String },
	},
	{ timestamps: true, collection: "saas_sites" }
);

export const SiteModel = model<SiteDocument>("SaasSite", SiteSchema);
export type { SiteDocument };
