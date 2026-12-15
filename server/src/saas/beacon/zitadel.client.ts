import type { BeaconConfig } from "@/saas/config.js";
import { callJson } from "@/saas/beacon/http.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { AppError } from "@/utils/AppError.js";

const ADMIN_ROLE = "admin";

export type Member = { userId: string; name: string; email: string; admin: boolean };

type ZitadelUser = { userId: string; human?: { profile?: { displayName?: string }; email?: { email?: string } } };

/**
 * Zitadel owns every customer (an organization), its people and their roles; the dashboard keeps none of it.
 * Its token is a service user that may create organizations and grant the Checkmate project to them.
 */
export const createZitadelClient = (config: BeaconConfig["zitadel"]) => {
	const call = <T>(path: string, body?: unknown, orgId?: string) => {
		if (!config) throw new AppError(saasErrors.notConfigured, { message: "Zitadel is not set up", service: "zitadel" });
		return callJson<T>("Zitadel", `${config.url}${path}`, {
			method: body === undefined ? "GET" : "POST",
			body: body === undefined ? undefined : JSON.stringify(body),
			headers: orgId ? { "x-zitadel-orgid": orgId } : {},
			token: config.token,
		});
	};
	const projectId = () => config?.projectId ?? "";

	// A person in an organization, emailed by Zitadel to set up their sign-in; admin gets the Checkmate admin role
	const invite = async (orgId: string, email: string, name: string, admin: boolean, projectGrantId?: string) => {
		const { userId } = await call<{ userId: string }>("/v2/users/human", {
			organization: { orgId },
			profile: { givenName: name, familyName: "-" },
			email: { email, isVerified: false },
		});
		if (admin) await call(`/management/v1/users/${userId}/grants`, { projectId: projectId(), projectGrantId, roleKeys: [ADMIN_ROLE] }, orgId);
		await call(`/v2/users/${userId}/invite_code`, { sendCode: { applicationName: "Beacon" } });
		return userId;
	};

	return {
		orgName: async (orgId: string) =>
			(await call<{ result?: { name: string }[] }>("/v2/organizations/_search", { queries: [{ idQuery: { id: orgId } }] })).result?.[0]?.name ?? null,

		/**
		 * A new customer: its organization with the Beacon sign-in wording (an organization's wording does not inherit
		 * the instance's), the Checkmate project granted to it, and its first admin, who gets an email to sign in.
		 */
		createCustomer: async (name: string, email: string) => {
			const { organizationId } = await call<{ organizationId: string }>("/v2/organizations", { name });
			const wording = await call<{ translations: unknown }>("/v2/settings/hosted_login_translation?instance=true&locale=en");
			await callJson("Zitadel", `${config?.url}/v2/settings/hosted_login_translation`, {
				method: "PUT",
				body: JSON.stringify({ organizationId, locale: "en", translations: wording.translations }),
				token: config?.token ?? "",
			});
			const { grantId } = await call<{ grantId: string }>(`/management/v1/projects/${projectId()}/grants`, {
				grantedOrgId: organizationId,
				roleKeys: [ADMIN_ROLE],
			});
			await invite(organizationId, email, name, true, grantId);
			return organizationId;
		},

		members: async (orgId: string): Promise<Member[]> => {
			const [users, grants] = await Promise.all([
				call<{ result?: ZitadelUser[] }>("/v2/users", { queries: [{ organizationIdQuery: { organizationId: orgId } }] }),
				call<{ result?: { userId: string; roleKeys?: string[] }[] }>("/management/v1/users/grants/_search", {}, orgId),
			]);
			const admins = new Set((grants.result ?? []).filter((g) => g.roleKeys?.includes(ADMIN_ROLE)).map((g) => g.userId));
			return (users.result ?? [])
				.filter((u) => u.human)
				.map((u) => ({
					userId: u.userId,
					name: u.human?.profile?.displayName ?? "",
					email: u.human?.email?.email ?? "",
					admin: admins.has(u.userId),
				}));
		},

		// A teammate in an existing organization; the project grant to it already exists
		inviteMember: async (orgId: string, email: string, admin: boolean) => {
			const grants = await call<{ result?: { grantId: string }[] }>(`/management/v1/projects/${projectId()}/grants/_search`, {
				queries: [{ grantedOrgIdQuery: { grantedOrgId: orgId } }],
			});
			return invite(orgId, email, email.split("@")[0] ?? email, admin, grants.result?.[0]?.grantId);
		},
	};
};

export type ZitadelClient = ReturnType<typeof createZitadelClient>;
