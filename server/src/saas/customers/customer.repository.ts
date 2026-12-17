import { CustomerModel, type CustomerDocument } from "@/saas/customers/customer.model.js";
import type { CustomerFeature } from "@/saas/customers/paidMonitorTypes.js";
import { TeamModel } from "@/domain/teams/team.model.js";
import { toStringId } from "@/utils/mongoMappers.js";

export type Customer = { externalId: string; teamId: string; enabledFeatures: CustomerFeature[]; agencyExternalId: string | null };

const toCustomer = (doc: CustomerDocument): Customer => ({
	externalId: doc.externalId,
	teamId: toStringId(doc.teamId),
	enabledFeatures: doc.enabledFeatures,
	agencyExternalId: doc.agencyExternalId ?? null,
});

// The team's email is unique upstream: a reserved address per customer makes it the atomic key for the upsert
const teamEmail = (externalId: string) => `${encodeURIComponent(externalId)}@customer.invalid`;

// Runs as system: customers are looked up by the provider's id, across teams
export class CustomersRepository {
	find = async (externalId: string): Promise<Customer | null> => {
		const customer = await CustomerModel.findOne({ externalId }).lean<CustomerDocument>();
		return customer ? toCustomer(customer) : null;
	};

	findOrCreate = async (externalId: string): Promise<Customer> => {
		const existing = await this.find(externalId);
		if (existing) return existing;
		const email = teamEmail(externalId);
		const team = await TeamModel.findOneAndUpdate({ email }, { $setOnInsert: { email } }, { upsert: true, new: true }).lean();
		const customer = await CustomerModel.findOneAndUpdate(
			{ externalId },
			{ $setOnInsert: { externalId, teamId: team._id, enabledFeatures: [] } },
			{ upsert: true, new: true }
		).lean<CustomerDocument>();
		return toCustomer(customer);
	};

	// Undoes findOrCreate for a customer whose provider side was never finished: its row and its empty team
	remove = async (externalId: string): Promise<void> => {
		await CustomerModel.deleteOne({ externalId });
		await TeamModel.deleteOne({ email: teamEmail(externalId) });
	};

	// null: the team is no customer's (the operator's own), so nothing is restricted
	findByTeam = async (teamId: string): Promise<Customer | null> => {
		const customer = await CustomerModel.findOne({ teamId }).lean<CustomerDocument>();
		return customer ? toCustomer(customer) : null;
	};

	// Whether a team is still a client of the agency that owns agencyTeamId: checked on every switch and every request after one
	isClientOf = async (teamId: string, agencyTeamId: string): Promise<boolean> => {
		const [agency, client] = await Promise.all([this.findByTeam(agencyTeamId), this.findByTeam(teamId)]);
		return Boolean(agency?.enabledFeatures.includes("agency")) && client?.agencyExternalId === agency?.externalId;
	};

	// The customers an agency manages
	findClients = async (agencyExternalId: string): Promise<Customer[]> =>
		(await CustomerModel.find({ agencyExternalId }).lean<CustomerDocument[]>()).map(toCustomer);

	// Billing or an agency may set these before the customer's first sign-in, so the customer is made if needed
	private set = async (externalId: string, fields: Partial<Pick<CustomerDocument, "agencyExternalId" | "enabledFeatures">>): Promise<Customer> => {
		await this.findOrCreate(externalId);
		const customer = await CustomerModel.findOneAndUpdate({ externalId }, { $set: fields }, { new: true }).lean<CustomerDocument>();
		return toCustomer(customer as CustomerDocument);
	};

	setAgency = (externalId: string, agencyExternalId: string) => this.set(externalId, { agencyExternalId });

	findEnabledFeatures = async (teamId: string): Promise<CustomerFeature[] | null> => {
		const customer = await CustomerModel.findOne({ teamId }, { enabledFeatures: 1 }).lean<CustomerDocument>();
		return customer ? customer.enabledFeatures : null;
	};

	setEnabledFeatures = (externalId: string, enabledFeatures: CustomerFeature[]) => this.set(externalId, { enabledFeatures });
}
