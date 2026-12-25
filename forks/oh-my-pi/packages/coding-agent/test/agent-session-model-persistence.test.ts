import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, spyOn } from "bun:test";
import * as path from "node:path";
import { Agent, type AgentMessage } from "@oh-my-pi/pi-agent-core";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import {
	type Api,
	type AssistantMessage,
	type Context,
	Effort,
	type ImageContent,
	type Model,
	type ServiceTier,
} from "@oh-my-pi/pi-ai";
=======
import { type Api, type Context, Effort, type ImageContent, type Model } from "@oh-my-pi/pi-ai";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
import { AssistantMessageEventStream } from "@oh-my-pi/pi-ai/utils/event-stream";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { parseArgs } from "@oh-my-pi/pi-coding-agent/cli/args";
import { ModelRegistry } from "@oh-my-pi/pi-coding-agent/config/model-registry";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import type { ScopedModel } from "@oh-my-pi/pi-coding-agent/config/model-resolver";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { buildSessionOptions } from "@oh-my-pi/pi-coding-agent/main";
import { type CreateAgentSessionResult, createAgentSession } from "@oh-my-pi/pi-coding-agent/sdk";
=======
import { formatModelStringWithRouting, parseModelPattern } from "@oh-my-pi/pi-coding-agent/config/model-resolver";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { createAgentSession } from "@oh-my-pi/pi-coding-agent/sdk";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
import { AgentSession } from "@oh-my-pi/pi-coding-agent/session/agent-session";
import { AuthStorage } from "@oh-my-pi/pi-coding-agent/session/auth-storage";
import { getRestorableSessionModels } from "@oh-my-pi/pi-coding-agent/session/session-context";
import {
	EPHEMERAL_MODEL_CHANGE_ROLE,
	PREWALK_MODEL_CHANGE_ROLE,
	TEMPORARY_MODEL_CHANGE_ROLE,
} from "@oh-my-pi/pi-coding-agent/session/session-entries";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import { cfgDefaultThinkingLevel, cfgTierOpenai } from "@oh-my-pi/pi-coding-agent/session/settings";
import { encodeRawPng } from "@oh-my-pi/pi-coding-agent/utils/png-encode";
import { AUTO_THINKING, type ConfiguredThinkingLevel, resolveProvisionalAutoLevel } from "@oh-my-pi/pi-tui/thinking";
=======
import { AUTO_THINKING, resolveProvisionalAutoLevel } from "@oh-my-pi/pi-coding-agent/thinking/levels";
import { encodeRawPng } from "@oh-my-pi/pi-coding-agent/utils/png-encode";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
import { TempDir } from "@oh-my-pi/pi-utils";
import * as snapcompact from "@oh-my-pi/snapcompact";
import { createAssistantMessage } from "./helpers/agent-session-setup";

function anthropic(id: string): Model<Api> {
	const model = getBundledModel("anthropic", id);
	if (!model) throw new Error(`Expected anthropic model ${id} to exist`);
	return model;
}

const glm = getBundledModel("openrouter", "z-ai/glm-4.7")!;
const sonnet45 = anthropic("claude-sonnet-4-5");
const sonnet46 = anthropic("claude-sonnet-4-6");
const modelValue = (model: Model<Api>) => `${model.provider}/${model.id}`;
const routing = formatModelStringWithRouting;
const S45 = modelValue(sonnet45);
const S46 = modelValue(sonnet46);
const GLM = "openrouter/z-ai/glm-4.7";

function settingsWith(roles: Record<string, string> = {}, overrides: Record<string, unknown> = {}): Settings {
	const settings = Settings.isolated(overrides);
	for (const role in roles) settings.setModelRole(role, roles[role]!);
	return settings;
}

describe("AgentSession model persistence", () => {
	let tempDir: TempDir;
	let session: AgentSession | undefined;
	// Auth storage and the model registry are immutable across these tests.
	let sharedDir: TempDir;
	let sharedAuthStorage: AuthStorage;
	let sharedModelRegistry: ModelRegistry;

	beforeAll(async () => {
		sharedDir = TempDir.createSync("pi-model-persistence-shared-");
		sharedAuthStorage = await AuthStorage.create(path.join(sharedDir.path(), "auth.db"));
		for (const provider of ["anthropic", "zai", "openrouter", "amazon-bedrock"])
			sharedAuthStorage.keys.setRuntime(provider, "test-key");
		sharedModelRegistry = new ModelRegistry(sharedAuthStorage, path.join(sharedDir.path(), "models.yml"));
	});
	afterAll(() => {
		sharedAuthStorage.close();
		sharedDir.removeSync();
	});
	beforeEach(() => {
		tempDir = TempDir.createSync("pi-model-persistence-");
	});
	afterEach(async () => {
		await session?.dispose();
		session = undefined;
		tempDir.removeSync();
	});

	function routedModel(upstream: string): Model<Api> {
		const selector = `${GLM}@${upstream}`;
		const model = parseModelPattern(selector, sharedModelRegistry.getAvailable()).model;
		if (!model) throw new Error(`Expected routed model ${selector} to exist`);
		expect(routing(model)).toBe(selector);
		return model;
	}

	const modelChanges = (target: AgentSession) =>
		target.sessionManager.getEntries().filter(entry => entry.type === "model_change");

	function countModelChanged(target: AgentSession): { count: number } {
		const counter = { count: 0 };
		target.subscribe(event => {
			if (event.type === "model_changed") counter.count++;
		});
		return counter;
	}

	/** Writes a v3 session file whose entries chain parent → child. */
	async function writeSessionFile(...entries: object[]): Promise<string> {
		const timestamp = "2026-07-11T02:20:08.800Z";
		const lines = [
			{ type: "session", version: 3, id: "target-session", timestamp, cwd: tempDir.path() },
			...entries.map((entry, i) => ({ id: `e${i}`, parentId: i ? `e${i - 1}` : null, timestamp, ...entry })),
		];
		const file = path.join(tempDir.path(), `target-${Bun.nanoseconds()}.jsonl`);
		await Bun.write(file, `${lines.map(line => JSON.stringify(line)).join("\n")}\n`);
		return file;
	}

	const writeRoleModelSession = (defaultValue: string, lastValue: string, lastRole = "smol") =>
		writeSessionFile(
			{ type: "model_change", model: defaultValue, role: "default" },
			{ type: "model_change", model: lastValue, role: lastRole },
		);

	function createSession(
		options: {
			initialModel?: Model<Api>;
			modelRoles?: Record<string, string>;
			persist?: boolean;
			modelRegistry?: ModelRegistry;
		} = {},
	) {
		const modelRegistry = options.modelRegistry ?? sharedModelRegistry;
		const settings = settingsWith(options.modelRoles);
		const created = new AgentSession({
			agent: new Agent({
				initialState: {
					model: options.initialModel ?? sonnet45,
					systemPrompt: ["Test"],
					tools: [],
					messages: [],
					thinkingLevel: Effort.Medium,
				},
			}),
			sessionManager: options.persist
				? SessionManager.create(tempDir.path(), path.join(tempDir.path(), "active"))
				: SessionManager.inMemory(),
			settings,
			modelRegistry,
		});
		session = created;
		return { session: created, settings, modelRegistry };
	}

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	async function createStartupResumeSession(
		targetSessionFile: string,
		settings: Settings = Settings.isolated(),
		extraOptions?: {
			reapplyConfig?: boolean;
			model?: Model<Api>;
			thinkingLevel?: ConfiguredThinkingLevel;
			openAIServiceTier?: ServiceTier | null;
			modelRegistry?: ModelRegistry;
		},
	): Promise<CreateAgentSessionResult> {
		const sessionManager = await SessionManager.open(targetSessionFile, path.join(tempDir.path(), "startup"));
=======
	async function sdkSession(sessionManager: SessionManager, settings = Settings.isolated()): Promise<AgentSession> {
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		const result = await createAgentSession({
			cwd: tempDir.path(),
			agentDir: tempDir.path(),
			authStorage: sharedAuthStorage,
			modelRegistry: extraOptions?.modelRegistry ?? sharedModelRegistry,
			sessionManager,
			settings,
			disableExtensionDiscovery: true,
			skills: [],
			contextFiles: [],
			promptTemplates: [],
			slashCommands: [],
			enableMCP: false,
			enableLsp: false,
			skipPythonPreflight: true,
			reapplyConfig: extraOptions?.reapplyConfig,
			model: extraOptions?.model,
			thinkingLevel: extraOptions?.thinkingLevel,
			openAIServiceTier: extraOptions?.openAIServiceTier,
		});
		session = result.session;
		return result.session;
	}
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	async function loadOverlaySettings(overlayModelRoles: Record<string, string | null>): Promise<Settings> {
		const overlayPath = path.join(tempDir.path(), `overlay-${Bun.nanoseconds()}.yml`);
		const roleLines = Object.entries(overlayModelRoles)
			.map(([role, value]) => `  ${role}: ${value === null ? "null" : value}`)
			.join("\n");
		await Bun.write(overlayPath, `modelRoles:\n${roleLines}\n`);
		return Settings.loadIsolated({
			cwd: tempDir.path(),
			agentDir: tempDir.path(),
			inMemory: true,
			configFiles: [overlayPath],
		});
	}

	async function writeThinkingModelSession(modelValueStr: string, bakedThinking: string): Promise<string> {
		const targetSessionFile = path.join(tempDir.path(), `target-thinking-${Bun.nanoseconds()}.jsonl`);
		const timestamp = "2026-06-01T00:00:00.000Z";
		await Bun.write(
			targetSessionFile,
			`${[
				{ type: "session", version: 3, id: "target-session", timestamp, cwd: tempDir.path() },
				{
					type: "model_change",
					id: "default-model",
					parentId: null,
					timestamp,
					model: modelValueStr,
					role: "default",
				},
				{
					type: "thinking_level_change",
					id: "thinking",
					parentId: "default-model",
					timestamp,
					thinkingLevel: bakedThinking,
					configured: bakedThinking,
				},
			]
				.map(entry => JSON.stringify(entry))
				.join("\n")}\n`,
		);
		return targetSessionFile;
	}

	it("adopts the config default model over the baked session model on resume with reapplyConfig", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const overlayModel = getAnthropicModelOrThrow("claude-sonnet-4-6");
		const targetSessionFile = await writeRoleModelSession(modelValue(bakedModel), modelValue(bakedModel), "default");

		const settings = await loadOverlaySettings({ default: modelValue(overlayModel) });
		expect(settings.getModelRoleProvenance("default")).toBe("overlay");

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.model?.id).toBe(overlayModel.id);
	});

	it("restores the baked session model on a bare resume without reapplyConfig", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const overlayModel = getAnthropicModelOrThrow("claude-sonnet-4-6");
		const targetSessionFile = await writeRoleModelSession(modelValue(bakedModel), modelValue(bakedModel), "default");

		const settings = await loadOverlaySettings({ default: modelValue(overlayModel) });

		const result = await createStartupResumeSession(targetSessionFile, settings);

		expect(result.session.model?.id).toBe(bakedModel.id);
	});

	it("ignores a configured model and thinking level on a bare startup resume", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const configModel = getAnthropicModelOrThrow("claude-opus-4-5");
		const targetSessionFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Medium);
		const settings = await loadOverlaySettingsRaw(
			`modelRoles:\n  default: ${modelValue(configModel)}\ndefaultThinkingLevel: ${Effort.XHigh}\n`,
		);

		const result = await createStartupResumeSession(targetSessionFile, settings);

		expect(result.session.model?.id).toBe(bakedModel.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.Medium);
	});

	it("adopts the config default thinking level over the baked session level on resume with reapplyConfig", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeThinkingModelSession(modelValue(model), Effort.Medium);

		const settings = await loadOverlaySettings({ default: `${modelValue(model)}:xhigh` });

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.model?.id).toBe(model.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.XHigh);
	});

	it("restores the baked session thinking level on a bare resume without reapplyConfig", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeThinkingModelSession(modelValue(model), Effort.Medium);

		const settings = await loadOverlaySettings({ default: `${modelValue(model)}:xhigh` });

		const result = await createStartupResumeSession(targetSessionFile, settings);

		expect(result.session.model?.id).toBe(model.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.Medium);
	});

	it("adopts a config defaultThinkingLevel with no role suffix on resume with reapplyConfig", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeThinkingModelSession(modelValue(model), Effort.Medium);

		// Config names the thinking knob GLOBALLY (`defaultThinkingLevel`) and the
		// default role carries no `:level` suffix. Thinking is its own knob, so
		// --reapply-config must honor the configured value rather than restoring
		// the session's baked level.
		const settings = await loadOverlaySettingsRaw(
			`modelRoles:\n  default: ${modelValue(model)}\ndefaultThinkingLevel: ${Effort.XHigh}\n`,
		);

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.model?.id).toBe(model.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.XHigh);
	});

	it("restores the baked session thinking level on a bare resume that configures defaultThinkingLevel", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeThinkingModelSession(modelValue(model), Effort.Medium);

		const settings = await loadOverlaySettingsRaw(
			`modelRoles:\n  default: ${modelValue(model)}\ndefaultThinkingLevel: ${Effort.XHigh}\n`,
		);

		const result = await createStartupResumeSession(targetSessionFile, settings);

		// Without the flag the configured level must not reach a resumed session.
		expect(result.session.configuredThinkingLevel()).toBe(Effort.Medium);
	});

	it("keeps the baked session thinking level when reapplyConfig names no thinking knob", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeThinkingModelSession(modelValue(model), Effort.Medium);

		// Config names a default role but no thinking level anywhere, so the
		// per-knob contract keeps the session's own level — the flag must never
		// move it onto a schema default or a bare model default.
		const settings = await loadOverlaySettings({ default: modelValue(model) });
		expect(cfgDefaultThinkingLevel.isConfigured(settings)).toBe(false);

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.configuredThinkingLevel()).toBe(Effort.Medium);
	});

	async function loadOverlaySettingsRaw(overlayYaml: string): Promise<Settings> {
		const overlayPath = path.join(tempDir.path(), `overlay-raw-${Bun.nanoseconds()}.yml`);
		await Bun.write(overlayPath, overlayYaml);
		return Settings.loadIsolated({
			cwd: tempDir.path(),
			agentDir: tempDir.path(),
			inMemory: true,
			configFiles: [overlayPath],
		});
	}

	async function writeServiceTierSession(modelValueStr: string, tier: string | null): Promise<string> {
		const targetSessionFile = path.join(tempDir.path(), `target-tier-${Bun.nanoseconds()}.jsonl`);
		const timestamp = "2026-06-01T00:00:00.000Z";
		await Bun.write(
			targetSessionFile,
			`${[
				{ type: "session", version: 3, id: "target-session", timestamp, cwd: tempDir.path() },
				{
					type: "model_change",
					id: "default-model",
					parentId: null,
					timestamp,
					model: modelValueStr,
					role: "default",
				},
				{
					type: "service_tier_change",
					id: "tier",
					parentId: "default-model",
					timestamp,
					serviceTier: tier === null ? null : { openai: tier },
				},
			]
				.map(entry => JSON.stringify(entry))
				.join("\n")}\n`,
		);
		return targetSessionFile;
	}

	it("keeps the baked session model when reapplyConfig resolves no config default", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeRoleModelSession(modelValue(bakedModel), modelValue(bakedModel), "default");

		// Overlay retunes only a non-default role, naming no `modelRoles.default`.
		const settings = await loadOverlaySettings({ review: `${modelValue(bakedModel)}:xhigh` });
		expect(settings.getModelRole("default")).toBeUndefined();

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		// The session model is retained, not discarded onto an arbitrary fallback.
		expect(result.session.model?.id).toBe(bakedModel.id);
	});

	// Self aliases (`*`, `@default`, and `pi/default`) name a role, not a model,
	// so they resolve to nothing. Reapply treats them as an unset model knob and
	// keeps the baked model without reporting a broken config default.
	for (const selfAlias of ["*", "@default", "pi/default"]) {
		it(`treats a "${selfAlias}" default role as an unset model knob under reapplyConfig`, async () => {
			const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
			const targetSessionFile = await writeRoleModelSession(
				modelValue(bakedModel),
				modelValue(bakedModel),
				"default",
			);

			const settings = await loadOverlaySettingsRaw(`modelRoles:\n  default: "${selfAlias}"\n`);
			expect(settings.getModelRole("default")).toBe(selfAlias);

			const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

			expect(result.session.model?.id).toBe(bakedModel.id);
			// No config default was named, so there is nothing to warn about.
			expect(result.modelFallbackMessage).toBeUndefined();
		});
	}

	// Suffixed self aliases still name the default role, not a model. Their suffix
	// supplies the thinking knob while the model knob stays unset; treating the
	// full string as a model discards restore and reports a false config failure.
	for (const selfAlias of ["*:xhigh", "@default:low", "pi/default:max"]) {
		it(`treats a "${selfAlias}" default role as an unset model knob under reapplyConfig`, async () => {
			const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
			const targetSessionFile = await writeRoleModelSession(
				modelValue(bakedModel),
				modelValue(bakedModel),
				"default",
			);

			const settings = await loadOverlaySettingsRaw(`modelRoles:\n  default: "${selfAlias}"\n`);
			expect(settings.getModelRole("default")).toBe(selfAlias);

			const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

			expect(result.session.model?.id).toBe(bakedModel.id);
			expect(result.modelFallbackMessage).toBeUndefined();
		});
	}

	// Only exact unsuffixed `default` is the sentinel. `default:<level>` resolves
	// to `cursor/default`, a concrete bundled model, which reapply must adopt.
	it("adopts a resolvable suffixed bare `default` config model under reapplyConfig", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const cursorDefault = getBundledModel("cursor", "default");
		if (!cursorDefault) throw new Error("Expected cursor/default to exist in the bundled catalog");
		const targetSessionFile = await writeRoleModelSession(modelValue(bakedModel), modelValue(bakedModel), "default");

		// Credential the provider that supplies the bare `default` id, so the
		// selector genuinely resolves rather than falling through as unresolvable.
		sharedAuthStorage.keys.setRuntime("cursor", "test-cursor-key");
		try {
			const settings = await loadOverlaySettingsRaw(`modelRoles:\n  default: "default:low"\n`);
			expect(settings.getModelRole("default")).toBe("default:low");

			const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

			expect(result.session.model?.provider).toBe("cursor");
			expect(result.session.model?.id).toBe(cursorDefault.id);
		} finally {
			sharedAuthStorage.keys.removeRuntime("cursor");
		}
	});

	// A suffixed self alias names no model, but it DOES name the thinking knob.
	// The model knob stays unset (the session keeps its own model) while
	// `--reapply-config` adopts the suffix's tier over the session's baked level.
	for (const [selfAlias, expectedLevel] of [
		["*:xhigh", Effort.XHigh],
		["@default:low", Effort.Low],
		["pi/default:high", Effort.High],
	] as const) {
		it(`adopts the "${selfAlias}" default-role thinking suffix under reapplyConfig`, async () => {
			const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
			const targetSessionFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Medium);

			const settings = await loadOverlaySettingsRaw(`modelRoles:\n  default: "${selfAlias}"\n`);
			expect(cfgDefaultThinkingLevel.isConfigured(settings)).toBe(false);

			const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

			expect(result.session.model?.id).toBe(bakedModel.id);
			expect(result.session.configuredThinkingLevel()).toBe(expectedLevel);
		});
	}

	it("keeps the baked thinking level for a bare self-alias default under reapplyConfig", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Medium);

		// A self alias with no suffix names neither knob, so the session's own
		// level stands: adopting the suffix must not make the bare alias adopt one.
		const settings = await loadOverlaySettingsRaw(`modelRoles:\n  default: "*"\n`);

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.model?.id).toBe(bakedModel.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.Medium);
	});

	// A model ID can end in a thinking-level name, such as coding-router:low.
	// That saved selector encodes identity only; treating its suffix as thinking
	// would retier the adopted config model without a session thinking choice.
	it("does not adopt a literal model id's own suffix as the session thinking level", async () => {
		const suffixedModelId = "coding-router:low";
		const modelsPath = path.join(tempDir.path(), `models-literal-${Bun.nanoseconds()}.yml`);
		await Bun.write(
			modelsPath,
			`providers:
  litprov:
    baseUrl: http://localhost:9/v1
    api: openai-completions
    auth: none
    models:
      - id: "${suffixedModelId}"
        name: Coding Router Low
        reasoning: true
        thinking:
          mode: effort
          efforts: [low, medium, high, xhigh]
        input: [text]
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
        contextWindow: 8192
        maxTokens: 4096
`,
		);
		const modelRegistry = new ModelRegistry(sharedAuthStorage, modelsPath);
		const literalModel = modelRegistry.find("litprov", suffixedModelId);
		if (!literalModel) throw new Error(`Expected litprov/${suffixedModelId} to be a live model id`);

		// The session saved only the literal id — no `thinking_level_change`, so
		// its selector is the only thing the adopt path can read a tier from.
		const targetSessionFile = await writeRoleModelSession(
			`litprov/${suffixedModelId}`,
			`litprov/${suffixedModelId}`,
			"default",
		);
		const adopted = getAnthropicModelOrThrow("claude-sonnet-4-6");
		const settings = await loadOverlaySettingsRaw(`modelRoles:\n  default: "${modelValue(adopted)}"\n`);
		expect(cfgDefaultThinkingLevel.isConfigured(settings)).toBe(false);

		const result = await createStartupResumeSession(targetSessionFile, settings, {
			reapplyConfig: true,
			modelRegistry,
		});

		expect(result.session.model?.id).toBe(adopted.id);
		expect(result.session.configuredThinkingLevel()).not.toBe(Effort.Low);
	});

	it("keeps the baked thinking level for a suffixed self-alias default without reapplyConfig", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Medium);

		const settings = await loadOverlaySettingsRaw(`modelRoles:\n  default: "*:xhigh"\n`);

		const result = await createStartupResumeSession(targetSessionFile, settings);

		expect(result.session.model?.id).toBe(bakedModel.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.Medium);
	});

	it("keeps the baked model but adopts an unresolved default's thinking suffix under reapplyConfig", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Medium);

		const settings = await loadOverlaySettings({ default: "anthropic/no-such-model-xyz:xhigh" });
		expect(settings.getModelRole("default")).toBe("anthropic/no-such-model-xyz:xhigh");

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		// The model knob falls back to the session's; the suffix still names thinking.
		expect(result.session.model?.id).toBe(bakedModel.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.XHigh);
	});

	it("keeps a newline-bearing config default on one notice line", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Medium);
		const settings = await loadOverlaySettingsRaw(
			`modelRoles:\n  default: "anthropic/no-such-model\\nWARNING: spoofed\\tline"\n`,
		);
		expect(settings.getModelRole("default")).toContain("\n");

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.modelFallbackMessage).toContain("did not resolve");
		expect(result.modelFallbackMessage).not.toMatch(/[\n\t]/);
	});

	it("lets a resolved later candidate decide thinking over an unresolved earlier suffix", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const configModel = getAnthropicModelOrThrow("claude-opus-4-5");
		const bareFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Medium);
		const suffixedFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Medium);

		const bare = await createStartupResumeSession(
			bareFile,
			await loadOverlaySettings({ default: `anthropic/no-such-model-xyz:xhigh,${modelValue(configModel)}` }),
			{ reapplyConfig: true },
		);
		expect(bare.session.model?.id).toBe(configModel.id);
		expect(bare.session.configuredThinkingLevel()).toBe(Effort.Medium);
		await bare.session.dispose();
		session = undefined;

		const suffixed = await createStartupResumeSession(
			suffixedFile,
			await loadOverlaySettings({
				default: `anthropic/no-such-model-xyz:xhigh,${modelValue(configModel)}:${Effort.Low}`,
			}),
			{ reapplyConfig: true },
		);
		expect(suffixed.session.model?.id).toBe(configModel.id);
		expect(suffixed.session.configuredThinkingLevel()).toBe(Effort.Low);
	});

	it("keeps adopted model and thinking across a same-session reload, but not across a switch", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const configModel = getAnthropicModelOrThrow("claude-opus-4-5");
		const reappliedFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Medium);
		const otherFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Low);
		const settings = await loadOverlaySettingsRaw(
			`modelRoles:\n  default: ${modelValue(configModel)}\ndefaultThinkingLevel: ${Effort.XHigh}\n`,
		);

		const result = await createStartupResumeSession(reappliedFile, settings, { reapplyConfig: true });
		expect(result.session.model?.id).toBe(configModel.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.XHigh);

		await result.session.reload();
		expect(result.session.model?.id).toBe(configModel.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.XHigh);

		await expect(result.session.switchSession(otherFile)).resolves.toBe(true);
		expect(result.session.model?.id).toBe(bakedModel.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.Low);

		// Coming back is a plain resume of that transcript, not the reapplied startup.
		await expect(result.session.switchSession(reappliedFile)).resolves.toBe(true);
		expect(result.session.model?.id).toBe(bakedModel.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.Medium);
	});

	it("returns to the adopted model on same-session reload after an ephemeral fallback", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const configModel = getAnthropicModelOrThrow("claude-opus-4-5");
		const fallbackModel = getAnthropicModelOrThrow("claude-sonnet-4-6");
		const reappliedFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Medium);
		const otherFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Low);
		const settings = await loadOverlaySettings({ default: modelValue(configModel) });

		const result = await createStartupResumeSession(reappliedFile, settings, { reapplyConfig: true });
		expect(result.session.model?.id).toBe(configModel.id);

		await result.session.setModelTemporary(fallbackModel, undefined, { ephemeral: true });
		expect(result.session.sessionManager.getLastModelChangeRole()).toBe(EPHEMERAL_MODEL_CHANGE_ROLE);

		await result.session.reload();
		expect(result.session.model?.id).toBe(configModel.id);

		await expect(result.session.switchSession(otherFile)).resolves.toBe(true);
		expect(result.session.model?.id).toBe(bakedModel.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.Low);
	});

	it("lets an explicit model selection after a reapplied startup win on same-session reload", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const configModel = getAnthropicModelOrThrow("claude-opus-4-5");
		const fallbackModel = getAnthropicModelOrThrow("claude-sonnet-4-6");
		const chosenModel = getAnthropicModelOrThrow("claude-haiku-4-5");
		const reappliedFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Medium);
		const settings = await loadOverlaySettings({ default: modelValue(configModel) });

		const result = await createStartupResumeSession(reappliedFile, settings, { reapplyConfig: true });
		expect(result.session.model?.id).toBe(configModel.id);

		await result.session.setModel(chosenModel);
		// A later fallback must not hide the explicit choice behind the startup baseline.
		await result.session.setModelTemporary(fallbackModel, undefined, { ephemeral: true });

		await result.session.reload();
		expect(result.session.model?.id).toBe(chosenModel.id);
	});

	it("keeps the baked session thinking level when reapplyConfig is combined with an explicit model", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeThinkingModelSession(modelValue(model), Effort.Minimal);

		const settings = await loadOverlaySettings({ default: `${modelValue(model)}:xhigh` });

		const result = await createStartupResumeSession(targetSessionFile, settings, {
			reapplyConfig: true,
			model,
		});

		// An explicit --model overrides the config default role, so reapplyConfig must
		// not move the session's thinking level to the config selector or a model
		// default — the session's baked level is kept.
		expect(result.session.model?.id).toBe(model.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.Minimal);
	});

	// A saved selector can encode both model identity and thinking. If its suffix
	// is the session's only thinking choice, reapply preserves it when adopting a
	// config model with no thinking setting; parsing must not depend on restoration.
	it("keeps a saved selector's thinking suffix when reapplyConfig adopts only the config model", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		// Both models support `xhigh`, so the assertion reads the adopted knob
		// rather than a capability clamp on the destination model.
		const overlayModel = getAnthropicModelOrThrow("claude-opus-4-5");
		const targetSessionFile = await writeRoleModelSession(
			`${modelValue(bakedModel)}:${Effort.XHigh}`,
			`${modelValue(bakedModel)}:${Effort.XHigh}`,
			"default",
		);

		const settings = await loadOverlaySettings({ default: modelValue(overlayModel) });
		expect(cfgDefaultThinkingLevel.isConfigured(settings)).toBe(false);

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		// The model knob is adopted from config; the thinking knob config never
		// named stays the session's own, not the adopted model's default.
		expect(result.session.model?.id).toBe(overlayModel.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.XHigh);
	});

	describe("CLI --reapply-config startup scope", () => {
		const bakedSelector = "anthropic/claude-sonnet-4-5";
		const configYaml = `modelRoles:\n  default: ${bakedSelector}\ndefaultThinkingLevel: ${Effort.XHigh}\n`;

		/** A registry whose baked model carries its own `thinking.defaultLevel`. */
		async function createDefaultLevelRegistry(): Promise<ModelRegistry> {
			const baseline = getAnthropicModelOrThrow("claude-sonnet-4-5");
			if (!baseline.thinking) throw new Error("Expected claude-sonnet-4-5 to support thinking");
			const modelsPath = path.join(tempDir.path(), `models-default-level-${Bun.nanoseconds()}.yml`);
			await Bun.write(
				modelsPath,
				JSON.stringify({
					providers: {
						anthropic: {
							modelOverrides: {
								[baseline.id]: { thinking: { ...baseline.thinking, defaultLevel: Effort.Low } },
							},
						},
					},
				}),
			);
			const registry = new ModelRegistry(sharedAuthStorage, modelsPath);
			expect(registry.find("anthropic", baseline.id)?.thinking?.defaultLevel).toBe(Effort.Low);
			return registry;
		}

		async function startFromCli(
			argv: string[],
			sessionManager: SessionManager,
			modelRegistry: ModelRegistry,
			settings: Settings,
			scopedModels: ScopedModel[] = [],
		): Promise<AgentSession> {
			const options = await buildSessionOptions(
				parseArgs(["--cwd", tempDir.path(), ...argv]),
				scopedModels,
				sessionManager,
				modelRegistry,
				settings,
			);
			const result = await createAgentSession({
				...options,
				agentDir: tempDir.path(),
				authStorage: sharedAuthStorage,
				modelRegistry,
				settings,
				disableExtensionDiscovery: true,
				skills: [],
				contextFiles: [],
				promptTemplates: [],
				slashCommands: [],
				enableMCP: false,
				enableLsp: false,
				skipPythonPreflight: true,
			});
			session = result.session;
			return result.session;
		}

		async function forkBakedSession(): Promise<SessionManager> {
			const sourceFile = await writeThinkingModelSession(bakedSelector, Effort.Medium);
			return SessionManager.forkFrom(sourceFile, tempDir.path(), path.join(tempDir.path(), "forked"));
		}

		it("keeps fresh-session thinking precedence when --reapply-config is passed", async () => {
			const modelRegistry = await createDefaultLevelRegistry();
			const settings = await loadOverlaySettingsRaw(configYaml);

			const started = await startFromCli(
				["--reapply-config"],
				SessionManager.inMemory(tempDir.path()),
				modelRegistry,
				settings,
			);

			// Fresh precedence: the model's own default outranks `defaultThinkingLevel`.
			expect(started.model?.id).toBe("claude-sonnet-4-5");
			expect(started.configuredThinkingLevel()).toBe(Effort.Low);
		});

		it("keeps fresh-session thinking precedence for a direct SDK reapplyConfig", async () => {
			const modelRegistry = await createDefaultLevelRegistry();
			const settings = await loadOverlaySettingsRaw(configYaml);

			const result = await createAgentSession({
				cwd: tempDir.path(),
				agentDir: tempDir.path(),
				authStorage: sharedAuthStorage,
				modelRegistry,
				sessionManager: SessionManager.inMemory(tempDir.path()),
				settings,
				disableExtensionDiscovery: true,
				skills: [],
				contextFiles: [],
				promptTemplates: [],
				slashCommands: [],
				enableMCP: false,
				enableLsp: false,
				skipPythonPreflight: true,
				reapplyConfig: true,
			});
			session = result.session;

			expect(result.session.model?.id).toBe("claude-sonnet-4-5");
			expect(result.session.configuredThinkingLevel()).toBe(Effort.Low);
		});

		it("adopts config thinking on a scoped --fork without a user --model", async () => {
			const modelRegistry = await createDefaultLevelRegistry();
			const settings = await loadOverlaySettingsRaw(configYaml);
			const scopedModel = modelRegistry.find("anthropic", "claude-sonnet-4-5");
			if (!scopedModel) throw new Error("Expected the scoped model in the registry");

			const started = await startFromCli(
				["--fork", "parent", "--models", bakedSelector, "--reapply-config"],
				await forkBakedSession(),
				modelRegistry,
				settings,
				[{ model: scopedModel, explicitThinkingLevel: false }],
			);

			// The scope's own pick is not a user `--model`, so the thinking knob reapplies.
			expect(started.model?.id).toBe("claude-sonnet-4-5");
			expect(started.configuredThinkingLevel()).toBe(Effort.XHigh);
		});

		it("keeps the forked thinking level when the user pins --model", async () => {
			const modelRegistry = await createDefaultLevelRegistry();
			const settings = await loadOverlaySettingsRaw(configYaml);

			const started = await startFromCli(
				["--fork", "parent", "--model", bakedSelector, "--reapply-config"],
				await forkBakedSession(),
				modelRegistry,
				settings,
			);

			expect(started.model?.id).toBe("claude-sonnet-4-5");
			expect(started.configuredThinkingLevel()).toBe(Effort.Medium);
		});
	});

	it("adopts the config thinking level over a saved selector suffix when config names both knobs", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const overlayModel = getAnthropicModelOrThrow("claude-opus-4-5");
		const targetSessionFile = await writeRoleModelSession(
			`${modelValue(bakedModel)}:${Effort.XHigh}`,
			`${modelValue(bakedModel)}:${Effort.XHigh}`,
			"default",
		);

		// Config names the thinking knob, so it outranks the saved suffix — the
		// suffix must be a fallback for an unnamed knob, never a floor under a
		// named one.
		const settings = await loadOverlaySettings({ default: `${modelValue(overlayModel)}:${Effort.Low}` });

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.model?.id).toBe(overlayModel.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.Low);
	});

	// A `thinking_level_change` entry is the session's explicit thinking choice
	// and outranks the selector suffix, exactly as on a bare resume.
	it("prefers a thinking entry over a saved selector suffix under reapplyConfig", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const overlayModel = getAnthropicModelOrThrow("claude-opus-4-5");
		const targetSessionFile = await writeThinkingModelSession(
			`${modelValue(bakedModel)}:${Effort.XHigh}`,
			Effort.Low,
		);

		const settings = await loadOverlaySettings({ default: modelValue(overlayModel) });

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.model?.id).toBe(overlayModel.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.Low);
	});

	// Explicit --model pins identity only. Without a configured thinking knob, the
	// saved suffix remains the session's choice; the pinned model default would
	// silently change it.
	it("keeps a saved selector's thinking suffix when reapplyConfig is combined with an explicit model", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const explicitModel = getAnthropicModelOrThrow("claude-opus-4-5");
		const targetSessionFile = await writeRoleModelSession(
			`${modelValue(bakedModel)}:${Effort.XHigh}`,
			`${modelValue(bakedModel)}:${Effort.XHigh}`,
			"default",
		);

		const settings = await loadOverlaySettings({ default: modelValue(explicitModel) });
		expect(cfgDefaultThinkingLevel.isConfigured(settings)).toBe(false);

		const result = await createStartupResumeSession(targetSessionFile, settings, {
			reapplyConfig: true,
			model: explicitModel,
		});

		expect(result.session.model?.id).toBe(explicitModel.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.XHigh);
	});

	it("lets explicit thinking and service-tier flags override reapply config", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const thinkingFile = await writeThinkingModelSession(modelValue(model), Effort.Medium);
		const tierFile = await writeServiceTierSession(modelValue(model), "priority");
		const settings = await loadOverlaySettingsRaw(
			`modelRoles:\n  default: ${modelValue(model)}\ndefaultThinkingLevel: ${Effort.XHigh}\ntier:\n  openai: flex\n  google: priority\n`,
		);

		const thinkingResult = await createStartupResumeSession(thinkingFile, settings, {
			reapplyConfig: true,
			thinkingLevel: Effort.Low,
		});
		expect(thinkingResult.session.configuredThinkingLevel()).toBe(Effort.Low);

		const tierResult = await createStartupResumeSession(tierFile, settings, {
			reapplyConfig: true,
			openAIServiceTier: "default",
		});
		expect(tierResult.session.serviceTierByFamily.openai).toBe("default");
		expect(tierResult.session.serviceTierByFamily.google).toBe("priority");
	});

	it("adopts the config service tier over the baked session tier for the same family with reapplyConfig", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeServiceTierSession(modelValue(model), "priority");

		const settings = await loadOverlaySettingsRaw(
			`modelRoles:\n  default: ${modelValue(model)}\ntier:\n  openai: flex\n`,
		);

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.serviceTierByFamily.openai).toBe("flex");
	});

	it("merges config service tier per family, keeping baked families the config omits", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		// Session baked an openai tier; config specifies only google.
		const targetSessionFile = await writeServiceTierSession(modelValue(model), "priority");

		const settings = await loadOverlaySettingsRaw(
			`modelRoles:\n  default: ${modelValue(model)}\ntier:\n  google: flex\n`,
		);

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		// The config's google tier is adopted; the session's openai tier is kept.
		expect(result.session.serviceTierByFamily.google).toBe("flex");
		expect(result.session.serviceTierByFamily.openai).toBe("priority");
	});

	// tier.<family>: none is configured, but serviceTierSettingToTier maps it to
	// undefined and the config map omits it. isConfigured distinguishes it from omission.
	it("clears the baked session tier when the config explicitly configures that family to none", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeServiceTierSession(modelValue(model), "priority");

		const settings = await loadOverlaySettingsRaw(
			`modelRoles:\n  default: ${modelValue(model)}\ntier:\n  openai: none\n`,
		);

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		// Explicit `none` disables the family; the baked `priority` must not survive.
		expect(result.session.serviceTierByFamily.openai).toBeUndefined();
	});

	it("keeps a baked family the config never names, even while another family is explicitly none", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeServiceTierSession(modelValue(model), "priority");

		// `google: none` is configured; `openai` is not named at all.
		const settings = await loadOverlaySettingsRaw(
			`modelRoles:\n  default: ${modelValue(model)}\ntier:\n  google: none\n`,
		);

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		// Only the explicitly-configured family is cleared; the unnamed one is kept.
		expect(result.session.serviceTierByFamily.openai).toBe("priority");
	});

	it("restores the baked session service tier on a bare resume without reapplyConfig", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeServiceTierSession(modelValue(model), "priority");

		const settings = await loadOverlaySettings({ default: modelValue(model) });

		const result = await createStartupResumeSession(targetSessionFile, settings);

		expect(result.session.serviceTierByFamily.openai).toBe("priority");
	});

	it("lets a default-off fresh session adopt a tier configured before its resume", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const freshSettings = await loadOverlaySettings({ default: modelValue(model) });
		const sessionManager = SessionManager.create(tempDir.path(), path.join(tempDir.path(), "fresh-tier"));
		const fresh = await createAgentSession({
			cwd: tempDir.path(),
			agentDir: tempDir.path(),
			authStorage: sharedAuthStorage,
			modelRegistry: sharedModelRegistry,
			sessionManager,
			settings: freshSettings,
			disableExtensionDiscovery: true,
			skills: [],
			contextFiles: [],
			promptTemplates: [],
			slashCommands: [],
			enableMCP: false,
			enableLsp: false,
			skipPythonPreflight: true,
		});
		session = fresh.session;
		expect(sessionManager.getBranch().some(entry => entry.type === "service_tier_change")).toBe(false);
		await sessionManager.ensureOnDisk();
		const sessionFile = sessionManager.getSessionFile();
		if (!sessionFile) throw new Error("Expected a persisted fresh session file");
		await fresh.session.dispose();
		session = undefined;

		const resumed = await createStartupResumeSession(
			sessionFile,
			await loadOverlaySettingsRaw(`modelRoles:\n  default: ${modelValue(model)}\ntier:\n  openai: priority\n`),
		);

		expect(resumed.session.serviceTierByFamily.openai).toBe("priority");
	});

	it("restores a recorded empty tier instead of adopting later config on bare resume", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeServiceTierSession(modelValue(model), null);

		const settings = await loadOverlaySettingsRaw(
			`modelRoles:\n  default: ${modelValue(model)}\ntier:\n  openai: priority\n`,
		);

		const result = await createStartupResumeSession(targetSessionFile, settings);

		expect(result.session.serviceTierByFamily.openai).toBeUndefined();
	});

	it("adopts configured tier on bare resume of a legacy session without a tier entry", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeRoleModelSession(modelValue(model), modelValue(model), "default");

		const settings = await loadOverlaySettingsRaw(
			`modelRoles:\n  default: ${modelValue(model)}\ntier:\n  openai: priority\n`,
		);

		const result = await createStartupResumeSession(targetSessionFile, settings);

		expect(result.session.serviceTierByFamily.openai).toBe("priority");
	});

	it("still adopts that later tier when reapplyConfig is supplied", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeRoleModelSession(modelValue(model), modelValue(model), "default");

		const settings = await loadOverlaySettingsRaw(
			`modelRoles:\n  default: ${modelValue(model)}\ntier:\n  openai: priority\n`,
		);

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.serviceTierByFamily.openai).toBe("priority");
	});

	it("does not persist the adopted config values back as session entries on a reapplyConfig resume", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const overlayModel = getAnthropicModelOrThrow("claude-sonnet-4-6");
		const targetSessionFile = await writeRoleModelSession(modelValue(bakedModel), modelValue(bakedModel), "default");

		const settings = await loadOverlaySettings({ default: modelValue(overlayModel) });

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.model?.id).toBe(overlayModel.id);
		// Adopted values are per-run intent, not written back — the branch still
		// holds only the two fixture model_change entries (both the baked model),
		// and the adopted overlay model is never appended, so a later bare resume
		// still restores the session's own baked model.
		const modelChanges = result.session.sessionManager.getBranch().filter(entry => entry.type === "model_change");
		expect(modelChanges.map(entry => entry.model)).toEqual([modelValue(bakedModel), modelValue(bakedModel)]);
		expect(modelChanges.some(entry => entry.model === modelValue(overlayModel))).toBe(false);
		expect(result.session.sessionManager.getBranch().some(entry => entry.type === "thinking_level_change")).toBe(
			false,
		);
	});

	it("reports the model swap when reapplyConfig adopts a different config default", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const overlayModel = getAnthropicModelOrThrow("claude-sonnet-4-6");
		const targetSessionFile = await writeRoleModelSession(modelValue(bakedModel), modelValue(bakedModel), "default");

		const settings = await loadOverlaySettings({ default: modelValue(overlayModel) });

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.model?.id).toBe(overlayModel.id);
		// The swap is otherwise silent, so reapplyConfig surfaces a notice naming
		// both the adopted model and the session's own. Assert the SWAP branch, not
		// just the operands: the broken-config branch also names both models, so a
		// `.toContain` on the ids alone would pass on an inverted discrimination.
		expect(result.modelFallbackMessage).toContain("resumed on");
		expect(result.modelFallbackMessage).not.toContain("did not resolve");
		expect(result.modelFallbackMessage).toContain(modelValue(overlayModel));
		expect(result.modelFallbackMessage).toContain(modelValue(bakedModel));
	});

	it("stays silent when reapplyConfig adopts the same model the session already ran", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeRoleModelSession(modelValue(model), modelValue(model), "default");

		const settings = await loadOverlaySettings({ default: modelValue(model) });

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.model?.id).toBe(model.id);
		// No swap happened, so there is nothing to report.
		expect(result.modelFallbackMessage).toBeUndefined();
	});

	it("reports the broken config default when reapplyConfig falls back to the session model", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Medium);

		const settings = await loadOverlaySettings({ default: "anthropic/no-such-model-xyz:xhigh" });

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.model?.id).toBe(bakedModel.id);
		// A broken config default would otherwise be an indistinguishable no-op;
		// the notice names the unresolved default and that the session was kept.
		// Pin arm (a): the double-failure arm (c) also opens "did not resolve", so
		// assert the substrings unique to the fallback branch.
		expect(result.modelFallbackMessage).toContain("did not resolve");
		expect(result.modelFallbackMessage).toContain("anthropic/no-such-model-xyz");
		expect(result.modelFallbackMessage).toContain("kept the session's");
		expect(result.modelFallbackMessage).not.toContain("could not be restored");
	});

	it("keeps the baked session model when reapplyConfig names a tombstoned default", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeRoleModelSession(modelValue(bakedModel), modelValue(bakedModel), "default");

		// A tombstoned `modelRoles.default: null` is not a config-named default, so
		// the model knob is not adopted and the session model is retained.
		const settings = await loadOverlaySettings({ default: null });
		expect(settings.getModelRole("default")).toBeUndefined();

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.model?.id).toBe(bakedModel.id);
		expect(result.modelFallbackMessage).toBeUndefined();
	});

	it("keeps the baked session model and thinking when reapplyConfig names an empty default", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeThinkingModelSession(modelValue(bakedModel), Effort.Medium);

		// An explicit empty-string default resolves to no model — the resolver's
		// own "no default" case, so the model knob is not adopted and the resume
		// keeps its own baked values with no bogus "did not resolve" notice.
		const settings = await loadOverlaySettingsRaw(`modelRoles:\n  default: ""\n`);

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.model?.id).toBe(bakedModel.id);
		expect(result.session.configuredThinkingLevel()).toBe(Effort.Medium);
		expect(result.modelFallbackMessage).toBeUndefined();
	});

	it("keeps the baked session model when reapplyConfig names the bare default sentinel", async () => {
		const bakedModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeRoleModelSession(modelValue(bakedModel), modelValue(bakedModel), "default");

		// A literal `default` is the resolver's self-referential sentinel, not a
		// config-named model, so it is treated as "no default": session retained,
		// no notice.
		const settings = await loadOverlaySettingsRaw(`modelRoles:\n  default: default\n`);

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		expect(result.session.model?.id).toBe(bakedModel.id);
		expect(result.modelFallbackMessage).toBeUndefined();
	});

	it("fails closed when neither the config default nor the baked session model resolves without a UI", async () => {
		const targetSessionFile = await writeRoleModelSession(
			"anthropic/no-such-baked-model-abc",
			"anthropic/no-such-baked-model-abc",
			"default",
		);
		const settings = await loadOverlaySettings({ default: "anthropic/no-such-model-xyz" });

		await expect(createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true })).rejects.toThrow(
			"Could not restore model anthropic/no-such-baked-model-abc",
		);
	});

	it("stays silent under reapplyConfig when the session has no baked model to swap from", async () => {
		// A session with entries but no `model_change` (so no baked model to
		// restore or compare against). `reapplyConfig` must not leak a notice
		// naming a nonexistent session model — a fresh/no-model resume is a no-op.
		const overlayModel = getAnthropicModelOrThrow("claude-sonnet-4-6");
		const targetSessionFile = path.join(tempDir.path(), `target-nomodel-${Bun.nanoseconds()}.jsonl`);
		const timestamp = "2026-06-01T00:00:00.000Z";
		await Bun.write(
			targetSessionFile,
			`${[
				{ type: "session", version: 3, id: "target-session", timestamp, cwd: tempDir.path() },
				{
					type: "message",
					id: "u1",
					parentId: null,
					timestamp,
					message: { role: "user", content: "hi" },
				},
			]
				.map(entry => JSON.stringify(entry))
				.join("\n")}\n`,
		);

		const settings = await loadOverlaySettings({ default: modelValue(overlayModel) });

		const result = await createStartupResumeSession(targetSessionFile, settings, { reapplyConfig: true });

		// No baked model existed, so nothing was swapped away from; the notice must
		// not fire (and must never interpolate a bare `undefined`).
		expect(result.modelFallbackMessage).toBeUndefined();
	});

	it("switches the active model without persisting by default", async () => {
		const defaultModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const nextModel = getAnthropicModelOrThrow("claude-sonnet-4-6");
		const defaultRoleValue = modelValue(defaultModel);
=======
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

	const resumeFile = async (file: string, settings?: Settings) =>
		sdkSession(await SessionManager.open(file, path.join(tempDir.path(), "startup")), settings);

	it("switches the active model without persisting unless requested, announcing only real changes", async () => {
		const created = createSession({ modelRoles: { default: S45 } });
		const changed = countModelChanged(created.session);

		await created.session.setModel(sonnet46);
		await created.session.setModel(sonnet46);

		expect(created.session.model?.id).toBe(sonnet46.id);
		expect(created.settings.getModelRole("default")).toBe(S45);
		expect(changed.count).toBe(1);
		expect(await created.session.setModel(sonnet46, "default", { persist: true })).toEqual({ switched: true });
		expect(created.settings.getModelRole("default")).toBe(S46);
	});

	it.each([
		["an ordinary", "default", (target: AgentSession, model: Model<Api>) => target.setModel(model)],
		[
			"a temporary",
			TEMPORARY_MODEL_CHANGE_ROLE,
			(target: AgentSession, model: Model<Api>) => target.setModelTemporary(model),
		],
		[
			"an ephemeral",
			EPHEMERAL_MODEL_CHANGE_ROLE,
			(target: AgentSession, model: Model<Api>) => target.setModelTemporary(model, undefined, { ephemeral: true }),
		],
	])("publishes %s route-only selection once and journals its exact selector", async (_kind, role, select) => {
		const routeA = routedModel("cerebras");
		const routeB = routedModel("sambanova");
		const created = createSession({ initialModel: routeA, modelRoles: { default: routing(routeA) } });
		const changed = countModelChanged(created.session);

		await select(created.session, routeB);
		expect(modelChanges(created.session)).toEqual([expect.objectContaining({ model: routing(routeB), role })]);
		await select(created.session, routeB);

		expect(routing(created.session.model!)).toBe(routing(routeB));
		expect(changed.count).toBe(1);
		expect(created.settings.getModelRole("default")).toBe(routing(routeA));
	});

	it("publishes a model change when a literal ID displays like a pinned route", async () => {
		const routed = routedModel("cerebras");
		const literal = { ...routed, id: `${routed.id}@cerebras`, compat: undefined };
		expect(routing(literal)).toBe(routing(routed));
		const created = createSession({ initialModel: literal });
		const changedModels: (Model<Api> | undefined)[] = [];
		created.session.subscribe(event => {
			if (event.type === "model_changed") changedModels.push(created.session.model);
		});

		await created.session.setModel(routed);

		expect(changedModels).toEqual([routed]);
	});

	it("cycles available models without persisting the default role", async () => {
		const available = sharedModelRegistry.getAvailable();
		expect(available.length).toBeGreaterThan(1);
		const created = createSession({ initialModel: available[0] });
		const defaultValue = modelValue(available[0]!);
		created.settings.setModelRole("default", defaultValue);

		const result = await created.session.cycleModel();

		expect(modelValue(result!.model)).not.toBe(defaultValue);
		expect(modelValue(created.session.model!)).toBe(modelValue(result!.model));
		expect(created.settings.getModelRole("default")).toBe(defaultValue);
	});

	it("cycles from a pinned free model using its unpinned scope slot", async () => {
		const free = { ...glm, id: `${glm.id}:free` };
		const selector = `${modelValue(free)}@cerebras`;
		const pinned = parseModelPattern(selector, [free]).model!;
		expect(routing(pinned)).toBe(selector);
		const created = createSession({ initialModel: pinned });
		created.session.setScopedModels([{ model: glm }, { model: free }]);

		await created.session.cycleModel();

		expect(created.session.model?.id).toBe(glm.id);
	});

	it("cycles scoped routes of the same model in both directions", async () => {
		const routeA = routedModel("cerebras");
		const routeB = routedModel("sambanova");
		const created = createSession({ initialModel: routeA });
		created.session.setScopedModels([{ model: routeA }, { model: routeB }]);

		for (const [direction, expected] of [
			["forward", routeB],
			["forward", routeA],
			["backward", routeB],
		] as const) {
			const result = await created.session.cycleModel(direction);
			expect(result?.isScoped).toBe(true);
			expect(routing(result!.model)).toBe(routing(expected));
			expect(routing(created.session.model!)).toBe(routing(expected));
			expect(modelChanges(created.session).at(-1)).toMatchObject({ model: routing(expected) });
		}
	});

	it.each([
		["models", { default: S45, smol: `${S46}:high` }, sonnet45, [S46, S45]],
		["routes of the same model", { default: `${GLM}@cerebras`, smol: `${GLM}@sambanova` }, undefined, undefined],
	] as const)(
		"cycles role %s both ways without rewriting the configured roles",
		async (_kind, roles, initial, active) => {
			const created = createSession({ initialModel: initial ?? routedModel("cerebras"), modelRoles: { ...roles } });
			const [smolActive, defaultActive] = active ?? [roles.smol, roles.default];

			expect((await created.session.cycleRoleModels(["default", "smol"]))?.role).toBe("smol");
			expect(routing(created.session.model!)).toBe(smolActive);
			expect((await created.session.cycleRoleModels(["default", "smol"], "backward"))?.role).toBe("default");
			expect(routing(created.session.model!)).toBe(defaultActive);
			expect(created.settings.getModelRole("default")).toBe(roles.default);
			expect(created.settings.getModelRole("smol")).toBe(roles.smol);
			expect(modelChanges(created.session)).toEqual([
				expect.objectContaining({ model: smolActive, role: "smol" }),
				expect.objectContaining({ model: defaultActive, role: "default" }),
			]);
		},
	);

	it.each([
		["test/model-5-1@cerebras", "slow"],
		["test/model-5-1@cerebras", undefined],
		["test/model-5.1@cerebras", "slow"],
	] as const)("cycles from a pin beside literal %s with role %s", async (literalId, recordedRole) => {
		const base = { ...glm, id: "test/model-5-1" };
		const selector = `${modelValue(base)}@cerebras`;
		const routed = parseModelPattern(selector, [base]).model!;
		const literal = { ...base, id: literalId };
		const created = createSession({ initialModel: routed, modelRoles: { slow: selector } });
		using _ = spyOn(created.modelRegistry, "getAvailable").mockReturnValue([base, literal]);
		if (recordedRole) created.session.sessionManager.appendModelChange(selector, recordedRole);
		expect(created.session.sessionManager.getLastModelChangeRole()).toBe(recordedRole);
		const order = ["slow", "default"];
		const cycle = created.session.getRoleModelCycle(order);
		expect(cycle?.models.map(entry => entry.model.id)).toEqual([literal.id, routed.id]);
		expect(routing(cycle!.models[1]!.model)).toBe(selector);

		expect((await created.session.cycleRoleModels(order))?.role).toBe("slow");
		expect(created.session.model?.id).toBe(literal.id);
	});

	it("cycles from an implicit default pinned to a variant using refreshed model metadata", async () => {
		const selector = `${GLM}:nitro@cerebras`;
		const created = createSession({
			initialModel: parseModelPattern(selector, [glm]).model!,
			modelRoles: { slow: GLM },
		});
		const refreshed = { ...glm, contextWindow: Math.floor(glm.contextWindow! / 2) };
		using _ = spyOn(created.modelRegistry, "getAvailable").mockReturnValue([refreshed]);
		const order = ["slow", "default"];
		const cycle = created.session.getRoleModelCycle(order);
		expect(cycle?.models.map(entry => [entry.role, routing(entry.model)])).toEqual([
			["slow", GLM],
			["default", selector],
		]);
		expect(cycle?.models[1]?.model.contextWindow).toBe(refreshed.contextWindow);

		expect((await created.session.cycleRoleModels(order))?.role).toBe("slow");
		expect(routing(created.session.model!)).toBe(GLM);
	});

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	it("restores configured tiers when switching to a legacy session without a tier entry", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeRoleModelSession(modelValue(model), modelValue(model), "default");

		const created = await createSession({
			initialModel: model,
			modelRoles: { default: modelValue(model) },
			persist: true,
		});
		cfgTierOpenai.override(created.settings, "priority");

		await expect(created.session.switchSession(targetSessionFile)).resolves.toBe(true);

		expect(created.session.serviceTierByFamily.openai).toBe("priority");
	});

	it("does not enable a config tier when switching to a session that recorded none", async () => {
		const model = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const targetSessionFile = await writeServiceTierSession(modelValue(model), null);

		const created = await createSession({
			initialModel: model,
			modelRoles: { default: modelValue(model) },
			persist: true,
		});
		// A paid tier configured AFTER that session existed.
		cfgTierOpenai.override(created.settings, "priority");

		await expect(created.session.switchSession(targetSessionFile)).resolves.toBe(true);

		// Recorded absence remains empty after the later config tier is set.
		expect(created.session.serviceTierByFamily.openai).toBeUndefined();
	});

	it("restores the last active role model during startup resume", async () => {
		const defaultModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const smolModel = getAnthropicModelOrThrow("claude-sonnet-4-6");
		const defaultRoleValue = modelValue(defaultModel);
		const smolRoleValue = modelValue(smolModel);
		const targetSessionFile = await writeRoleModelSession(defaultRoleValue, smolRoleValue);

		const result = await createStartupResumeSession(targetSessionFile);

		expect(result.session.model?.id).toBe(smolModel.id);
	});

	it("falls back to the saved default model when switch-session role restore is unavailable", async () => {
		const defaultModel = getAnthropicModelOrThrow("claude-sonnet-4-5");
		const previousModel = getAnthropicModelOrThrow("claude-sonnet-4-6");
		const defaultRoleValue = modelValue(defaultModel);
		const targetSessionFile = await writeRoleModelSession(defaultRoleValue, "anthropic/not-loaded-anymore");

		const created = await createSession({
			initialModel: previousModel,
			modelRoles: { default: defaultRoleValue },
			persist: true,
=======
	it("keeps the implicit default role when the active model ID becomes an alias", () => {
		const logical = buildModel({
			id: "kimi-k2",
			name: "Kimi K2",
			provider: "venice",
			api: "openai-completions",
			baseUrl: "https://api.venice.ai/api/v1",
			input: ["text"],
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			contextWindow: 100_000,
			maxTokens: 1024,
			reasoning: true,
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		});
		const created = createSession({ initialModel: { ...logical, id: "kimi-k2-thinking" } });
		using _ = spyOn(created.modelRegistry, "getAvailable").mockReturnValue([logical]);

		const cycle = created.session.getRoleModelCycle(["default"]);

		expect(cycle?.models.map(entry => [entry.role, entry.model.id])).toEqual([["default", "kimi-k2"]]);
	});

	it("omits the implicit default role when the active provider is no longer available", () => {
		const created = createSession({ modelRoles: { slow: GLM } });
		const available = created.modelRegistry.getAvailable().filter(model => model.provider !== "anthropic");
		using _ = spyOn(created.modelRegistry, "getAvailable").mockReturnValue(available);

		expect(created.session.getRoleModelCycle(["default", "slow"])?.models.map(entry => entry.role)).toEqual(["slow"]);
	});

	describe.each(["startup resume", "switch session"] as const)("%s model restore", restorePath => {
		const [cerebras, sambanova] = [`${GLM}@cerebras`, `${GLM}@sambanova`];
		it.each([
			[TEMPORARY_MODEL_CHANGE_ROLE, cerebras, sambanova, sambanova],
			[PREWALK_MODEL_CHANGE_ROLE, cerebras, sambanova, sambanova],
			// An ephemeral (fallback) model is never restored; the session's default is.
			[EPHEMERAL_MODEL_CHANGE_ROLE, cerebras, sambanova, cerebras],
			[TEMPORARY_MODEL_CHANGE_ROLE, GLM, GLM, GLM],
			["smol", S45, S46, S46],
			// The last role's model is gone: the session's default wins over the configured default.
			["smol", S45, "anthropic/not-loaded-anymore", S45],
		] as const)("restores %s from %s then %s as %s", async (role, defaultSelector, lastSelector, expected) => {
			const targetSessionFile = await writeRoleModelSession(defaultSelector, lastSelector, role);
			if (restorePath === "startup resume") {
				await resumeFile(targetSessionFile, settingsWith({ default: modelValue(anthropic("claude-opus-4-5")) }));
			} else {
				const created = createSession({ initialModel: routedModel("cerebras"), persist: true });
				await expect(created.session.switchSession(targetSessionFile)).resolves.toBe(true);
			}

			expect(routing(session!.model!)).toBe(expected);
		});
	});

	it("journals an explicit route-only switch override and restores it on the next switch", async () => {
		const routeA = routedModel("cerebras");
		const routeB = routedModel("sambanova");
		const targetSessionFile = await writeRoleModelSession(routing(routeA), routing(routeA), "default");
		const created = createSession({ initialModel: routeA, persist: true });

		await expect(created.session.switchSession(targetSessionFile, { model: routeB })).resolves.toBe(true);
		expect(routing(created.session.model!)).toBe(routing(routeB));
		expect(modelChanges(created.session).at(-1)).toMatchObject({ model: routing(routeB) });

		await created.session.newSession();
		await created.session.setModel(routeA);
		await expect(created.session.switchSession(targetSessionFile)).resolves.toBe(true);
		expect(routing(created.session.model!)).toBe(routing(routeB));
	});

	it("announces the restored route after a late switch failure", async () => {
		const [selectorA, selectorB] = [`${GLM}@cerebras`, `${GLM}@sambanova`];
		const targetSessionFile = await writeRoleModelSession(selectorB, selectorB, "default");
		const created = createSession({ initialModel: routedModel("cerebras"), persist: true });
		const changes: string[] = [];
		created.session.subscribe(event => {
			if (event.type === "model_changed") changes.push(routing(created.session.model!));
		});
		{
			using _ = spyOn(created.session.agent, "subscribe").mockImplementationOnce(() => {
				throw new Error("late switch failure");
			});
			await expect(created.session.switchSession(targetSessionFile)).rejects.toThrow("late switch failure");
		}

		expect(changes).toEqual([selectorB, selectorA]);
		expect(routing(created.session.model!)).toBe(selectorA);
	});

	it("activates auto thinking on startup resume when modelRoles.default carries an explicit :auto suffix", async () => {
		const resumed = await resumeFile(
			await writeRoleModelSession(S45, S45, "default"),
			settingsWith({ default: `${S45}:auto` }),
		);

		expect(resumed.model?.id).toBe(sonnet45.id);
		expect(resumed.configuredThinkingLevel()).toBe(AUTO_THINKING);
	});

	it("keeps DEFAULT-role auto thinking on a fresh session when the model declares defaultLevel (#16370)", async () => {
		const model = getBundledModel("zai", "glm-5.3")!;
		expect(model.thinking?.defaultLevel).toBe(Effort.Max);
		// The /model hub stores DEFAULT-role `auto` as a bare role plus `defaultThinkingLevel: auto`.
		const created = await sdkSession(
			SessionManager.create(tempDir.path(), path.join(tempDir.path(), "fresh-auto")),
			settingsWith({ default: modelValue(model) }, { defaultThinkingLevel: AUTO_THINKING }),
		);

		expect(created.model?.id).toBe(model.id);
		expect(created.configuredThinkingLevel()).toBe(AUTO_THINKING);
		expect(created.thinkingLevel).toBe(resolveProvisionalAutoLevel(model));
		expect(created.thinkingLevel).not.toBe(Effort.Max);
	});

	const userTail = [{ type: "message", message: { role: "user", content: "inspect state", timestamp: Date.now() } }];
	const toolResultTail = [
		...userTail,
		{
			type: "message",
			message: {
				...createAssistantMessage(""),
				model: sonnet45.id,
				content: [{ type: "toolCall", id: "call_read", name: "read", arguments: { path: "state.txt" } }],
				stopReason: "toolUse",
			},
		},
		{
			type: "message",
			message: {
				role: "toolResult",
				toolCallId: "call_read",
				toolName: "read",
				content: [{ type: "text", text: "preserved partial result" }],
				isError: false,
				timestamp: Date.now(),
			},
		},
	];
	describe.each(["startup resume", "switch session"] as const)("%s after a process exit", restorePath => {
		it.each([
			["a first user message", userTail],
			["a tool result", toolResultTail],
		])("marks the turn ending in %s aborted with the selected model, keeping history", async (_tail, tail) => {
			const file = await writeSessionFile({ type: "model_change", model: S45 }, ...tail, {
				type: "custom",
				customType: "session_exit",
				data: { reason: "exit", kind: "process_exit", recordedAt: "2026-07-11T02:20:08.800Z" },
			});
			if (restorePath === "startup resume") {
				await resumeFile(file, settingsWith({ default: S45 }));
			} else {
				await expect(createSession({ persist: true }).session.switchSession(file)).resolves.toBe(true);
			}

			expect(session!.model?.id).toBe(sonnet45.id);
			const messages = session!.sessionManager.buildSessionContext({ transcript: true }).messages;
			expect(messages.at(-1)).toMatchObject({
				role: "assistant",
				api: sonnet45.api,
				provider: sonnet45.provider,
				model: sonnet45.id,
				content: [],
				stopReason: "aborted",
				errorMessage: "Previous OMP process exited before completing the turn.",
			});
			expect(
				messages.filter(message => message.role === "assistant" && message.stopReason === "aborted"),
			).toHaveLength(1);
			expect(messages.filter(message => message.role !== "assistant")).toHaveLength(tail.length === 1 ? 1 : 2);
		});
	});

	/** A valid 800x500 RGB PNG of noise deflate cannot shrink: ~1.6 MB of base64, decodable by the send path's image checks. */
	function framePng(seed: number): string {
		const pixels = new Uint32Array((800 * 500 * 3) / 4);
		let state = seed;
		for (let i = 0; i < pixels.length; i++) {
			// xorshift32, so every run encodes the same bytes.
			state ^= state << 13;
			state ^= state >>> 17;
			state ^= state << 5;
			pixels[i] = state;
		}
		return encodeRawPng(new Uint8Array(pixels.buffer), 800, 500, 3).toString("base64");
	}

	/** Appends a 4.8 MB three-frame archive: over the 3 MB default, inside half of Anthropic's 120 MB inline-image budget. */
	function appendFrameArchive(sessionManager: SessionManager, firstKeptEntryId: string): void {
		const frames = [0x40, 0x80, 0xc0].map(seed => ({
			data: framePng(seed),
			mimeType: "image/png",
			cols: 8,
			rows: 8,
			chars: 8,
		}));
		sessionManager.appendCompaction("Archived history.", "archive", firstKeptEntryId, 150_000, {
			preserveData: { [snapcompact.PRESERVE_KEY]: { frames, totalChars: 24, truncatedChars: 0 } },
		});
	}

	function archiveImages(messages: readonly AgentMessage[]): number {
		const summary = messages.find(message => message.role === "compactionSummary");
		if (summary?.role !== "compactionSummary") throw new Error("Expected a restored compaction summary");
		return summary.blocks?.filter(block => block.type === "image").length ?? 0;
	}

	/** Resumes a session whose archive was compacted on the official Anthropic API. */
	function resumeArchivedSession() {
		const sessionManager = SessionManager.create(tempDir.path(), path.join(tempDir.path(), "archived"));
		sessionManager.appendModelChange(S45);
		appendFrameArchive(
			sessionManager,
			sessionManager.appendMessage({ role: "user", content: "continue", timestamp: Date.now() }),
		);
		return sdkSession(sessionManager, settingsWith({ default: S45 }));
	}

	it("restores a snapcompact archive at the resumed model's frame payload budget", async () => {
		expect(archiveImages((await resumeArchivedSession()).messages)).toBe(3);
	});

	/** Switches a session archived on the official Anthropic API to `target`, then returns the archive frames of its next request. */
	async function archiveFramesAfterSwitch(
		target: Model<Api>,
		switchModel: (active: AgentSession, target: Model<Api>) => Promise<unknown>,
	): Promise<ImageContent[]> {
		const active = await resumeArchivedSession();
		const summary = active.messages.find(message => message.role === "compactionSummary");

		await switchModel(active, target);
		let request: Context | undefined;
		active.agent.streamFn = (_model, context) => {
			request = context;
			const stream = new AssistantMessageEventStream();
			const message = createAssistantMessage("done");
			stream.push({ type: "done", reason: "stop", message });
			stream.end(message);
			return stream;
		};
		await active.agent.continue();

		// The agent keeps the archive it was built with; only the request is capped.
		expect(active.messages.find(message => message.role === "compactionSummary")).toBe(summary);
		const requestSummary = request?.messages.find(
			message => message.role === "user" && message.historyRewriteAt !== undefined,
		);
		if (requestSummary?.role !== "user" || !Array.isArray(requestSummary.content)) {
			throw new Error("Expected the archive summary in the request");
		}
		return requestSummary.content.filter((block): block is ImageContent => block.type === "image");
	}

	it.each([
		["setModel", 1, getBundledModel("openrouter", "anthropic/claude-sonnet-4.5")],
		["setModelTemporary", 1, getBundledModel("amazon-bedrock", "us.anthropic.claude-sonnet-4-5-20250929-v1:0")],
		// Between official Anthropic models the byte budget stays, so every frame is kept.
		["setModel", 3, anthropic("claude-sonnet-4-5-20250929")],
	] as const)(
		"after %s from the official Anthropic API the next request carries %d archive frame(s)",
		async (switchPath, count, target) => {
			const frames = await archiveFramesAfterSwitch(target!, (active, model) =>
				switchPath === "setModel"
					? active.setModel(model)
					: active.setModelTemporary(model, undefined, { ephemeral: true }),
			);

			expect(frames).toHaveLength(count);
			// A host without a byte budget gets only the newest frame, within the default budget.
			if (count === 1)
				expect(frames[0]!.data.length).toBeLessThanOrEqual(snapcompact.DEFAULT_FRAME_DATA_BYTES_BUDGET);
		},
	);

	it.each([
		["a proxy to the official Anthropic API", "anthropic-proxy", "anthropic", 3],
		["the official Anthropic API to a proxy", "anthropic", "anthropic-proxy", 1],
	] as const)(
		"switching sessions from %s installs the archive at the resumed model's frame payload budget",
		async (_, fromProvider, toProvider, frames) => {
			const modelsPath = path.join(tempDir.path(), "models.yml");
			await Bun.write(
				modelsPath,
				`providers:
  anthropic-proxy:
    api: anthropic-messages
    baseUrl: https://anthropic-proxy.example.com
    apiKey: test-key
    models:
      - id: claude-sonnet-4-5
        input: [text, image]
        contextWindow: 200000
        maxTokens: 64000
`,
			);
			const modelRegistry = new ModelRegistry(sharedAuthStorage, modelsPath);
			const targetModel = modelRegistry.find(toProvider, "claude-sonnet-4-5")!;
			const target = SessionManager.create(tempDir.path(), path.join(tempDir.path(), "target"));
			target.appendModelChange(modelValue(targetModel));
			const firstKeptEntryId = target.appendMessage({ role: "user", content: "continue", timestamp: Date.now() });
			target.appendMessage({
				...createAssistantMessage("done"),
				api: targetModel.api,
				provider: targetModel.provider,
				model: targetModel.id,
			});
			appendFrameArchive(target, firstKeptEntryId);
			await target.flush();
			const created = createSession({
				initialModel: modelRegistry.find(fromProvider, "claude-sonnet-4-5")!,
				persist: true,
				modelRegistry,
			}).session;

			await expect(created.switchSession(target.getSessionFile()!)).resolves.toBe(true);

			expect(created.model?.provider).toBe(toProvider);
			expect(archiveImages(created.messages)).toBe(frames);
		},
	);

	it.each([
		[TEMPORARY_MODEL_CHANGE_ROLE, [S46, S45]],
		// Ephemeral fallback restores list only the default model.
		[EPHEMERAL_MODEL_CHANGE_ROLE, [S45]],
	] as const)("lists restorable models for a %s last role", (role, expected) => {
		expect(getRestorableSessionModels({ default: S45, [role]: S46 }, role)).toEqual([...expected]);
	});
});
