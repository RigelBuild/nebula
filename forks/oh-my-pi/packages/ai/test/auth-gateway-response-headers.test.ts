<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import { afterEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { clearCustomApis } from "@oh-my-pi/pi-ai/api-registry";
import { bearerTokenAuthorizer, startAuthGateway } from "@oh-my-pi/pi-ai/auth-gateway";
import { AuthStorage } from "@oh-my-pi/pi-ai/auth-storage";
import { createMockModel, type MockModel, registerMockApi } from "@oh-my-pi/pi-ai/providers/mock";

interface GatewayHarness {
	url: string;
	mock: MockModel;
	close(): Promise<void>;
}

async function bootGateway(): Promise<GatewayHarness> {
	registerMockApi();
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gw-response-headers-"));
	const storage = await AuthStorage.create(path.join(dir, "auth.db"));
	storage.keys.setRuntime("openrouter", "test-key");
	const mock = createMockModel({ provider: "openrouter", id: "mock/header-model" });
	const handle = startAuthGateway({
		bind: "127.0.0.1:0",
		authorize: bearerTokenAuthorizer(["gw-test-token"]),
		storage,
		resolveModel: () => mock.model,
		version: "test",
	});
	return {
		url: handle.url,
		mock,
		close: async () => {
			await handle.close();
			storage.close();
			await fs.rm(dir, { recursive: true, force: true });
		},
	};
}

afterEach(() => {
	clearCustomApis();
=======
import { describe, expect, it } from "bun:test";
import { startMockGateway } from "./helpers/tai7";

const chat = (extra: object = {}) => ({
	model: "mock/header-model",
	messages: [{ role: "user", content: "hi" }],
	...extra,
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
});
const boot = () => startMockGateway({ provider: "openrouter", id: "mock/header-model" });

describe("auth-gateway diagnostic response headers", () => {
	it("non-streaming responses carry cost, model id, request id, and duration", async () => {
		await using gw = await boot();
		gw.mock.push({
			content: ["hello"],
			usage: { input: 10, output: 5, totalTokens: 15, cost: { input: 0.001, output: 0.0002, total: 0.0012 } },
		});
		const res = await gw.post("/v1/chat/completions", chat({ stream: false }));
		expect(res.status).toBe(200);
		expect(res.headers.get("x-litellm-response-cost")).toBe("0.0012");
		expect(res.headers.get("x-litellm-model-id")).toBe("mock/header-model");
		const duration = res.headers.get("x-litellm-response-duration-ms");
		expect(Number(duration)).toBeGreaterThanOrEqual(0);
		expect(res.headers.get("openai-processing-ms")).toBe(duration);
		const requestId = res.headers.get("x-request-id");
		expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
		expect(res.headers.get("request-id")).toBe(requestId);
	});

	it("streaming responses carry the model and request ids but no cost (unknown at header time)", async () => {
		await using gw = await boot();
		gw.mock.push({ content: ["hello"] });
		const res = await gw.post("/v1/chat/completions", chat({ stream: true }));
		expect(res.status).toBe(200);
		expect(res.headers.get("x-litellm-model-id")).toBe("mock/header-model");
		expect(res.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
		expect(res.headers.get("x-litellm-response-cost")).toBeNull();
		await res.text();
	});

	it("marks client-declared tools for execution outside the gateway", async () => {
		await using gw = await boot();
		gw.mock.push({ content: ["ok"] });
		const tools = [{ type: "function", function: { name: "send_message", parameters: { type: "object" } } }];
		expect((await gw.post("/v1/chat/completions", chat({ tools, stream: false }))).status).toBe(200);
		expect(gw.mock.calls[0]?.options?.cursorExternalToolExecutor).toBe(true);
	});
});

describe("auth-gateway caller header passthrough", () => {
	it("forwards allow-listed caller headers to the upstream provider call", async () => {
		const gw = await bootGateway();
		try {
			gw.mock.push({ content: ["ok"] });
			const res = await fetch(`${gw.url}/v1/chat/completions`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: "Bearer gw-test-token",
					"openai-organization": "org-test",
					"x-stainless-os": "Linux",
				},
				body: JSON.stringify({
					model: "mock/header-model",
					messages: [{ role: "user", content: "hi" }],
					stream: false,
				}),
			});
			expect(res.status).toBe(200);
			expect(gw.mock.calls[0]?.options?.headers).toMatchObject({
				"openai-organization": "org-test",
				"x-stainless-os": "Linux",
			});
		} finally {
			await gw.close();
		}
	});
});
