import type { IAuditLogsRepository } from "@/saas/audit/audit-log.repository.interface.js";
import { AuditLogModel, type AuditLogDocument } from "@/saas/audit/audit-log.model.js";
import type { AuditLog, NewAuditLog } from "@/saas/audit/audit-log.type.js";
import { toDateString, toStringId } from "@/utils/mongoMappers.js";

class MongoAuditLogsRepository implements IAuditLogsRepository {
	private toEntity = (doc: AuditLogDocument): AuditLog => ({
		id: toStringId(doc._id),
		teamId: toStringId(doc.teamId),
		action: doc.action,
		path: doc.path ?? undefined,
		status: doc.status ?? undefined,
		actorId: doc.actorId ? toStringId(doc.actorId) : undefined,
		apiKeyId: doc.apiKeyId ? toStringId(doc.apiKeyId) : undefined,
		ip: doc.ip ?? undefined,
		createdAt: toDateString(doc.createdAt),
	});

	create = async (entry: NewAuditLog): Promise<void> => {
		await AuditLogModel.create(entry);
	};

	findPage = async (page: number, rowsPerPage: number, path?: string) => {
		const filter = path ? { path: { $regex: `^${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(/|$)` } } : {};
		const [docs, count] = await Promise.all([
			AuditLogModel.find(filter)
				.sort({ createdAt: -1 })
				.skip(page * rowsPerPage)
				.limit(rowsPerPage)
				.lean<AuditLogDocument[]>(),
			AuditLogModel.countDocuments(filter),
		]);
		return { logs: docs.map(this.toEntity), count };
	};
}

export default MongoAuditLogsRepository;
