import { z } from "zod";

export const auditLogSchema = z
	.object({
		id: z.string(),
		teamId: z.string(),
		action: z.string(), // "sign-in", "sign-in-failed", or "<METHOD> <route>" for a change
		path: z.string().optional(), // the request path, with ids
		status: z.number().optional(), // HTTP status of the change
		actorId: z.string().optional(), // user id
		apiKeyId: z.string().optional(), // set when an API key made the change
		ip: z.string().optional(),
		createdAt: z.string(),
	})
	.meta({ id: "AuditLog" });

export const auditLogsPageSchema = z.object({ logs: z.array(auditLogSchema), count: z.number() }).meta({ id: "AuditLogsPage" });
