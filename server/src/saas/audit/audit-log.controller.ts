import { RequestHandler } from "express";
import { Handler } from "@/api/controllers/controllerUtils.js";
import { getAuditLogsQueryValidation } from "@/saas/audit/audit-log.validation.js";
import type { IAuditLogService } from "@/saas/audit/audit-log.service.js";

export interface IAuditLogController {
	getAuditLogs: RequestHandler;
}

class AuditLogController implements IAuditLogController {
	constructor(private auditLogService: IAuditLogService) {}

	// A team admin reads their own team's log; the superadmin (platform operator) reads every team's
	getAuditLogs: Handler = async (req, res) => {
		const { page, rowsPerPage, path } = getAuditLogsQueryValidation.parse(req.query);
		const allTeams = req.user?.role.includes("superadmin") ?? false;
		const data = await this.auditLogService.getPage(page, rowsPerPage, allTeams, path);
		res.json({ success: true, msg: "Audit log retrieved successfully", data });
	};
}

export default AuditLogController;
