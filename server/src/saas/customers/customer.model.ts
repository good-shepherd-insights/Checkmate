import { Schema, model, type Types } from "mongoose";
import { CustomerFeatures, type CustomerFeature } from "@/saas/customers/paidMonitorTypes.js";

// One customer at the sign-in provider (externalId) = one Checkmate team. Kept here so upstream's Team stays untouched.
interface CustomerDocument {
	_id: Types.ObjectId;
	externalId: string;
	teamId: Types.ObjectId;
	enabledFeatures: CustomerFeature[];
	agencyExternalId?: string; // the agency that manages this customer
	createdAt: Date;
	updatedAt: Date;
}

const CustomerSchema = new Schema<CustomerDocument>(
	{
		externalId: { type: String, required: true, unique: true, immutable: true },
		teamId: { type: Schema.Types.ObjectId, ref: "Team", required: true, unique: true, immutable: true },
		enabledFeatures: { type: [String], enum: CustomerFeatures, default: [] },
		agencyExternalId: { type: String, index: true },
	},
	{ timestamps: true, collection: "saas_customers" }
);

const CustomerModel = model<CustomerDocument>("SaasCustomer", CustomerSchema);

export type { CustomerDocument };
export { CustomerModel };
