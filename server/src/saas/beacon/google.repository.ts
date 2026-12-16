import { GoogleModel } from "@/saas/beacon/google.model.js";

// saas_google: at most one row per team, under the tenant guard, so every query here is the current team's row
export class GoogleRepository {
	find = () => GoogleModel.findOne({}).lean();

	email = () => GoogleModel.findOne({}, { email: 1 }).lean();

	// Returns the removed row, so its grant can be revoked
	remove = () => GoogleModel.findOneAndDelete({});

	// Returns the row as it was before, so a replaced account's grant can be revoked
	save = (teamId: string, email: string, refreshToken: string) =>
		GoogleModel.findOneAndUpdate({}, { $set: { email, refreshToken }, $setOnInsert: { teamId } }, { upsert: true }).lean();
}
