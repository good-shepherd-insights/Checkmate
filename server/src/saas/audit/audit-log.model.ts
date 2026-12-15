import { Schema, model, type Types } from "mongoose";
import type { AuditLog } from "@/saas/audit/audit-log.type.js";
import { MS_PER_DAY } from "@/utils/time.js";

const RETENTION_DAYS = 365;

type AuditLogDocumentBase = Omit<AuditLog, "id" | "teamId" | "actorId" | "apiKeyId" | "createdAt">;
interface AuditLogDocument extends AuditLogDocumentBase {
	_id: Types.ObjectId;
	teamId: Types.ObjectId;
	actorId?: Types.ObjectId;
	apiKeyId?: Types.ObjectId;
	createdAt: Date;
}

const AuditLogSchema = new Schema<AuditLogDocument>(
	{
		teamId: { type: Schema.Types.ObjectId, ref: "Team", required: true, immutable: true },
		action: { type: String, required: true },
		path: { type: String },
		status: { type: Number },
		actorId: { type: Schema.Types.ObjectId, ref: "User" },
		apiKeyId: { type: Schema.Types.ObjectId, ref: "ApiKey" },
		ip: { type: String },
		createdAt: { type: Date, default: Date.now, expires: (RETENTION_DAYS * MS_PER_DAY) / 1000 },
	},
	{ versionKey: false, collection: "saas_audit_logs" }
);

AuditLogSchema.index({ teamId: 1, createdAt: -1 });

const AuditLogModel = model<AuditLogDocument>("AuditLog", AuditLogSchema);

export type { AuditLogDocument };
export { AuditLogModel };
export default AuditLogModel;
