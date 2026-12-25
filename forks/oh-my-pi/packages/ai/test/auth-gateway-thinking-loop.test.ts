<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import { afterEach, describe, expect, it, spyOn } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { scheduler } from "node:timers/promises";
import { clearCustomApis } from "@oh-my-pi/pi-ai/api-registry";
import { bearerTokenAuthorizer, startAuthGateway } from "@oh-my-pi/pi-ai/auth-gateway";
import { AuthStorage, SqliteAuthCredentialStore } from "@oh-my-pi/pi-ai/auth-storage";
=======
import { describe, expect, it, spyOn } from "bun:test";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
import { ProviderHttpError } from "@oh-my-pi/pi-ai/error";
import { startMockGateway } from "./helpers/tai7";

/** A degenerate near-duplicate reasoning loop (the gemini-3.5-flash shape). */
function loopThinking(): string {
	const variants = [
		"I am now verifying the test module to guarantee there are no compile errors and the code is completely safe.",
		"I am now verifying the test module once more to ensure there are no compile errors and the code stays completely safe.",
		"I am now re-verifying the test module to confirm there are no compile errors and the code remains completely safe.",
	];
	return Array.from({ length: 12 }, (_, i) => `**Confirming Safety ${i}**\n\n${variants[i % variants.length]}`).join(
		"\n\n\n",
	);
}
const chat = (model: string, extra: object = {}) => ({
	model,
	messages: [{ role: "user", content: "hi" }],
	stream: false,
	...extra,
});

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
describe("auth-gateway non-streaming thinking-loop retries", () => {
	it("returns an error after three guarded looping attempts", async () => {
		registerMockApi();
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gw-thinking-loop-"));
		const storage = await AuthStorage.create(path.join(dir, "auth.db"));
		storage.keys.setRuntime("openrouter", "test-key");
		const mock = createMockModel({ provider: "openrouter", id: "google/gemini-3.5-flash" });
		for (let i = 0; i < 4; i++) {
			mock.push({ content: [{ type: "thinking", thinking: loopThinking() }, "Unreachable cooked answer."] });
		}
		const waitSpy = spyOn(scheduler, "wait").mockResolvedValue(undefined);
		const handle = startAuthGateway({
			bind: "127.0.0.1:0",
			authorize: bearerTokenAuthorizer(["gw-test-token"]),
			storage,
			resolveModel: () => mock.model,
			version: "test",
		});
		try {
			const res = await fetch(`${handle.url}/v1/chat/completions`, {
				method: "POST",
				headers: { "Content-Type": "application/json", Authorization: "Bearer gw-test-token" },
				body: JSON.stringify({
					model: "google/gemini-3.5-flash",
					messages: [{ role: "user", content: "hi" }],
					stream: false,
				}),
			});
			const body = (await res.json()) as { error?: unknown };

			expect(res.status).toBe(502);
			expect(body.error).toBeDefined();
			expect(mock.calls).toHaveLength(3);
			expect(mock.calls.every(call => call.options?.loopGuard?.enabled !== false)).toBe(true);
		} finally {
			waitSpy.mockRestore();
			await handle.close();
			storage.close();
			await fs.rm(dir, { recursive: true, force: true });
=======
describe("auth-gateway non-streaming thinking loops", () => {
	it("returns an error when the loop continuation loops too", async () => {
		await using gw = await startMockGateway({ provider: "openrouter", id: "google/gemini-3.5-flash" });
		for (let i = 0; i < 3; i++) {
			gw.mock.push({ content: [{ type: "thinking", thinking: loopThinking() }, "Unreachable cooked answer."] });
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		}
		const res = await gw.post("/v1/chat/completions", chat("google/gemini-3.5-flash"));
		expect(res.status).toBe(502);
		expect(await res.json()).toHaveProperty("error");
		// The looping request plus its one continuation.
		expect(gw.mock.calls).toHaveLength(2);
		expect(gw.mock.calls.every(call => call.options?.loopGuard?.enabled !== false)).toBe(true);
	});

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	it("still surfaces a non-loop upstream error as a 502", async () => {
		registerMockApi();
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gw-thinking-loop-err-"));
		const storage = await AuthStorage.create(path.join(dir, "auth.db"));
		storage.keys.setRuntime("openrouter", "test-key");
		const mock = createMockModel({ provider: "openrouter", id: "google/gemini-3.5-flash" });
		mock.push({ throw: "upstream exploded" });
		const handle = startAuthGateway({
			bind: "127.0.0.1:0",
			authorize: bearerTokenAuthorizer(["gw-test-token"]),
			storage,
			resolveModel: () => mock.model,
			version: "test",
		});
		try {
			const res = await fetch(`${handle.url}/v1/chat/completions`, {
				method: "POST",
				headers: { "Content-Type": "application/json", Authorization: "Bearer gw-test-token" },
				body: JSON.stringify({
					model: "google/gemini-3.5-flash",
					messages: [{ role: "user", content: "hi" }],
					stream: false,
				}),
			});

			// A genuine error is never a loop stall, so loop retry handling must not mask it.
			expect(res.status).toBe(502);
			expect(mock.calls).toHaveLength(1);
			expect(THINKING_LOOP_ERROR_MARKER.length).toBeGreaterThan(0);
		} finally {
			await handle.close();
			storage.close();
			await fs.rm(dir, { recursive: true, force: true });
		}
=======
	it("still surfaces a non-loop upstream error as a single 502", async () => {
		await using gw = await startMockGateway({ provider: "openrouter", id: "google/gemini-3.5-flash" });
		gw.mock.push({ throw: "upstream exploded" });
		expect((await gw.post("/v1/chat/completions", chat("google/gemini-3.5-flash"))).status).toBe(502);
		expect(gw.mock.calls).toHaveLength(1);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	});
});

describe("auth-gateway auth retry", () => {
	it("treats structured generic quota errors as usage-limit blocks before invalidating credentials", async () => {
		let attempt = 0;
		await using gw = await startMockGateway(
			{
				id: "gateway-quota-model",
				handler: (_context, options) => {
					if (++attempt === 1)
						throw new ProviderHttpError("Generic provider failure", 429, { code: "insufficient_quota" });
					return { content: [`ok:${options?.apiKey ?? "missing"}`] };
				},
			},
			{ keys: {} },
		);
		const { storage } = gw;
		await storage.credentials.set("mock", [
			{ type: "api_key", key: "quota-key" },
			{ type: "api_key", key: "healthy-key" },
		]);
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		const markUsageLimitSpy = spyOn(storage.limits, "markReached");
		const invalidateSpy = spyOn(storage.limits, "invalidateMatching");
		let attempt = 0;
		const mock = createMockModel({
			provider: "mock",
			id: "gateway-quota-model",
			handler: (_context, options) => {
				attempt += 1;
				if (attempt === 1) {
					throw new ProviderHttpError("Generic provider failure", 429, { code: "insufficient_quota" });
				}
				return { content: [`ok:${options?.apiKey ?? "missing"}`] };
			},
		});
		const handle = startAuthGateway({
			bind: "127.0.0.1:0",
			authorize: bearerTokenAuthorizer(["gw-test-token"]),
			storage,
			resolveModel: () => mock.model,
			version: "test",
		});
=======
		const markUsageLimit = spyOn(storage.limits, "markReached");
		const invalidate = spyOn(storage.limits, "invalidateMatching");
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		try {
			const res = await gw.post(
				"/v1/chat/completions",
				chat("gateway-quota-model", { prompt_cache_key: "gw-quota-rotation" }),
			);
			expect(res.status).toBe(200);
			const [failedKey, retriedKey] = gw.mock.calls.map(call => call.options?.apiKey);
			expect(gw.mock.calls).toHaveLength(2);
			if (typeof failedKey !== "string" || typeof retriedKey !== "string")
				throw new Error("expected static API keys");
			expect(failedKey).not.toBe(retriedKey);
			expect(await res.json()).toMatchObject({ choices: [{ message: { content: `ok:${retriedKey}` } }] });
			expect(markUsageLimit.mock.calls).toHaveLength(1);
			expect(markUsageLimit.mock.calls[0]?.slice(0, 2)).toEqual(["mock", "gw-quota-rotation"]);
			expect(markUsageLimit.mock.calls[0]?.[2]?.apiKey).toBe(failedKey);
			expect(invalidate).not.toHaveBeenCalled();
			expect(storage.credentials.list("mock")).toHaveLength(2);
			expect(await storage.keys.get("mock", "gw-quota-rotation")).toBe(retriedKey);
		} finally {
			markUsageLimit.mockRestore();
			invalidate.mockRestore();
		}
	});
});
