import { Schema, model, type Types } from "mongoose";

// One team's Google connection: the refresh token, encrypted, and the account it belongs to
export interface GoogleDocument {
	teamId: Types.ObjectId;
	email: string;
	refreshToken: string;
}
export const GoogleModel = model<GoogleDocument>(
	"SaasGoogle",
	new Schema<GoogleDocument>(
		{
			teamId: { type: Schema.Types.ObjectId, ref: "Team", required: true, unique: true, immutable: true },
			email: { type: String, required: true },
			refreshToken: { type: String, required: true },
		},
		{ timestamps: true, collection: "saas_google" }
	)
);
