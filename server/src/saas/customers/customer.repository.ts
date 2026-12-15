import { CustomerModel, type CustomerDocument } from "@/saas/customers/customer.model.js";
import type { PaidMonitorType } from "@/saas/customers/paidMonitorTypes.js";
import { TeamModel } from "@/domain/teams/team.model.js";
import { toStringId } from "@/utils/mongoMappers.js";

export type Customer = { externalId: string; teamId: string; enabledFeatures: PaidMonitorType[] };

const toCustomer = (doc: CustomerDocument): Customer => ({
	externalId: doc.externalId,
	teamId: toStringId(doc.teamId),
	enabledFeatures: doc.enabledFeatures,
});

// The team's email is unique upstream: a reserved address per customer makes it the atomic key for the upsert
const teamEmail = (externalId: string) => `${encodeURIComponent(externalId)}@customer.invalid`;

// Runs as system: customers are looked up by the provider's id, across teams
export class CustomersRepository {
	findOrCreate = async (externalId: string): Promise<Customer> => {
		const existing = await CustomerModel.findOne({ externalId }).lean<CustomerDocument>();
		if (existing) return toCustomer(existing);
		const email = teamEmail(externalId);
		const team = await TeamModel.findOneAndUpdate({ email }, { $setOnInsert: { email } }, { upsert: true, new: true }).lean();
		const customer = await CustomerModel.findOneAndUpdate(
			{ externalId },
			{ $setOnInsert: { externalId, teamId: team._id, enabledFeatures: [] } },
			{ upsert: true, new: true }
		).lean<CustomerDocument>();
		return toCustomer(customer);
	};

	// null: the team is no customer's (the operator's own), so nothing is restricted
	findEnabledFeatures = async (teamId: string): Promise<PaidMonitorType[] | null> => {
		const customer = await CustomerModel.findOne({ teamId }, { enabledFeatures: 1 }).lean<CustomerDocument>();
		return customer ? customer.enabledFeatures : null;
	};

	setEnabledFeatures = async (externalId: string, enabledFeatures: PaidMonitorType[]): Promise<Customer> => {
		await this.findOrCreate(externalId); // billing may switch features on before the customer's first sign-in
		const customer = await CustomerModel.findOneAndUpdate({ externalId }, { $set: { enabledFeatures } }, { new: true }).lean<CustomerDocument>();
		return toCustomer(customer as CustomerDocument);
	};
}
