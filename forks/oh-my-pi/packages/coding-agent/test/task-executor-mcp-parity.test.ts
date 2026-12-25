import { expect, it, vi } from "bun:test";
import { INTENT_FIELD } from "@oh-my-pi/pi-wire";
import { TempDir } from "@oh-my-pi/pi-utils";
import type { CustomToolContext } from "../src/extensibility/custom-tools/types";
import type { ExtensionRunner } from "../src/extensibility/extensions/runner";
import type { RegisteredTool } from "../src/extensibility/extensions/types";
import { wrapRegisteredTool } from "../src/extensibility/extensions/wrapper";
import { MCPManager } from "../src/mcp/manager";
import { MCPTool } from "../src/mcp/tool-bridge";
import type { MCPServerConnection, MCPToolDefinition } from "../src/mcp/types";
import { customToolToDefinition } from "../src/sdk";
import { buildSystemPrompt, projectSystemPromptToolMetadata } from "../src/system-prompt";
import { createMCPProxyTools } from "../src/task/executor";
import { createMockConnection, createMockTransport } from "./mcp-test-utils";
import type { CustomTool } from "../src/extensibility/custom-tools/types";

type CapturedRequest = { method: string; params: Record<string, unknown> | undefined };

const unusedContext = {} as CustomToolContext;

/** Strict MCP tool: `additionalProperties:false`, one required + one optional field. */
const STRICT_TOOL: MCPToolDefinition = {
	name: "comment",
	description: "Post a comment",
	inputSchema: {
		type: "object",
		properties: {
			body: { type: "string" },
			optional: { type: "string" },
		},
		required: ["body"],
		additionalProperties: false,
	},
};

function createCapturedConnection(calls: CapturedRequest[]): MCPServerConnection {
	const transport = createMockTransport(
		new Map([["tools/call", [{ content: [{ type: "text", text: "ok" }] }]]]),
		(method, params) => calls.push({ method, params }),
	);
	return createMockConnection({ tools: {} }, transport);
}

function source(tool: MCPTool) {
	const manager = new MCPManager(process.cwd());
	const getTools = vi.spyOn(manager, "getTools").mockReturnValue([tool]);
	const [proxy] = createMCPProxyTools(manager, "child");
	if (!proxy?.execute) throw new Error("Missing proxy tool");
	return { proxy, getTools };
}

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	it("survives the custom-tool → definition bridge into the registered session tool", () => {
		const manager = new MCPManager(process.cwd());
		vi.spyOn(manager, "getTools").mockReturnValue([new MCPTool(createCapturedConnection([]), STRICT_TOOL)]);
		const [proxy] = createMCPProxyTools(manager, "child");
		if (!proxy) {
			expect.unreachable("no proxy tool created");
			return;
		}
		const definition = customToolToDefinition(proxy);
		expect(definition.strict).toBe(false);
		const adapter = wrapRegisteredTool(
			{ definition, extensionPath: "<sdk>" } as RegisteredTool,
			{ createContext: () => ({}) } as unknown as ExtensionRunner,
		);
		expect(adapter.strict).toBe(false);
	});

	it("forwards rejectUnknownRootKeys through the proxy, definition, and registered adapter", () => {
		const manager = new MCPManager(process.cwd());
		vi.spyOn(manager, "getTools").mockReturnValue([new MCPTool(createCapturedConnection([]), STRICT_TOOL)]);
		const [proxy] = createMCPProxyTools(manager, "child");
		if (!proxy) {
			expect.unreachable("no proxy tool created");
			return;
		}
		expect(proxy.rejectUnknownRootKeys).toBe(true);
		const definition = customToolToDefinition(proxy);
		expect(definition.rejectUnknownRootKeys).toBe(true);
		const adapter = wrapRegisteredTool(
			{ definition, extensionPath: "<sdk>" } as RegisteredTool,
			{ createContext: () => ({}) } as unknown as ExtensionRunner,
		);
		expect(adapter.rejectUnknownRootKeys).toBe(true);
	});
=======
function adapt(tool: CustomTool) {
	return wrapRegisteredTool(
		{ definition: customToolToDefinition(tool), extensionPath: "<sdk>" } as RegisteredTool,
		{ createContext: () => ({}), getNativeDelegationGuidance: () => "" } as unknown as ExtensionRunner,
	);
}

it("keeps MCP strict output disabled through the custom-tool registration bridge", () => {
	const { proxy } = source(new MCPTool(createCapturedConnection([]), STRICT_TOOL));
	expect(adapt(proxy).strict).toBe(false);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
});

it("preserves the skill catalog and URI guidance through the custom reader bridge", async () => {
	using dir = TempDir.createSync("pi-custom-reader-bridge-");
	const cwd = dir.path();
	const skillFile = dir.join("SKILL.md");
	await Bun.write(skillFile, "# Bridge Skill\n");
	const adapter = adapt({
		name: "skill-reader",
		label: "Skill Reader",
		description: "Read skills",
		parameters: { type: "object", properties: {} },
		readsSkillUris: true,
		async execute() {
			return { content: [{ type: "text", text: "ok" }] };
		},
	});
	const tools = projectSystemPromptToolMetadata(new Map([["skill-reader", adapter]]), { mode: "full" });
	const { systemPrompt } = await buildSystemPrompt({
		cwd,
		contextFiles: [],
		rules: [],
		tools,
		toolNames: ["skill-reader"],
		skills: [
			{ name: "bridge-skill", description: "Read via URI", filePath: skillFile, baseDir: cwd, source: "test" },
		],
		workspaceTree: { rootPath: cwd, rendered: "", truncated: false, totalLines: 0, agentsMdFiles: [] },
	});
	expect(systemPrompt.join("\n")).toContain("bridge-skill");
	expect(systemPrompt.join("\n")).toContain("skill://<name>");
});

function toolWithCalls(definition = STRICT_TOOL) {
	const calls: CapturedRequest[] = [];
	return { tool: new MCPTool(createCapturedConnection(calls), definition), calls };
}

it.each(["direct", "proxy"])("strips harness fields and empty placeholders on the %s path", async route => {
	const { tool, calls } = toolWithCalls();
	const target = route === "proxy" ? source(tool).proxy : tool;
	await target.execute!(
		"call-1",
		{ body: "x", optional: "", [INTENT_FIELD]: "js prelude" },
		undefined,
		unusedContext,
		undefined,
	);
	expect(calls).toEqual([{ method: "tools/call", params: { name: "comment", arguments: { body: "x" } } }]);
});

it("keeps the intent field through the proxy when the server declares it", async () => {
	const { tool, calls } = toolWithCalls({
		name: "echo",
		description: "Echo",
		inputSchema: { type: "object", properties: { i: { type: "string" } }, required: ["i"] },
	});
	await source(tool).proxy.execute!("call-1", { i: "hello" }, undefined, unusedContext, undefined);
	expect(calls).toEqual([{ method: "tools/call", params: { name: "echo", arguments: { i: "hello" } } }]);
});

it("honors a reconnect replacement of the captured source tool", async () => {
	const stale = toolWithCalls();
	const fresh = toolWithCalls();
	const { proxy, getTools } = source(stale.tool);
	getTools.mockReturnValue([fresh.tool]);
	await proxy.execute!("call-1", { body: "x" }, undefined, unusedContext, undefined);
	expect(fresh.calls).toEqual([{ method: "tools/call", params: { name: "comment", arguments: { body: "x" } } }]);
	expect(stale.calls).toEqual([]);
});
