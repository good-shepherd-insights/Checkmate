import type { AuditLog, NewAuditLog } from "@/saas/audit/audit-log.type.js";

export interface IAuditLogsRepository {
	create(entry: NewAuditLog): Promise<void>;
	// newest first; scoped to the caller's team (or every team, as system)
	findPage(page: number, rowsPerPage: number): Promise<{ logs: AuditLog[]; count: number }>;
}
