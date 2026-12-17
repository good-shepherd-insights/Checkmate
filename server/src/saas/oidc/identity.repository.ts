import { IdentityModel } from "@/saas/oidc/identity.model.js";
import { toStringId } from "@/utils/mongoMappers.js";

export class IdentitiesRepository {
	findUserIdBySubject = async (subject: string): Promise<string | null> => {
		const identity = await IdentityModel.findOne({ subject }, { userId: 1 }).lean();
		return identity ? toStringId(identity.userId) : null;
	};

	isLinked = async (userId: string): Promise<boolean> => (await IdentityModel.exists({ userId })) !== null;

	unlink = async (subject: string): Promise<void> => {
		await IdentityModel.deleteOne({ subject });
	};

	link = async (subject: string, userId: string): Promise<void> => {
		await IdentityModel.create({ subject, userId });
	};
}
