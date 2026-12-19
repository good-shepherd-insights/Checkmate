import crypto from "node:crypto";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import type { CustomersRepository } from "@/saas/customers/customer.repository.js";
import { CustomerFeatures } from "@/saas/customers/paidMonitorTypes.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { AppError } from "@/utils/AppError.js";

const SERVICE_NAME = "saasCustomers";

const externalIdParam = z.object({ externalId: z.string().min(1).max(200) });
const featuresBody = z.object({ enabledFeatures: z.array(z.enum(CustomerFeatures)) });

const sameToken = (given: string, expected: string) => {
	const a = crypto.createHash("sha256").update(given).digest();
	const b = crypto.createHash("sha256").update(expected).digest();
	return crypto.timingSafeEqual(a, b);
};

export const requireOperatorToken =
	(token: string): RequestHandler =>
	(req, _res, next) => {
		const header = req.headers.authorization ?? "";
		const given = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
		if (!sameToken(given, token)) return next(new AppError(saasErrors.operatorTokenInvalid, { service: SERVICE_NAME }));
		next();
	};

/**
 * The operator API: billing (or the operator) switches a customer's paid monitor types, keyed by the provider's
 * customer id, so billing never needs Checkmate's ids. A customer not seen yet is created, ready for its first sign-in.
 */
export const createOperatorRouter = (customers: CustomersRepository, operatorToken: string) => {
	const router = Router();
	router.use(requireOperatorToken(operatorToken));
	router.get("/customers/:externalId", async (req, res) => {
		const { externalId } = externalIdParam.parse(req.params);
		const customer = await customers.find(externalId);
		if (!customer) throw new AppError(saasErrors.customerNotFound, { service: SERVICE_NAME });
		res.json({ success: true, msg: "Customer retrieved successfully", data: customer });
	});
	router.put("/customers/:externalId/features", async (req, res) => {
		const { externalId } = externalIdParam.parse(req.params);
		const { enabledFeatures } = featuresBody.parse(req.body);
		res.json({ success: true, msg: "Features updated successfully", data: await customers.setEnabledFeatures(externalId, enabledFeatures) });
	});
	return router;
};
