import { ConnectSessionModel } from "@/saas/beacon/site.model.js";

// saas_connect_sessions: who opened a connect session, until its domain is live. Setup runs these as system; under the tenant guard
// (GET /me) a team sees only its own
export class ConnectSessionsRepository {
	open = async (id: string, teamId: string, userId: string, url: string): Promise<void> => {
		await ConnectSessionModel.create({ _id: id, teamId, userId, url });
	};

	// The team's newest session that still has its page and no hostname another team owns
	newestOpen = (teamId: string) =>
		ConnectSessionModel.findOne({ teamId, url: { $exists: true }, taken: { $exists: false } })
			.sort({ createdAt: -1 })
			.lean();

	find = (id: string) => ConnectSessionModel.findById(id).lean();

	// Setup's lease on a session: one run at a time across processes, and one that died lets go when its lease runs out.
	// null: no such session, or another run holds it
	lease = (id: string, ms: number) => {
		const now = new Date();
		return ConnectSessionModel.findOneAndUpdate(
			{ _id: id, $or: [{ runningUntil: { $exists: false } }, { runningUntil: { $lte: now } }] },
			{ $set: { runningUntil: new Date(now.getTime() + ms) } },
			{ new: true }
		).lean();
	};

	// only this run's lease: one that ran past it may have been taken by the next run
	// shortcut: lease and release have no test, as one needs Mongo and DB tests are off; add one with a throwaway DB
	release = async (id: string, until?: Date | null): Promise<void> => {
		await ConnectSessionModel.updateOne({ _id: id, runningUntil: until }, { $unset: { runningUntil: 1 } });
	};

	// Hostnames another team owns, from this team's sessions
	taken = () => ConnectSessionModel.distinct("taken");

	// Done: this session, and any older one where this team was told another owned the hostname
	close = async (id: string, teamId: string, hostname: string): Promise<void> => {
		await ConnectSessionModel.deleteMany({ $or: [{ _id: id }, { teamId, taken: hostname }] });
	};

	markTaken = async (id: string, hostname: string): Promise<void> => {
		await ConnectSessionModel.updateOne({ _id: id }, { $set: { taken: hostname } });
	};
}
