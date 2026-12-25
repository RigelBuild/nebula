import * as AIError from "@oh-my-pi/pi-ai/error";
import { afterEach, describe, expect, it, vi } from "bun:test";
import * as compactionModule from "@oh-my-pi/pi-agent-core/compaction";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import type { Message, Model } from "@oh-my-pi/pi-ai";
import { cfgCompactionModels } from "@oh-my-pi/pi-coding-agent/session/context-settings";
import { create, Flag } from "@oh-my-pi/pi-ai/error";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { logger } from "@oh-my-pi/pi-utils";
import { ModelRegistry } from "@oh-my-pi/pi-coding-agent/config/model-registry";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { AgentSession } from "@oh-my-pi/pi-coding-agent/session/agent-session";
import { AuthStorage } from "@oh-my-pi/pi-coding-agent/session/auth-storage";
=======
import type { AssistantMessage, Message, Model } from "@oh-my-pi/pi-ai";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import type { CompactionMethod } from "@oh-my-pi/pi-coding-agent/session/compaction";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import * as snapcompact from "@oh-my-pi/snapcompact";
import { assistantMessage, sonnet, useSessionHarness } from "./helpers/agent-session-9";
import { rejectionOf } from "./helpers/rejection";

const h = useSessionHarness({});
afterEach(() => vi.restoreAllMocks());

/** A session on `model` whose persisted and loaded branch is user → assistant(`answer`) → user. */
function seeded(
	model: Model,
	settings: Record<string, unknown>,
	answer: AssistantMessage["content"] = [{ type: "text", text: "first answer" }],
) {
	h.auth.keys.setRuntime(model.provider, "test-key");
	const messages: Message[] = [
		{ role: "user", content: "first question", timestamp: Date.now() },
		assistantMessage(model, answer),
		{ role: "user", content: "second question", timestamp: Date.now() },
	];
	const sessionManager = SessionManager.create(h.dir.path(), h.dir.path());
	for (const message of messages) sessionManager.appendMessage(message);
	const created = h.create({ model, messages, sessionManager, settings });
	const compactionEntry = () => sessionManager.getBranch().find(entry => entry.type === "compaction");
	return { ...created, sessionManager, compactionEntry };
}

/**
 * Regression for issue #5064: manual `/compact` with the default snapcompact strategy
 * must downgrade to LLM compaction (active model first) on a text-only model, like the
 * auto path; an explicit `/compact snapcompact` is a no-LLM request and keeps failing
 * locally. Models whose wire strips images (`compat.stripImageInput`) count as text-only.
 * A configured order without `soft` still ends in soft compaction for a manual pass.
 */
describe.each([
	{
		label: "text-only",
		provider: "aimlapi",
		id: "alibaba/qwen3-coder-480b-a35b-instruct",
		reason: "alibaba/qwen3-coder-480b-a35b-instruct is text-only",
	},
	{
		label: "wire-stripped",
		provider: "fireworks",
		id: "deepseek-v4-flash",
		reason: "deepseek-v4-flash's provider strips image input",
	},
] as const)("AgentSession manual snapcompact $label fallback", ({ provider, id, reason }) => {
	function setup(methodOrder: CompactionMethod[] = ["snapcompact", "soft"]) {
		const model = getBundledModel(provider, id)!;
		const created = seeded(model, { "compaction.methodOrder": methodOrder, "compaction.keepRecentTokens": 1 });
		const notices: string[] = [];
		created.session.subscribe(event => {
			if (event.type === "notice" && event.source === "compaction") notices.push(event.message);
		});
		const snapcompactSpy = vi.spyOn(snapcompact, "compact");
		const compactSpy = vi.spyOn(compactionModule, "compact").mockImplementation(async (preparation, candidate) => ({
			summary: "llm summary",
			shortSummary: "llm",
			firstKeptEntryId: preparation.firstKeptEntryId,
			tokensBefore: 42,
			details: { provider: candidate.provider, model: candidate.id },
		}));
		return { ...created, model, notices, snapcompactSpy, compactSpy };
	}

	it("falls back to LLM compaction on the active model instead of throwing", async () => {
		const { session, model, snapcompactSpy, compactSpy, compactionEntry } = setup();

		expect((await session.compact()).summary).toBe("llm summary");

		expect(snapcompactSpy).not.toHaveBeenCalled();
		const [, firstCandidate] = compactSpy.mock.calls[0]!;
		expect(`${firstCandidate.provider}/${firstCandidate.id}`).toBe(`${model.provider}/${model.id}`);
		expect(compactionEntry()).toMatchObject({ type: "compaction", summary: "llm summary" });
	});

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	it("advances to the next configured model on a rate limit", async () => {
		const harness = await createHarness();
		const fallbackModel = getBundledModel("anthropic", "claude-sonnet-4-5");
		if (!fallbackModel) throw new Error("Expected bundled fallback model");
		authStorage?.keys.setRuntime(fallbackModel.provider, "test-key");
		cfgCompactionModels.override(harness.session.settings, [
			`${harness.activeModel.provider}/${harness.activeModel.id}`,
			`${fallbackModel.provider}/${fallbackModel.id}`,
		]);
		const compactSpy = vi.spyOn(compactionModule, "compact").mockImplementation(async (preparation, model) => {
			if (model.id === harness.activeModel.id) throw new AIError.ProviderHttpError("rate limit exceeded", 429);
			return {
				summary: "fallback summary",
				shortSummary: "fallback",
				firstKeptEntryId: preparation.firstKeptEntryId,
				tokensBefore: 42,
			};
		});

		const result = await harness.session.compact();

		expect(result.summary).toBe("fallback summary");
		expect(compactSpy.mock.calls.map(([, model]) => `${model.provider}/${model.id}`)).toEqual([
			`${harness.activeModel.provider}/${harness.activeModel.id}`,
			`${fallbackModel.provider}/${fallbackModel.id}`,
		]);
	});

	it.each([
		["quota", new AIError.ProviderHttpError("insufficient_quota", 429)],
		["capacity", new AIError.ProviderHttpError("model capacity exhausted", 503)],
	])(
		"advances to an explicit model on a classified %s response without logging raw details",
		async (_label, limitError) => {
			const harness = await createHarness();
			const fallbackModel = getBundledModel("anthropic", "claude-sonnet-4-5");
			if (!fallbackModel) throw new Error("Expected bundled fallback model");
			authStorage?.keys.setRuntime(fallbackModel.provider, "test-key");
			cfgCompactionModels.override(harness.session.settings, [
				`${harness.activeModel.provider}/${harness.activeModel.id}`,
				`${fallbackModel.provider}/${fallbackModel.id}`,
			]);
			const sensitiveMarker = "SENSITIVE_PROVIDER_DETAIL";
			const decoratedError = Object.assign(limitError, { message: `${limitError.message} ${sensitiveMarker}` });
			const logEvents: logger.LogEvent[] = [];
			const disposeLogSink = logger.registerLogSink(event => {
				if (event.level === "warn") logEvents.push(event);
			});
			const compactSpy = vi.spyOn(compactionModule, "compact").mockImplementation(async (preparation, model) => {
				if (model.provider === harness.activeModel.provider) throw decoratedError;
				return {
					summary: "fallback summary",
					firstKeptEntryId: preparation.firstKeptEntryId,
					tokensBefore: 42,
				};
			});

			try {
				await expect(harness.session.compact()).resolves.toMatchObject({ summary: "fallback summary" });

				expect(compactSpy.mock.calls.map(([, model]) => `${model.provider}/${model.id}`)).toEqual([
					`${harness.activeModel.provider}/${harness.activeModel.id}`,
					`${fallbackModel.provider}/${fallbackModel.id}`,
				]);
				expect(JSON.stringify(logEvents)).not.toContain(sensitiveMarker);
			} finally {
				disposeLogSink();
			}
		},
	);

	it("preserves terminal HTTP 400 capacity errors without trying another candidate", async () => {
		const harness = await createHarness();
		const fallbackModel = getBundledModel("anthropic", "claude-sonnet-4-5");
		if (!fallbackModel) throw new Error("Expected bundled fallback model");
		authStorage?.keys.setRuntime(fallbackModel.provider, "test-key");
		cfgCompactionModels.override(harness.session.settings, [
			`${harness.activeModel.provider}/${harness.activeModel.id}`,
			`${fallbackModel.provider}/${fallbackModel.id}`,
		]);
		const terminalCapacity = new AIError.ProviderHttpError("requested max_tokens exceeds model output capacity", 400);
		const compactSpy = vi.spyOn(compactionModule, "compact").mockRejectedValue(terminalCapacity);

		await expect(harness.session.compact()).rejects.toBe(terminalCapacity);

		expect(compactSpy).toHaveBeenCalledTimes(1);
		expect(harness.sessionManager.getBranch().find(entry => entry.type === "compaction")).toBeUndefined();
	});

	it("does not advance explicit fallback for abort, user interrupt, or arbitrary errors", async () => {
		for (const failure of [
			new AIError.AbortError(),
			Object.assign(new Error("user interrupted"), { errorId: create(Flag.UserInterrupt) }),
			new Error("unexpected parser failure"),
		]) {
			const harness = await createHarness();
			const fallbackModel = getBundledModel("anthropic", "claude-sonnet-4-5");
			if (!fallbackModel) throw new Error("Expected bundled fallback model");
			authStorage?.keys.setRuntime(fallbackModel.provider, "test-key");
			cfgCompactionModels.override(harness.session.settings, [
				`${harness.activeModel.provider}/${harness.activeModel.id}`,
				`${fallbackModel.provider}/${fallbackModel.id}`,
			]);
			const compactSpy = vi.spyOn(compactionModule, "compact").mockRejectedValue(failure);

			await expect(harness.session.compact()).rejects.toBe(failure);

			expect(compactSpy).toHaveBeenCalledTimes(1);
			expect(harness.sessionManager.getBranch().find(entry => entry.type === "compaction")).toBeUndefined();
			await harness.session.dispose();
			session = undefined;
			vi.restoreAllMocks();
		}
	});
	it("does not advance explicit fallback after the compaction signal is aborted", async () => {
		const harness = await createHarness();
		const fallbackModel = getBundledModel("anthropic", "claude-sonnet-4-5");
		if (!fallbackModel) throw new Error("Expected bundled fallback model");
		authStorage?.keys.setRuntime(fallbackModel.provider, "test-key");
		cfgCompactionModels.override(harness.session.settings, [
			`${harness.activeModel.provider}/${harness.activeModel.id}`,
			`${fallbackModel.provider}/${fallbackModel.id}`,
		]);
		const abortError = new AIError.ProviderHttpError("rate limit exceeded", 429);
		const compactSpy = vi.spyOn(compactionModule, "compact").mockImplementation(async () => {
			harness.session.abortCompaction();
			throw abortError;
		});

		await expect(harness.session.compact()).rejects.toBe(abortError);

		expect(compactSpy).toHaveBeenCalledTimes(1);
		expect(harness.sessionManager.getBranch().find(entry => entry.type === "compaction")).toBeUndefined();
	});
	it("keeps native manual compaction failures inside the provider lane", async () => {
		const harness = await createHarness();
		const fallbackModel = getBundledModel("anthropic", "claude-sonnet-4-5");
		if (!fallbackModel) throw new Error("Expected bundled fallback model");
		authStorage?.keys.setRuntime(fallbackModel.provider, "test-key");
		cfgCompactionModels.override(harness.session.settings, [
			`${harness.activeModel.provider}/${harness.activeModel.id}`,
			`${fallbackModel.provider}/${fallbackModel.id}`,
		]);
		const nativeFailure = new compactionModule.NativeCompactionError(new Error("native transport failed"));
		const compactSpy = vi.spyOn(compactionModule, "compact").mockRejectedValue(nativeFailure);

		await expect(harness.session.compact()).rejects.toBe(nativeFailure);

		expect(compactSpy).toHaveBeenCalledTimes(1);
		expect(compactSpy.mock.calls.map(([, candidate]) => `${candidate.provider}/${candidate.id}`)).toEqual([
			`${harness.activeModel.provider}/${harness.activeModel.id}`,
		]);
		expect(harness.sessionManager.getBranch().find(entry => entry.type === "compaction")).toBeUndefined();
	});
	it("preserves a classified rate-limit error without an explicit model list", async () => {
		const harness = await createHarness();
		const rateLimit = new AIError.ProviderHttpError("rate limit exceeded", 429);
		const compactSpy = vi.spyOn(compactionModule, "compact").mockRejectedValue(rateLimit);

		await expect(harness.session.compact()).rejects.toBe(rateLimit);
		expect(compactSpy).toHaveBeenCalledTimes(1);
	});

	it("still fails locally for explicit /compact snapcompact on a text-only model (no-LLM contract)", async () => {
		const harness = await createHarness();
=======
	it("ends a configured order without soft in soft compaction for plan approval", async () => {
		const { session, snapcompactSpy, compactSpy } = setup(["remote", "snapcompact", "shake", "handoff"]);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

		const result = await session.compact(undefined, { internalGuidance: "distill the plan" });

		expect(result.summary).toBe("llm summary");
		expect(snapcompactSpy).not.toHaveBeenCalled();
		expect(compactSpy).toHaveBeenCalledTimes(1);
	});

	it("still fails locally for explicit /compact snapcompact (no-LLM contract)", async () => {
		const { session, notices, compactSpy, compactionEntry } = setup();

		const error = String(await rejectionOf(session.compact(undefined, { mode: "snapcompact" })));

		// One message carries the reason and what to run instead; no separate notice repeats it.
		expect(error).toContain(`snapcompact needs a vision-capable model (${reason})`);
		expect(error).toContain("Run /compact soft instead");
		expect(compactSpy).not.toHaveBeenCalled();
		expect(notices.filter(notice => notice.includes("vision-capable"))).toEqual([]);
		expect(compactionEntry()).toBeUndefined();
	});
});

// Snapcompact yields between its preflight (shape resolution, renderability scan) and the render; a
// model switch in that yield must not pair the shape scanned for one model with frames sized for another.
it("refuses to render when the active model changed after the preflight", async () => {
	const { session, agent, compactionEntry } = seeded(sonnet(), {
		"compaction.methodOrder": ["snapcompact", "soft"],
		"compaction.keepRecentTokens": 1,
	});
	const resolveShapeAndScan = snapcompact.resolveShapeAndScan;
	vi.spyOn(snapcompact, "resolveShapeAndScan").mockImplementation((...args) => {
		// Lands while the preflight's font scan is in flight, before the yield ahead of the render.
		queueMicrotask(() => agent.setModel(getBundledModel("openai-codex", "gpt-6.1-sol")!));
		return resolveShapeAndScan(...args);
	});
	const renderSpy = vi.spyOn(snapcompact, "compact");

	const error = String(await rejectionOf(session.compact(undefined, { mode: "snapcompact" })));

	expect(error).toContain("the active model changed while it was preparing");
	expect(renderSpy).not.toHaveBeenCalled();
	expect(compactionEntry()).toBeUndefined();
});

// Regression #10716: the no-reduction guard (#10023) counted opaque replay payloads
// (`thinkingSignature`) in the baseline while the imaged projection excluded them (#2628), so a
// huge archived signature let an inflating frame result through. Both sides must exclude them.
it("rejects an inflating snapcompact result even when the archived region has a huge opaque signature", async () => {
	const { session, sessionManager, compactionEntry } = seeded(
		{ ...sonnet(), contextWindow: 200_000, maxTokens: 64_000 },
		{
			"compaction.methodOrder": ["snapcompact"],
			"compaction.autoContinue": false,
			"compaction.asyncEnabled": false,
			"compaction.keepRecentTokens": 1,
		},
		[
			{ type: "thinking", thinking: "short", thinkingSignature: "x".repeat(400_000) },
			{ type: "text", text: "first answer" },
		],
	);
	const frame = { data: "ZmFrZQ==", mimeType: "image/png", cols: 64, rows: 40, chars: 4 } as const;
	vi.spyOn(snapcompact, "compact").mockResolvedValue({
		summary: "archived onto frames",
		shortSummary: "archived",
		firstKeptEntryId: sessionManager.getBranch().at(-1)!.id,
		tokensBefore: 100_000,
		details: { readFiles: [], modifiedFiles: [] },
		preserveData: { snapcompact: { frames: [frame, frame, frame], totalChars: 12, truncatedChars: 0 } },
	});

	// 3 frames ≈ 15k tokens >> the handful of real archived text tokens: the result grows context.
	await expect(session.compact(undefined, { mode: "snapcompact" })).rejects.toThrow(
		"snapcompact would not reduce context",
	);
	expect(compactionEntry()).toBeUndefined();
});
