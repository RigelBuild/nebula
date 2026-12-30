/**
 * The auth-gateway owns `providerSessionState` per logical session.
 *
 * Providers learn sticky lessons about an endpoint from rejections (Anthropic's
 * fast-mode / strict-tools / unsigned-thinking flags, OpenAI's strict-tools and
 * effort fallbacks). The map holding them is non-serializable, so a gateway
 * client cannot supply one; without a server-side owner every remote turn
 * re-pays the rejected round-trip that already taught the lesson.
 */
import { describe, expect, it, spyOn } from "bun:test";
import * as path from "node:path";
<<<<<<< ea89255fff54417fd0086137e40a10ffd50374ad
import {
	AUTH_GATEWAY_MAX_SESSION_STATES,
	AuthGatewaySessionStateStore,
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	bearerTokenAuthorizer,
	startAuthGateway,
=======
	type AuthGatewaySessionStateRequest,
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
} from "@oh-my-pi/pi-ai/auth-gateway";
=======
import { AuthGatewaySessionStateStore, type AuthGatewaySessionStateRequest } from "@oh-my-pi/pi-ai/auth-gateway";
>>>>>>> 8f2f05e128fd1ad398f94b9d7e93290fd4e8c600
import { type AuthCredentialStore, AuthStorage, SqliteAuthCredentialStore } from "@oh-my-pi/pi-ai/auth-storage";
import { ProviderHttpError } from "@oh-my-pi/pi-ai/error";
import type { Context, ProviderSessionState } from "@oh-my-pi/pi-ai/types";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import { TempDir } from "@oh-my-pi/pi-utils";
import { withEnv, withOfficialAnthropicEndpoint } from "./helpers";
import { anthropicChunks, type CapturedRequest, captureFetch } from "./helpers/sse-capture";
import { type Gateway, startGateway, startMockGateway } from "./helpers/tai7";

withOfficialAnthropicEndpoint();

const CONTEXT: Context = { systemPrompt: ["Stay concise."], messages: [{ role: "user", content: "Hi", timestamp: 1 }] };
const anthropicModel = (id: string, baseUrl: string, reasoning: boolean) =>
	buildModel({
		id,
		name: id,
		api: "anthropic-messages",
		provider: "anthropic",
		baseUrl,
		reasoning,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 200_000,
		maxTokens: 64,
	});
const ANTHROPIC_MODEL = anthropicModel("claude-opus-4-7", "https://api.anthropic.com", true);

/** One route turn; asserts success and returns the decoded body. */
async function turn(gw: Gateway, route: string, body: object): Promise<unknown> {
	const response = await gw.post(route, body);
	const decoded = await response.json();
	expect({ status: response.status, body: decoded }).toMatchObject({ status: 200 });
	return decoded;
}
const piTurn = (gw: Gateway, modelId: string, options: object) =>
	turn(gw, "/v1/pi/stream", { modelId, context: CONTEXT, options, stream: false });
const chatTurn = (gw: Gateway, model: string, messages: object[], extra: object = {}) =>
	turn(gw, "/v1/chat/completions", { model, messages, stream: false, ...extra });

/** A Claude-shaped 404 or quota rejection the gateway must route around. */
const anthropicError = (status: number, type: string, message: string, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify({ type: "error", error: { type, message } }), {
		status,
		headers: { "Content-Type": "application/json", ...headers },
	});
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	return {
		url: `http://127.0.0.1:${server.port}`,
		payloads,
		stop: () => {
			server.stop(true);
		},
	};
}

interface GatewayFixture {
	handle: AuthGatewayServerHandle;
	/** The gateway's credential source, so a test can switch the account under it. */
	storage: AuthStorage;
	stop(): Promise<void>;
	cleanup(): Promise<void>;
}

async function startGateway(
	model: Model<Api>,
	provider: string,
	options?: { apiKeys?: string[] },
): Promise<GatewayFixture> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gw-session-state-"));
	const storage = await AuthStorage.create(path.join(dir, "auth.db"));
	if (options?.apiKeys) {
		await storage.credentials.set(
			provider,
			options.apiKeys.map(key => ({ type: "api_key", key })),
		);
	} else {
		storage.keys.setRuntime(provider, "sk-ant-api-test");
	}
	const handle = startAuthGateway({
		bind: "127.0.0.1:0",
		authorize: bearerTokenAuthorizer(["test-token"]),
		storage,
		resolveModel: () => model,
		version: "test",
	});
	let stopped = false;
	const stop = async (): Promise<void> => {
		if (stopped) return;
		stopped = true;
		await handle.close();
	};
	return {
		handle,
		storage,
		stop,
		cleanup: async () => {
			await stop();
			storage.close();
			await fs.rm(dir, { recursive: true, force: true });
		},
	};
}

/** One store request for a client-keyed session, as a gateway handler builds it. */
function stateRequest(
	clientKey: string,
	account = "key:test-account",
	agentAccountId = "agent-a",
): AuthGatewaySessionStateRequest {
	return { clientKey, agentAccountId, model: ANTHROPIC_MODEL, context: CONTEXT, account };
}

/**
 * One priority-tier turn through the pi-native route. Returns the status plus
 * the decoded envelope so a failed turn reports the upstream reason instead of
 * a bare number.
 */
async function priorityTurn(
	handle: AuthGatewayServerHandle,
	sessionId: string,
	modelId: string,
): Promise<{ status: number; body: unknown }> {
	const response = await fetch(`${handle.url}/v1/pi/stream`, {
		method: "POST",
		headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" },
		body: JSON.stringify({
			modelId,
			context: CONTEXT,
			options: { sessionId, serviceTier: "priority" },
			stream: false,
		}),
	});
	return { status: response.status, body: await response.json() };
}

it.each(["/v1/pi/stream", "/v1/chat/completions"])(
	"keeps the selected Factory identity after a concurrent token replacement through %s",
	async route => {
		const storage = await AuthStorage.create(":memory:", { usageProviderResolver: () => undefined });
		const model = kimiK3();
		const captured: CapturedRequest[] = [];
		const credential = {
			type: "oauth" as const,
			access: "global-token",
			refresh: "refresh-token",
			expires: Date.now() + 3_600_000,
			orgId: "org-global",
			region: "global" as const,
			inferenceRegion: "us" as const,
		};
		await storage.credentials.set("factory-droid", credential);
		const gateway = startAuthGateway({
			bind: "127.0.0.1:0",
			authorize: bearerTokenAuthorizer(["test-token"]),
			storage,
			resolveModel: () => model,
			fetch: captureFetch(captured, completionsChunks("ok", model.id)),
			version: "test",
		});
		const getWithCredential = storage.keys.getWithCredential.bind(storage.keys);
		let replaceToken = false;
		const bearerSpy = spyOn(storage.keys, "getWithCredential").mockImplementation(async (...args) => {
			const selected = await getWithCredential(...args);
			if (replaceToken) {
				await storage.credentials.set("factory-droid", {
					...credential,
					access: "eu-refreshed-token",
					orgId: "org-eu",
					region: "eu",
					inferenceRegion: "global",
				});
			}
			return selected;
		});
		const turn = async () => {
			const response = await fetch(`${gateway.url}${route}`, {
				method: "POST",
				headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" },
				body: JSON.stringify(
					route === "/v1/pi/stream"
						? { modelId: model.id, context: CONTEXT, options: { sessionId: "factory-race" }, stream: false }
						: { model: model.id, messages: [{ role: "user", content: "Hi" }], stream: false },
				),
			});
			const body = await response.json();
			expect(response.status).toBe(200);
			expect(JSON.stringify(body)).toContain("ok");
		};
		try {
			// Seed the provider's fallback cache with a different account/host.
			await turn();
			await storage.credentials.set("factory-droid", {
				...credential,
				access: "eu-selected-token",
				orgId: "org-eu",
				region: "eu",
				inferenceRegion: "global",
			});
			replaceToken = true;
			await turn();
			expect(storage.credentials.get("factory-droid")).toMatchObject({ access: "eu-refreshed-token" });
			expect(
				captured.map(request => [request.url, request.headers["x-factory-org-id"], request.headers.authorization]),
			).toEqual([
				["https://api.factory.ai/api/llm/o/v1/chat/completions", "org-global", "Bearer global-token"],
				["https://api.eu.factory.ai/api/llm/o/v1/chat/completions", "org-eu", "Bearer eu-selected-token"],
			]);
		} finally {
			bearerSpy.mockRestore();
			await gateway.close();
			storage.close();
		}
	},
);

it.each(["/v1/pi/stream", "/v1/chat/completions"])(
	"does not borrow cached Factory organization or EU routing for an unscoped OAuth row through %s",
	async route => {
		const storage = await AuthStorage.create(":memory:", { usageProviderResolver: () => undefined });
		const model = kimiK3();
		model.baseUrl = "https://api.eu.factory.ai/api/llm/o/v1";
		model.factoryDroidOrgId = "stale-org";
		const captured: CapturedRequest[] = [];
		await storage.credentials.set("factory-droid", {
			type: "oauth",
			access: "unscoped-token",
			refresh: "refresh-token",
			expires: Date.now() + 3_600_000,
		});
		const gateway = startAuthGateway({
			bind: "127.0.0.1:0",
			authorize: bearerTokenAuthorizer(["test-token"]),
			storage,
			resolveModel: () => model,
			fetch: captureFetch(captured, completionsChunks("ok", model.id)),
			version: "test",
		});
		try {
			const response = await fetch(`${gateway.url}${route}`, {
				method: "POST",
				headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" },
				body: JSON.stringify(
					route === "/v1/pi/stream"
						? { modelId: model.id, context: CONTEXT, options: { sessionId: "factory-unscoped" }, stream: false }
						: { model: model.id, messages: [{ role: "user", content: "Hi" }], stream: false },
				),
			});
			const body = await response.json();
			expect(response.status).toBe(200);
			expect(JSON.stringify(body)).toContain("ok");
			expect(captured).toHaveLength(1);
			expect(captured[0]).toMatchObject({
				url: "https://api.factory.ai/api/llm/o/v1/chat/completions",
				headers: { authorization: "Bearer unscoped-token" },
			});
			expect(captured[0].headers).not.toHaveProperty("x-factory-org-id");
		} finally {
			await gateway.close();
			storage.close();
		}
	},
);

/**
 * One priority-tier turn through a foreign-wire route, carrying the history the
 * caller supplies. No session key is sent, so the gateway has to work out which
 * conversation this is from the history itself.
 */
async function priorityChatHistory(
	handle: AuthGatewayServerHandle,
	modelId: string,
	messages: ReadonlyArray<{ role: "user" | "assistant"; content: string }>,
): Promise<{ status: number; body: unknown }> {
	const response = await fetch(`${handle.url}/v1/chat/completions`, {
		method: "POST",
		headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" },
		body: JSON.stringify({
			model: modelId,
			messages: [{ role: "system", content: "Stay concise." }, ...messages],
			service_tier: "priority",
			stream: false,
		}),
	});
	return { status: response.status, body: await response.json() };
}

/** A single-message turn: identical bodies land on the same logical session. */
async function priorityChatTurn(
	handle: AuthGatewayServerHandle,
	modelId: string,
	prompt: string,
): Promise<{ status: number; body: unknown }> {
	return priorityChatHistory(handle, modelId, [{ role: "user", content: prompt }]);
}

withOfficialAnthropicEndpoint();
=======
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

describe("auth-gateway provider session state", () => {
	it.each([
		{
			name: "serves a model 404 on a sibling without invalidating the denied OAuth credential",
			retryAfterMs: undefined,
		},
		{
			name: "retries a model 404 on a previously tried sibling after its short usage block expires",
			retryAfterMs: 1_000,
		},
	])("$name", async ({ retryAfterMs }) => {
		await using temp = await TempDir.create("gw-anthropic-model-404-");
		const store: AuthCredentialStore = await SqliteAuthCredentialStore.open(path.join(temp.path(), "auth.db"));
		if (!store.listCredentialBlocks) throw new Error("test setup lacks persisted credential blocks");
		store.markCredentialSuspect = async () => {
			throw new Error("A model 404 must not mark an OAuth credential suspect");
		};
		const suspect = spyOn(store, "markCredentialSuspect");
		const storage = new AuthStorage(store, { usageProviderResolver: () => undefined });
		const invalidate = spyOn(storage.limits, "invalidateMatching");
		const usageLimit = spyOn(storage.limits, "markReached");
		await storage.credentials.set(
			"anthropic",
			["A", "B"].map(suffix => ({
				type: "oauth" as const,
				access: `sk-ant-oat01-gateway-${suffix}`,
				refresh: `test-refresh-${suffix}`,
				expires: Date.now() + 3_600_000,
				accountId: `test-account-${suffix}`,
				orgId: `test-org-${suffix}`,
				email: `${suffix}@example.test`,
			})),
		);
		const rows = store.listAuthCredentials("anthropic");
		const model = anthropicModel("claude-mythos-5-2", "http://127.0.0.1:1", false);
		const captured: CapturedRequest[] = [];
		let usageLimitedAt = 0;
		const success = captureFetch(captured, anthropicChunks("ok"));
		const realFetch = globalThis.fetch;
		const unexpectedRequests: string[] = [];
		const network = spyOn(globalThis, "fetch").mockImplementation(
			Object.assign(
				async (input: string | URL | Request, init?: RequestInit) => {
					const url = new URL(input instanceof Request ? input.url : input);
					if (url.hostname !== "127.0.0.1") {
						unexpectedRequests.push(url.toString());
						throw new Error("OAuth refresh and non-loopback network requests are forbidden");
					}
					return realFetch(input, init);
				},
				{ preconnect: realFetch.preconnect },
			),
		);
		await using gw = await startGateway({
			storage,
			models: [model],
			fetch: async (input, init) => {
				const response = await success(input, init);
				if (retryAfterMs !== undefined && captured.length === 1) {
					usageLimitedAt = Date.now();
					return anthropicError(
						429,
						"rate_limit_error",
						"This request would exceed your account's monthly spend limit.",
						{
							"retry-after-ms": String(retryAfterMs),
						},
					);
				}
				if (captured.length !== (retryAfterMs === undefined ? 1 : 2)) return response;
				if (retryAfterMs !== undefined) {
					const blocks = storage.blocks.list([rows[0]!.id]);
					expect(blocks).toMatchObject([{ providerKey: "anthropic:oauth", blockScope: "tier:mythos" }]);
					expect(blocks[0]!.blockedUntilMs).toBeGreaterThanOrEqual(usageLimitedAt + retryAfterMs);
					expect(blocks[0]!.blockedUntilMs).toBeLessThanOrEqual(Date.now() + retryAfterMs);
				}
				return anthropicError(404, "not_found_error", `model: ${model.id}`);
			},
		});
		try {
			await withEnv({ ANTHROPIC_API_KEY: undefined, ANTHROPIC_OAUTH_TOKEN: undefined }, async () => {
				const body = await turn(gw, "/v1/messages", {
					model: model.id,
					max_tokens: 64,
					messages: [{ role: "user", content: "hello" }],
					stream: false,
				});
				expect(body).toMatchObject({ content: [{ type: "text", text: "ok" }] });
			});
			expect(captured.map(request => [request.headers.authorization, request.body.model])).toEqual(
				(retryAfterMs === undefined ? ["A", "B"] : ["A", "B", "A"]).map(suffix => [
					`Bearer sk-ant-oat01-gateway-${suffix}`,
					model.id,
				]),
			);
			if (retryAfterMs === undefined) {
				expect(usageLimit).not.toHaveBeenCalled();
			} else {
				expect(usageLimit).toHaveBeenCalledTimes(1);
				expect(usageLimit.mock.calls[0]?.[2]).toMatchObject({
					retryAfterMs,
					providerTimed: true,
					modelId: model.id,
					apiKey: "sk-ant-oat01-gateway-A",
				});
			}
			const deniedRow = rows[retryAfterMs === undefined ? 0 : 1]!;
			const checkedRows = retryAfterMs === undefined ? rows : [deniedRow];
			expect(store.listCredentialBlocks(checkedRows.map(row => row.id))).toMatchObject([
				{ credentialId: deniedRow.id, providerKey: "anthropic:oauth", blockScope: `model-policy:${model.id}` },
			]);
			expect(invalidate).not.toHaveBeenCalled();
			expect(suspect).not.toHaveBeenCalled();
			expect(unexpectedRequests).toEqual([]);
		} finally {
			network.mockRestore();
		}
	});

	// The upstream rejects every `speed: "fast"` request the way the live API
	// does for an account without the entitlement, so the provider's one-shot
	// fallback fires; a gateway that retained the lesson never asks again.
	const pi = (sessionId: string) => (gw: Gateway) =>
		piTurn(gw, ANTHROPIC_MODEL.id, { sessionId, serviceTier: "priority" });
	// No session key: the gateway derives the conversation from its history.
	const chat =
		(...turns: string[]) =>
		(gw: Gateway) =>
			chatTurn(
				gw,
				ANTHROPIC_MODEL.id,
				[
					{ role: "system", content: "Stay concise." },
					...turns.map((content, i) => ({ role: i % 2 ? "assistant" : "user", content })),
				],
				{ service_tier: "priority" },
			);
	const fast = "fast";
	it.each([
		{
			name: "carries a session's learned fast-mode fallback into its next request",
			steps: [pi("a"), pi("a")],
			speeds: [fast, undefined, undefined],
		},
		{
			// A different conversation seed derives a different session.
			name: "carries the learned fallback across requests on the foreign-wire routes",
			steps: [chat("Hi"), chat("Hi"), chat("Other")],
			speeds: [fast, undefined, undefined, fast, undefined],
		},
		{
			name: "keeps one session's fallback out of another session's requests",
			steps: [pi("a"), pi("b")],
			speeds: [fast, undefined, fast, undefined],
		},
		{
			// A extends its own history; B opened the same way but is a different chat.
			name: "gives two keyless conversations that share an opening their own retained state",
			steps: [chat("Hi"), chat("Hi", "ok", "and now about A"), chat("Hi", "ok", "and now about B")],
			speeds: [fast, undefined, undefined, fast, undefined],
		},
		{
			// Fast mode is an entitlement of the rejected account: a credential
			// switch re-probes once, not on every later turn.
			name: "re-probes the account-scoped lesson after the session switches credentials",
			steps: [
				pi("a"),
				pi("a"),
				async (gw: Gateway) => gw.storage.keys.setRuntime("anthropic", "sk-ant-api-sibling"),
				pi("a"),
				pi("a"),
			],
			speeds: [fast, undefined, undefined, fast, undefined, undefined],
		},
	])("$name", async ({ steps, speeds }) => {
		const ok = captureFetch([], anthropicChunks("ok"));
		await using gw = await startGateway({
			keys: { anthropic: "sk-ant-api-test" },
			models: [ANTHROPIC_MODEL],
			upstream: call =>
				(call.json as { speed?: string }).speed === undefined
					? ok(call.url, call.init)
					: anthropicError(
							400,
							"invalid_request_error",
							"speed: this model does not support fast mode for your account",
						),
		});
		for (const step of steps) await step(gw);
		expect(gw.calls.map(call => (call.json as { speed?: string }).speed)).toEqual([...speeds]);
	});

	it("re-probes account-scoped state before retrying with a sibling credential", async () => {
		type AnthropicState = ProviderSessionState & { fastModeDisabled: boolean; strictToolsDisabled: boolean };
		const observed: Array<{ fastModeDisabled: boolean; strictToolsDisabled: boolean }> = [];
		let attempt = 0;
		await using gw = await startMockGateway(
			{
				id: "gw-session-account-retry",
				handler: (_context, options) => {
					const states = options?.providerSessionState;
					if (!states) throw new Error("expected retained provider state");
					if (attempt++ === 0) {
						states.set("anthropic-messages", {
							fastModeDisabled: true,
							strictToolsDisabled: true,
							close: () => {},
						} as AnthropicState);
						throw new ProviderHttpError("expired credential", 401);
					}
					const { fastModeDisabled, strictToolsDisabled } = states.get("anthropic-messages") as AnthropicState;
					observed.push({ fastModeDisabled, strictToolsDisabled });
					return { content: ["ok"] };
				},
			},
			{ keys: {} },
		);
		await gw.storage.credentials.set(
			"mock",
			["key-one", "key-two"].map(key => ({ type: "api_key", key })),
		);
		await piTurn(gw, gw.mock.id, { sessionId: "session-a", serviceTier: "priority" });
		expect(new Set(gw.mock.calls.map(call => call.options?.apiKey)).size).toBe(2);
		expect(gw.mock.calls).toHaveLength(2);
		expect(observed).toEqual([{ fastModeDisabled: false, strictToolsDisabled: true }]);
	});

	const stateRequest = (clientKey: string, text = ""): AuthGatewaySessionStateRequest => ({
		clientKey,
		model: ANTHROPIC_MODEL,
		context: { messages: [{ role: "user", content: text, timestamp: 0 }] },
		account: "key:test-account",
	});
	/** Room for one short conversation, not two. */
	const ONE_SESSION = 200 * 1024;

<<<<<<< ea89255fff54417fd0086137e40a10ffd50374ad
	it("never shares an entry between two agents that send the same session key", () => {
		const store = new AuthGatewaySessionStateStore();
		const agentA = store.acquire(stateRequest("shared-key", "key:test-account", "agent-a"));
		agentA.release();
		const agentB = store.acquire(stateRequest("shared-key", "key:test-account", "agent-b"));
		expect(agentB.states).not.toBe(agentA.states);
		agentB.release();
		const agentAAgain = store.acquire(stateRequest("shared-key", "key:test-account", "agent-a"));
		expect(agentAAgain.states).toBe(agentA.states);
		agentAAgain.release();
	});

	it("closes the provider state it evicts at the session ceiling", () => {
		const store = new AuthGatewaySessionStateStore(1);
=======
	it("closes the provider state it evicts past the memory budget", () => {
		const store = new AuthGatewaySessionStateStore(ONE_SESSION);
>>>>>>> 8f2f05e128fd1ad398f94b9d7e93290fd4e8c600
		const closed: string[] = [];
		const first = store.acquire(stateRequest("session-a"));
		first.states.set("probe", { close: () => closed.push("session-a") });
		first.release();
		const again = store.acquire(stateRequest("session-a"));
		expect(again.states).toBe(first.states);
		again.release();
		expect(closed).toEqual([]);

		store.acquire(stateRequest("session-b")).release();
		// Dropping without closing leaks sockets and timers; handing the map back
		// would resurrect state whose close() already ran.
		expect(closed).toEqual(["session-a"]);
		expect(store.size).toBe(1);
		expect(store.acquire(stateRequest("session-a")).states).not.toBe(first.states);
	});

	it("makes room for a conversation that grows by dropping the least recently used one", () => {
		const store = new AuthGatewaySessionStateStore(1024 * 1024);
		const closed: string[] = [];
		const turn = (key: string, text?: string) => {
			const lease = store.acquire(stateRequest(key, text));
			lease.states.set("probe", { close: () => closed.push(key) });
			lease.release();
		};
		for (const key of ["a", "b", "c"]) turn(key);
		turn("a");
		expect(closed).toEqual([]);
		turn("c", "x".repeat(300 * 1024));
		expect(closed).toEqual(["b"]);
		// Dropped memory is given back: shrinking again leaves room for others.
		turn("c");
		turn("b");
		expect(closed).toEqual(["b"]);
	});

	it("keeps a conversation larger than the whole budget until another one needs the room", () => {
		const store = new AuthGatewaySessionStateStore(ONE_SESSION);
		const big = stateRequest("big", "x".repeat(ONE_SESSION));
		const first = store.acquire(big);
		first.release();
		expect(store.acquire(big).states).toBe(first.states);
	});

	it("limits open sessions however small they are", () => {
		const store = new AuthGatewaySessionStateStore();
		for (let index = 0; index < 300; index++) store.acquire(stateRequest(`small-${index}`)).release();
		expect(store.size).toBe(256);
	});

	it("measures a request nested deeper than the call stack", () => {
		const store = new AuthGatewaySessionStateStore(ONE_SESSION);
		let nested: unknown = "x";
		for (let depth = 0; depth < 200_000; depth++) nested = [nested];
		const request = stateRequest("deep");
		request.context.tools = [{ name: "deep", description: "", parameters: { nested } }];
		store.acquire({ ...request, toolsJson: "" }).release();
		store.acquire(stateRequest("next")).release();
		expect(store.size).toBe(1);
	});

	it("leaves an entry a request is still holding alone, and closes it on release", () => {
		const store = new AuthGatewaySessionStateStore(ONE_SESSION);
		const closed: string[] = [];
		const live = store.acquire(stateRequest("session-live"));
		live.states.set("probe", { close: () => closed.push("live") });
		// Closing a mid-turn entry would tear down its stream, so the ceiling gives.
		const next = store.acquire(stateRequest("session-next"));
		next.states.set("probe", { close: () => closed.push("next") });
		expect([closed.length, store.size]).toEqual([0, 2]);
		// The least recently acquired entry is evicted once released.
		live.release();
		expect([closed, store.size]).toEqual([["live"], 1]);
		next.release();
		expect([closed, store.size]).toEqual([["live"], 1]);
	});

	it("hands the retained state back when a request throws, so the budget still applies", async () => {
		await using gw = await startMockGateway(
			{ provider: "openrouter", id: "gw-session-throw", handler: () => ({ content: ["ok"] }) },
			{ sessionMemoryMb: 1 },
		);
		gw.mock.push(() => {
			throw new Error("upstream transport exploded");
		});
		const session = (sessionId: string) =>
			gw.post("/v1/pi/stream", { modelId: gw.mock.id, context: CONTEXT, options: { sessionId }, stream: false });
		const failed = await session("throwing-session");
		expect(failed.status).toBeGreaterThanOrEqual(400);
		await failed.json();

		// The map the failed request was handed IS its retained entry.
		const closed: string[] = [];
		gw.mock.calls[0]?.options?.providerSessionState?.set("probe", { close: () => closed.push("probe") });
		// A claim leaked on the error path would pin this entry and evict a newer idle one instead.
		for (let index = 0; index < 8; index++) {
			const next = await session(`next-session-${index}`);
			if (!next.ok) throw new Error(`next session ${index} failed with ${next.status}`);
			await next.json();
		}
		expect(closed).toEqual(["probe"]);
	});

	it("closes every retained provider state when the gateway shuts down", async () => {
		await using gw = await startMockGateway({
			provider: "openrouter",
			id: "gw-session-drain",
			responses: [{ content: ["ok"] }],
		});
		await piTurn(gw, gw.mock.id, { sessionId: "drain-session" });
		const closed: string[] = [];
		gw.mock.calls[0]?.options?.providerSessionState?.set("probe", { close: () => closed.push("probe") });
		await gw.close();
		expect(closed).toEqual(["probe"]);
	});
});
