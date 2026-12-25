import { describe, expect, test } from "bun:test";
import { Effort } from "@oh-my-pi/pi-ai";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { parseAgentFields } from "@oh-my-pi/pi-coding-agent/discovery/helpers";
import { AUTO_THINKING } from "@oh-my-pi/pi-coding-agent/thinking/levels";
import { resolveBuiltinToolPlan } from "@oh-my-pi/pi-coding-agent/tools";

const parse = (fields: Record<string, unknown>) => parseAgentFields({ name: "agent", description: "desc", ...fields });

describe("parseAgentFields", () => {
	test.each(["main", " Main ", "sub", " Sub "])("rejects the reserved agent name %p", name => {
		expect(parseAgentFields({ name, description: "desc" })).toBeNull();
	});

	test.each<[string, Record<string, unknown>, unknown]>([
		["blocking", { blocking: true }, true],
		["blocking", { blocking: "false" }, false],
		["blocking", { blocking: "sometimes" }, undefined],
		["thinkingLevel", { thinking: "medium" }, Effort.Medium],
		["thinkingLevel", { thinking: "minimal", thinkingLevel: Effort.High }, Effort.High],
		["thinkingLevel", { thinkingLevel: "auto" }, AUTO_THINKING],
		["thinkingLevel", { thinkingLevel: "turbo" }, undefined],
		["tools", {}, undefined],
		["tools", { tools: null }, undefined],
		["tools", { tools: [] }, []],
		// Malformed declarations become an empty built-in allowlist, never the defaults.
		["tools", { tools: "" }, []],
		["tools", { tools: 42 }, []],
		["tools", { tools: [1, 2] }, []],
		["tools", { tools: [1, "Read", true, "Search"] }, ["read", "grep"]],
		["tools", { tools: ["Find", "Glob", "Search", "Grep"] }, ["find", "glob", "grep"]],
		// `mcp`: absent/`*`/`true` inherit every server; `none`/`false`/`[]` none; malformed grants none, never all.
		["mcp", {}, undefined],
		["mcp", { mcp: "*" }, undefined],
		["mcp", { mcp: true }, undefined],
		["mcp", { mcp: "none" }, []],
		["mcp", { mcp: false }, []],
		["mcp", { mcp: [] }, []],
		["mcp", { mcp: null }, []],
		["mcp", { mcp: 42 }, []],
		["mcp", { mcp: "jira, github" }, ["jira", "github"]],
		["mcp", { mcp: [" jira ", 1, "github"] }, ["jira", "github"]],
		["autoloadSkills", { autoloadSkills: ["skill-a", "skill-b"] }, ["skill-a", "skill-b"]],
		["autoloadSkills", { autoloadSkills: "skill-a, skill-b" }, ["skill-a", "skill-b"]],
		["autoloadSkills", { autoloadSkills: [] }, undefined],
		["autoloadSkills", {}, undefined],
		// Only an absent or null `skills` inherits every parent skill; any other declaration is an allowlist.
		["skills", {}, undefined],
		["skills", { skills: null }, undefined],
		["skills", { skills: [] }, []],
		["skills", { skills: "" }, []],
		["skills", { skills: 42 }, []],
		["skills", { skills: [" review-* ", 1, "lint"] }, ["review-*", "lint"]],
		["skills", { skills: "review-*, lint" }, ["review-*", "lint"]],
		["readSummarize", { readSummarize: false }, false],
		["readSummarize", { readSummarize: true }, true],
		["readSummarize", { readSummarize: "false" }, false],
		["readSummarize", { readSummarize: "nope" }, undefined],
		["readSummarize", {}, undefined],
		["memory", { memory: false }, false],
		["memory", { memory: "false" }, false],
		["memory", {}, undefined],
		["prewalk", { prewalk: true }, true],
		["prewalk", { prewalk: "false" }, false],
		["prewalk", { prewalk: " @smol " }, "@smol"],
		["prewalk", { prewalk: "openai/gpt-5-mini" }, "openai/gpt-5-mini"],
		["prewalk", { prewalk: "  " }, undefined],
		["prewalk", {}, undefined],
		["advisor", { advisor: false }, false],
		["advisor", { advisor: "true" }, true],
		["advisor", { advisor: " moonshot/k3 " }, "moonshot/k3"],
		["advisor", { advisor: "@smol:high" }, "@smol:high"],
		["advisor", { advisor: "  " }, undefined],
		["advisor", {}, undefined],
	])("%s from %j → %j", (key, fields, expected) => {
		const parsed = parse(fields);
		if (!parsed) throw new Error("agent fields did not parse");
		expect(parsed[key as keyof typeof parsed]).toEqual(expected);
	});

	test("gives a malformed tools declaration only the required child yield tool, not default built-ins", async () => {
		const plan = await resolveBuiltinToolPlan(
			{
				cwd: "/tmp",
				hasUI: false,
				getSessionFile: () => null,
				getSessionSpawns: () => "",
				settings: Settings.isolated(),
				taskDepth: 1,
				requireYieldTool: true,
				enableLsp: false,
				skipPythonPreflight: true,
			},
			parse({ tools: 42 })?.tools,
		);
		expect(plan.names).toEqual(["yield"]);
	});
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c

	test("treats wildcard tool declarations as unrestricted", () => {
		expect(parseAgentFields({ name: "scout", description: "desc", tools: "*" })?.tools).toBeUndefined();
		expect(parseAgentFields({ name: "scout", description: "desc", tools: ["*"] })?.tools).toBeUndefined();
		expect(parseAgentFields({ name: "scout", description: "desc", tools: "read, *" })?.tools).toBeUndefined();
	});

	test("infers spawns from task in a real tool list", () => {
		expect(parseAgentFields({ name: "scout", description: "desc", tools: ["task", "read"] })?.spawns).toBe("*");
	});

	test("maps legacy search alias to grep and keeps find canonical", () => {
		const fields = parseAgentFields({
			name: "reviewer",
			description: "desc",
			tools: ["Find", "Glob", "Search", "Grep"],
		});

		expect(fields?.tools).toEqual(["find", "glob", "grep"]);
	});

	test("parses autoloadSkills from array frontmatter", () => {
		const fields = parseAgentFields({
			name: "oracle",
			description: "desc",
			autoloadSkills: ["user-created-skill-a", "user-created-skill-b"],
		});

		expect(fields).toBeDefined();
		expect(fields?.autoloadSkills).toEqual(["user-created-skill-a", "user-created-skill-b"]);
	});

	test("parses autoloadSkills from CSV string", () => {
		const fields = parseAgentFields({
			name: "oracle",
			description: "desc",
			autoloadSkills: "user-created-skill-a, user-created-skill-b",
		});

		expect(fields).toBeDefined();
		expect(fields?.autoloadSkills).toEqual(["user-created-skill-a", "user-created-skill-b"]);
	});

	test("returns undefined autoloadSkills when field absent", () => {
		const fields = parseAgentFields({
			name: "oracle",
			description: "desc",
		});

		expect(fields).toBeDefined();
		expect(fields?.autoloadSkills).toBeUndefined();
	});

	test("returns undefined autoloadSkills for empty array", () => {
		const fields = parseAgentFields({
			name: "oracle",
			description: "desc",
			autoloadSkills: [],
		});

		expect(fields).toBeDefined();
		expect(fields?.autoloadSkills).toBeUndefined();
	});

	test("parses skills allowlist from array frontmatter", () => {
		expect(parseAgentFields({ name: "oracle", description: "desc", skills: ["a", "b"] })?.skills).toEqual(["a", "b"]);
	});

	test("parses skills allowlist from CSV string and trims entries", () => {
		expect(parseAgentFields({ name: "oracle", description: "desc", skills: "a, b" })?.skills).toEqual(["a", "b"]);
	});

	test("returns undefined skills allowlist when field absent or null", () => {
		expect(parseAgentFields({ name: "oracle", description: "desc" })?.skills).toBeUndefined();
		expect(parseAgentFields({ name: "oracle", description: "desc", skills: null })?.skills).toBeUndefined();
	});

	test("keeps an explicitly empty skills allowlist distinct from an absent one", () => {
		expect(parseAgentFields({ name: "oracle", description: "desc", skills: [] })?.skills).toEqual([]);
		expect(parseAgentFields({ name: "oracle", description: "desc", skills: "" })?.skills).toEqual([]);
	});

	test.each([
		["non-string scalar", 1],
		["object", {}],
		["boolean", true],
		["non-string array", [1]],
	])("treats a malformed %s skills value as an empty allowlist that advertises none", (_label, skills) => {
		expect(parseAgentFields({ name: "oracle", description: "desc", skills })?.skills).toEqual([]);
	});

	test("keeps string entries in a mixed skills array and drops the rest", () => {
		expect(parseAgentFields({ name: "oracle", description: "desc", skills: ["a", 1] })?.skills).toEqual(["a"]);
	});

	test("parses readSummarize from boolean frontmatter", () => {
		expect(parseAgentFields({ name: "scout", description: "desc", readSummarize: false })?.readSummarize).toBe(false);
		expect(parseAgentFields({ name: "scout", description: "desc", readSummarize: true })?.readSummarize).toBe(true);
	});

	test("parses readSummarize from string frontmatter", () => {
		expect(parseAgentFields({ name: "scout", description: "desc", readSummarize: "false" })?.readSummarize).toBe(
			false,
		);
	});

	test("ignores invalid readSummarize values", () => {
		expect(
			parseAgentFields({ name: "scout", description: "desc", readSummarize: "nope" })?.readSummarize,
		).toBeUndefined();
	});

	test("returns undefined readSummarize when field absent", () => {
		expect(parseAgentFields({ name: "scout", description: "desc" })?.readSummarize).toBeUndefined();
	});
	test("parses prewalk from boolean frontmatter", () => {
		expect(parseAgentFields({ name: "worker", description: "desc", prewalk: true })?.prewalk).toBe(true);
		expect(parseAgentFields({ name: "worker", description: "desc", prewalk: false })?.prewalk).toBe(false);
	});

	test("parses prewalk boolean strings as booleans", () => {
		expect(parseAgentFields({ name: "worker", description: "desc", prewalk: "true" })?.prewalk).toBe(true);
		expect(parseAgentFields({ name: "worker", description: "desc", prewalk: "false" })?.prewalk).toBe(false);
	});

	test("parses prewalk model pattern strings", () => {
		expect(parseAgentFields({ name: "worker", description: "desc", prewalk: " @smol " })?.prewalk).toBe("@smol");
		expect(parseAgentFields({ name: "worker", description: "desc", prewalk: "openai/gpt-5-mini" })?.prewalk).toBe(
			"openai/gpt-5-mini",
		);
	});

	test("ignores empty and absent prewalk values", () => {
		expect(parseAgentFields({ name: "worker", description: "desc", prewalk: "  " })?.prewalk).toBeUndefined();
		expect(parseAgentFields({ name: "worker", description: "desc" })?.prewalk).toBeUndefined();
	});
	test("parses advisor from boolean frontmatter and boolean strings", () => {
		expect(parseAgentFields({ name: "worker", description: "desc", advisor: true })?.advisor).toBe(true);
		expect(parseAgentFields({ name: "worker", description: "desc", advisor: false })?.advisor).toBe(false);
		expect(parseAgentFields({ name: "worker", description: "desc", advisor: "true" })?.advisor).toBe(true);
		expect(parseAgentFields({ name: "worker", description: "desc", advisor: "false" })?.advisor).toBe(false);
	});

	test("parses advisor model pattern strings and ignores empty/absent values", () => {
		expect(parseAgentFields({ name: "worker", description: "desc", advisor: " moonshot/k3 " })?.advisor).toBe(
			"moonshot/k3",
		);
		expect(parseAgentFields({ name: "worker", description: "desc", advisor: "@smol:high" })?.advisor).toBe(
			"@smol:high",
		);
		expect(parseAgentFields({ name: "worker", description: "desc", advisor: "  " })?.advisor).toBeUndefined();
		expect(parseAgentFields({ name: "worker", description: "desc" })?.advisor).toBeUndefined();
	});
=======
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
});
