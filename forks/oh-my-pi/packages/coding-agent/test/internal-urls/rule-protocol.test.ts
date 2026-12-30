import { afterEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { getCapability } from "@oh-my-pi/pi-coding-agent/capability";
import type { Rule } from "@oh-my-pi/pi-coding-agent/capability/rule";
import { resetActiveRulesForTests, ruleCapability, setActiveRules } from "@oh-my-pi/pi-coding-agent/capability/rule";
import type { LoadContext } from "@oh-my-pi/pi-coding-agent/capability/types";
import type { InternalUrl } from "@oh-my-pi/pi-coding-agent/internal-urls/types";
import { RuleProtocolHandler } from "@oh-my-pi/pi-coding-agent/internal-urls/rule-protocol";
import "@oh-my-pi/pi-coding-agent/discovery";

async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "rule-protocol-"));
	try {
		return await fn(dir);
	} finally {
		await fs.rm(dir, { recursive: true, force: true });
	}
}

async function loadNativeRule(dir: string, name: string): Promise<Rule> {
	const projectDir = path.join(dir, "project");
	const home = path.join(dir, "home");
	const agentDir = path.join(home, ".omp", "agent");
	const rulePath = path.join(projectDir, ".omp", "rules", `${name}.md`);
	await fs.mkdir(path.dirname(rulePath), { recursive: true });
	await fs.mkdir(agentDir, { recursive: true });
	await fs.writeFile(rulePath, "---\ndescription: rule reload test\n---\nold body\n");
	const context: LoadContext = { cwd: projectDir, home, repoRoot: projectDir, agentDir };
	const native = getCapability<Rule>(ruleCapability.id)?.providers.find(provider => provider.id === "native");
	if (!native) throw new Error("native rules provider missing");
	const result = await native.load(context);
	const rule = result.items.find(item => item.name === name);
	if (!rule) throw new Error("loaded native rule missing");
	return rule;
}

function makeRule(name: string, content: string): Rule {
	return {
		name,
		path: `/tmp/${name}.md`,
		content,
		_source: { provider: "test", providerName: "test", path: `/tmp/${name}.md`, level: "user" },
	};
}

function ruleUrl(name: string): InternalUrl {
	return Object.assign(new URL(`rule://${name}`), { rawHost: name }) as InternalUrl;
}

describe("RuleProtocolHandler", () => {
	afterEach(() => {
		resetActiveRulesForTests();
	});

	it("resolves a rule scoped only to a subagent that never touched the main session's global snapshot", async () => {
		// The main session's rule bucketing (setActiveRules) never included this
		// rule because it is `agents: [scout]`-scoped; only the scout's own
		// context carries it. A subagent must still be able to read its own
		// `rule://<name>` even though the process-global snapshot excludes it —
		// see PR #10624 (persisted-agents/sdk.ts scoping).
		setActiveRules([makeRule("main-only", "main body")]);
		const scoutRules = [makeRule("scout-only", "scout body")];

		const resource = await new RuleProtocolHandler().resolve(ruleUrl("scout-only"), { rules: scoutRules });
		expect(resource.content.trim()).toBe("scout body");
	});

	it("does not leak a subagent's scoped rule into a caller resolving without that context", async () => {
		setActiveRules([makeRule("main-only", "main body")]);

		await expect(new RuleProtocolHandler().resolve(ruleUrl("scout-only"))).rejects.toThrow("Unknown rule");
	});

	it("falls back to the process-global snapshot when no context rules are supplied", async () => {
		setActiveRules([makeRule("legacy", "legacy body")]);

		const resource = await new RuleProtocolHandler().resolve(ruleUrl("legacy"));
		expect(resource.content.trim()).toBe("legacy body");
	});

	it("completes against the caller's scoped rule set instead of the global snapshot", async () => {
		setActiveRules([makeRule("main-only", "main body")]);
		const scoutRules = [makeRule("scout-only", "scout body")];

		const completions = await new RuleProtocolHandler().complete(undefined, { rules: scoutRules });
		expect(completions.map(c => c.value)).toEqual(["scout-only"]);
	});

	it("reads the edited body of a rule loaded by the native provider", async () => {
		await withTempDir(async dir => {
			const ruleName = "live-rule";
			const rule = await loadNativeRule(dir, ruleName);
			expect(rule.content).toBe("old body");
			setActiveRules([rule]);
			await fs.writeFile(rule.path, "---\ndescription: rule reload test\n---\nnew body\n");

			const resource = await new RuleProtocolHandler().resolve(ruleUrl(ruleName));

			expect(resource.content).toBe("new body");
			expect(resource.size).toBe(Buffer.byteLength("new body", "utf-8"));
		});
	});

	it("falls back to the loaded content when a rule file has been deleted", async () => {
		await withTempDir(async dir => {
			const ruleName = "deleted-rule";
			const rule = await loadNativeRule(dir, ruleName);
			setActiveRules([rule]);
			await fs.rm(rule.path);

			const resource = await new RuleProtocolHandler().resolve(ruleUrl(ruleName));

			expect(resource.content).toBe("old body");
			expect(resource.size).toBe(Buffer.byteLength("old body", "utf-8"));
		});
	});
});
