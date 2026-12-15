import { z } from "zod";

export const getAuditLogsQueryValidation = z.object({
	page: z.coerce.number().int().min(0).default(0),
	rowsPerPage: z.coerce.number().int().min(1).max(100).default(25),
});
