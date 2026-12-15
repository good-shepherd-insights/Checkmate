import type { JobHandler, JobHandlers } from "@/worker/worker.interface.js";
import MongoMonitorsRepository from "@/domain/monitors/monitor.repository.mongo.js";
import { runAsSystem, runAsTeam } from "@/saas/tenantContext.js";

// Jobs whose refId is a monitor: they run as that monitor's team. A job row carries no team itself.
const MONITOR_JOBS = new Set(["check", "evaluate", "geo-check"]);

// A monitor never changes team, so its team is cached. shortcut: cleared whole when full; an LRU if it ever churns
const CACHE_LIMIT = 50_000;
const teamOfMonitor = new Map<string, string | null>();
const monitors = new MongoMonitorsRepository();

const findTeam = async (monitorId: string): Promise<string | null> => {
	if (teamOfMonitor.has(monitorId)) return teamOfMonitor.get(monitorId) ?? null;
	const monitor = await runAsSystem(() => monitors.findByIdLean(monitorId));
	const teamId = monitor?.teamId ?? null;
	if (teamOfMonitor.size >= CACHE_LIMIT) teamOfMonitor.clear();
	if (teamId) teamOfMonitor.set(monitorId, teamId);
	return teamId;
};

const scoped =
	(type: string, handler: JobHandler): JobHandler =>
	async (job) => {
		const teamId = MONITOR_JOBS.has(type) && job.refId ? await findTeam(job.refId) : null;
		// a deleted monitor's job finds nothing and returns; every other job works across teams
		return teamId ? runAsTeam(teamId, () => handler(job)) : runAsSystem(() => handler(job));
	};

export const scopeJobHandlers = (handlers: JobHandlers): JobHandlers =>
	Object.fromEntries(Object.entries(handlers).map(([type, handler]) => [type, scoped(type, handler)])) as JobHandlers;
