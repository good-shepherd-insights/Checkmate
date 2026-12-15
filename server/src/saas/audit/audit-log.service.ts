import type { IAuditLogsRepository } from "@/saas/audit/audit-log.repository.interface.js";
import type { AuditLogsPage, NewAuditLog } from "@/saas/audit/audit-log.type.js";
import type { ILogger } from "@/utils/logger/logger.js";
import { runAsSystem, runAsTeam } from "@/saas/tenantContext.js";

const SERVICE_NAME = "AuditLogService";

export interface IAuditLogService {
	record(entry: NewAuditLog): Promise<void>;
	getPage(page: number, rowsPerPage: number, allTeams: boolean, path?: string): Promise<AuditLogsPage>;
}

export class AuditLogService implements IAuditLogService {
	static SERVICE_NAME = SERVICE_NAME;
	private logger: ILogger;

	constructor(
		private auditLogsRepository: IAuditLogsRepository,
		logger: ILogger
	) {
		this.logger = logger.child({ service: SERVICE_NAME });
	}

	// Never throws: by the time an entry is written the change has happened, and the caller's response must not fail for it
	record = async (entry: NewAuditLog): Promise<void> => {
		try {
			await runAsTeam(entry.teamId, () => this.auditLogsRepository.create(entry));
		} catch (error: unknown) {
			this.logger.error({ err: error, entry }, "Failed to write audit log entry");
		}
	};

	// allTeams is for the platform operator
	getPage = async (page: number, rowsPerPage: number, allTeams: boolean, path?: string): Promise<AuditLogsPage> => {
		const read = () => this.auditLogsRepository.findPage(page, rowsPerPage, path);
		return allTeams ? runAsSystem(read) : read();
	};
}
