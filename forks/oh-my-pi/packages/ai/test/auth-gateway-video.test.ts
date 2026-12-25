import { afterEach, describe, expect, it, vi } from "bun:test";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { bearerTokenAuthorizer, type GatewayUsageEvent, startAuthGateway } from "@oh-my-pi/pi-ai/auth-gateway";
import type { AuthGatewayServerHandle } from "@oh-my-pi/pi-ai/auth-gateway/types";
import { AuthStorage } from "@oh-my-pi/pi-ai/auth-storage";
=======
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
import { decodeGatewayJobId, encodeGatewayJobId } from "@oh-my-pi/pi-ai/providers/video-server";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import type { Api, Model, ModelSpec } from "@oh-my-pi/pi-catalog/types";
import { type Gateway, startGateway, type UpstreamCall } from "./helpers/tai7";

const VIDEO_BYTES = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);
const UPSTREAM_JOB = "https://openrouter.ai/api/v1/videos/job-upstream-123";

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
interface UpstreamRequest {
	url: string;
	method: string;
	authorization: string | null;
	body?: unknown;
}

interface Harness {
	url: string;
	storage: AuthStorage;
	upstream: UpstreamRequest[];
	handle: AuthGatewayServerHandle;
	dir: string;
	events: GatewayUsageEvent[];
}

function model(id: string, api: Api = "openrouter-video", kind: "video" | undefined = "video"): Model<Api> {
	return buildModel({
=======
const videoModel = (id: string, api: Api = "openrouter-video", kind?: "video"): Model<Api> =>
	buildModel({
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		id,
		name: id,
		api,
		provider: "openrouter",
		baseUrl: "https://openrouter.ai/api/v1",
		reasoning: false,
		input: ["text", "image"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: null,
		maxTokens: null,
		...(kind && { kind }),
	} satisfies ModelSpec<Api>);

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
async function boot(): Promise<Harness> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gw-video-"));
	const storage = await AuthStorage.create(path.join(dir, "auth.db"));
	storage.keys.setRuntime("openrouter", "openrouter-secret");
	const video = model("google/veo-3.1");
	const wrongApi = model("openrouter/auto", "openrouter", undefined);
	const upstream: UpstreamRequest[] = [];
	const events: GatewayUsageEvent[] = [];
	const fetchImpl: FetchImpl = async (input, init) => {
		const url = String(input);
		const method = init?.method ?? "GET";
		const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
		upstream.push({
			url,
			method,
			authorization: new Headers(init?.headers).get("authorization"),
			...(body !== undefined && { body }),
		});
		if (url.endsWith("/videos") && method === "POST") {
			return Response.json(
				{
					id: "job-upstream-123",
					polling_url: "https://openrouter.ai/api/v1/videos/job-upstream-123",
					status: "pending",
				},
				{ status: 202 },
			);
		}
		if (url.endsWith("/videos/job-no-usage") && method === "GET") {
			return Response.json({
				id: "job-no-usage",
				polling_url: "https://openrouter.ai/api/v1/videos/job-no-usage",
				status: "completed",
				unsigned_urls: [],
			});
		}
		if (url.endsWith("/videos/job-upstream-123") && method === "GET") {
			return Response.json({
				id: "job-upstream-123",
				generation_id: "generation-456",
				polling_url: "https://openrouter.ai/api/v1/videos/job-upstream-123",
				status: "completed",
				unsigned_urls: ["https://openrouter.ai/api/v1/videos/job-upstream-123/content?index=0"],
				usage: { cost: 0.4, is_byok: false },
			});
		}
		if (url.endsWith("/videos/job-upstream-123/content") && method === "GET") {
			return new Response(VIDEO_BYTES, {
				headers: { "Content-Type": "video/mp4", "Content-Length": String(VIDEO_BYTES.byteLength) },
			});
		}
		return Response.json({ error: { message: "unexpected upstream request" } }, { status: 500 });
	};
	const handle = startAuthGateway({
		bind: "127.0.0.1:0",
		authorize: bearerTokenAuthorizer(["gw-token"]),
		storage,
		resolveModel: id => {
			if (id === video.id || id === `openrouter/${video.id}`) return video;
			if (id === wrongApi.id || id === `openrouter/${wrongApi.id}`) return wrongApi;
			return undefined;
		},
		version: "test",
		fetch: fetchImpl,
		onUsage: event => {
			events.push(event);
		},
	});
	return { url: handle.url, storage, upstream, handle, dir, events };
=======
function answer({ url, method }: UpstreamCall): Response {
	if (url.endsWith("/videos") && method === "POST") {
		return Response.json({ id: "job-upstream-123", polling_url: UPSTREAM_JOB, status: "pending" }, { status: 202 });
	}
	if (url === UPSTREAM_JOB) {
		return Response.json({
			id: "job-upstream-123",
			generation_id: "generation-456",
			polling_url: UPSTREAM_JOB,
			status: "completed",
			unsigned_urls: [`${UPSTREAM_JOB}/content?index=0`],
			usage: { cost: 0.4, is_byok: false },
		});
	}
	if (url.endsWith("/videos/job-upstream-123/content")) {
		return new Response(VIDEO_BYTES, {
			headers: { "Content-Type": "video/mp4", "Content-Length": String(VIDEO_BYTES.byteLength) },
		});
	}
	return Response.json({ error: { message: "unexpected upstream request" } }, { status: 500 });
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
}

const SUBMISSION = {
	prompt: "A lighthouse in a storm",
	duration: 8,
	resolution: "1080p",
	aspect_ratio: "16:9",
	frame_images: [
		{ type: "image_url", image_url: { url: "https://example.com/first.png" }, frame_type: "first_frame" },
	],
	generate_audio: true,
	seed: 42,
};

describe("auth-gateway asynchronous video generation", () => {
	let gw: Gateway | undefined;
	afterEach(async () => {
		vi.restoreAllMocks();
		await gw?.close();
		gw = undefined;
	});
	const boot = async () => {
		gw = await startGateway({
			keys: { openrouter: "openrouter-secret" },
			models: [
				videoModel("google/veo-3.1", "openrouter-video", "video"),
				videoModel("openrouter/auto", "openrouter"),
			],
			upstream: answer,
		});
		return gw;
	};
	/** Submits SUBMISSION and returns the stateless gateway job id. */
	async function submit(harness: Gateway): Promise<string> {
		const response = await harness.post("/v1/videos", { model: "openrouter/google/veo-3.1", ...SUBMISSION });
		expect(response.status).toBe(202);
		const { id } = (await response.json()) as { id: string };
		return id;
	}

	it("submits with the broker credential and returns a stateless gateway job id", async () => {
		const harness = await boot();
		const response = await harness.post("/v1/videos", { model: "openrouter/google/veo-3.1", ...SUBMISSION });
		expect(response.status).toBe(202);
		const body = (await response.json()) as { id: string };
		expect(decodeGatewayJobId(body.id)).toEqual({
			provider: "openrouter",
			modelId: "google/veo-3.1",
			upstreamId: "job-upstream-123",
		});
		expect(body).toMatchObject({ status: "pending", polling_url: `${harness.url}/v1/videos/${body.id}` });
		expect(harness.calls).toMatchObject([
			{
				url: "https://openrouter.ai/api/v1/videos",
				method: "POST",
				auth: "Bearer openrouter-secret",
				json: { model: "google/veo-3.1", ...SUBMISSION },
			},
		]);
	});

	it("polls upstream, rewrites content URLs, and records reported completion cost", async () => {
		const harness = await boot();
		const observed: object[] = [];
		vi.spyOn(harness.storage.usage, "observe").mockImplementation(entry => observed.push(entry));
		const id = await submit(harness);
		const response = await harness.get(`/v1/videos/${id}`, { "x-omp-app": "video-client" });
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			id,
			status: "completed",
			polling_url: `${harness.url}/v1/videos/${id}`,
			generation_id: "generation-456",
			unsigned_urls: [`${harness.url}/v1/videos/${id}/content`],
			usage: { cost: 0.4 },
		});
		expect(harness.calls.at(-1)).toMatchObject({
			url: UPSTREAM_JOB,
			method: "GET",
			auth: "Bearer openrouter-secret",
		});
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		expect(observed).toEqual([
			expect.objectContaining({ provider: "openrouter", model: "google/veo-3.1", costUsd: 0.4 }),
		]);
		expect(harness.events).toHaveLength(1);
		expect(harness.events[0]).toMatchObject({ requestId: gatewayId, usage: { cost: { total: 0.4 } } });
		const repeated = await fetch(`${harness.url}/v1/videos/${gatewayId}`, {
			headers: { Authorization: "Bearer gw-token", "x-omp-app": "video-client" },
		});
		expect(repeated.status).toBe(200);
		expect(harness.events).toHaveLength(2);
		expect(harness.events[1]).toMatchObject({ requestId: gatewayId, usage: { cost: { total: 0.4 } } });

		const noUsageId = encodeGatewayJobId({
			provider: "openrouter",
			modelId: "google/veo-3.1",
			upstreamId: "job-no-usage",
		});
		const noUsage = await fetch(`${harness.url}/v1/videos/${noUsageId}`, {
			headers: { Authorization: "Bearer gw-token" },
		});
		expect(noUsage.status).toBe(200);
		expect(harness.events).toHaveLength(2);
	});

	it("records a completed poll without a credential row even when one is stored", async () => {
		harness = await boot();
		await harness.storage.credentials.set("openrouter", [{ type: "api_key", key: "openrouter-stored" }]);
		const observed: Array<{ credentialId?: number }> = [];
		const outcomes: unknown[] = [];
		vi.spyOn(harness.storage.usage, "observe").mockImplementation(entry => observed.push(entry));
		vi.spyOn(harness.storage.usage, "observeOutcome").mockImplementation(outcome => outcomes.push(outcome));
		const submitted = await submit(harness);
		const response = await fetch(`${harness.url}/v1/videos/${submitted.body.id as string}`, {
			headers: { Authorization: "Bearer gw-token" },
		});
		expect(response.status).toBe(200);
		expect(observed).toHaveLength(1);
		expect(observed[0]).not.toHaveProperty("credentialId");
		expect(outcomes).toEqual([]);
		expect(harness.events[0]).not.toHaveProperty("credentialId");
=======
		expect(observed).toMatchObject([{ provider: "openrouter", model: "google/veo-3.1", costUsd: 0.4 }]);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	});

	it("streams content bytes and the upstream media type", async () => {
		const harness = await boot();
		const response = await harness.get(`/v1/videos/${await submit(harness)}/content`);
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toBe("video/mp4");
		expect(response.headers.get("content-length")).toBe(String(VIDEO_BYTES.byteLength));
		expect(new Uint8Array(await response.arrayBuffer())).toEqual(VIDEO_BYTES);
		expect(harness.calls.at(-1)).toMatchObject({ url: `${UPSTREAM_JOB}/content`, auth: "Bearer openrouter-secret" });
	});

	it("rejects garbage ids, unknown encoded models, and models on the wrong API before upstream dispatch", async () => {
		const harness = await boot();
		const garbage = await harness.get("/v1/videos/not-base64!");
		expect(garbage.status).toBe(400);
		expect(await garbage.json()).toMatchObject({ error: { code: 400, type: "invalid_request_error" } });
		const unknown = encodeGatewayJobId({ provider: "missing", modelId: "video", upstreamId: "job-1" });
		expect((await harness.get(`/v1/videos/${unknown}`)).status).toBe(404);
		const wrongApi = encodeGatewayJobId({ provider: "openrouter", modelId: "openrouter/auto", upstreamId: "job-1" });
		const response = await harness.get(`/v1/videos/${wrongApi}`);
		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({
			error: { message: expect.stringContaining("does not support video") },
		});
		expect(harness.calls).toHaveLength(0);
	});
});
