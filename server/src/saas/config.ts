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
		OIDC_SCOPES: z.string().default("openid email profile"), // some providers add the customer or roles only when asked for by scope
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
	scopes: string;
};

export type SaasConfig = {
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
						scopes: parsed.OIDC_SCOPES,
					}
				: null,
	};
};

// Read once, after dotenv has loaded .env (index.ts imports dotenv first)
export const saasConfig: SaasConfig = parseSaasConfig(process.env);
