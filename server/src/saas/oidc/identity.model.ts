import { Schema, model, type Types } from "mongoose";

// Which user a provider account (its `sub`) is. A linked user signs in only with the provider.
interface IdentityDocument {
	_id: Types.ObjectId;
	subject: string;
	userId: Types.ObjectId;
}

const IdentitySchema = new Schema<IdentityDocument>(
	{
		subject: { type: String, required: true, unique: true, immutable: true },
		userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, immutable: true },
	},
	{ timestamps: true, collection: "saas_identities" }
);

const IdentityModel = model<IdentityDocument>("SaasIdentity", IdentitySchema);

export type { IdentityDocument };
export { IdentityModel };
