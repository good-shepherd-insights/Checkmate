import { timingSafeEqual } from "node:crypto";
import * as client from "openid-client";
import { z } from "zod";
import type { ApiServices } from "@/config/services.api.js";
import type { SaasConfig } from "@/saas/config.js";
import type { GoogleRepository } from "@/saas/beacon/google.repository.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { runAsTeam } from "@/saas/tenantContext.js";
import { callJson, inBatches, remember, type Remembered } from "@/saas/beacon/http.js";
import { AppError } from "@/utils/AppError.js";

const SERVICE_NAME = "google";
const SCOPES = "openid email https://www.googleapis.com/auth/webmasters.readonly";
const ISSUER = new URL("https://accounts.google.com");
const GSC_URL = "https://www.googleapis.com/webmasters/v3";
const INSPECT_URL = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const TIMEOUT_MS = 60_000; // URL inspection takes seconds; a slow search query tens of seconds
const SEARCH_DAYS = 28;
const TOP_SEARCHES = 10;
const INSPECT_CONCURRENCY = 4;
const INSPECT_TTL_MS = 24 * 60 * 60_000;
const SUMMARY_TTL_MS = 10 * 60_000; // Search Console data lags by days; this only spares Google the same calls on every visit
export const STATE_TTL_MS = 10 * 60_000;

const stateBody = z.object({ teamId: z.string(), userId: z.string(), hostname: z.string(), nonce: z.string(), exp: z.number() });

type Inspection = { path: string; verdict: string | null; coverage: string | null; lastCrawl: string | null; crawledAs: string | null };

/**
 * Google Search Console, read only, for a team's websites. The customer connects their own Google account once
 * (OAuth, offline access); the refresh token is kept encrypted and nothing is ever written to their account.
 */
export const createGoogleService = (
	config: SaasConfig["google"],
	google: GoogleRepository,
	services: Pick<ApiServices, "encryptionService" | "logger">
) => {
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
	const inspections: Remembered = new Map();
	const properties: Remembered = new Map();
	const summaries: Remembered = new Map();

	// Another Google account may see other properties and pages: connecting or disconnecting drops everything kept for the team
	const forget = (teamId: string) => {
		accessTokens.delete(teamId);
		for (const map of [properties, summaries, inspections]) for (const key of map.keys()) if (key.startsWith(`${teamId}:`)) map.delete(key);
	};

	const accessToken = async (teamId: string) => {
		const cached = accessTokens.get(teamId);
		if (cached && cached.until > Date.now()) return cached.token;
		const row = await google.find();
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
		remember(properties, `${teamId}:${hostname}`, SUMMARY_TTL_MS, async () => {
			const { siteEntry = [] } = await gsc<{ siteEntry?: { siteUrl: string }[] }>(teamId, `${GSC_URL}/sites`);
			const wanted = [`sc-domain:${hostname}`, `https://${hostname}/`, `https://www.${hostname}/`, `http://${hostname}/`];
			const found = wanted.find((url) => siteEntry.some((s) => s.siteUrl === url));
			if (!found) throw new AppError(saasErrors.googleNoProperty, { service: SERVICE_NAME });
			return found;
		});
	const siteUrl = (property: string) => `${GSC_URL}/sites/${encodeURIComponent(property)}`;
	const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);

	// Each page's answer is cached on its own, so a changed page list asks Google only about the new pages
	const inspect = (teamId: string, property: string, hostname: string, paths: string[]) =>
		inBatches(paths, INSPECT_CONCURRENCY, (path) =>
			remember(inspections, `${teamId}:${hostname}${path}`, INSPECT_TTL_MS, async (): Promise<Inspection> => {
				const { inspectionResult } = await gsc<{ inspectionResult?: { indexStatusResult?: Record<string, string> } }>(teamId, INSPECT_URL, {
					inspectionUrl: `https://${hostname}${path}`,
					siteUrl: property,
				});
				const r = inspectionResult?.indexStatusResult ?? {};
				return {
					path,
					verdict: r.verdict ?? null,
					coverage: r.coverageState ?? null,
					lastCrawl: r.lastCrawlTime ?? null,
					crawledAs: r.crawledAs ?? null,
				};
			})
		);

	// Ends our access to a Google account; a failed revoke never stops the change the person asked for
	// a failure leaves the grant live at Google with no row left to retry from: logged, for the operator
	const revoke = (row: { refreshToken: string }, teamId: string) =>
		oauth()
			.then((config) => client.tokenRevocation(config, crypto.decrypt(row.refreshToken)))
			.catch((err: unknown) => services.logger.warn({ err, teamId }, "Revoking a Google grant failed"));

	// Search, sitemaps and (separately, as it is slow) page indexing for one of the team's websites
	const summary = (teamId: string, hostname: string) =>
		remember(summaries, `${teamId}:${hostname}`, SUMMARY_TTL_MS, async () => {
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

	return {
		required,
		// Whether this team has Google connected, and as whom
		status: async () => ({ available: Boolean(config && crypto.isConfigured()), email: (await google.email())?.email ?? null }),
		summary,
		inspect: async (teamId: string, hostname: string, paths: string[]) => inspect(teamId, await propertyOf(teamId, hostname), hostname, paths),

		// Where to send the browser to connect Google; the nonce is also set as a cookie, tying the state to this browser
		connectUrl: async (teamId: string, userId: string, hostname: string, nonce: string) => {
			const { redirectUri } = required();
			const state = crypto.encrypt(JSON.stringify({ teamId, userId, hostname, nonce, exp: Date.now() + STATE_TTL_MS }));
			return client.buildAuthorizationUrl(await oauth(), {
				redirect_uri: redirectUri,
				scope: SCOPES,
				access_type: "offline",
				prompt: "consent", // a refresh token every time, also when connecting again
				include_granted_scopes: "true",
				state,
			}).href;
		},

		disconnect: async (teamId: string) => {
			const row = await google.remove();
			forget(teamId);
			if (row) await revoke(row, teamId);
		},

		// Google's redirect after consent: no session there, so the team and site come from the encrypted state. Returns where to send the browser.
		finishConnect: async (query: { state: string; code?: string; error?: string }, cookie: unknown, rawQuery: string) => {
			const { state, code, error } = query;
			let parsed: z.infer<typeof stateBody>;
			try {
				parsed = stateBody.parse(JSON.parse(crypto.decrypt(state)));
			} catch {
				return { hostname: null, outcome: "failed" };
			}
			const sent = Buffer.from(typeof cookie === "string" ? cookie : "");
			const expected = Buffer.from(parsed.nonce);
			if (parsed.exp < Date.now() || error || !code)
				return { hostname: parsed.hostname, outcome: error === "access_denied" ? "cancelled" : "failed" };
			if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) return { hostname: parsed.hostname, outcome: "failed" };
			// openid-client checks the id token's signature and audience; the state was checked by decrypting it and matching its nonce above
			const currentUrl = new URL(required().redirectUri);
			currentUrl.search = rawQuery;
			const tokens = await oauth()
				.then((config) => client.authorizationCodeGrant(config, currentUrl, { expectedState: state }))
				.catch(() => null);
			const refreshToken = tokens?.refresh_token;
			if (!refreshToken) return { hostname: parsed.hostname, outcome: "failed" };
			const email = tokens.claims()?.email;
			const before = await runAsTeam(
				parsed.teamId,
				() => google.save(parsed.teamId, typeof email === "string" ? email : "", crypto.encrypt(refreshToken)),
				parsed.userId
			);
			// another Google account replaced: its grant goes too, as on disconnect. Never the same account's: Google revokes the whole
			// grant (developers.google.com/identity/protocols/oauth2/web-server, revoking a token), so the new token would go with it
			if (before?.email && typeof email === "string" && email && before.email !== email) await revoke(before, parsed.teamId);
			forget(parsed.teamId);
			return { hostname: parsed.hostname, outcome: "connected" };
		},
	};
};
