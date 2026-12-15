import { z } from "zod";
import { booleanCoercion } from "@/api/validation/shared.js";

const saasEnvSchema = z
	.object({
		SAAS_ENABLED: booleanCoercion.default(false),
		// Requests a minute for all of one team's users and API keys together
		TEAM_API_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(1200),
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
		// Where the provider sends the browser after logout, e.g. its own "signed out" page; registered on the provider app. Default <CLIENT_HOST>/login
		OIDC_POST_LOGOUT_REDIRECT_URI: z.url("OIDC_POST_LOGOUT_REDIRECT_URI must be a valid URL").optional(),
		OIDC_SCOPES: z.string().default("openid email profile"), // some providers add the customer or roles only when asked for by scope
		// The Beacon dashboard: Beacon's API, connect (domain setup) and Zitadel's API for agencies. Each part is off without its settings.
		BEACON_API_URL: z.url("BEACON_API_URL must be a valid URL").optional(),
		BEACON_API_TOKEN: z.string().optional(),
		CONNECT_API_URL: z.url("CONNECT_API_URL must be a valid URL").default("https://connect.marylandinsights.com"),
		CONNECT_API_KEY: z.string().optional(),
		CLOUDFLARE_DNS_TOKEN: z.string().optional(), // reads a connected zone's records, to find the site's origin
		ZITADEL_API_URL: z.url("ZITADEL_API_URL must be a valid URL").optional(),
		ZITADEL_API_TOKEN: z.string().optional(),
		ZITADEL_PROJECT_ID: z.string().optional(),
		// Google Search Console, read only: an OAuth client with GOOGLE_REDIRECT_URI (…/api/v1/saas/google/callback) registered on it
		GOOGLE_CLIENT_ID: z.string().optional(),
		GOOGLE_CLIENT_SECRET: z.string().optional(),
		GOOGLE_REDIRECT_URI: z.url("GOOGLE_REDIRECT_URI must be a valid URL").optional(),
	})
	.refine((env) => !env.OIDC_ISSUER || (env.OIDC_CLIENT_ID && env.OIDC_REDIRECT_URI && env.OIDC_TENANT_CLAIM), {
		message: "OIDC_ISSUER needs OIDC_CLIENT_ID, OIDC_REDIRECT_URI and OIDC_TENANT_CLAIM",
		path: ["OIDC_ISSUER"],
	});

export type OidcConfig = {
	issuer: string;
	clientId: string;
	clientSecret?: string;
	redirectUri: string;
	tenantClaim: string;
	roleClaim?: string;
	adminRole: string;
	operatorSubjects: string[];
	postLogoutRedirectUri?: string;
	scopes: string;
};

export type BeaconConfig = {
	beacon: { url: string; token: string } | null;
	connect: { url: string; apiKey: string } | null;
	cloudflareDnsToken: string | null;
	zitadel: { url: string; token: string; projectId: string } | null;
	google: { clientId: string; clientSecret: string; redirectUri: string } | null;
};

export type SaasConfig = BeaconConfig & {
	enabled: boolean;
	teamApiLimitPerMinute: number;
	operatorToken: string | null;
	oidc: OidcConfig | null;
};

export const parseSaasConfig = (env: Record<string, string | undefined>): SaasConfig => {
	const parsed = saasEnvSchema.parse(env);
	return {
		enabled: parsed.SAAS_ENABLED,
		teamApiLimitPerMinute: parsed.TEAM_API_LIMIT_PER_MINUTE,
		beacon: parsed.BEACON_API_URL && parsed.BEACON_API_TOKEN ? { url: parsed.BEACON_API_URL, token: parsed.BEACON_API_TOKEN } : null,
		connect: parsed.CONNECT_API_KEY ? { url: parsed.CONNECT_API_URL, apiKey: parsed.CONNECT_API_KEY } : null,
		cloudflareDnsToken: parsed.CLOUDFLARE_DNS_TOKEN ?? null,
		zitadel:
			parsed.ZITADEL_API_URL && parsed.ZITADEL_API_TOKEN && parsed.ZITADEL_PROJECT_ID
				? { url: parsed.ZITADEL_API_URL, token: parsed.ZITADEL_API_TOKEN, projectId: parsed.ZITADEL_PROJECT_ID }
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
						operatorSubjects: parsed.OIDC_OPERATOR_SUBJECTS.split(",")
							.map((s) => s.trim())
							.filter(Boolean),
						postLogoutRedirectUri: parsed.OIDC_POST_LOGOUT_REDIRECT_URI,
						scopes: parsed.OIDC_SCOPES,
					}
				: null,
	};
};

// Read once, after dotenv has loaded .env (index.ts imports dotenv first)
export const saasConfig: SaasConfig = parseSaasConfig(process.env);
