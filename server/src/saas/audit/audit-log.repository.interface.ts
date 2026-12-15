import type { AuditLog, NewAuditLog } from "@/saas/audit/audit-log.type.js";

export interface IAuditLogsRepository {
	create(entry: NewAuditLog): Promise<void>;
	// newest first; scoped to the caller's team (or every team, as system); path keeps only changes under that request path
	findPage(page: number, rowsPerPage: number, path?: string): Promise<{ logs: AuditLog[]; count: number }>;
}
