import { randomBytes } from "node:crypto";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import type { ApiServices } from "@/config/services.api.js";
import type { SaasConfig } from "@/saas/config.js";
import type { SitesRepository } from "@/saas/beacon/site.repository.js";
import { GoogleRepository } from "@/saas/beacon/google.repository.js";
import { createGoogleService, STATE_TTL_MS } from "@/saas/beacon/google.service.js";
import { hostParam, requireAdmin, send } from "@/saas/beacon/http.js";

const NONCE_COOKIE = "checkmate_google";
const callbackQuery = z.object({ state: z.string(), code: z.string().optional(), error: z.string().optional() });
const startQuery = z.object({ hostname: z.string().min(1).max(253) });
const pagesBody = z.object({ paths: z.array(z.string().startsWith("/").max(2048)).max(500) });

// Google Search Console's routes; the work is in google.service.ts
export const createGoogle = (
	config: SaasConfig["google"],
	sites: SitesRepository,
	services: Pick<ApiServices, "encryptionService" | "settingsService">
) => {
	const google = createGoogleService(config, new GoogleRepository(), services);
	const router = Router();
	const teamOf = (req: Parameters<RequestHandler>[0]) => String(req.user?.teamId);

	router.get("/", async (_req, res) => send(res, await google.status()));

	// Where to send the browser to connect Google; it comes back to the callback, then to the site's Google page
	router.get("/start", requireAdmin, async (req, res) => {
		const hostname = await sites.ownedHostname(startQuery.parse(req.query).hostname);
		const { redirectUri } = google.required();
		// The nonce ties the state to this browser, so a consent link sent to someone else cannot connect their Google to this team
		const nonce = randomBytes(32).toString("base64url");
		res.cookie(NONCE_COOKIE, nonce, {
			httpOnly: true,
			sameSite: "lax", // sent on Google's top-level redirect back
			secure: redirectUri.startsWith("https://"),
			path: new URL(redirectUri).pathname,
			maxAge: STATE_TTL_MS,
		});
		send(res, { url: await google.connectUrl(teamOf(req), String(req.user?.id), hostname, nonce) });
	});

	router.delete("/", requireAdmin, async (req, res) => {
		await google.disconnect(teamOf(req));
		send(res, null, "Google disconnected");
	});

	router.get("/sites/:hostname", async (req, res) => {
		const hostname = await sites.ownedHostname(hostParam.parse(req.params).hostname);
		send(res, await google.summary(teamOf(req), hostname));
	});

	router.post("/sites/:hostname/pages", async (req, res) => {
		const hostname = await sites.ownedHostname(hostParam.parse(req.params).hostname);
		const { paths } = pagesBody.parse(req.body);
		send(res, await google.inspect(teamOf(req), hostname, paths));
	});

	const callback: RequestHandler = async (req, res) => {
		const query = callbackQuery.parse(req.query);
		const cookie: unknown = req.cookies?.[NONCE_COOKIE];
		if (config) res.clearCookie(NONCE_COOKIE, { path: new URL(config.redirectUri).pathname });
		const { hostname, outcome } = await google.finishConnect(query, cookie, req.originalUrl.split("?")[1] ?? "");
		res.redirect(`${services.settingsService.getSettings().clientHost}/beacon/${hostname ? `${hostname}/google` : ""}?google=${outcome}`);
	};

	return { router, callback };
};
