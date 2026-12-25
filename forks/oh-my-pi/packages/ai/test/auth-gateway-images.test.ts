import { describe, expect, it, vi } from "bun:test";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { bearerTokenAuthorizer, startAuthGateway } from "@oh-my-pi/pi-ai/auth-gateway";
import { AuthStorage } from "@oh-my-pi/pi-ai/auth-storage";
import { ProviderHttpError } from "@oh-my-pi/pi-ai/error";
=======
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
import { generateImage } from "@oh-my-pi/pi-ai/images";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import type { Api, FetchImpl, Model } from "@oh-my-pi/pi-catalog/types";
import { toDataUrl } from "../src/images/shared";
import { GW_TOKEN, type GatewayOptions, startGateway } from "./helpers/tai7";

import type { GatewayUsageEvent } from "@oh-my-pi/pi-ai/auth-gateway";

const IMAGE_DATA = Buffer.from("gateway-image").toString("base64");
const imageAnswer = (extra: object = {}) => Response.json({ data: [{ b64_json: IMAGE_DATA }], ...extra });
const unexpectedUpstream = () => {
	throw new Error("unexpected upstream call");
};

const imageModel = (provider: string, id: string, api: Api = "openai-images"): Model<Api> =>
	buildModel({
		id,
		name: `${provider}/${id}`,
		provider,
		api,
		kind: "image",
		baseUrl: `https://${provider}.example/v1`,
		reasoning: false,
		input: ["text", "image"],
		cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 4096,
		maxTokens: 4096,
	});

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
async function withGateway(
	models: Model<Api>[],
	fetchImpl: FetchImpl,
	test: (url: string, storage: AuthStorage) => Promise<void>,
	options: {
		seedCredentials?: boolean;
		onUsage?: (event: GatewayUsageEvent) => void;
		apiKeys?: readonly string[];
	} = {},
): Promise<void> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gateway-images-"));
	const storage = await AuthStorage.create(path.join(dir, "auth.db"));
	for (const model of models) {
		if (options.seedCredentials === false) continue;
		if (options.apiKeys && model.provider === "openrouter") {
			await storage.credentials.set(
				model.provider,
				options.apiKeys.map(key => ({ type: "api_key", key })),
			);
		} else {
			storage.keys.setRuntime(model.provider, `key-${model.provider}`);
		}
	}
	const handle = startAuthGateway({
		bind: "127.0.0.1:0",
		authorize: bearerTokenAuthorizer(["gateway-token"]),
		storage,
		resolveModel: requested =>
			models.find(model => requested === model.id || requested === `${model.provider}/${model.id}`),
		version: "test",
		fetch: fetchImpl,
		onUsage: options.onUsage,
	});
	try {
		await test(handle.url, storage);
	} finally {
		await handle.close();
		storage.close();
		await fs.rm(dir, { recursive: true, force: true });
	}
}

function gatewayRequest(
	url: string,
	pathName: string,
	body: unknown,
	headers?: Record<string, string>,
): Promise<Response> {
	return fetch(`${url}${pathName}`, {
		method: "POST",
		headers: {
			Authorization: "Bearer gateway-token",
			"Content-Type": "application/json",
			...headers,
		},
		body: JSON.stringify(body),
	});
=======
/** A gateway serving `model` with its provider's key seeded as `key-<provider>`. */
const imageGateway = (model: Model<Api>, upstream: GatewayOptions["upstream"], seed = true) =>
	startGateway({ models: [model], upstream, keys: seed ? { [model.provider]: `key-${model.provider}` } : {} });
/** The multipart form the gateway sent upstream. */
function formOf(init: RequestInit | undefined): FormData {
	if (!(init?.body instanceof FormData)) throw new Error("Expected multipart upstream body");
	return init.body;
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
}

describe("auth gateway images", () => {
	it("translates OpenAI generations and returns the OpenAI image wire response", async () => {
		await using gw = await imageGateway(imageModel("openai", "gpt-image-test"), () =>
			imageAnswer({ created: 1, usage: { input_tokens: 11, output_tokens: 7, total_tokens: 18 } }),
		);
		const response = await gw.post("/v1/images/generations", {
			model: "openai/gpt-image-test",
			prompt: "paint a lighthouse",
			n: 2,
			size: "1536x1024",
			response_format: "b64_json",
		});
		expect(response.status).toBe(200);
		expect(gw.calls).toMatchObject([
			{
				url: "https://openai.example/v1/images/generations",
				auth: "Bearer key-openai",
				json: { model: "gpt-image-test", prompt: "paint a lighthouse", n: 2, size: "1536x1024" },
			},
		]);
		expect(gw.calls[0].json).not.toHaveProperty("response_format");
		expect(await response.json()).toMatchObject({
			data: [{ b64_json: IMAGE_DATA }],
			usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
		});
	});

	it("accepts OpenAI multipart edits and forwards a multipart edit upstream", async () => {
		await using gw = await imageGateway(imageModel("openai", "gpt-image-edit"), () => imageAnswer());
		const form = new FormData();
		form.set("model", "gpt-image-edit");
		form.set("prompt", "replace the sky");
		form.set("size", "1024x1024");
		form.set("n", "1");
		form.set("image", new File([new TextEncoder().encode("source-image")], "source.png", { type: "image/png" }));
		const response = await fetch(`${gw.url}/v1/images/edits`, {
			method: "POST",
			headers: { Authorization: `Bearer ${GW_TOKEN}` },
			body: form,
		});
		expect(response.status).toBe(200);
		expect(gw.calls).toMatchObject([{ url: "https://openai.example/v1/images/edits", auth: "Bearer key-openai" }]);
		// fetch derives the multipart boundary itself.
		expect(gw.calls[0].headers.get("content-type")).toBeNull();
		const upstream = formOf(gw.calls[0].init);
		expect(upstream.get("prompt")).toBe("replace the sky");
		const image = upstream.get("image");
		if (!(image instanceof File)) throw new Error("Expected an upstream image file");
		expect(image.type).toBe("image/png");
	});

	it("translates OpenRouter fields and attributes observed usage to the caller", async () => {
		await using gw = await imageGateway(imageModel("openrouter", "router-image-test", "openrouter-images"), () =>
			Response.json({
				created: 1,
				data: [{ b64_json: IMAGE_DATA, media_type: "image/webp" }],
				usage: { prompt_tokens: 5, completion_tokens: 9, total_tokens: 14, cost: 0.42 },
			}),
		);
		const recorded: object[] = [];
		vi.spyOn(gw.storage.usage, "observe").mockImplementation(entry => recorded.push(entry));
		const body = {
			model: "router-image-test",
			prompt: "paint a forest",
			n: 1,
			aspect_ratio: "16:9",
			image_size: "1536x1024",
			response_format: "b64_json",
		};
		try {
			const response = await gw.post("/v1/images", body, {
				"x-omp-install-id": "image-client",
				"x-omp-hostname": "render-box",
				"x-omp-app": "image-suite",
			});
			expect(response.status).toBe(200);
			expect(gw.calls).toMatchObject([
				{ url: "https://openrouter.example/v1/images", auth: "Bearer key-openrouter", json: body },
			]);
			await response.json();
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
			expect(recorded).toHaveLength(1);
			expect(recorded[0]).toMatchObject({
				provider: "openrouter",
				model: "router-image-test",
				usage: { input: 5, output: 9, cacheRead: 0, cacheWrite: 0 },
				costUsd: 0.42,
				client: { installId: "image-client", hostname: "render-box", app: "image-suite" },
			});
		});
	});

	it("records cost-only wire usage to the hook and the broker observer", async () => {
		const model = imageModel("openrouter", "cost-only-image", "openrouter-images");
		const events: GatewayUsageEvent[] = [];
		const fetchStub: FetchImpl = async () =>
			Response.json({
				created: 1,
				data: [{ b64_json: IMAGE_DATA, media_type: "image/webp" }],
				usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, cost: 0.42 },
			});
		await withGateway(
			[model],
			fetchStub,
			async (url, storage) => {
				const recorded: Parameters<AuthStorage["usage"]["observe"]>[0][] = [];
				vi.spyOn(storage.usage, "observe").mockImplementation(entry => recorded.push(entry));
				const response = await gatewayRequest(url, "/v1/images", {
					model: model.id,
					prompt: "paint a forest",
					n: 1,
					response_format: "b64_json",
				});
				expect(response.status).toBe(200);
				await response.json();
				expect(events).toHaveLength(1);
				expect(events[0]?.usage.cost.total).toBe(0.42);
				expect(recorded).toHaveLength(1);
				expect(recorded[0]).toMatchObject({ usage: { input: 0, output: 0 }, costUsd: 0.42 });
			},
			{ onUsage: event => events.push(event) },
		);
	});

	it("attributes rotated image usage to the key that served it", async () => {
		const model = imageModel("openrouter", "rotated-image", "openrouter-images");
		const events: GatewayUsageEvent[] = [];
		const attempts: Array<string | null> = [];
		let secondCredentialId: number | undefined;
		const fetchStub: FetchImpl = async (_input, init) => {
			const authorization = new Headers(init?.headers).get("authorization");
			attempts.push(authorization);
			if (authorization === "Bearer key-one") throw new ProviderHttpError("expired credential", 401);
			return Response.json({
				created: 1,
				data: [{ b64_json: IMAGE_DATA, media_type: "image/webp" }],
				usage: { prompt_tokens: 5, completion_tokens: 9, total_tokens: 14, cost: 0.42 },
			});
		};
		await withGateway(
			[model],
			fetchStub,
			async (url, storage) => {
				secondCredentialId = storage.credentials
					.list("openrouter")
					.find(row => row.credential.type === "api_key" && row.credential.key === "key-two")?.id;
				expect(secondCredentialId).toBeNumber();
				const response = await gatewayRequest(url, "/v1/images", {
					model: model.id,
					prompt: "rotate key",
					n: 1,
					response_format: "b64_json",
				});
				expect(response.status).toBe(200);
				expect(attempts).toEqual(["Bearer key-one", "Bearer key-two"]);
				expect(events).toHaveLength(1);
				expect(events[0]?.account).toBe(`credential:${secondCredentialId}`);
			},
			{
				onUsage: event => events.push(event),
				apiKeys: ["key-one", "key-two"],
			},
		);
	});

	it("rejects invalid input images before resolving provider credentials", async () => {
		const model = imageModel("openai", "gpt-image-test", "openai-images");
		let upstreamCalls = 0;
		const fetchStub: FetchImpl = async () => {
			upstreamCalls++;
			throw new Error("unexpected upstream call");
		};
		for (const seedCredentials of [false, true]) {
			await withGateway(
				[model],
				fetchStub,
				async (url, storage) => {
					const credentialResolution = vi.spyOn(storage.keys, "getWithCredential");
					try {
						for (const reference of ["data:image/png;base64,Y", `data:image/x#test;base64,${IMAGE_DATA}`]) {
							const response = await gatewayRequest(url, "/v1/images/generations", {
								model: "gpt-image-test",
								prompt: "paint",
								input_references: [{ url: reference }],
							});
							expect(response.status).toBe(400);
							expect(await response.json()).toMatchObject({
								error: { code: 400, type: "invalid_request_error" },
							});
						}
						expect(credentialResolution).not.toHaveBeenCalled();
					} finally {
						credentialResolution.mockRestore();
					}
=======
			expect(recorded).toMatchObject([
				{
					provider: "openrouter",
					model: "router-image-test",
					usage: { input: 5, output: 9, cacheRead: 0, cacheWrite: 0 },
					costUsd: 0.42,
					client: { installId: "image-client", hostname: "render-box", app: "image-suite" },
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
				},
			]);
		} finally {
			vi.restoreAllMocks();
		}
	});

	it.each([false, true])(
		"rejects invalid input images before resolving provider credentials (seeded: %p)",
		async seed => {
			await using gw = await imageGateway(imageModel("openai", "gpt-image-test"), unexpectedUpstream, seed);
			const credentialResolution = vi.spyOn(gw.storage.keys, "getWithCredential");
			try {
				for (const url of ["data:image/png;base64,Y", `data:image/x#test;base64,${IMAGE_DATA}`]) {
					const response = await gw.post("/v1/images/generations", {
						model: "gpt-image-test",
						prompt: "paint",
						input_references: [{ url }],
					});
					expect(response.status).toBe(400);
					expect(await response.json()).toMatchObject({ error: { code: 400, type: "invalid_request_error" } });
				}
				expect(credentialResolution).not.toHaveBeenCalled();
				expect(gw.calls).toHaveLength(0);
			} finally {
				credentialResolution.mockRestore();
			}
		},
	);

	it.each(["legacy", "OpenAI"])("preserves image bytes and MIME punctuation in %s JSON edits", async format => {
		const mimeType = "image/x!$&^_.+-test";
		const inlineImage = toDataUrl({ data: IMAGE_DATA, mimeType });
		await using gw = await imageGateway(imageModel("openai", "gpt-image-mime-test"), () => imageAnswer());
		const response = await gw.post(format === "legacy" ? "/v1/images/generations" : "/v1/images/edits", {
			model: "gpt-image-mime-test",
			prompt: "paint",
			...(format === "legacy"
				? { input_references: [{ type: "image_url", url: inlineImage }] }
				: { images: [{ image_url: inlineImage }] }),
		});
		expect(response.status).toBe(200);
		expect(gw.calls).toHaveLength(1);
		const image = formOf(gw.calls[0].init).get("image");
		if (!(image instanceof File)) throw new Error("Expected upstream image file");
		expect(image.type).toBe(mimeType);
		expect(new Uint8Array(await image.arrayBuffer())).toEqual(Buffer.from(IMAGE_DATA, "base64"));
	});

	it("rejects URL responses before dispatch and reports unknown models", async () => {
		await using gw = await imageGateway(imageModel("openai", "gpt-image-test"), unexpectedUpstream);
		const unsupported = await gw.post("/v1/images/generations", {
			model: "gpt-image-test",
			prompt: "paint",
			response_format: "url",
		});
		expect(unsupported.status).toBe(400);
		expect(await unsupported.json()).toMatchObject({ error: { code: 400, type: "invalid_request_error" } });

		const missing = await gw.post("/v1/images/generations", { model: "missing-image-model", prompt: "paint" });
		expect(missing.status).toBe(404);
		expect(await missing.json()).toEqual({
			error: { code: 404, type: "invalid_request_error", message: "Unknown model: missing-image-model" },
		});
		expect(gw.calls).toHaveLength(0);
	});
	it("rejects image JSON above the wire cap before provider dispatch", async () => {
		const model = imageModel("openai", "gpt-image-limit", "openai-images");
		let upstreamCalls = 0;
		const fetchStub: FetchImpl = async () => {
			upstreamCalls++;
			return Response.json({ data: [{ b64_json: IMAGE_DATA }] });
		};
		await withGateway([model], fetchStub, async url => {
			const prefix = JSON.stringify({ model: model.id, prompt: "paint" });
			const body = `${prefix}${" ".repeat(48 * 1024 * 1024 + 1 - new TextEncoder().encode(prefix).byteLength)}`;
			const response = await fetch(`${url}/v1/images/generations`, {
				method: "POST",
				headers: {
					Authorization: "Bearer gateway-token",
					"Content-Type": "application/json",
				},
				body,
			});
			expect(response.status).toBe(413);
			expect(upstreamCalls).toBe(0);
		});
	});

	it("downloads URL image responses into canonical inline bytes", async () => {
		const bytes = new TextEncoder().encode("downloaded-image");
		const fetchStub: FetchImpl = async input =>
			input.toString() === "https://cdn.example/result.webp"
				? new Response(bytes, { headers: { "content-type": "image/webp" } })
				: Response.json({ data: [{ url: "https://cdn.example/result.webp" }] });
		const result = await generateImage(
			imageModel("openai", "url-image-test"),
			{ prompt: "paint" },
			{ apiKey: "test-key", fetch: fetchStub },
		);
		expect(result.images).toEqual([{ data: bytes.toBase64(), mimeType: "image/webp" }]);
	});
});
