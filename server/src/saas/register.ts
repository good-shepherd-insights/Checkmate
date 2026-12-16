// Imported by index.ts before anything that defines a model: a global plugin reaches only models compiled after it.
// So this file imports no model; the customers repository is loaded when the first paid monitor is created.
import mongoose from "mongoose";
import { saasConfig } from "@/saas/config.js";
import { tenantScope } from "@/saas/tenantScope.plugin.js";
import { paidTypeGate } from "@/saas/customers/paidTypeGate.plugin.js";
import { referenceGuard } from "@/saas/referenceGuard.plugin.js";
import { lockedFields } from "@/saas/lockedFields.plugin.js";

const registerSaasPlugins = () => {
	mongoose.plugin(tenantScope);
	mongoose.plugin(referenceGuard);
	mongoose.plugin(lockedFields);
	mongoose.plugin(
		paidTypeGate(async (teamId) => {
			const { CustomersRepository } = await import("@/saas/customers/customer.repository.js");
			return new CustomersRepository().findEnabledFeatures(teamId);
		})
	);
};

if (saasConfig.enabled) registerSaasPlugins();
