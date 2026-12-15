import type { IAuditLogController } from "@/saas/audit/audit-log.controller.js";
import type { RouteTable } from "@/api/routes/defineRoutes.js";
import { getAuditLogsQueryValidation } from "@/saas/audit/audit-log.validation.js";
import { auditLogsPageSchema } from "@/saas/audit/audit-log.schema.js";

export const auditLogRoutes: RouteTable<IAuditLogController> = {
	prefix: "/audit-logs",
	tag: "audit-logs",
	auth: "jwt",
	routes: [
		{
			method: "get",
			path: "/",
			handler: "getAuditLogs",
			summary: "Sign-ins and changes, newest first: the caller's team (admin), or every team (superadmin)",
			roles: ["admin", "superadmin"],
			query: getAuditLogsQueryValidation,
			response: auditLogsPageSchema,
		},
	],
};
