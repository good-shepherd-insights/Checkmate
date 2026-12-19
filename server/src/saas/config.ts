import { z } from "zod";
import { booleanCoercion } from "@/api/validation/shared.js";

const MAX_SESSION_SECONDS = 60 * 60;
// stricter than jsonwebtoken's own reading of TOKEN_TTL: only <number>s, m or h; anything else (or unset, upstream's 99d) is refused
export const sessionSeconds = (ttl: string | undefined) => {
	const match = /^(\d+)([smh])$/.exec(ttl ?? "");
	if (!match) return Infinity;
	return Number(match[1]) * (match[2] === "h" ? 3600 : match[2] === "m" ? 60 : 1);
};

const saasEnvSchema = z
	.object({
		SAAS_ENABLED: booleanCoercion.default(false),
		// Requests a minute for all of one team's users and API keys together
		TEAM_API_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(1200),
		// Clients and members one team may invite an hour: each tells whether an email has an account at Zitadel
		TEAM_INVITES_PER_HOUR: z.coerce.number().int().positive().default(20),
		// Monitors one team may have, and the shortest time between two checks of one monitor
		TEAM_MONITOR_LIMIT: z.coerce.number().int().positive().default(50),
		MONITOR_MIN_INTERVAL_SECONDS: z.coerce.number().int().positive().default(60),
		// Bearer token for the operator API (billing sets paid monitor types with it); the API is off without one
		SAAS_OPERATOR_TOKEN: z.string().min(32, "SAAS_OPERATOR_TOKEN must be at least 32 characters").optional(),
		// Sign in with an OpenID Connect provider (Beacon); on when OIDC_ISSUER is set
		OIDC_ISSUER: z.url("OIDC_ISSUER must be a valid URL").optional(),
		OIDC_CLIENT_ID: z.string().optional(),
		OIDC_CLIENT_SECRET: z.string().optional(),
		OIDC_REDIRECT_URI: z.url("OIDC_REDIRECT_URI must be a valid URL").optional(),
		OIDC_TENANT_CLAIM: z.string().optional(), // ID token claim naming the customer; one customer = one team
		OIDC_ROLE_CLAIM: z.string().optional(), // ID token claim holding roles; absent = everyone is a user
		OIDC_ADMIN_ROLE: z.string().default("admin"),
		// Provider user ids (sub) that sign in as the operator (the superadmin account), comma separated; the provider can never grant it
		OIDC_OPERATOR_SUBJECTS: z.string().default(""),
		// Tenant claim values that are never a customer, comma separated: e.g. the provider's own admin organization
		OIDC_REFUSED_TENANTS: z.string().default(""),
		// Where the provider sends the browser after logout, e.g. its own "signed out" page; registered on the provider app. Default <CLIENT_HOST>/login
		OIDC_POST_LOGOUT_REDIRECT_URI: z.url("OIDC_POST_LOGOUT_REDIRECT_URI must be a valid URL").optional(),
		OIDC_SCOPES: z.string().default("openid email profile"), // some providers add the customer or roles only when asked for by scope
		// The provider's private address (e.g. http://127.0.0.1:8096) when it is not on the internet: server-side calls go there
		PROVIDER_PRIVATE_URL: z.url("PROVIDER_PRIVATE_URL must be a valid URL").optional(),
		// The Beacon dashboard: Beacon's API, connect (domain setup) and Zitadel's API for agencies. Each part is off without its settings.
		BEACON_API_URL: z.url("BEACON_API_URL must be a valid URL").optional(),
		BEACON_API_TOKEN: z.string().optional(),
		// not CONNECT_API_URL: upstream uses that name for Checkmate Connect backups
		BEACON_CONNECT_URL: z.url("BEACON_CONNECT_URL must be a valid URL").default("https://connect.marylandinsights.com"),
		CONNECT_API_KEY: z.string().optional(),
		CONNECT_WEBHOOK_SECRET: z.string().optional(), // shown once when the product is registered on connect; connect is off without it
		CLOUDFLARE_DNS_TOKEN: z.string().optional(), // reads a connected zone's records, to find the site's origin
		ZITADEL_API_URL: z.url("ZITADEL_API_URL must be a valid URL").optional(),
		ZITADEL_API_TOKEN: z.string().optional(),
		ZITADEL_PROJECT_ID: z.string().optional(),
		ZITADEL_ORG_NAME_CACHE_SECONDS: z.coerce.number().int().min(0).default(300), // how long an organization's name is reused
		// Google Search Console, read only: an OAuth client with GOOGLE_REDIRECT_URI (…/api/v1/saas/google/callback) registered on it
		GOOGLE_CLIENT_ID: z.string().optional(),
		GOOGLE_CLIENT_SECRET: z.string().optional(),
		GOOGLE_REDIRECT_URI: z.url("GOOGLE_REDIRECT_URI must be a valid URL").optional(),
		TOKEN_TTL: z.string().optional(), // upstream's session length (envValidation.ts), read here only to cap it
	})
	.refine((env) => !env.OIDC_ISSUER || (env.OIDC_CLIENT_ID && env.OIDC_REDIRECT_URI && env.OIDC_TENANT_CLAIM), {
		message: "OIDC_ISSUER needs OIDC_CLIENT_ID, OIDC_REDIRECT_URI and OIDC_TENANT_CLAIM",
		path: ["OIDC_ISSUER"],
	})
	// sessions are signed tokens nobody looks up, so a removed member stays signed in until theirs ends
	.refine((env) => !env.SAAS_ENABLED || sessionSeconds(env.TOKEN_TTL) <= MAX_SESSION_SECONDS, {
		message: "Hosted mode needs TOKEN_TTL of 1h or less, written like 30m or 1h",
		path: ["TOKEN_TTL"],
	});

const list = (value: string) =>
	value
		.split(",")
		.map((item) => item.trim())
		.filter(Boolean);

const parseSaasConfig = (env: Record<string, string | undefined>) => {
	const parsed = saasEnvSchema.parse(env);
	return {
		enabled: parsed.SAAS_ENABLED,
		teamApiLimitPerMinute: parsed.TEAM_API_LIMIT_PER_MINUTE,
		teamInvitesPerHour: parsed.TEAM_INVITES_PER_HOUR,
		teamMonitorLimit: parsed.TEAM_MONITOR_LIMIT,
		minIntervalMs: parsed.MONITOR_MIN_INTERVAL_SECONDS * 1000,
		beacon: parsed.BEACON_API_URL && parsed.BEACON_API_TOKEN ? { url: parsed.BEACON_API_URL, token: parsed.BEACON_API_TOKEN } : null,
		connect:
			parsed.CONNECT_API_KEY && parsed.CONNECT_WEBHOOK_SECRET
				? { url: parsed.BEACON_CONNECT_URL, apiKey: parsed.CONNECT_API_KEY, webhookSecret: parsed.CONNECT_WEBHOOK_SECRET }
				: null,
		cloudflareDnsToken: parsed.CLOUDFLARE_DNS_TOKEN ?? null,
		zitadel:
			parsed.ZITADEL_API_URL && parsed.ZITADEL_API_TOKEN && parsed.ZITADEL_PROJECT_ID
				? {
						url: parsed.ZITADEL_API_URL,
						token: parsed.ZITADEL_API_TOKEN,
						privateUrl: parsed.PROVIDER_PRIVATE_URL,
						projectId: parsed.ZITADEL_PROJECT_ID,
						orgNameCacheMs: parsed.ZITADEL_ORG_NAME_CACHE_SECONDS * 1000,
					}
				: null,
		google:
			parsed.GOOGLE_CLIENT_ID && parsed.GOOGLE_CLIENT_SECRET && parsed.GOOGLE_REDIRECT_URI
				? { clientId: parsed.GOOGLE_CLIENT_ID, clientSecret: parsed.GOOGLE_CLIENT_SECRET, redirectUri: parsed.GOOGLE_REDIRECT_URI }
				: null,
		operatorToken: parsed.SAAS_OPERATOR_TOKEN ?? null,
		oidc:
			parsed.OIDC_ISSUER && parsed.OIDC_CLIENT_ID && parsed.OIDC_REDIRECT_URI && parsed.OIDC_TENANT_CLAIM
				? {
						issuer: parsed.OIDC_ISSUER,
						clientId: parsed.OIDC_CLIENT_ID,
						clientSecret: parsed.OIDC_CLIENT_SECRET,
						redirectUri: parsed.OIDC_REDIRECT_URI,
						tenantClaim: parsed.OIDC_TENANT_CLAIM,
						roleClaim: parsed.OIDC_ROLE_CLAIM,
						adminRole: parsed.OIDC_ADMIN_ROLE,
						operatorSubjects: list(parsed.OIDC_OPERATOR_SUBJECTS),
						refusedTenants: list(parsed.OIDC_REFUSED_TENANTS),
						postLogoutRedirectUri: parsed.OIDC_POST_LOGOUT_REDIRECT_URI,
						scopes: parsed.OIDC_SCOPES,
						privateUrl: parsed.PROVIDER_PRIVATE_URL,
					}
				: null,
	};
};

// The types come from what the parse returns, so they can't drift from it
export type SaasConfig = ReturnType<typeof parseSaasConfig>;
export type OidcConfig = NonNullable<SaasConfig["oidc"]>;

// Read once, after dotenv has loaded .env (index.ts imports dotenv first)
export const saasConfig: SaasConfig = parseSaasConfig(process.env);
