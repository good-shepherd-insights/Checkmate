import * as client from "openid-client";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import type { ISettingsService } from "@/domain/app-settings/app-settings.service.js";
import type { OidcConfig } from "@/saas/config.js";
import type { CustomersRepository } from "@/saas/customers/customer.repository.js";
import type { IdentitiesRepository } from "@/saas/oidc/identity.repository.js";
import type { IUsersRepository } from "@/domain/users/user.repository.interface.js";
import type { IUserService } from "@/domain/users/user.service.js";
import type { UserResponse, UserRole } from "@/domain/users/user.type.js";
import { oidcErrors } from "@/saas/oidc/oidc.errors.js";
import { AppError } from "@/utils/AppError.js";
import type { ILogger } from "@/utils/logger/logger.js";
import { privately } from "@/saas/oidc/privately.js";
import { runAsSystem } from "@/saas/tenantContext.js";
import type { Person } from "@/saas/beacon/zitadel.client.js";

const SERVICE_NAME = "OidcService";
const STATE_TTL = "10m";
const MONGO_DUPLICATE_KEY = 11000;

// The email belongs to another user (users' email is unique): the person is told, not shown a server error
const emailHeld = (error: unknown): never => {
	if (typeof error === "object" && error !== null && "code" in error && error.code === MONGO_DUPLICATE_KEY)
		throw new AppError(oidcErrors.emailInUse, { service: SERVICE_NAME });
	throw error;
};

// Only "no such user" means missing: any other failure still stops the sign-in, and no link is dropped
const missing = (error: unknown): null => {
	if (error instanceof AppError && error.status === 404) return null;
	throw error;
};

// What the browser carries between the redirect out and the callback, signed with the JWT secret
type PendingSignIn = { state: string; nonce: string; verifier: string };

export interface IOidcService {
	start(): Promise<{ redirectTo: string; pending: string }>;
	finish(callbackQuery: string, pending: string | undefined): Promise<{ token: string; idToken: string }>;
	logoutUrl(): Promise<string | null>;
}

// An object claim maps each role to the orgs it was granted in, e.g. Zitadel's { admin: { "<orgId>": "<domain>" } }: there it counts only in the customer's org
const hasRole = (claim: unknown, role: string, customer: string): boolean => {
	if (typeof claim === "string") return claim === role;
	if (Array.isArray(claim)) return claim.includes(role);
	if (typeof claim !== "object" || claim === null) return false;
	const orgs: unknown = (claim as Record<string, unknown>)[role];
	return typeof orgs === "object" && orgs !== null && Object.hasOwn(orgs, customer);
};

export class OidcService implements IOidcService {
	static SERVICE_NAME = SERVICE_NAME;
	private configuration: Promise<client.Configuration> | null = null;
	private logger: ILogger;

	constructor(
		private oidcConfig: OidcConfig | null,
		private settingsService: ISettingsService,
		private customersRepository: CustomersRepository,
		private identitiesRepository: IdentitiesRepository,
		private usersRepository: IUsersRepository,
		private userService: IUserService,
		logger: ILogger,
		private discover: typeof client.discovery = client.discovery
	) {
		this.logger = logger.child({ service: SERVICE_NAME });
	}

	private oidc = (): OidcConfig => {
		const config = this.oidcConfig;
		if (!config) throw new AppError(oidcErrors.notConfigured, { service: SERVICE_NAME });
		return config;
	};

	private config = (): Promise<client.Configuration> => {
		const { issuer, clientId, clientSecret, privateUrl } = this.oidc();
		const url = new URL(issuer);
		// plain http only for a provider on this machine (local development); anywhere else it must be https
		const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
		const route = privately(issuer, privateUrl);
		this.configuration ??= this.discover(url, clientId, clientSecret, undefined, {
			...(loopback ? { execute: [client.allowInsecureRequests] } : {}),
			// discovery, token, keys and user info go to the provider's private address when it has one
			...(privateUrl
				? {
						[client.customFetch]: (target: string, options: client.CustomFetchOptions) => {
							const to = route(target);
							// the copy types the bytes as fetch's BodyInit wants (Uint8Array<ArrayBuffer>); token request bodies are tiny
							const body = options.body instanceof Uint8Array ? new Uint8Array(options.body) : options.body;
							return fetch(to.url, { ...options, body, headers: { ...options.headers, ...to.headers } });
						},
					}
				: {}),
		}).catch((error: unknown) => {
			this.configuration = null; // retry discovery on the next sign-in
			throw error;
		});
		return this.configuration;
	};

	start = async () => {
		const config = await this.config();
		const pending: PendingSignIn = { state: client.randomState(), nonce: client.randomNonce(), verifier: client.randomPKCECodeVerifier() };
		const url = client.buildAuthorizationUrl(config, {
			redirect_uri: this.oidc().redirectUri,
			scope: this.oidc().scopes,
			state: pending.state,
			nonce: pending.nonce,
			code_challenge: await client.calculatePKCECodeChallenge(pending.verifier),
			code_challenge_method: "S256",
		});
		const { jwtSecret } = this.settingsService.getSettings();
		return { redirectTo: url.href, pending: jwt.sign(pending, jwtSecret, { expiresIn: STATE_TTL }) };
	};

	finish = async (callbackQuery: string, pending: string | undefined) => {
		const settings = this.settingsService.getSettings();
		const { redirectUri, roleClaim, adminRole, operatorSubjects } = this.oidc();

		let claims: client.IDToken;
		let accessToken: string;
		let idToken: string;
		try {
			if (!pending) throw new Error("No sign-in in progress");
			const expected = jwt.verify(pending, settings.jwtSecret) as PendingSignIn;
			const currentUrl = new URL(redirectUri);
			currentUrl.search = callbackQuery;
			const tokens = await client.authorizationCodeGrant(await this.config(), currentUrl, {
				pkceCodeVerifier: expected.verifier,
				expectedState: expected.state,
				expectedNonce: expected.nonce,
			});
			const idClaims = tokens.claims();
			if (!idClaims || !tokens.id_token) throw new Error("No ID token");
			claims = idClaims;
			idToken = tokens.id_token;
			accessToken = tokens.access_token;
		} catch (error: unknown) {
			throw new AppError(oidcErrors.signInFailed, {
				message: error instanceof Error ? error.message : undefined,
				service: SERVICE_NAME,
				details: { error },
			});
		}

		let user: UserResponse;
		if (operatorSubjects.includes(claims.sub)) {
			user = await runAsSystem(this.operator);
		} else {
			const person = await this.personOf(claims, accessToken);
			const customer = this.customerOf(claims);
			const role: UserRole[] = roleClaim && hasRole(claims[roleClaim], adminRole, customer) ? ["admin"] : ["user"];
			user = await runAsSystem(() => this.provision(customer, claims.sub, person, role));
		}
		this.logger.info({ userId: user.id, teamId: user.teamId }, "Signed in with the provider");
		return { token: this.userService.issueToken({ ...user, avatarImage: "" }, settings), idToken };
	};

	// Where the client ends the provider's session on logout; it adds id_token_hint. Null when the provider has none.
	logoutUrl = async () => {
		if (!this.oidcConfig) return null;
		const config = await this.config();
		if (!config.serverMetadata().end_session_endpoint) return null;
		const after = this.oidc().postLogoutRedirectUri ?? `${this.settingsService.getSettings().clientHost}/login`;
		return client.buildEndSessionUrl(config, { post_logout_redirect_uri: after }).href;
	};

	// The customer the provider names; a refused tenant (e.g. the provider's own admin organization) is none
	private customerOf = (claims: client.IDToken): string => {
		const { tenantClaim, refusedTenants } = this.oidc();
		const customer = claims[tenantClaim];
		if (typeof customer !== "string" || customer === "" || refusedTenants.includes(customer))
			throw new AppError(oidcErrors.noCustomer, { service: SERVICE_NAME });
		return customer;
	};

	// The person as the provider knows them; the ID token may leave the profile to the userinfo endpoint. Nothing is made up.
	private personOf = async (claims: client.IDToken, accessToken: string): Promise<Person> => {
		const read = (from: Record<string, unknown>) =>
			[from.email, from.given_name, from.family_name].every((v) => typeof v === "string" && v !== "")
				? { email: from.email as string, firstName: from.given_name as string, lastName: from.family_name as string }
				: null;
		const userInfo = async () =>
			client.fetchUserInfo(await this.config(), accessToken, claims.sub).catch((error: unknown) => {
				throw new AppError(oidcErrors.signInFailed, { message: "The provider's user info failed", service: SERVICE_NAME, details: { error } });
			});
		// the email's verified flag comes with the email: from the ID token, or else from the user info
		const from: Record<string, unknown> = read(claims) ? claims : await userInfo();
		const person = read(from);
		if (!person) throw new AppError(oidcErrors.signInFailed, { message: "The provider sent no email or name", service: SERVICE_NAME });
		// an address the provider never confirmed could be anyone's: here it would hold that person's email (emailInUse at their sign-in)
		if (from.email_verified !== true) throw new AppError(oidcErrors.emailUnverified, { service: SERVICE_NAME });
		return person;
	};

	// A listed provider account is the operator: it signs in as the installation's superadmin, whatever its email or org
	// shortcut: reads every user to find the superadmin; fine at sign-in rate, add a repository lookup if users reach many thousands
	private operator = async (): Promise<UserResponse> => {
		const superadmin = (await this.usersRepository.findAll()).find((user) => user.role.includes("superadmin"));
		if (!superadmin) throw new AppError(oidcErrors.notOperator, { service: SERVICE_NAME });
		return superadmin;
	};

	// One customer = one team, made on its first sign-in. The provider owns the name and role (never superadmin): both are copied on every sign-in.
	private provision = async (customer: string, sub: string, person: Person, role: UserRole[]): Promise<UserResponse> => {
		const { email, firstName, lastName } = person;
		const linkedUserId = await this.identitiesRepository.findUserIdBySubject(sub);
		// a link to a user deleted in Checkmate counts as none: it goes, and this is a first sign-in again
		const linked = linkedUserId ? await this.usersRepository.findById(linkedUserId).catch(missing) : null;
		if (linkedUserId && !linked) await this.identitiesRepository.unlink(sub);
		// checked before the team is made, so a refused first sign-in leaves nothing behind; the duplicate key below covers a race
		const holder = linked ? null : await this.usersRepository.findByEmail(email).catch(() => null);
		if (holder) {
			this.logger.warn({ holderId: holder.id, holderTeamId: holder.teamId, customer }, "A first sign-in's email is held by another user");
			throw new AppError(oidcErrors.emailInUse, { service: SERVICE_NAME });
		}
		const { teamId } = await this.customersRepository.findOrCreate(customer);
		if (linked) {
			const existing = linked;
			if (existing.teamId !== teamId) throw new AppError(oidcErrors.otherCustomer, { service: SERVICE_NAME });
			const sameRole = existing.role.length === role.length && existing.role.every((r) => role.includes(r));
			const same = sameRole && existing.firstName === firstName && existing.lastName === lastName && existing.email === email;
			return same ? existing : this.usersRepository.updateById(existing.id, { role, firstName, lastName, email }).catch(emailHeld);
		}
		const user = await this.usersRepository
			.create({
				firstName,
				lastName,
				email,
				// never usable: password sign-in and recovery refuse provider accounts
				password: bcrypt.hashSync(crypto.randomBytes(32).toString("hex"), 10),
				role,
				teamId,
				isVerified: true,
			})
			.catch(emailHeld);
		// unlinked, the user would block this email from ever signing in
		await this.identitiesRepository.link(sub, user.id).catch(async (error: unknown) => {
			await this.usersRepository
				.deleteById(user.id)
				.catch((cleanup: unknown) => this.logger.error({ err: cleanup, userId: user.id }, "Removing an unlinked user failed"));
			throw error;
		});
		return user;
	};
}
