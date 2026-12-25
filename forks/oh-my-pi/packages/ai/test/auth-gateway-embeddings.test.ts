import { afterEach, describe, expect, it, vi } from "bun:test";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { bearerTokenAuthorizer, startAuthGateway } from "@oh-my-pi/pi-ai/auth-gateway";
import type { AuthGatewayServerHandle } from "@oh-my-pi/pi-ai/auth-gateway/types";
import { AuthStorage } from "@oh-my-pi/pi-ai/auth-storage";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import type { Api, FetchImpl, Model, ModelSpec } from "@oh-my-pi/pi-catalog/types";
import type { GatewayUsageEvent } from "@oh-my-pi/pi-ai/auth-gateway";
import { ProviderHttpError } from "@oh-my-pi/pi-ai/error";
=======
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import type { Api, Model, ModelSpec } from "@oh-my-pi/pi-catalog/types";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
import { logger } from "@oh-my-pi/pi-utils";
import { type Gateway, startGateway } from "./helpers/tai7";

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
interface UpstreamRequest {
	url: string;
	authorization: string | null;
	body: unknown;
}

interface Harness {
	url: string;
	storage: AuthStorage;
	upstream: UpstreamRequest[];
	attemptedKeys: Array<string | null>;
	handle: AuthGatewayServerHandle;
	dir: string;
	events: GatewayUsageEvent[];
}

function embeddingModel(
	provider: string,
	id: string,
	api: Api = "openai-embeddings",
	baseUrl = provider === "openrouter" ? "https://openrouter.ai/api/v1" : "https://api.openai.com/v1",
): Model<Api> {
	return buildModel({
=======
const embeddingModel = (provider: string, id: string, api: Api = "openai-embeddings"): Model<Api> =>
	buildModel({
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		id,
		name: id,
		api,
		provider,
		baseUrl: provider === "openrouter" ? "https://openrouter.ai/api/v1" : "https://api.openai.com/v1",
		reasoning: false,
		input: ["text"],
		cost: { input: 0.02, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 8192,
		maxTokens: null,
		kind: "embedding",
		supportsTools: false,
	} satisfies ModelSpec<Api>);

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
async function boot({
	apiKeys,
	trustProxyHeaders = false,
	firstKeyError = new ProviderHttpError("expired credential", 401),
}: { apiKeys?: readonly string[]; trustProxyHeaders?: boolean; firstKeyError?: Error } = {}): Promise<Harness> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gw-embeddings-"));
	const storage = await AuthStorage.create(path.join(dir, "auth.db"));
	if (apiKeys) {
		await storage.credentials.set(
			"openai",
			apiKeys.map(key => ({ type: "api_key", key })),
		);
	} else {
		storage.keys.setRuntime("openai", "openai-secret");
	}
	storage.keys.setRuntime("openrouter", "openrouter-secret");
	const direct = embeddingModel("openai", "text-embedding-3-small");
	const routed = embeddingModel("openrouter", "qwen/qwen3-embedding-8b");
	const wrongApi = embeddingModel("openai", "gpt-5.5", "openai-responses");
	const upstream: UpstreamRequest[] = [];
	const events: GatewayUsageEvent[] = [];
	const attemptedKeys: Array<string | null> = [];
	const fetchImpl: FetchImpl = async (input, init) => {
		const authorization = new Headers(init?.headers).get("authorization");
		attemptedKeys.push(authorization);
		if (apiKeys && authorization === "Bearer key-one") throw firstKeyError;
		const body: unknown = JSON.parse(String(init?.body));
		upstream.push({ url: String(input), authorization, body });
		if (body && typeof body === "object" && Reflect.get(body, "encoding_format") === "base64") {
			return Response.json({
				object: "list",
				data: [{ object: "embedding", index: 0, embedding: "AACAPwAAAEA=" }],
				model: "qwen/qwen3-embedding-8b",
				usage: { prompt_tokens: 4, total_tokens: 4, cost: 0.00000004 },
			});
		}
		return Response.json({
			object: "list",
			data: [{ object: "embedding", index: 0, embedding: [0.125, -0.25, 0.5] }],
			model: "text-embedding-3-small",
			usage: { prompt_tokens: 5, total_tokens: 5 },
		});
	};
	const handle = startAuthGateway({
		bind: "127.0.0.1:0",
		authorize: bearerTokenAuthorizer(["gw-token"]),
		trustProxyHeaders,
		storage,
		resolveModel: id => {
			if (id === direct.id || id === `openai/${direct.id}`) return direct;
			if (id === routed.id || id === `openrouter/${routed.id}`) return routed;
			if (id === wrongApi.id || id === `openai/${wrongApi.id}`) return wrongApi;
			return undefined;
		},
		version: "test",
		fetch: fetchImpl,
		onUsage: event => {
			events.push(event);
		},
	});
	return { url: handle.url, storage, upstream, attemptedKeys, handle, dir, events };
}

async function close(harness: Harness | undefined): Promise<void> {
	if (!harness) return;
	await harness.handle.close();
	harness.storage.close();
	await fs.rm(harness.dir, { recursive: true, force: true });
}

const HEADERS = { Authorization: "Bearer gw-token", "Content-Type": "application/json" };
=======
const FLOAT_ANSWER = {
	object: "list",
	data: [{ object: "embedding", index: 0, embedding: [0.125, -0.25, 0.5] }],
	usage: { prompt_tokens: 5, total_tokens: 5 },
};
const BASE64_ANSWER = {
	object: "list",
	data: [{ object: "embedding", index: 0, embedding: "AACAPwAAAEA=" }],
	usage: { prompt_tokens: 4, total_tokens: 4, cost: 0.00000004 },
};
const HELLO = { model: "openai/text-embedding-3-small", input: "hello" };
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

describe("auth-gateway POST /v1/embeddings", () => {
	let gw: Gateway | undefined;
	afterEach(async () => {
		vi.restoreAllMocks();
		await gw?.close();
		gw = undefined;
	});
	const boot = async (trustProxyHeaders = false) => {
		gw = await startGateway({
			trustProxyHeaders,
			keys: { openai: "openai-secret", openrouter: "openrouter-secret" },
			models: [
				embeddingModel("openai", "text-embedding-3-small"),
				embeddingModel("openrouter", "qwen/qwen3-embedding-8b"),
				embeddingModel("openai", "gpt-5.5", "openai-responses"),
			],
			upstream: call =>
				(call.json as { encoding_format?: string }).encoding_format === "base64"
					? Response.json({ ...BASE64_ANSWER, model: "qwen/qwen3-embedding-8b" })
					: Response.json({ ...FLOAT_ANSWER, model: "text-embedding-3-small" }),
		});
		return gw;
	};
	/** Collects log events with one of `messages` until the returned dispose runs. */
	const captureLogs = (...messages: string[]) => {
		const events: logger.LogEvent[] = [];
		const dispose = logger.registerLogSink(event => {
			if (messages.includes(event.message)) events.push(event);
		});
		return { events, dispose };
	};

	it.each([
		{
			name: "forwards OpenAI float requests and records calculated usage",
			body: {
				model: "openai/text-embedding-3-small",
				input: "hello embeddings",
				encoding_format: "float",
				dimensions: 3,
				user: "test-user",
			},
			answer: FLOAT_ANSWER,
			upstream: { url: "https://api.openai.com/v1/embeddings", auth: "Bearer openai-secret" },
			observed: { provider: "openai", model: "text-embedding-3-small", costUsd: 0.0000001 },
		},
		{
			name: "passes OpenRouter base64 embeddings and provider-reported cost through",
			body: { model: "openrouter/qwen/qwen3-embedding-8b", input: [[101, 202, 303]], encoding_format: "base64" },
			answer: BASE64_ANSWER,
			upstream: { url: "https://openrouter.ai/api/v1/embeddings", auth: "Bearer openrouter-secret" },
			observed: { provider: "openrouter", model: "qwen/qwen3-embedding-8b", costUsd: 0.00000004 },
		},
	])("$name", async ({ body, answer, upstream, observed }) => {
		const harness = await boot();
		const recorded: object[] = [];
		vi.spyOn(harness.storage.usage, "observe").mockImplementation(entry => recorded.push(entry));
		const response = await harness.post("/v1/embeddings", body, { "x-omp-app": "vector-client" });

		expect(response.status).toBe(200);
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		expect(await response.json()).toEqual({
			object: "list",
			data: [{ object: "embedding", index: 0, embedding: [0.125, -0.25, 0.5] }],
			model: "openai/text-embedding-3-small",
			usage: { prompt_tokens: 5, total_tokens: 5 },
		});
		expect(harness.upstream).toEqual([
			{
				url: "https://api.openai.com/v1/embeddings",
				authorization: "Bearer openai-secret",
				body: {
					model: "text-embedding-3-small",
					input: "hello embeddings",
					encoding_format: "float",
					dimensions: 3,
					user: "test-user",
				},
			},
		]);
		expect(observed).toHaveLength(1);
		expect(observed[0]).toMatchObject({
			provider: "openai",
			model: "text-embedding-3-small",
			costUsd: 0.0000001,
			client: { app: "vector-client" },
		});
		expect(harness.events).toHaveLength(1);
		expect(harness.events[0]).toMatchObject({
			requestId: response.headers.get("x-request-id"),
			provider: "openai",
			model: "text-embedding-3-small",
			outcome: "ok",
		});
	});
	it("attributes usage to the runtime API key account", async () => {
		harness = await boot();
		const response = await fetch(`${harness.url}/v1/embeddings`, {
			method: "POST",
			headers: HEADERS,
			body: JSON.stringify({ model: "openai/text-embedding-3-small", input: "account attribution" }),
		});
		expect(response.status).toBe(200);
		expect(harness.events).toHaveLength(1);
		expect(harness.events[0]?.account).toBe(`key:${Bun.hash("openai-secret").toString(36)}`);
	});

	it("attributes rotated usage to the key that served the embedding", async () => {
		harness = await boot({ apiKeys: ["key-one", "key-two"] });
		const secondCredential = harness.storage.credentials
			.list("openai")
			.find(row => row.credential.type === "api_key" && row.credential.key === "key-two");
		if (!secondCredential) throw new Error("expected key-two credential row");
		const response = await fetch(`${harness.url}/v1/embeddings`, {
			method: "POST",
			headers: HEADERS,
			body: JSON.stringify({ model: "openai/text-embedding-3-small", input: "rotate key" }),
		});
		expect(harness.attemptedKeys).toEqual(["Bearer key-one", "Bearer key-two"]);
		expect(response.status).toBe(200);
		expect(harness.events).toHaveLength(1);
		expect(harness.events[0]?.account).toBe(`credential:${secondCredential.id}`);
	});

	it("attributes rotated usage to the stored row of the key that served the embedding", async () => {
		harness = await boot({ apiKeys: ["key-one", "key-two"] });
		const ids = new Map(
			harness.storage.credentials
				.list("openai")
				.flatMap(row => (row.credential.type === "api_key" ? [[row.credential.key, row.id] as const] : [])),
		);
		const observed: Array<{ credentialId?: number }> = [];
		vi.spyOn(harness.storage.usage, "observe").mockImplementation(entry => observed.push(entry));
		const response = await fetch(`${harness.url}/v1/embeddings`, {
			method: "POST",
			headers: HEADERS,
			body: JSON.stringify({ model: "openai/text-embedding-3-small", input: "rotate key" }),
		});
		expect(response.status).toBe(200);
		expect(ids.get("key-two")).toBeNumber();
		expect(harness.events[0]?.credentialId).toBe(ids.get("key-two"));
		expect(observed).toEqual([expect.objectContaining({ credentialId: ids.get("key-two") })]);
	});

	it("records the rotated-away attempt's failure against its own row, once", async () => {
		harness = await boot({ apiKeys: ["key-one", "key-two"] });
		const ids = new Map(
			harness.storage.credentials
				.list("openai")
				.flatMap(row => (row.credential.type === "api_key" ? [[row.credential.key, row.id] as const] : [])),
		);
		const observed: Array<{ credentialId?: number; outcome?: string }> = [];
		const outcomes: Array<{ credentialId: number; outcome: string; requests: number }> = [];
		vi.spyOn(harness.storage.usage, "observe").mockImplementation(entry => observed.push(entry));
		vi.spyOn(harness.storage.usage, "observeOutcome").mockImplementation(outcome => outcomes.push(outcome));
		const response = await fetch(`${harness.url}/v1/embeddings`, {
			method: "POST",
			headers: HEADERS,
			body: JSON.stringify({ model: "openai/text-embedding-3-small", input: "rotate key" }),
		});
		expect(response.status).toBe(200);
		// key-one's 401 drives both the refresh and the rotate step but counts once.
		expect(outcomes).toEqual([
			expect.objectContaining({ credentialId: ids.get("key-one"), outcome: "error", requests: 1 }),
		]);
		expect(observed).toEqual([expect.objectContaining({ credentialId: ids.get("key-two"), outcome: "ok" })]);
		expect(harness.events).toHaveLength(1);
	});

	it("records credit exhaustion on the row that returned it when a non-chat route rotates", async () => {
		harness = await boot({
			apiKeys: ["key-one", "key-two"],
			firstKeyError: new ProviderHttpError("Your credit balance is too low to access the API.", 400),
		});
		const first = harness.storage.credentials
			.list("openai")
			.find(row => row.credential.type === "api_key" && row.credential.key === "key-one")?.id;
		const limits: Array<{ credentialId: number; error?: string }> = [];
		vi.spyOn(harness.storage.usage, "observeLimits").mockImplementation(batch => limits.push(...batch));
		const response = await fetch(`${harness.url}/v1/embeddings`, {
			method: "POST",
			headers: HEADERS,
			body: JSON.stringify({ model: "openai/text-embedding-3-small", input: "rotate key" }),
		});
		expect(response.status).toBe(200);
		expect(first).toBeNumber();
		expect(limits).toEqual([expect.objectContaining({ credentialId: first, error: "credit_exhausted" })]);
	});

	it("records a final non-chat failure as a zero-usage outcome, not a usage entry", async () => {
		harness = await boot({ apiKeys: ["key-one"] });
		const [row] = harness.storage.credentials.list("openai");
		const observed: unknown[] = [];
		const outcomes: Array<{ credentialId: number; outcome: string; requests: number }> = [];
		vi.spyOn(harness.storage.usage, "observe").mockImplementation(entry => observed.push(entry));
		vi.spyOn(harness.storage.usage, "observeOutcome").mockImplementation(outcome => outcomes.push(outcome));
		const response = await fetch(`${harness.url}/v1/embeddings`, {
			method: "POST",
			headers: HEADERS,
			body: JSON.stringify({ model: "openai/text-embedding-3-small", input: "always fails" }),
		});
		expect(response.status).toBe(401);
		expect(outcomes).toEqual([expect.objectContaining({ credentialId: row?.id, outcome: "error", requests: 1 })]);
		expect(observed).toHaveLength(0);
		expect(harness.events).toHaveLength(0);
	});

	it("passes OpenRouter base64 embeddings and provider-reported cost through", async () => {
		harness = await boot();
		const response = await fetch(`${harness.url}/v1/embeddings`, {
			method: "POST",
			headers: HEADERS,
			body: JSON.stringify({
				model: "openrouter/qwen/qwen3-embedding-8b",
				input: [[101, 202, 303]],
				encoding_format: "base64",
			}),
		});

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			object: "list",
			data: [{ object: "embedding", index: 0, embedding: "AACAPwAAAEA=" }],
			model: "openrouter/qwen/qwen3-embedding-8b",
			usage: { prompt_tokens: 4, total_tokens: 4, cost: 0.00000004 },
		});
		expect(harness.upstream).toEqual([
			{
				url: "https://openrouter.ai/api/v1/embeddings",
				authorization: "Bearer openrouter-secret",
				body: {
					model: "qwen/qwen3-embedding-8b",
					input: [[101, 202, 303]],
					encoding_format: "base64",
				},
			},
=======
		// The client sees the model id it asked for; upstream gets the bare id.
		expect(await response.json()).toEqual({ ...answer, model: body.model });
		const [provider] = body.model.split("/");
		expect(harness.calls).toMatchObject([
			{ ...upstream, json: { ...body, model: body.model.slice(provider.length + 1) } },
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		]);
		expect(recorded).toMatchObject([{ ...observed, client: { app: "vector-client" } }]);
	});

	it("rejects unknown and non-embedding models before upstream dispatch", async () => {
		const harness = await boot();
		for (const [model, code] of [
			["missing-model", 404],
			["openai/gpt-5.5", 400],
		] as const) {
			const response = await harness.post("/v1/embeddings", { model, input: "hello" });
			expect(response.status).toBe(code);
			expect(await response.json()).toMatchObject({ error: { code, type: "invalid_request_error" } });
		}
		expect(harness.calls).toHaveLength(0);
	});

	it("confines the gateway bearer after authorization and before provider dispatch", async () => {
		const harness = await boot();
		const credentialLookup = vi.spyOn(harness.storage.keys, "getWithCredential");
		const leaks: Array<[route: string, headers?: Record<string, string>]> = [
			["/v1/embeddings", { "openai-organization": "org-gw-token" }],
			["/v1/embeddings", { "x-stainless-custom": "gw-token" }],
			["/v1/embeddings", { "x-omp-install-id": "gw-token" }],
			["/v1/embeddings", { forwarded: "for=gw-token" }],
			["/v1/embeddings?client=gw-token"],
			["/v1/embeddings?client=gw%2Dtoken"],
			["/v1/embeddings?client=gw%2Dtoken&junk=%zz"],
			["/v1/gw-token"],
			["/v1/videos/gw%2Dtoken%zz"],
		];
		for (const [route, headers] of leaks) {
			const response = await harness.post(route, HELLO, headers);
			expect(response.status).toBe(400);
			expect(await response.text()).not.toContain("gw-token");
		}
		expect(credentialLookup).not.toHaveBeenCalled();
		expect(harness.calls).toHaveLength(0);

		expect((await harness.post("/v1/embeddings", HELLO, { "user-agent": "gw-token" })).status).toBe(200);
		expect(harness.calls).toHaveLength(1);
	});

	it("logs unauthorized requests without leaked credentials or untrusted paths", async () => {
		const harness = await boot();
		const { events, dispose } = captureLogs("auth-gateway request unauthorized");
		try {
			for (const route of ["/v1/gw-token?client=gw-token", "/v1/models?client=gw-token"]) {
				const response = await fetch(`${harness.url}${route}`, {
					headers: { Authorization: "Bearer wrong", "x-forwarded-for": "gw-token", "x-real-ip": "gw-token" },
				});
				expect(response.status).toBe(401);
			}
			expect(events.map(event => event.context?.path)).toEqual(["<unrouted>", "/v1/models"]);
			for (const event of events) {
				expect(event.context?.peer).toBe("127.0.0.1");
				expect(JSON.stringify(event)).not.toContain("gw-token");
			}
			expect(harness.calls).toHaveLength(0);
		} finally {
			dispose();
		}
	});

	it("uses proxy peer headers for authenticated requests only with explicit trust", async () => {
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		harness = await boot({ trustProxyHeaders: true });
		const events: logger.LogEvent[] = [];
		const dispose = logger.registerLogSink(event => {
			if (event.message === "auth-gateway request" || event.message === "auth-gateway request unauthorized")
				events.push(event);
		});
=======
		const harness = await boot(true);
		const { events, dispose } = captureLogs("auth-gateway request", "auth-gateway request unauthorized");
		const forwarded = { "x-forwarded-for": "203.0.113.42, 10.0.0.1" };
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		try {
			const unauthorized = await fetch(`${harness.url}/v1/models`, {
				headers: { Authorization: "Bearer wrong", ...forwarded },
			});
			expect(unauthorized.status).toBe(401);
			expect(events.at(-1)?.context?.peer).toBe("127.0.0.1");
			expect((await harness.post("/v1/embeddings", HELLO, forwarded)).status).toBe(200);
			expect(events.at(-1)?.context?.peer).toBe("203.0.113.42");
		} finally {
			dispose();
		}
	});
});
