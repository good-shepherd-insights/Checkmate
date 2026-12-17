import type { NextFunction, Request, Response } from "express";
import type { IAuditLogService } from "@/saas/audit/audit-log.service.js";

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

// Records every change an authenticated caller makes, once the response is sent
export const createAuditChanges = (auditLogService: IAuditLogService) => (req: Request, res: Response, next: NextFunction) => {
	if (READS.has(req.method)) return next();
	res.on("finish", () => {
		const user = req.user; // set by authentication, after this middleware ran
		if (!user?.teamId || res.statusCode >= 400) return; // Change history shows changes, not failed attempts
		const routePath = typeof req.route?.path === "string" ? `${req.baseUrl}${req.route.path}` : req.baseUrl;
		void auditLogService.record({
			teamId: String(user.teamId),
			action: `${req.method} ${routePath}`,
			path: req.originalUrl.split("?")[0],
			status: res.statusCode,
			actorId: user.id,
			apiKeyId: req.apiKey?.id,
			ip: req.ip,
		});
	});
	next();
};
