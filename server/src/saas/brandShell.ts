import fs from "node:fs";
import path from "node:path";
import type { RequestHandler } from "express";
import type { IStatusPagesRepository } from "@/domain/status-pages/status-page-repository.interface.js";
import type { ILogger } from "@/utils/logger/logger.js";
import { runAsSystem } from "@/saas/tenantContext.js";
import { normalizeStatusPageDomain } from "@/utils/statusPageDomain.js";

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// The HTML shell with Beacon's name, mark and preview tags (bots run no JavaScript); a published status page's preview names its company
export const createBrandShell = (frontendPath: string, clientHost: string, statusPages: IStatusPagesRepository, logger: ILogger): RequestHandler => {
	const appHost = normalizeStatusPageDomain(clientHost);
	let shell: { html: string; icon: string } | null | undefined;
	const load = () => {
		const assets = fs.existsSync(path.join(frontendPath, "assets")) ? fs.readdirSync(path.join(frontendPath, "assets")) : [];
		const mark = assets.find((f) => /^mark-[\w-]+\.svg$/.test(f));
		const icon = assets.find((f) => /^beacon-icon-[\w-]+\.png$/.test(f));
		if (!mark || !icon) return null; // no client build (dev): express.static and the catch-all serve upstream's shell
		const html = fs.readFileSync(path.join(frontendPath, "index.html"), "utf8");
		return { html: html.replace("./checkmate_favicon.svg", `/assets/${mark}`), icon: `/assets/${icon}` };
	};
	const companyOf = (pathname: string, hostname: string) => {
		const url = /^\/status\/public\/([^/]+)/.exec(pathname)?.[1];
		const host = normalizeStatusPageDomain(hostname);
		if (!url && (!host || host === appHost)) return null;
		return runAsSystem(() => (url ? statusPages.findByUrl(decodeURIComponent(url)) : statusPages.findByCustomDomain(host!))).then(
			(page) => (page.isPublished ? page.companyName : null), // an unpublished page's name stays private
			(err: unknown) => (logger.debug({ err, pathname }, "No status page for this link preview"), null)
		);
	};
	return async (req, res, next) => {
		if ((req.method !== "GET" && req.method !== "HEAD") || /^\/api(\/|$)/i.test(req.path) || path.extname(req.path)) return next();
		shell ??= load();
		if (!shell) return next();
		const title = escapeHtml((await companyOf(req.path, req.hostname)) ?? "Beacon");
		const tags = `<title>${title}</title><meta property="og:title" content="${title}" /><meta property="og:site_name" content="Beacon" />
		<meta property="og:type" content="website" /><meta property="og:image" content="${req.protocol}://${req.get("host")}${shell.icon}" />`;
		res.set("Cache-Control", "no-cache").type("html").send(shell.html.replace("<title>Checkmate</title>", tags));
	};
};
