import { afterEach, describe, expect, it, vi } from "bun:test";
import * as fs from "node:fs/promises";
import { ThinkingLevel } from "@oh-my-pi/pi-agent-core";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { parseArgs } from "@oh-my-pi/pi-coding-agent/cli/args";
import { ModelRegistry } from "@oh-my-pi/pi-coding-agent/config/model-registry";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { buildSessionOptions } from "@oh-my-pi/pi-coding-agent/main";
import { type CreateAgentSessionOptions, createAgentSession } from "@oh-my-pi/pi-coding-agent/sdk";
import type { AgentSession } from "@oh-my-pi/pi-coding-agent/session/agent-session";
import { AuthStorage } from "@oh-my-pi/pi-coding-agent/session/auth-storage";
import { CURRENT_SESSION_VERSION } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { TempDir } from "@oh-my-pi/pi-utils";
import { mockSessionStream } from "./helpers/Ucodingagen10";
import { codexResponseEvents, createCodexTestModel, createCodexTestToken } from "../../ai/test/helpers/tai5";
import { LeanSessionKit } from "./helpers/sdk-lean-session";

afterEach(() => {
	vi.restoreAllMocks();
});

const OPENAI_TEST_MODEL = getBundledModel("openai", "gpt-4o-mini");
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
/** A saved model entry, so a fork carries a transcript like a real `--fork`. */
const MODEL_CHANGE_ENTRY = {
	type: "model_change",
	id: "parent-model",
	parentId: null,
	timestamp: "2026-06-01T00:00:00.000Z",
	model: `${OPENAI_TEST_MODEL.provider}/${OPENAI_TEST_MODEL.id}`,
	role: "default",
};

interface ArgsWithPromptCacheKey extends Args {
	providerPromptCacheKey?: string;
}

interface SourceSessionFixture {
	cwd: string;
	sourceFile: string;
	sourceHeader: SessionHeader;
	forkSessionDir: string;
}

async function createSourceSessionFixture(
	tempDir: TempDir,
	parentId: string,
	entries: readonly object[] = [],
): Promise<SourceSessionFixture> {
=======
const PARENT_ID = "parent-cache-session";

/** Writes a header-only parent session and forks it. */
async function forkFixture(tempDir: TempDir) {
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	const cwd = tempDir.join("project");
	await fs.mkdir(cwd, { recursive: true });
	const sourceFile = tempDir.join("source-sessions", `${PARENT_ID}.jsonl`);
	const header = {
		type: "session",
		version: CURRENT_SESSION_VERSION,
		id: PARENT_ID,
		timestamp: new Date().toISOString(),
		cwd,
	};
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	await Bun.write(sourceFile, `${[sourceHeader, ...entries].map(entry => JSON.stringify(entry)).join("\n")}\n`);
	return { cwd, sourceFile, sourceHeader, forkSessionDir };
=======
	await Bun.write(sourceFile, `${JSON.stringify(header)}\n`);
	const forkSessionDir = tempDir.join("forked-sessions");
	await fs.mkdir(forkSessionDir, { recursive: true });
	const manager = await SessionManager.forkFrom(sourceFile, cwd, forkSessionDir);
	expect(manager.getHeader()?.parentSession).toBe(PARENT_ID);
	return { cwd, manager };
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
}

async function withSession(
	tempDir: TempDir,
	options: CreateAgentSessionOptions,
	check: (session: AgentSession) => void | Promise<void>,
): Promise<void> {
	const authStorage = await AuthStorage.create(tempDir.join("sdk-auth.db"));
	authStorage.keys.setRuntime("openai", "test-key");
	const cwd = options.cwd ?? tempDir.path();
	const isFork = options.sessionManager?.getHeader()?.parentSession !== undefined;
	let session: AgentSession | undefined;
	try {
		({ session } = await createAgentSession({
			...options,
			cwd,
			agentDir: tempDir.path(),
			authStorage,
			model: isFork ? options.model : (options.model ?? OPENAI_TEST_MODEL),
			settings: Settings.isolated({ "marketplace.autoUpdate": "off" }),
			disableExtensionDiscovery: true,
			skills: [],
			contextFiles: [],
			promptTemplates: [],
			slashCommands: [],
			workspaceTree: { rootPath: cwd, rendered: "", truncated: false, totalLines: 0, agentsMdFiles: [] },
			enableMCP: false,
			enableLsp: false,
		}));
		await check(session);
	} finally {
		await session?.dispose();
		authStorage.close();
	}
}

describe("provider prompt-cache key session affinity", () => {
	it("parses --prompt-cache-key separately from provider session id and prompt text", () => {
		const parsed = parseArgs(["--provider-session-id", "lineage", "--prompt-cache-key", "affinity", "hello"]);
		expect(parsed.providerSessionId).toBe("lineage");
		expect(parsed.providerPromptCacheKey).toBe("affinity");
		expect(parsed.messages).toEqual(["hello"]);
		expect(parsed.unrecognizedFlags).toEqual([]);
	});

	it("creates an agent whose prompt-cache key can differ from provider request lineage", async () => {
		using tempDir = TempDir.createSync("omp-prompt-cache-sdk-");
		const options = {
			providerSessionId: "provider-lineage",
			providerPromptCacheKey: "cache-affinity",
			sessionManager: SessionManager.inMemory(tempDir.path()),
		};
		await withSession(tempDir, options, session => {
			expect(session.agent.sessionId).toBe("provider-lineage");
			expect(session.agent.promptCacheKey).toBe("cache-affinity");
		});
	});

	it("routes Codex in-place forks and reopened branches under Main without sharing its response chain", async () => {
		const handshakes: Headers[] = [];
		const requests: {
			prompt_cache_key?: string;
			previous_response_id?: string;
			client_metadata: { session_id: string };
			input: { type?: string }[];
		}[] = [];
		await using server = Bun.serve({
			hostname: "127.0.0.1",
			port: 0,
			fetch(request, server) {
				if (server.upgrade(request)) {
					handshakes.push(request.headers);
					return;
				}
				return new Response("Expected WebSocket", { status: 400 });
			},
			websocket: {
				message(socket, raw) {
					const request: (typeof requests)[number] = JSON.parse(raw.toString());
					requests.push(request);
					const events = codexResponseEvents({ text: "OK", responseId: `resp_${requests.length}` });
					if (request.input.at(-1)?.type === "compaction_trigger") {
						const item = { type: "compaction", encrypted_content: "compacted" };
						events.splice(0, events.length - 1, { type: "response.output_item.done", item });
					}
					for (const event of events) socket.send(JSON.stringify(event));
				},
			},
		});
		await using kit = new LeanSessionKit();
		const cwd = kit.dir.path();
		const model = createCodexTestModel(server.url.origin, {
			id: "gpt-6.3-astra",
			remoteCompaction: { enabled: true, v2StreamingEnabled: true },
		});
		const token = createCodexTestToken();
		kit.authStorage.keys.setRuntime(model.provider, token);
		const find = kit.modelRegistry.find.bind(kit.modelRegistry);
		vi.spyOn(kit.modelRegistry, "find").mockImplementation((provider, id) =>
			provider === model.provider && id === model.id ? model : find(provider, id),
		);
		const options = { suppressBreadcrumb: true };
		const manager = SessionManager.create(cwd, cwd);
		const main = await kit.start({ model, sessionManager: manager, getApiKey: () => token });
		const root = main.sessionId;
		await main.prompt("Main");
		await manager.flush();
		const source = manager.getSessionFile()!;
		expect(await main.fork()).toBe(true);
		const split = await SessionManager.forkFrom(source, cwd, cwd, undefined, options);
		for (const sessionManager of [manager, split]) {
			// Terminal splits forward the parent's key explicitly alongside --model and --thinking.
			const session =
				sessionManager === manager
					? main
					: await kit.start({ model, providerPromptCacheKey: root, sessionManager, getApiKey: () => token });
			expect(session.model?.baseUrl).toBe(model.baseUrl);
			expect(session.sessionId).not.toBe(root);
			await session.prompt("Continue fork");
			expect(handshakes.at(-1)?.get("session-id")).toBe(root);
			expect(handshakes.at(-1)?.get("x-client-request-id")).toBe(session.sessionId);
			expect(requests.at(-1)).toMatchObject({
				prompt_cache_key: root,
				client_metadata: { session_id: session.sessionId },
			});
			expect(requests.at(-1)?.previous_response_id).toBeUndefined();
			const previous = `resp_${requests.length}`;
			await session.prompt("Follow-up");
			expect(requests.at(-1)?.previous_response_id).toBe(previous);
			await session.dispose();
		}
		expect(handshakes).toHaveLength(3);
		const file = split.getSessionFile()!;
		const reopened = await SessionManager.open(file, cwd, undefined, options);
		const resumed = await kit.start({ model: undefined, sessionManager: reopened, getApiKey: () => token });
		expect(resumed.model?.baseUrl).toBe(model.baseUrl);
		await resumed.prompt("Resume fork");
		expect(handshakes).toHaveLength(4);
		expect(handshakes.at(-1)?.get("session-id")).toBe(root);
		expect(handshakes.at(-1)?.get("x-client-request-id")).toBe(reopened.getSessionId());
		await resumed.dispose();

		const pinned = await kit.start({
			model: undefined,
			sessionManager: await SessionManager.open(file, cwd, undefined, options),
			providerSessionId: "pinned",
			getApiKey: () => token,
		});
		await pinned.prompt("Pinned fork");
		expect(handshakes).toHaveLength(5);
		expect(handshakes.at(-1)?.get("session-id")).toBe("pinned");
		expect(handshakes.at(-1)?.get("x-client-request-id")).toBe("pinned");
		expect(requests.at(-1)?.prompt_cache_key).toBe(root);
		await pinned.dispose();

		const memory = SessionManager.inMemory(cwd);
		const ephemeral = await kit.start({
			model,
			sessionManager: memory,
			settings: Settings.isolated({ "compaction.keepRecentTokens": 1 }),
			getApiKey: () => token,
		});
		const parent = ephemeral.sessionId;
		await ephemeral.prompt("In memory");
		expect(await ephemeral.fork(memory.getLeafId()!)).toBe(true);
		await ephemeral.prompt("Continue in memory");
		expect(ephemeral.sessionId).not.toBe(parent);
		expect(handshakes.at(-1)?.get("session-id")).toBe(parent);
		expect(handshakes.at(-1)?.get("x-client-request-id")).toBe(ephemeral.sessionId);
		expect(requests.at(-1)?.prompt_cache_key).toBe(parent);

		// Compaction reuses the fork's socket; another route would close it and miss the cache.
		const opened = handshakes.length;
		await ephemeral.compact();
		expect(requests.at(-1)?.input.at(-1)?.type).toBe("compaction_trigger");
		expect(requests.at(-1)?.prompt_cache_key).toBe(parent);
		expect(handshakes).toHaveLength(opened);
	});

	it("initializes a full fork with child request lineage and parent prompt-cache affinity", async () => {
		using tempDir = TempDir.createSync("omp-prompt-cache-fork-");
		const { cwd, manager } = await forkFixture(tempDir);
		await withSession(tempDir, { cwd, sessionManager: manager }, session => {
			expect(manager.getSessionId()).not.toBe(PARENT_ID);
			expect(session.agent.sessionId).toBe(manager.getSessionId());
			expect(session.agent.promptCacheKey).toBe(PARENT_ID);
		});
	});

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	it("does not auto-inherit parent prompt-cache affinity when fork startup changes request-shaping inputs", async () => {
		const cases: Array<{ name: string; options: CreateAgentSessionOptions }> = [
			{
				name: "model",
				options: { model: OPENAI_TEST_MODEL },
			},
			{
				name: "thinking",
				options: { thinkingLevel: ThinkingLevel.High },
			},
			{
				name: "system",
				options: { customSystemPrompt: "Use a different provider prompt." },
			},
			{
				name: "tools",
				options: { toolNames: ["read"] },
			},
			{
				// `--reapply-config` can reshape model and thinking with no explicit
				// option. The SDK reads the header independently of `main.ts`, so it
				// must drop the parent's affinity itself.
				name: "reapply-config",
				options: { reapplyConfig: true },
			},
		];

		for (const entry of cases) {
			using tempDir = TempDir.createSync(`@omp-prompt-cache-fork-${entry.name}-`);
			const source = await createSourceSessionFixture(tempDir, `parent-cache-session-${entry.name}`);
			const forkedManager = await SessionManager.forkFrom(source.sourceFile, source.cwd, source.forkSessionDir);
			let session: AgentSession | undefined;
			let authStorage: AuthStorage | undefined;
			try {
				const created = await createMinimalSession(tempDir, {
					...entry.options,
					cwd: source.cwd,
					sessionManager: forkedManager,
				});
				session = created.session;
				authStorage = created.authStorage;

				expect(forkedManager.getHeader()?.parentSession).toBe(source.sourceHeader.id);
				expect(session.agent.promptCacheKey, entry.name).toBeUndefined();
			} finally {
				await session?.dispose();
				authStorage?.close();
			}
		}
=======
	it.each<[string, CreateAgentSessionOptions]>([
		["model", { model: OPENAI_TEST_MODEL }],
		["thinking", { thinkingLevel: ThinkingLevel.High }],
		["system", { customSystemPrompt: "Use a different provider prompt." }],
		["tools", { toolNames: ["read"] }],
		["yield", { requireYieldTool: true }],
	])("does not auto-inherit parent prompt-cache affinity when fork startup changes %s", async (_name, extra) => {
		using tempDir = TempDir.createSync("omp-prompt-cache-fork-");
		const { cwd, manager } = await forkFixture(tempDir);
		await withSession(tempDir, { ...extra, cwd, sessionManager: manager }, session => {
			expect(session.agent.promptCacheKey).toBeUndefined();
		});
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	});

	it("does not pre-pin parent prompt-cache affinity when a scoped model selects the startup route", async () => {
		using tempDir = TempDir.createSync("omp-prompt-cache-scoped-model-");
		const { cwd, manager } = await forkFixture(tempDir);
		const authStorage = await AuthStorage.create(tempDir.join("scoped-auth.db"));
		authStorage.keys.setRuntime(OPENAI_TEST_MODEL.provider, "test-key");
		try {
			const options = await buildSessionOptions(
				parseArgs(["--cwd", cwd, "--models", `${OPENAI_TEST_MODEL.provider}/${OPENAI_TEST_MODEL.id}`]),
				[{ model: OPENAI_TEST_MODEL, explicitThinkingLevel: false }],
				manager,
				new ModelRegistry(authStorage, tempDir.join("models.yml")),
				Settings.isolated({ "marketplace.autoUpdate": "off" }),
			);
			expect(options.model).toBe(OPENAI_TEST_MODEL);
			expect(options.providerPromptCacheKey).toBeUndefined();
		} finally {
			authStorage.close();
		}
	});

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	it("drops inherited prompt-cache affinity when --reapply-config can reshape the request", async () => {
		using tempDir = TempDir.createSync("@omp-prompt-cache-reapply-");
		const source = await createSourceSessionFixture(tempDir, "parent-cache-session-reapply", [MODEL_CHANGE_ENTRY]);
		const forkedManager = await SessionManager.forkFrom(source.sourceFile, source.cwd, source.forkSessionDir);
		const authStorage = await AuthStorage.create(tempDir.join("reapply-auth.db"));
		authStorage.keys.setRuntime(OPENAI_TEST_MODEL.provider, "test-key");
		try {
			const modelRegistry = new ModelRegistry(authStorage, tempDir.join("models.yml"));
			const settings = Settings.isolated({ "marketplace.autoUpdate": "off" });
			const forkArgs = ["--cwd", source.cwd, "--fork", source.sourceFile];

			// Baseline: a bare fork keeps the parent's key, so the fixture really
			// does carry inheritable affinity.
			const inherited = await buildSessionOptions(parseArgs(forkArgs), [], forkedManager, modelRegistry, settings);
			expect(inherited.providerPromptCacheKey).toBe(source.sourceHeader.id);
			expect(inherited.providerPromptCacheKeySource).toBe("fork");

			// --reapply-config re-resolves model/thinking from config, so the
			// parent's cache affinity no longer matches this request's shape.
			const reapplied = await buildSessionOptions(
				parseArgs([...forkArgs, "--reapply-config"]),
				[],
				forkedManager,
				modelRegistry,
				settings,
			);
			expect(reapplied.reapplyConfig).toBe(true);
			expect(reapplied.providerPromptCacheKey).toBeUndefined();

			// An explicit --prompt-cache-key is the user's own instruction and
			// still wins over the reapply-driven discard.
			const explicit = await buildSessionOptions(
				parseArgs([...forkArgs, "--reapply-config", "--prompt-cache-key", "pinned-affinity"]),
				[],
				forkedManager,
				modelRegistry,
				settings,
			);
			expect(explicit.providerPromptCacheKey).toBe("pinned-affinity");
			expect(explicit.providerPromptCacheKeySource).toBe("explicit");
		} finally {
			authStorage.close();
		}
	});

	it("does not forward --reapply-config to a fresh startup session", async () => {
		using tempDir = TempDir.createSync("@omp-reapply-fresh-");
		const authStorage = await AuthStorage.create(tempDir.join("fresh-auth.db"));
		authStorage.keys.setRuntime(OPENAI_TEST_MODEL.provider, "test-key");
		try {
			const modelRegistry = new ModelRegistry(authStorage, tempDir.join("models.yml"));
			const settings = Settings.isolated({ "marketplace.autoUpdate": "off" });
			const cwd = tempDir.join("project");
			await fs.mkdir(cwd, { recursive: true });

			const options = await buildSessionOptions(
				parseArgs(["--cwd", cwd, "--reapply-config"]),
				[],
				SessionManager.inMemory(cwd),
				modelRegistry,
				settings,
			);

			expect(options.reapplyConfig).toBeUndefined();
=======
	it("does not pre-pin parent prompt-cache affinity when --output-schema adds the yield tool", async () => {
		using tempDir = TempDir.createSync("omp-prompt-cache-output-schema-");
		const { cwd, manager } = await forkFixture(tempDir);
		const authStorage = await AuthStorage.create(tempDir.join("schema-auth.db"));
		try {
			const options = await buildSessionOptions(
				parseArgs(["--cwd", cwd]),
				[],
				manager,
				new ModelRegistry(authStorage, tempDir.join("models.yml")),
				Settings.isolated({ "marketplace.autoUpdate": "off" }),
				undefined,
				undefined,
				{ type: "object" },
			);
			expect(options.providerPromptCacheKey).toBeUndefined();
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		} finally {
			authStorage.close();
		}
	});

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	it("leaves a --fork --reapply-config model choice to the SDK instead of pinning the scope", async () => {
		using tempDir = TempDir.createSync("@omp-reapply-fork-scope-");
		const source = await createSourceSessionFixture(tempDir, "parent-reapply-scope", [MODEL_CHANGE_ENTRY]);
		const forkedManager = await SessionManager.forkFrom(source.sourceFile, source.cwd, source.forkSessionDir);
		const authStorage = await AuthStorage.create(tempDir.join("fork-scope-auth.db"));
		authStorage.keys.setRuntime(OPENAI_TEST_MODEL.provider, "test-key");
		try {
			const modelRegistry = new ModelRegistry(authStorage, tempDir.join("models.yml"));
			const selector = `${OPENAI_TEST_MODEL.provider}/${OPENAI_TEST_MODEL.id}`;
			const scopedModels: ScopedModel[] = [
				{ model: OPENAI_TEST_MODEL, thinkingLevel: ThinkingLevel.High, explicitThinkingLevel: true },
			];
			const forkArgs = ["--cwd", source.cwd, "--fork", source.sourceFile, "--reapply-config"];

			// A scope-selected model would reach the SDK as `options.model`, which
			// it reads as an explicit `--model` that blocks config thinking.
			const scoped = await buildSessionOptions(
				parseArgs([...forkArgs, "--models", selector]),
				scopedModels,
				forkedManager,
				modelRegistry,
				Settings.isolated({ "marketplace.autoUpdate": "off" }),
			);
			expect(scoped.reapplyConfig).toBe(true);
			expect(scoped.model).toBeUndefined();
			expect(scoped.modelPattern).toBeUndefined();
			expect(scoped.thinkingLevel).toBeUndefined();

			// The user's own --model still pins the model.
			const pinned = await buildSessionOptions(
				parseArgs([...forkArgs, "--models", selector, "--model", selector]),
				scopedModels,
				forkedManager,
				modelRegistry,
				Settings.isolated({ "marketplace.autoUpdate": "off" }),
			);
			expect(pinned.reapplyConfig).toBe(true);
			expect(pinned.model?.id).toBe(OPENAI_TEST_MODEL.id);
		} finally {
			authStorage.close();
		}
=======
	it("keeps the parent prompt-cache key across a forced rebuild that reproduces the wire bytes", async () => {
		using tempDir = TempDir.createSync("omp-prompt-cache-fork-rebuild-");
		const { cwd, manager } = await forkFixture(tempDir);
		await withSession(tempDir, { cwd, sessionManager: manager }, async session => {
			expect(session.agent.promptCacheKey).toBe(PARENT_ID);
			// The first apply records the applied signature; the second is the rebuild under test.
			for (let rebuild = 0; rebuild < 2; rebuild++) {
				await session.proposeHeadRefresh();
			}
			expect(session.agent.promptCacheKey).toBe(PARENT_ID);
			expect(manager.getHeader()?.providerPromptCacheKey).toBe(PARENT_ID);
		});
	});

	it("drops the parent prompt-cache key from the header once a request after a model switch diverges the prefix", async () => {
		using tempDir = TempDir.createSync("omp-prompt-cache-fork-diverge-");
		const { cwd, manager } = await forkFixture(tempDir);
		mockSessionStream("ok");
		await withSession(tempDir, { cwd, sessionManager: manager }, async session => {
			expect(manager.getHeader()?.providerPromptCacheKey).toBe(PARENT_ID);
			await session.setModel(getBundledModel("openai", "gpt-4o"));
			// The switch is only committed by the next model call; until then it can still be undone.
			expect(manager.getHeader()?.providerPromptCacheKey).toBe(PARENT_ID);
			await session.prompt("next");
			expect(session.agent.promptCacheKey).toBeUndefined();
			expect(manager.getHeader()?.providerPromptCacheKey).toBeUndefined();
		});
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	});
});
