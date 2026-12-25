import { expect, it } from "bun:test";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { ModelRegistry } from "@oh-my-pi/pi-coding-agent/config/model-registry";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { cfgTtsrEnabled } from "@oh-my-pi/pi-coding-agent/export/ttsr-settings";
import { cfgInterruptMode, cfgSteeringMode } from "@oh-my-pi/pi-coding-agent/modes/settings";
import { createAgentSession, discoverAuthStorage } from "@oh-my-pi/pi-coding-agent/sdk";
import { cfgToolsFormat } from "@oh-my-pi/pi-coding-agent/session/context-settings";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import * as cfg from "@oh-my-pi/pi-coding-agent/session/settings";
import { TempDir } from "@oh-my-pi/pi-utils";

const TREE_MARKER = "live-settings-tree-marker/";

it("applies code-driven settings to the running agent and rebuilds the prompt once per batch", async () => {
	using dir = TempDir.createSync("pi-live-settings-");
	const modelRegistry = new ModelRegistry(await discoverAuthStorage(dir.path()));
	const settings = Settings.isolated();
	let builds = 0;
	const { session: live } = await createAgentSession({
		cwd: dir.path(),
		agentDir: dir.path(),
		modelRegistry,
		sessionManager: SessionManager.inMemory(),
		settings,
		model: getBundledModel("openai", "gpt-4o-mini"),
		disableExtensionDiscovery: true,
		skills: [],
		contextFiles: [],
		promptTemplates: [],
		slashCommands: [],
		enableMCP: false,
		enableLsp: false,
		rules: [],
		workspaceTree: {
			rootPath: dir.path(),
			rendered: TREE_MARKER,
			truncated: false,
			totalLines: 1,
			agentsMdFiles: [],
		},
		systemPrompt: defaultPrompt => {
			builds++;
			return defaultPrompt;
		},
	});
	// Watches apply on the next microtask; prompt rebuilds then serialize on the tool-registry mutation queue.
	const drain = async () => {
		await Promise.resolve();
		await live.runToolRegistryMutation(async () => {});
	};
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c

	it("applies settings changed through code to the running agent without a UI", async () => {
		const settings = Settings.isolated();
		const live = await start(settings);
		const initialTierEntries = live.sessionManager
			.getBranch()
			.filter(entry => entry.type === "service_tier_change").length;

		cfgTemperature.set(settings, 0.2);
		cfgTopP.set(settings, -1);
=======
	try {
		cfg.cfgTemperature.set(settings, 0.2);
		cfg.cfgTopP.set(settings, -1);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		cfgSteeringMode.set(settings, "all");
		cfgInterruptMode.set(settings, "wait");
		cfg.cfgOmitThinking.set(settings, true);
		cfg.cfgTierOpenai.set(settings, "priority");
		await Promise.resolve();
		expect(live.agent.temperature).toBe(0.2);
		expect(live.agent.topP).toBeUndefined();
		expect(live.steeringMode).toBe("all");
		expect(live.interruptMode).toBe("wait");
		expect(live.agent.hideThinkingSummary).toBe(true);
		expect(live.serviceTierByFamily.openai).toBe("priority");
		// The watch records exactly one change after the initial session tier entry.
		const tierEntries = live.sessionManager.getBranch().filter(entry => entry.type === "service_tier_change");
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		expect(tierEntries).toHaveLength(initialTierEntries + 1);
	});
=======
		expect(tierEntries).toHaveLength(1);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

		await drain();
		const initial = live.systemPrompt.join("\n");
		expect(initial).not.toContain(TREE_MARKER);
		builds = 0;
		cfg.cfgPersonality.set(settings, "none");
		await drain();
		expect(builds).toBe(1);
		const afterPersonality = live.systemPrompt.join("\n");
		expect(afterPersonality).not.toBe(initial);

		cfg.cfgIncludeWorkspaceTree.set(settings, true);
		cfgTtsrEnabled.set(settings, false);
		cfgToolsFormat.set(settings, "glm");
		await drain();
		expect(builds).toBe(2);
		expect(live.systemPrompt.join("\n")).not.toBe(afterPersonality);
		expect(live.systemPrompt.join("\n")).toContain(TREE_MARKER);
	} finally {
		await live.dispose();
		// The discovered auth DB lives in dir; Windows cannot delete it while open.
		modelRegistry.authStorage.close();
	}
});
