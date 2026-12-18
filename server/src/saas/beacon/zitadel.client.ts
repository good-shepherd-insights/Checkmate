import type { SaasConfig } from "@/saas/config.js";
import { answeredStatus, callJson } from "@/saas/beacon/http.js";
import { privately } from "@/saas/oidc/privately.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { AppError } from "@/utils/AppError.js";
import type { ILogger } from "@/utils/logger/logger.js";

const ADMIN_ROLE = "admin";

type Member = { userId: string; name: string; email: string; admin: boolean };
// A person as they typed themselves in: Zitadel requires both names, and none is ever made up
export type Person = { email: string; firstName: string; lastName: string };
// How a person who signs themselves up gets in: their own password, or the Google account the login checked
export type SignIn = { password: string } | { idpLink: { idpId: string; userId: string; userName: string } };

type ZitadelUser = { userId: string; human?: { profile?: { displayName?: string }; email?: { email?: string } } };

/**
 * Zitadel owns every customer (an organization), its people and their roles; the dashboard keeps none of it.
 * Its token is a service user that may create organizations and grant the Checkmate project to them.
 */
export const createZitadelClient = (config: SaasConfig["zitadel"], logger: ILogger) => {
	const call = <T>(path: string, body?: unknown, orgId?: string, method = body === undefined ? "GET" : "POST") => {
		if (!config) throw new AppError(saasErrors.notConfigured, { service: "zitadel" });
		const target = privately(config.url, config.privateUrl)(`${config.url}${path}`);
		return callJson<T>("Zitadel", target.url, {
			method,
			body: body === undefined ? undefined : JSON.stringify(body),
			headers: { ...target.headers, ...(orgId ? { "x-zitadel-orgid": orgId } : {}) },
			token: config.token,
		});
	};
	const projectId = () => config?.projectId ?? "";
	// a list call answers one page (100 by default, zitadel.com/docs/apis/resources/user_service_v2/user-service-list-users): read to totalResult
	const all = async <T>(path: string, body: object, orgId?: string) => {
		const items: T[] = [];
		for (;;) {
			const page = await call<{ result?: T[]; details?: { totalResult?: string } }>(
				path,
				{ ...body, query: { offset: items.length, limit: 100 } },
				orgId
			);
			items.push(...(page.result ?? []));
			if (!page.result?.length || items.length >= Number(page.details?.totalResult ?? 0)) return items;
		}
	};

	/**
	 * Invited again: someone in this organization whose invite lapsed (codes last 72h by default) gets a new code. Zitadel's
	 * CreateInviteCode replaces the old code and refuses a person who already has a password, passkey or Google link
	 * (Errors.User.AlreadyInitialised), so it never reaches an active account. Null when there is no such person.
	 */
	const inviteAgain = async (orgId: string, email: string): Promise<string | null> => {
		const found = await call<{ result?: { userId: string }[] }>("/v2/users", {
			queries: [
				{
					andQuery: {
						queries: [
							{ emailQuery: { emailAddress: email, method: "TEXT_QUERY_METHOD_EQUALS_IGNORE_CASE" } },
							{ organizationIdQuery: { organizationId: orgId } },
						],
					},
				},
			],
		});
		const userId = found.result?.[0]?.userId;
		if (!userId) return null;
		return call(`/v2/users/${userId}/invite_code`, { sendCode: { applicationName: "Beacon" } }).then(
			() => userId,
			(error: unknown) => {
				// AlreadyInitialised is FAILED_PRECONDITION, a 400 (zitadel.com/docs/apis/statuscodes); any other failure is passed on
				if (answeredStatus(error) !== 400) throw error;
				return null;
			}
		);
	};

	/**
	 * A person in an organization; admin gets the Checkmate admin role. Invited, Zitadel emails them to set up their
	 * sign-in; signing up with their own password, it emails a code that verifies their address; signing up with Google,
	 * the Google account is linked and the address is taken as verified (the login only sends one Google verified).
	 */
	const invite = async (orgId: string, person: Person, admin: boolean, projectGrantId?: string, signIn?: SignIn) => {
		const created = await call<{ userId: string }>("/v2/users/human", {
			organization: { orgId },
			profile: { givenName: person.firstName, familyName: person.lastName },
			...(!signIn
				? { email: { email: person.email, isVerified: false } }
				: "password" in signIn
					? { email: { email: person.email, sendCode: {} }, password: { password: signIn.password, changeRequired: false } }
					: { email: { email: person.email, isVerified: true }, idpLinks: [signIn.idpLink] }),
		}).catch((error: unknown) => {
			// usernames are the email and unique in the instance: a 409 is an email that already has an account
			if (answeredStatus(error) === 409) return null;
			throw error;
		});
		// that account is left as it is: only an invite whose code lapsed is sent again
		if (!created) {
			const again = signIn ? null : await inviteAgain(orgId, person.email);
			if (!again) throw new AppError(saasErrors.emailTaken, { service: "zitadel" });
			return again;
		}
		const { userId } = created;
		try {
			if (admin) await call(`/management/v1/users/${userId}/grants`, { projectId: projectId(), projectGrantId, roleKeys: [ADMIN_ROLE] }, orgId);
			if (!signIn) await call(`/v2/users/${userId}/invite_code`, { sendCode: { applicationName: "Beacon" } });
		} catch (error) {
			// a retry must not hit the duplicate email
			await call(`/v2/users/${userId}`, undefined, undefined, "DELETE").catch((err: unknown) =>
				logger.error({ err, userId, orgId }, "Removing a half-made user failed")
			);
			throw error;
		}
		return userId;
	};

	// shortcut: per process; a rename shows within orgNameCacheMs
	const orgNames = new Map<string, { name: string; until: number }>();

	return {
		orgName: async (orgId: string) => {
			const cached = orgNames.get(orgId);
			if (cached && cached.until > Date.now()) return cached.name;
			const found = await call<{ result?: { name: string }[] }>("/v2/organizations/_search", { queries: [{ idQuery: { id: orgId } }] });
			const name = found.result?.[0]?.name ?? null;
			const now = Date.now();
			for (const [id, entry] of orgNames) if (entry.until <= now) orgNames.delete(id); // only live entries are kept
			// not found is not kept: a just-made organization may not be searchable yet
			if (name !== null) orgNames.set(orgId, { name, until: now + (config?.orgNameCacheMs ?? 0) });
			return name;
		},

		// A new customer's organization; agency.service.ts's addCustomer links it, sets it up, and deletes it on any failure
		createOrg: async (name: string) => {
			try {
				return (await call<{ organizationId: string }>("/v2/organizations", { name })).organizationId;
			} catch (error) {
				// organization names are unique in the instance; nothing was made, so nothing to undo
				if (answeredStatus(error) === 409) throw new AppError(saasErrors.nameTaken, { service: "zitadel" });
				throw error;
			}
		},
		emailTaken: async (email: string) =>
			((
				await call<{ result?: unknown[] }>("/v2/users", {
					queries: [{ emailQuery: { emailAddress: email, method: "TEXT_QUERY_METHOD_EQUALS_IGNORE_CASE" } }],
				})
			).result?.length ?? 0) > 0,
		deleteOrg: (orgId: string) => call(`/v2/organizations/${orgId}`, undefined, undefined, "DELETE"),

		/**
		 * A new customer's organization made ready: the Beacon sign-in wording (an organization's wording does not inherit
		 * the instance's), the Checkmate project granted to it, and its first admin: invited by email, or signed up (see invite).
		 */
		setUp: async (organizationId: string, admin: Person, signIn?: SignIn) => {
			const wording = await call<{ translations: unknown }>("/v2/settings/hosted_login_translation?instance=true&locale=en");
			await call("/v2/settings/hosted_login_translation", { organizationId, locale: "en", translations: wording.translations }, undefined, "PUT");
			const { grantId } = await call<{ grantId: string }>(`/management/v1/projects/${projectId()}/grants`, {
				grantedOrgId: organizationId,
				roleKeys: [ADMIN_ROLE],
			});
			return invite(organizationId, admin, true, grantId, signIn);
		},

		members: async (orgId: string): Promise<Member[]> => {
			const [users, grants] = await Promise.all([
				all<ZitadelUser>("/v2/users", { queries: [{ organizationIdQuery: { organizationId: orgId } }] }),
				all<{ userId: string; roleKeys?: string[] }>("/management/v1/users/grants/_search", {}, orgId),
			]);
			const admins = new Set(grants.filter((g) => g.roleKeys?.includes(ADMIN_ROLE)).map((g) => g.userId));
			return users
				.filter((u) => u.human)
				.map((u) => ({
					userId: u.userId,
					name: u.human?.profile?.displayName ?? "",
					email: u.human?.email?.email ?? "",
					admin: admins.has(u.userId),
				}));
		},

		// A teammate in an existing organization; the project grant to it already exists
		inviteMember: async (orgId: string, person: Person, admin: boolean) => {
			// the project's own grant search can't filter by organization; this one can
			const grants = await call<{ result?: { grantId: string }[] }>("/management/v1/projectgrants/_search", {
				queries: [{ projectIdQuery: { projectId: projectId() } }, { grantedOrgIdQuery: { grantedOrgId: orgId } }],
			});
			return invite(orgId, person, admin, grants.result?.[0]?.grantId);
		},
	};
};

export type ZitadelClient = ReturnType<typeof createZitadelClient>;
