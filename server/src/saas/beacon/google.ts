import { randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type RequestHandler } from "express";
import * as client from "openid-client";
import { Schema, model, type Types } from "mongoose";
import { z } from "zod";
import type { ApiServices } from "@/config/services.api.js";
import type { SaasConfig } from "@/saas/config.js";
import { ownedHostname } from "@/saas/beacon/site.model.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { runAsTeam } from "@/saas/tenantContext.js";
import { callJson, requireAdmin, send } from "@/saas/beacon/http.js";
import { AppError } from "@/utils/AppError.js";

const SERVICE_NAME = "google";
const SCOPES = "openid email https://www.googleapis.com/auth/webmasters.readonly";
const ISSUER = new URL("https://accounts.google.com");
const GSC_URL = "https://www.googleapis.com/webmasters/v3";
const INSPECT_URL = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const TIMEOUT_MS = 60_000; // URL inspection takes seconds; a slow search query tens of seconds
const STATE_TTL_MS = 10 * 60_000;
const NONCE_COOKIE = "checkmate_google";
const SEARCH_DAYS = 28;
const TOP_SEARCHES = 10;
const INSPECT_CONCURRENCY = 4;
const INSPECT_TTL_MS = 24 * 60 * 60_000;
const SUMMARY_TTL_MS = 10 * 60_000; // Search Console data lags by days; this only spares Google the same calls on every visit

// One team's Google connection: the refresh token, encrypted, and the account it belongs to
interface GoogleDocument {
	teamId: Types.ObjectId;
	email: string;
	refreshToken: string;
}
const GoogleModel = model<GoogleDocument>(
	"SaasGoogle",
	new Schema<GoogleDocument>(
		{
			teamId: { type: Schema.Types.ObjectId, ref: "Team", required: true, unique: true, immutable: true },
			email: { type: String, required: true },
			refreshToken: { type: String, required: true },
		},
		{ timestamps: true, collection: "saas_google" }
	)
);

const stateBody = z.object({ teamId: z.string(), userId: z.string(), hostname: z.string(), nonce: z.string(), exp: z.number() });
const callbackQuery = z.object({ state: z.string(), code: z.string().optional(), error: z.string().optional() });
const startQuery = z.object({ hostname: z.string().min(1).max(253) });

type Inspection = { path: string; verdict: string | null; coverage: string | null; lastCrawl: string | null; crawledAs: string | null };

/**
 * Google Search Console, read only, for a team's websites. The customer connects their own Google account once
 * (OAuth, offline access); the refresh token is kept encrypted and nothing is ever written to their account.
 */
export const createGoogle = (config: SaasConfig["google"], services: Pick<ApiServices, "encryptionService" | "settingsService">) => {
	const crypto = services.encryptionService;
	const required = () => {
		if (!config || !crypto.isConfigured())
			throw new AppError(saasErrors.notConfigured, { message: "Google is not set up on this server", service: SERVICE_NAME });
		return config;
	};

	const upstream = (error: unknown) =>
		new AppError(saasErrors.upstreamFailed, { message: "Google did not answer", service: SERVICE_NAME, details: { error } });

	// Google speaks OpenID Connect, so openid-client (as oidc/ uses for sign-in) does consent, token refresh and revocation
	let discovered: Promise<client.Configuration> | null = null;
	const oauth = () => {
		const { clientId, clientSecret } = required();
		discovered ??= client.discovery(ISSUER, clientId, clientSecret).catch((error: unknown) => {
			discovered = null; // try again on the next call
			throw upstream(error);
		});
		return discovered;
	};

	// shortcut: access tokens, page inspections, properties and site summaries live in this process's memory; a restart fetches them again
	const accessTokens = new Map<string, { token: string; until: number }>();
	const inspections = new Map<string, { page: Inspection; until: number }>();
	const properties = new Map<string, { value: unknown; until: number }>();
	const summaries = new Map<string, { value: unknown; until: number }>();

	// A failed load throws before anything is kept, so an error is asked again on the next visit
	const remember = async <T>(map: Map<string, { value: unknown; until: number }>, key: string, load: () => Promise<T>): Promise<T> => {
		const hit = map.get(key);
		if (hit && hit.until > Date.now()) return hit.value as T;
		const value = await load();
		map.set(key, { value, until: Date.now() + SUMMARY_TTL_MS });
		return value;
	};
	// Another Google account may see other properties: connecting or disconnecting drops everything kept for the team
	const forget = (teamId: string) => {
		accessTokens.delete(teamId);
		for (const map of [properties, summaries]) for (const key of map.keys()) if (key.startsWith(`${teamId}:`)) map.delete(key);
	};

	const accessToken = async (teamId: string) => {
		const cached = accessTokens.get(teamId);
		if (cached && cached.until > Date.now()) return cached.token;
		const row = await GoogleModel.findOne({}).lean();
		if (!row) throw new AppError(saasErrors.googleNotConnected, { service: SERVICE_NAME });
		try {
			const tokens = await client.refreshTokenGrant(await oauth(), crypto.decrypt(row.refreshToken));
			accessTokens.set(teamId, { token: tokens.access_token, until: Date.now() + 50 * 60_000 });
			return tokens.access_token;
		} catch (error) {
			if (error instanceof client.ResponseBodyError && error.error === "invalid_grant")
				throw new AppError(saasErrors.googleLost, { service: SERVICE_NAME });
			throw error instanceof AppError ? error : upstream(error);
		}
	};

	const gsc = async <T>(teamId: string, url: string, body?: unknown) =>
		callJson<T>("Google", url, {
			method: body ? "POST" : "GET",
			body: body ? JSON.stringify(body) : undefined,
			token: await accessToken(teamId),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		}).catch((error: unknown) => {
			throw error instanceof AppError && error.details?.status === 401 ? new AppError(saasErrors.googleLost, { service: SERVICE_NAME }) : error;
		});

	// The Search Console property for a hostname: the domain property, or the site's own URL
	const propertyOf = (teamId: string, hostname: string) =>
		remember(properties, `${teamId}:${hostname}`, async () => {
			const { siteEntry = [] } = await gsc<{ siteEntry?: { siteUrl: string }[] }>(teamId, `${GSC_URL}/sites`);
			const wanted = [`sc-domain:${hostname}`, `https://${hostname}/`, `https://www.${hostname}/`, `http://${hostname}/`];
			const found = wanted.find((url) => siteEntry.some((s) => s.siteUrl === url));
			if (!found) throw new AppError(saasErrors.googleNoProperty, { service: SERVICE_NAME });
			return found;
		});
	const siteUrl = (property: string) => `${GSC_URL}/sites/${encodeURIComponent(property)}`;
	const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);

	// Each page's answer is cached on its own, so a changed page list asks Google only about the new pages
	const inspect = async (teamId: string, property: string, hostname: string, paths: string[]) => {
		const key = (path: string) => `${teamId}:${hostname}${path}`;
		const fresh = (path: string) => (inspections.get(key(path))?.until ?? 0) > Date.now();
		const missing = paths.filter((path) => !fresh(path));
		for (let i = 0; i < missing.length; i += INSPECT_CONCURRENCY) {
			await Promise.all(
				missing.slice(i, i + INSPECT_CONCURRENCY).map(async (path) => {
					const { inspectionResult } = await gsc<{ inspectionResult?: { indexStatusResult?: Record<string, string> } }>(teamId, INSPECT_URL, {
						inspectionUrl: `https://${hostname}${path}`,
						siteUrl: property,
					});
					const r = inspectionResult?.indexStatusResult ?? {};
					const page = {
						path,
						verdict: r.verdict ?? null,
						coverage: r.coverageState ?? null,
						lastCrawl: r.lastCrawlTime ?? null,
						crawledAs: r.crawledAs ?? null,
					};
					inspections.set(key(path), { page, until: Date.now() + INSPECT_TTL_MS });
				})
			);
		}
		return paths.map((path) => (inspections.get(key(path)) as { page: Inspection }).page);
	};

	const router = Router();
	const teamOf = (req: Parameters<RequestHandler>[0]) => String(req.user?.teamId);

	// Whether this team has Google connected, and as whom
	router.get("/", async (_req, res) => {
		const row = await GoogleModel.findOne({}, { email: 1 }).lean();
		send(res, { available: Boolean(config && crypto.isConfigured()), email: row?.email ?? null });
	});

	// Where to send the browser to connect Google; it comes back to the callback, then to the site's Google page
	router.get("/start", requireAdmin, async (req, res) => {
		const hostname = await ownedHostname(startQuery.parse(req.query).hostname);
		const { redirectUri } = required();
		// The nonce ties the state to this browser, so a consent link sent to someone else cannot connect their Google to this team
		const nonce = randomBytes(32).toString("base64url");
		res.cookie(NONCE_COOKIE, nonce, {
			httpOnly: true,
			sameSite: "lax", // sent on Google's top-level redirect back
			secure: redirectUri.startsWith("https://"),
			path: new URL(redirectUri).pathname,
			maxAge: STATE_TTL_MS,
		});
		const state = crypto.encrypt(
			JSON.stringify({ teamId: teamOf(req), userId: String(req.user?.id), hostname, nonce, exp: Date.now() + STATE_TTL_MS })
		);
		const url = client.buildAuthorizationUrl(await oauth(), {
			redirect_uri: redirectUri,
			scope: SCOPES,
			access_type: "offline",
			prompt: "consent", // a refresh token every time, also when connecting again
			include_granted_scopes: "true",
			state,
		});
		send(res, { url: url.href });
	});

	router.delete("/", requireAdmin, async (req, res) => {
		const row = await GoogleModel.findOneAndDelete({});
		forget(teamOf(req));
		if (row)
			await oauth()
				.then((config) => client.tokenRevocation(config, crypto.decrypt(row.refreshToken)))
				.catch(() => null);
		send(res, null, "Google disconnected");
	});

	// Search, sitemaps and (separately, as it is slow) page indexing for one of the team's websites
	router.get("/sites/:hostname", async (req, res) => {
		const teamId = teamOf(req);
		const hostname = await ownedHostname(String(req.params.hostname));
		const summary = await remember(summaries, `${teamId}:${hostname}`, async () => {
			const property = await propertyOf(teamId, hostname);
			const range = { startDate: day(SEARCH_DAYS), endDate: day(0), dataState: "all" };
			const [totals, top, sitemaps] = await Promise.all([
				gsc<{ rows?: { clicks: number; impressions: number; ctr: number; position: number }[] }>(
					teamId,
					`${siteUrl(property)}/searchAnalytics/query`,
					range
				),
				gsc<{ rows?: { keys: string[]; clicks: number; impressions: number }[] }>(teamId, `${siteUrl(property)}/searchAnalytics/query`, {
					...range,
					dimensions: ["query"],
					rowLimit: TOP_SEARCHES,
				}),
				gsc<{ sitemap?: { path: string; lastDownloaded?: string; errors?: string; warnings?: string; isPending?: boolean }[] }>(
					teamId,
					`${siteUrl(property)}/sitemaps`
				),
			]);
			return {
				property,
				days: SEARCH_DAYS,
				totals: totals.rows?.[0] ?? { clicks: 0, impressions: 0, ctr: 0, position: null },
				searches: (top.rows ?? []).map((r) => ({ query: r.keys[0], clicks: r.clicks, impressions: r.impressions })),
				sitemaps: (sitemaps.sitemap ?? []).map((s) => ({
					path: s.path,
					lastRead: s.lastDownloaded ?? null,
					errors: Number(s.errors ?? 0),
					warnings: Number(s.warnings ?? 0),
					pending: s.isPending ?? false,
				})),
			};
		});
		send(res, summary);
	});

	router.post("/sites/:hostname/pages", async (req, res) => {
		const teamId = teamOf(req);
		const hostname = await ownedHostname(String(req.params.hostname));
		const { paths } = z.object({ paths: z.array(z.string().startsWith("/").max(2048)).max(500) }).parse(req.body);
		send(res, await inspect(teamId, await propertyOf(teamId, hostname), hostname, paths));
	});

	// Google's redirect after consent: no session here, so the team and site come from the encrypted state
	const callback: RequestHandler = async (req, res) => {
		const back = (hostname: string | null, outcome: string) =>
			res.redirect(`${services.settingsService.getSettings().clientHost}/beacon/${hostname ? `${hostname}/google` : ""}?google=${outcome}`);
		const { state, code, error } = callbackQuery.parse(req.query);
		const cookie: unknown = req.cookies?.[NONCE_COOKIE];
		if (config) res.clearCookie(NONCE_COOKIE, { path: new URL(config.redirectUri).pathname });
		let parsed: z.infer<typeof stateBody>;
		try {
			parsed = stateBody.parse(JSON.parse(crypto.decrypt(state)));
		} catch {
			return back(null, "failed");
		}
		const sent = Buffer.from(typeof cookie === "string" ? cookie : "");
		const expected = Buffer.from(parsed.nonce);
		if (parsed.exp < Date.now() || error || !code) return back(parsed.hostname, error === "access_denied" ? "cancelled" : "failed");
		if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) return back(parsed.hostname, "failed");
		// openid-client checks the id token's signature and audience; the state was checked by decrypting it and matching its nonce above
		const currentUrl = new URL(required().redirectUri);
		currentUrl.search = req.originalUrl.split("?")[1] ?? "";
		const tokens = await oauth()
			.then((config) => client.authorizationCodeGrant(config, currentUrl, { expectedState: state }))
			.catch(() => null);
		const refreshToken = tokens?.refresh_token;
		if (!refreshToken) return back(parsed.hostname, "failed");
		const email = tokens.claims()?.email;
		await runAsTeam(
			parsed.teamId,
			() =>
				GoogleModel.findOneAndUpdate(
					{},
					{
						$set: { email: typeof email === "string" ? email : "", refreshToken: crypto.encrypt(refreshToken) },
						$setOnInsert: { teamId: parsed.teamId },
					},
					{ upsert: true }
				),
			parsed.userId
		);
		forget(parsed.teamId);
		back(parsed.hostname, "connected");
	};

	return { router, callback };
};
