import { afterEach, beforeEach, describe, expect, it } from "bun:test";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import { bearerTokenAuthorizer, startAuthGateway, type AuthGatewayServerHandle } from "@oh-my-pi/pi-ai/auth-gateway";
import { AuthStorage } from "@oh-my-pi/pi-ai/auth-storage";
=======
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { type Gateway, startGateway } from "./helpers/tai7";

const openaiSpeech = getBundledModel("deepinfra", "hexgrad/Kokoro-82M");
const xaiSpeech = getBundledModel("xai", "grok-tts");
const AUDIO = new Uint8Array([1, 3, 3, 7]);

let gw: Gateway;
beforeEach(async () => {
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	storage = await AuthStorage.create(":memory:");
	storage.keys.setRuntime("deepinfra", "deepinfra-secret");
	storage.keys.setRuntime("xai", "xai-secret");
	calls = [];
	upstreamAudio = new Uint8Array([1, 3, 3, 7]);
	const fetchImpl: FetchImpl = async (input, init) => {
		if (typeof init?.body !== "string") throw new Error("Expected a JSON speech request body");
		const headers = new Headers(init.headers);
		calls.push({
			url: String(input),
			authorization: headers.get("authorization"),
			body: JSON.parse(init.body),
		});
		return new Response(upstreamAudio, { status: 200, headers: { "Content-Type": "application/octet-stream" } });
	};
	gateway = startAuthGateway({
		bind: "127.0.0.1:0",
		authorize: bearerTokenAuthorizer(["gateway-token"]),
		storage,
		resolveModel: modelId => models[modelId],
		version: "test",
		fetch: fetchImpl,
=======
	gw = await startGateway({
		keys: { deepinfra: "deepinfra-secret", xai: "xai-secret" },
		models: [openaiSpeech, xaiSpeech],
		upstream: () => new Response(AUDIO, { headers: { "Content-Type": "application/octet-stream" } }),
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	});
});
afterEach(() => gw.close());

describe("auth-gateway speech", () => {
	it.each([
		{
			name: "translates OpenAI speech JSON and returns raw MP3 bytes",
			request: {
				model: openaiSpeech.id,
				input: "Speak warmly",
				voice: "sky",
				response_format: "mp3",
				speed: 1.2,
				instructions: "Sound welcoming",
			},
			contentType: "audio/mpeg",
			upstream: {
				url: `${openaiSpeech.baseUrl}/audio/speech`,
				auth: "Bearer deepinfra-secret",
				json: {
					model: openaiSpeech.id,
					input: "Speak warmly",
					response_format: "mp3",
					voice: "sky",
					speed: 1.2,
					instructions: "Sound welcoming",
				},
			},
		},
		{
			name: "maps OpenAI speech fields to the xAI TTS payload",
			request: { model: xaiSpeech.id, input: "Hello from xAI", voice: "ara", response_format: "wav", speed: 1.2 },
			contentType: "audio/wav",
			upstream: {
				url: `${xaiSpeech.baseUrl}/tts`,
				auth: "Bearer xai-secret",
				json: {
					text: "Hello from xAI",
					voice_id: "ara",
					language: "auto",
					speed: 1.2,
					output_format: { codec: "wav", sample_rate: 24_000 },
				},
			},
		},
	])("$name", async ({ request, contentType, upstream }) => {
		const response = await gw.post("/v1/audio/speech", request);
		expect(response.status).toBe(200);
		expect(response.headers.get("Content-Type")).toBe(contentType);
		expect(new Uint8Array(await response.arrayBuffer())).toEqual(AUDIO);
		expect(gw.calls).toHaveLength(1);
		expect(gw.calls[0]).toMatchObject(upstream);
		expect(gw.calls[0].json).toEqual(upstream.json);
	});

	it.each([
		{
			name: "an unsupported response_format",
			request: { model: openaiSpeech.id, input: "No OGG", response_format: "ogg" },
			status: 400,
		},
		{
			name: "a schema-valid codec the xAI adapter rejects",
			request: { model: xaiSpeech.id, input: "No FLAC", response_format: "flac" },
			status: 400,
			message: "xai-tts does not support flac output; use mp3, wav or pcm",
		},
		{
			name: "xAI input past the adapter character limit",
			request: { model: xaiSpeech.id, input: "a".repeat(60_001) },
			status: 400,
			message: "xai-tts input exceeds the 60000-character limit",
		},
		{
			name: "an unknown speech model",
			request: { model: "missing-voice-model", input: "Hello" },
			status: 404,
			message: "Unknown model: missing-voice-model",
		},
	])("rejects $name before dispatch", async ({ request, status, message }) => {
		const response = await gw.post("/v1/audio/speech", request);
		expect(response.status).toBe(status);
		expect(await response.json()).toMatchObject({
			error: { code: status, type: "invalid_request_error", ...(message && { message }) },
		});
		expect(gw.calls).toHaveLength(0);
	});
});
