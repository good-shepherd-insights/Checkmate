import type { IOidcController } from "@/saas/oidc/oidc.controller.js";
import type { RouteTable } from "@/api/routes/defineRoutes.js";
import { oidcErrors } from "@/saas/oidc/oidc.errors.js";
import { userErrors } from "@/domain/users/user.errors.js";
import { z } from "zod";

const redirect = (description: string) => ({ 302: { description } });

export const oidcRoutes: RouteTable<IOidcController> = {
	prefix: "/auth/oidc",
	tag: "auth",
	auth: "none",
	routes: [
		{
			method: "get",
			path: "/",
			handler: "status",
			summary: "Whether sign-in with the OpenID Connect provider is on, where logout ends the provider session, and where a password is changed",
			response: z.object({ enabled: z.boolean(), logoutUrl: z.string().nullable(), passwordUrl: z.string().nullable() }),
		},
		{
			method: "get",
			path: "/start",
			handler: "start",
			summary: "Start sign-in with the OpenID Connect provider",
			errors: [oidcErrors.notConfigured],
			spec: (d) => ({ ...d, responses: { ...redirect("To the provider's sign-in page"), ...d.responses } }),
		},
		{
			method: "get",
			path: "/callback",
			handler: "callback",
			summary: "Finish sign-in: the provider redirects here, which redirects to the client with a session token",
			// the handler turns each of these into a redirect to the login page with ?signInError=<error name>, so the spec shows only the 302
			errors: [
				oidcErrors.notConfigured,
				oidcErrors.signInFailed,
				oidcErrors.noCustomer,
				oidcErrors.otherCustomer,
				oidcErrors.notOperator,
				oidcErrors.emailInUse,
				userErrors.notFound,
			],
			spec: (d) => ({ ...d, responses: redirect("To the client, with the token in the URL fragment or an error on the login page") }),
		},
	],
};
