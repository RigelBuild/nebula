import { describe, expect, it } from "bun:test";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { clearCustomApis } from "@oh-my-pi/pi-ai/api-registry";
import { bearerTokenAuthorizer, startAuthGateway } from "@oh-my-pi/pi-ai/auth-gateway";
import { AuthStorage } from "@oh-my-pi/pi-ai/auth-storage";
import { createMockModel, registerMockApi } from "@oh-my-pi/pi-ai/providers/mock";

describe("auth-gateway explicit OpenAI prompt cache controls", () => {
	it("rejects raw controls clearly and forwards the pi-native policy", async () => {
		registerMockApi();
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gw-openai-prompt-cache-"));
		const storage = await AuthStorage.create(path.join(dir, "auth.db"));
		storage.keys.setRuntime("mock", "test-key");
		const mock = createMockModel({
			provider: "mock",
			id: "gateway-prompt-cache",
			handler: () => ({ content: ["ok"] }),
		});
		const handle = startAuthGateway({
			bind: "127.0.0.1:0",
			authorize: bearerTokenAuthorizer(["gw-test-token"]),
			storage,
			resolveModel: () => mock.model,
			version: "test",
		});

		try {
			const chatResponse = await fetch(`${handle.url}/v1/chat/completions`, {
				method: "POST",
				headers: { "Content-Type": "application/json", Authorization: "Bearer gw-test-token" },
				body: JSON.stringify({
					model: "gateway-prompt-cache",
					messages: [{ role: "user", content: "hi" }],
					prompt_cache_options: { mode: "explicit", ttl: "30m" },
				}),
			});
			const chatBody = (await chatResponse.json()) as { error?: { type?: string; message?: string } };
			expect(chatResponse.status).toBe(400);
			expect(chatBody.error).toEqual({
				type: "invalid_request_error",
				message:
					"openai-chat: prompt_cache_options and prompt_cache_breakpoint are unsupported by this auth-gateway route; use /v1/pi/stream with options.promptCache instead",
			});

			const responsesResponse = await fetch(`${handle.url}/v1/responses`, {
				method: "POST",
				headers: { "Content-Type": "application/json", Authorization: "Bearer gw-test-token" },
				body: JSON.stringify({
					model: "gateway-prompt-cache",
=======
import { startMockGateway } from "./helpers/tai7";

const unsupported = (wire: string) => ({
	type: "invalid_request_error",
	message: `${wire}: prompt_cache_options and prompt_cache_breakpoint are unsupported by this auth-gateway route; use /v1/pi/stream with options.promptCache instead`,
});
const breakpoint = { prompt_cache_breakpoint: { mode: "explicit" } };

describe("auth-gateway explicit OpenAI prompt cache controls", () => {
	it("rejects raw controls clearly and forwards the pi-native policy", async () => {
		await using gw = await startMockGateway({ id: "gateway-prompt-cache", handler: () => ({ content: ["ok"] }) });
		const rejected: Array<[route: string, body: object, wire: string]> = [
			[
				"/v1/chat/completions",
				{ messages: [{ role: "user", content: "hi" }], prompt_cache_options: { mode: "explicit", ttl: "30m" } },
				"openai-chat",
			],
			[
				"/v1/responses",
				{ input: [{ role: "user", content: [{ type: "input_text", text: "hi", ...breakpoint }] }] },
				"openai-responses",
			],
			[
				"/v1/responses",
				{
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
					input: [
						{ type: "function_call", call_id: "call_1", name: "lookup", arguments: "{}" },
						{
							type: "function_call_output",
							call_id: "call_1",
							output: [{ type: "input_text", text: "done", ...breakpoint }],
						},
					],
				},
				"openai-responses",
			],
		];
		for (const [route, body, wire] of rejected) {
			const response = await gw.post(route, { model: "gateway-prompt-cache", ...body });
			expect(response.status).toBe(400);
			expect(await response.json()).toEqual({ error: unsupported(wire) });
		}

		const promptCache = { mode: "explicit", ttl: "30m", breakpoint: "none" } as const;
		const piResponse = await gw.post("/v1/pi/stream", {
			modelId: "gateway-prompt-cache",
			context: { messages: [{ role: "user", content: "hi", timestamp: 0 }] },
			options: { promptCache },
			stream: false,
		});
		expect(piResponse.status).toBe(200);
		expect(gw.mock.calls).toHaveLength(1);
		expect(gw.mock.calls[0]?.options?.promptCache).toEqual(promptCache);
	});
});
