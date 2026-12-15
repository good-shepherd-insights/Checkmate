import type { RequestHandler } from "express";
import type { IUsersRepository } from "@/domain/users/user.repository.interface.js";
import type { User } from "@/domain/users/user.type.js";
import type { IAuditLogService } from "@/saas/audit/audit-log.service.js";
import type { IdentitiesRepository } from "@/saas/oidc/identity.repository.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { AppError } from "@/utils/AppError.js";

const SERVICE_NAME = "saasSignInGuard";

// Mounted ahead of upstream's password sign-in and recovery routes; the request runs as system here
export const createSignInGuard = (usersRepository: IUsersRepository, identities: IdentitiesRepository, auditLogService: IAuditLogService) => {
	const findUser = async (email: unknown): Promise<User | null> => {
		if (typeof email !== "string") return null;
		return usersRepository.findByEmail(email).catch(() => null); // unknown email: upstream answers as usual
	};

	// Provider accounts have no usable password; removing someone at the provider must end their access
	const refuseProviderAccount = async (user: User | null) => {
		if (user && (await identities.isLinked(user.id))) throw new AppError(saasErrors.signInWithProvider, { service: SERVICE_NAME });
	};

	const passwordSignIn: RequestHandler = async (req, res, next) => {
		const user = await findUser(req.body?.email);
		await refuseProviderAccount(user);
		if (user) {
			res.on("finish", () => {
				const action = res.statusCode < 300 ? "sign-in" : res.statusCode === 401 ? "sign-in-failed" : null;
				if (action) void auditLogService.record({ teamId: user.teamId, action, actorId: user.id, ip: req.ip });
			});
		}
		next();
	};

	const recovery: RequestHandler = async (req, _res, next) => {
		await refuseProviderAccount(await findUser(req.body?.email));
		next();
	};

	return { passwordSignIn, recovery };
};
