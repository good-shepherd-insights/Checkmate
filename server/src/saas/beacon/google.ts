import { Router, type RequestHandler } from "express";
import { Schema, model, type Types } from "mongoose";
import { z } from "zod";
import type { ApiServices } from "@/config/services.api.js";
import type { BeaconConfig } from "@/saas/config.js";
import { ownedHostname } from "@/saas/beacon/site.model.js";
import { saasErrors } from "@/saas/saas.errors.js";
import { runAsTeam } from "@/saas/tenantContext.js";
import { requireAdmin, send } from "@/saas/beacon/http.js";
import { AppError } from "@/utils/AppError.js";

const SERVICE_NAME = "google";
const SCOPES = "openid email https://www.googleapis.com/auth/webmasters.readonly";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GSC_URL = "https://www.googleapis.com/webmasters/v3";
const INSPECT_URL = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const TIMEOUT_MS = 60_000; // URL inspection takes seconds; a slow search query tens of seconds
const STATE_TTL_MS = 10 * 60_000;
const SEARCH_DAYS = 28;
const TOP_SEARCHES = 10;
const INSPECT_CONCURRENCY = 4;
const INSPECT_TTL_MS = 24 * 60 * 60_000;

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

const stateBody = z.object({ teamId: z.string(), userId: z.string(), hostname: z.string(), exp: z.number() });
const callbackQuery = z.object({ state: z.string(), code: z.string().optional(), error: z.string().optional() });
const startQuery = z.object({ hostname: z.string().min(1).max(253) });

type Inspection = { path: string; verdict: string | null; coverage: string | null; lastCrawl: string | null; crawledAs: string | null };

/**
 * Google Search Console, read only, for a team's websites. The customer connects their own Google account once
 * (OAuth, offline access); the refresh token is kept encrypted and nothing is ever written to their account.
 */
export const createGoogle = (config: BeaconConfig["google"], services: Pick<ApiServices, "encryptionService" | "settingsService">) => {
	const crypto = services.encryptionService;
	const required = () => {
		if (!config || !crypto.isConfigured())
			throw new AppError(saasErrors.notConfigured, { message: "Google is not set up on this server", service: SERVICE_NAME });
		return config;
	};

	const google = async <T>(url: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
		try {
			const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
			const text = await res.text();
			return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
		} catch (error) {
			throw new AppError(saasErrors.upstreamFailed, { message: "Google did not answer", service: SERVICE_NAME, details: { error } });
		}
	};
	const failed = (status: number) =>
		new AppError(saasErrors.upstreamFailed, { message: `Google answered ${status}`, service: SERVICE_NAME, details: { status } });

	const tokenRequest = (params: Record<string, string>) => {
		const { clientId, clientSecret } = required();
		return google<{ access_token?: string; refresh_token?: string; id_token?: string; error?: string }>(TOKEN_URL, {
			method: "POST",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }),
		});
	};

	// shortcut: access tokens and page inspections live in this process's memory; a restart fetches them again
	const accessTokens = new Map<string, { token: string; until: number }>();
	const inspections = new Map<string, { page: Inspection; until: number }>();

	const accessToken = async (teamId: string) => {
		const cached = accessTokens.get(teamId);
		if (cached && cached.until > Date.now()) return cached.token;
		const row = await GoogleModel.findOne({}).lean();
		if (!row) throw new AppError(saasErrors.googleNotConnected, { service: SERVICE_NAME });
		const { status, body } = await tokenRequest({ grant_type: "refresh_token", refresh_token: crypto.decrypt(row.refreshToken) });
		if (body?.error === "invalid_grant") throw new AppError(saasErrors.googleLost, { service: SERVICE_NAME });
		if (status !== 200 || !body?.access_token) throw failed(status);
		accessTokens.set(teamId, { token: body.access_token, until: Date.now() + 50 * 60_000 });
		return body.access_token;
	};

	const gsc = async <T>(teamId: string, url: string, body?: unknown) => {
		const res = await google<T>(url, {
			method: body ? "POST" : "GET",
			headers: { authorization: `Bearer ${await accessToken(teamId)}`, "content-type": "application/json" },
			body: body ? JSON.stringify(body) : undefined,
		});
		if (res.status === 401) throw new AppError(saasErrors.googleLost, { service: SERVICE_NAME });
		if (res.status !== 200) throw failed(res.status);
		return res.body;
	};

	// The Search Console property for a hostname: the domain property, or the site's own URL
	const propertyOf = async (teamId: string, hostname: string) => {
		const { siteEntry = [] } = await gsc<{ siteEntry?: { siteUrl: string }[] }>(teamId, `${GSC_URL}/sites`);
		const wanted = [`sc-domain:${hostname}`, `https://${hostname}/`, `https://www.${hostname}/`, `http://${hostname}/`];
		const found = wanted.find((url) => siteEntry.some((s) => s.siteUrl === url));
		if (!found) throw new AppError(saasErrors.googleNoProperty, { service: SERVICE_NAME });
		return found;
	};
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
		const { clientId, redirectUri } = required();
		const hostname = await ownedHostname(startQuery.parse(req.query).hostname);
		const state = crypto.encrypt(JSON.stringify({ teamId: teamOf(req), userId: String(req.user?.id), hostname, exp: Date.now() + STATE_TTL_MS }));
		const params = new URLSearchParams({
			client_id: clientId,
			redirect_uri: redirectUri,
			response_type: "code",
			scope: SCOPES,
			access_type: "offline",
			prompt: "consent", // a refresh token every time, also when connecting again
			include_granted_scopes: "true",
			state,
		});
		send(res, { url: `${AUTH_URL}?${params}` });
	});

	router.delete("/", requireAdmin, async (req, res) => {
		const row = await GoogleModel.findOneAndDelete({});
		accessTokens.delete(teamOf(req));
		if (row) await google(`${REVOKE_URL}?token=${encodeURIComponent(crypto.decrypt(row.refreshToken))}`, { method: "POST" }).catch(() => null);
		send(res, null, "Google disconnected");
	});

	// Search, sitemaps and (separately, as it is slow) page indexing for one of the team's websites
	router.get("/sites/:hostname", async (req, res) => {
		const teamId = teamOf(req);
		const hostname = await ownedHostname(String(req.params.hostname));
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
		send(res, {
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
		});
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
		let parsed: z.infer<typeof stateBody>;
		try {
			parsed = stateBody.parse(JSON.parse(crypto.decrypt(state)));
		} catch {
			return back(null, "failed");
		}
		if (parsed.exp < Date.now() || error || !code) return back(parsed.hostname, error === "access_denied" ? "cancelled" : "failed");
		const { status, body } = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: required().redirectUri });
		if (status !== 200 || !body?.refresh_token || !body.id_token) return back(parsed.hostname, "failed");
		// The id token comes straight from Google's token endpoint over TLS, so its claims are read without a signature check
		const { email } = JSON.parse(Buffer.from(body.id_token.split(".")[1] ?? "", "base64url").toString()) as { email?: string };
		await runAsTeam(
			parsed.teamId,
			() =>
				GoogleModel.findOneAndUpdate(
					{},
					{ $set: { email: email ?? "", refreshToken: crypto.encrypt(body.refresh_token as string) }, $setOnInsert: { teamId: parsed.teamId } },
					{ upsert: true }
				),
			parsed.userId
		);
		accessTokens.delete(parsed.teamId);
		back(parsed.hostname, "connected");
	};

	return { router, callback };
};
