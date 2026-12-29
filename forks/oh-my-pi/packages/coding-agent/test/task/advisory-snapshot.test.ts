import { describe, expect, test } from "bun:test";
import { AdvisorySnapshotSource, type AdvisoryEvent } from "../../src/task/advisory-snapshot-source";
import { advisoryEventOf } from "../../src/task/advisory-session-adapter";

describe("advisory snapshot source", () => {
	test("starts at readiness and excludes overlapping blocked periods", () => {
		const source = new AdvisorySnapshotSource();
		source.accept({ kind: "blocked-start", at: 0, token: "early", reason: "tool" });
		source.accept({ kind: "assistant-usage", id: "early", usage: { input: 99 } });
		expect(source.snapshot(90)).toBeUndefined();
		source.accept({ kind: "ready", at: 100 });
		source.accept({ kind: "blocked-start", at: 150, token: "tool", reason: "tool" });
		source.accept({ kind: "blocked-start", at: 170, token: "approval", reason: "approval" });
		source.accept({ kind: "blocked-end", at: 200, token: "tool" });
		expect(source.snapshot(230)).toMatchObject({
			wallMs: 130,
			unblockedMs: 50,
			waitReasons: ["approval"],
			workTokens: null,
		});
		source.accept({ kind: "blocked-end", at: 230, token: "approval" });
		expect(source.snapshot(250)).toMatchObject({ wallMs: 150, unblockedMs: 70, waitReasons: [] });
	});

	test("counts each id once and sums output tokens only", () => {
		const events: AdvisoryEvent[] = [
			{ kind: "ready", at: 100 },
			{ kind: "assistant-usage", id: "one", usage: { input: 10, output: 3, cacheWrite: 2, cacheRead: 999 } },
			{ kind: "assistant-usage", id: "one", usage: { input: 10, output: 3, cacheWrite: 2, cacheRead: 999 } },
			{ kind: "blocked-start", at: 120, token: "wait", reason: "wait" },
			{ kind: "blocked-end", at: 140, token: "wait" },
			{ kind: "assistant-usage", id: "two", usage: { input: 2, output: 1, cacheWrite: 0 } },
		];
		const live = new AdvisorySnapshotSource();
		for (const event of events) live.accept(event);
		expect(live.snapshot(200)).toMatchObject({ wallMs: 100, unblockedMs: 80, workTokens: 4, usagePartial: false });
	});

	test("counts persisted zero-output usage without disabling output tokens", () => {
		const source = new AdvisorySnapshotSource();
		source.accept({ kind: "ready", at: 0 });
		const event = advisoryEventOf(
			{
				type: "message_persisted",
				id: "zero-output",
				usage: { input: 5, output: 0, cacheWrite: 0, cacheRead: 0, totalTokens: 5 },
			},
			0,
		);
		expect(event).toEqual({
			kind: "assistant-usage",
			id: "zero-output",
			usage: { input: 5, output: 0, cacheWrite: 0, cacheRead: 0, totalTokens: 5 },
		});
		if (event) source.accept(event);
		expect(source.snapshot(0)).toMatchObject({ workTokens: 0, usagePartial: false });
	});

	test("large input and cache writes do not inflate output tokens", () => {
		const source = new AdvisorySnapshotSource();
		source.accept({ kind: "ready", at: 0 });
		source.accept({
			kind: "assistant-usage",
			id: "large-input",
			usage: { input: 250_000, output: 12, cacheWrite: 80_000, cacheRead: 500_000 },
		});
		expect(source.snapshot(0)?.workTokens).toBeLessThan(100_000);
	});

	test("missing output is partial and cumulative output is summed", () => {
		const source = new AdvisorySnapshotSource();
		source.accept({ kind: "ready", at: 0 });
		source.accept({ kind: "assistant-usage", id: "missing-output", usage: { input: 90_000, cacheWrite: 10_000 } });
		expect(source.snapshot(0)).toMatchObject({ workTokens: null, usagePartial: true });
		source.accept({
			kind: "assistant-usage",
			id: "first-output",
			usage: { input: 10_000, output: 60_000, cacheWrite: 5_000 },
		});
		source.accept({
			kind: "assistant-usage",
			id: "second-output",
			usage: { input: 10_000, output: 40_001, cacheWrite: 5_000 },
		});
		expect(source.snapshot(0)?.workTokens).toBeGreaterThanOrEqual(100_000);
	});

	test("marks missing and zero usage partial", () => {
		const source = new AdvisorySnapshotSource();
		source.accept({ kind: "ready", at: 0 });
		expect(source.snapshot(0)).toMatchObject({ workTokens: null, usagePartial: true });
		source.accept({ kind: "assistant-usage", id: "missing", usage: undefined });
		source.accept({ kind: "assistant-usage", id: "zero", usage: { input: 0, output: 0, cacheWrite: 0 } });
		source.accept({ kind: "assistant-usage", id: "valid", usage: { input: 3, output: 1 } });
		expect(source.snapshot(0)).toMatchObject({ workTokens: 1, usagePartial: true });
	});

	test("disables work-token accounting for total-only usage", () => {
		const source = new AdvisorySnapshotSource();
		source.accept({ kind: "ready", at: 0 });
		source.accept({ kind: "assistant-usage", id: "valid", usage: { output: 4 } });
		source.accept({ kind: "assistant-usage", id: "total", usage: { totalTokens: 40, cacheRead: 5 } });
		expect(source.snapshot(0)).toMatchObject({ workTokens: null, usagePartial: true });
	});
});
