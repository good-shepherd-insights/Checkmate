import { RequestHandler } from "express";
import { Handler } from "@/api/controllers/controllerUtils.js";
import type { IOidcService } from "@/saas/oidc/oidc.service.js";
import type { OidcConfig } from "@/saas/config.js";
import { oidcErrors } from "@/saas/oidc/oidc.errors.js";
import type { ISettingsService } from "@/domain/app-settings/app-settings.service.js";
import { AppError } from "@/utils/AppError.js";
import type { ILogger } from "@/utils/logger/logger.js";
import { MS_PER_MINUTE } from "@/utils/time.js";

const SERVICE_NAME = "OidcController";
const PENDING_COOKIE = "checkmate_oidc";
const PENDING_COOKIE_PATH = "/api/v1/auth/oidc";

export interface IOidcController {
	status: RequestHandler;
	start: RequestHandler;
	callback: RequestHandler;
}

class OidcController implements IOidcController {
	private logger: ILogger;

	constructor(
		private oidcService: IOidcService,
		private oidcConfig: OidcConfig | null,
		private settingsService: ISettingsService,
		logger: ILogger
	) {
		this.logger = logger.child({ service: SERVICE_NAME });
	}

	status: Handler = async (_req, res) => {
		const logoutUrl = await this.oidcService.logoutUrl();
		// shortcut: Zitadel's login v2 at its default path on the issuer; a login served elsewhere needs its own setting
		const passwordUrl = this.oidcConfig ? new URL("/ui/v2/login/password/change", this.oidcConfig.issuer).href : null;
		res.json({ success: true, msg: "Sign-in options retrieved successfully", data: { enabled: this.oidcConfig !== null, logoutUrl, passwordUrl } });
	};

	start: Handler = async (_req, res) => {
		const { redirectTo, pending } = await this.oidcService.start();
		res.cookie(PENDING_COOKIE, pending, {
			httpOnly: true,
			sameSite: "lax", // sent on the provider's top-level redirect back
			secure: this.oidcConfig?.redirectUri.startsWith("https://") ?? true,
			path: PENDING_COOKIE_PATH,
			maxAge: 10 * MS_PER_MINUTE,
		});
		res.redirect(redirectTo);
	};

	// The browser lands here, so failures go back to the login page rather than to a JSON body
	callback: Handler = async (req, res) => {
		const { clientHost } = this.settingsService.getSettings();
		const query = req.originalUrl.split("?")[1] ?? "";
		const pending: unknown = req.cookies?.[PENDING_COOKIE];
		res.clearCookie(PENDING_COOKIE, { path: PENDING_COOKIE_PATH });
		try {
			const { token, idToken } = await this.oidcService.finish(query, typeof pending === "string" ? pending : undefined);
			// fragment, so the tokens never reach a server log or a Referer header; the ID token is kept to end the provider session on logout
			res.redirect(`${clientHost}/login#token=${encodeURIComponent(token)}&idToken=${encodeURIComponent(idToken)}`);
		} catch (error: unknown) {
			if (!(error instanceof AppError)) throw error;
			this.logger.warn({ err: error, status: error.status }, "Sign-in with the provider failed");
			// the error's name, not its status: two different refusals share 403
			const name = Object.entries(oidcErrors).find(([, d]) => d === error.definition)?.[0] ?? "other";
			res.redirect(`${clientHost}/login?signInError=${name}`);
		}
	};
}

export default OidcController;
