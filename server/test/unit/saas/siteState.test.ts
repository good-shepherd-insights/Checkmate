import { describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { shownState, STUCK_AFTER_MS } from "../../../src/saas/beacon/site.model.ts";

const NOW = Date.UTC(2026, 11, 17);
// a row made `ago` ms before NOW: its _id carries the time it was made
const madeAgo = (ago: number) => mongoose.Types.ObjectId.createFromTime(Math.floor((NOW - ago) / 1000));

describe("shownState", () => {
	it("shows a row connect may still finish as connecting", () => {
		expect(shownState({ _id: madeAgo(STUCK_AFTER_MS - 60_000), state: "connecting" }, NOW)).toBe("connecting");
	});

	it("shows a row connect has given up on as failed", () => {
		expect(shownState({ _id: madeAgo(STUCK_AFTER_MS + 60_000), state: "connecting" }, NOW)).toBe("failed");
	});

	it("never changes a live or removed row, however old", () => {
		expect(shownState({ _id: madeAgo(10 * STUCK_AFTER_MS), state: "live" }, NOW)).toBe("live");
		expect(shownState({ _id: madeAgo(10 * STUCK_AFTER_MS), state: "removed" }, NOW)).toBe("removed");
	});
});
