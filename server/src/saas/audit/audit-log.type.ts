import type { z } from "zod";
import type { auditLogSchema, auditLogsPageSchema } from "@/saas/audit/audit-log.schema.js";

export type AuditLog = z.infer<typeof auditLogSchema>;
export type AuditLogsPage = z.infer<typeof auditLogsPageSchema>;
export type NewAuditLog = Omit<AuditLog, "id" | "createdAt">;
