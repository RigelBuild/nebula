import * as transcriptions from "../../providers/transcriptions-server";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import { transcribeAudio } from "../../transcription";
import { deterministicUuid } from "../../utils/deterministic-id";
import {
	type AuthGatewayRouteOptions,
	buildGatewayApiKeyResolver,
	gatewayAttemptOutcomes,
	gatewayRequestLogFields,
	mirrorRequestAbort,
	recordGatewayUsage,
	resolveGatewayAccount,
	resolveGatewayApiKey,
	resolveGatewayModel,
} from "../dispatch";
import { gatewayResponseHeaders, json, resolveClientIdentity, codedErrorResponse } from "../http";
import { gatewayLogContext, logGatewayRequestFailure } from "../logging";
import type { CallerIdentity } from "../types";

/** OpenAI-compatible `POST /v1/audio/transcriptions` gateway handler. */
export async function handleTranscriptions(
	bootOpts: AuthGatewayRouteOptions,
	req: Request,
	peer: string,
	caller: CallerIdentity,
): Promise<Response> {
	const startedAt = performance.now();
	const requestId = crypto.randomUUID();
	const controller = mirrorRequestAbort(req);
	const aborted = (): Response => codedErrorResponse(499, "request_aborted", "client closed request");
	if (controller.signal.aborted) return aborted();

	let parsed: transcriptions.TranscriptionParsedRequest;
	try {
		parsed = await transcriptions.parseRequest(req);
	} catch (error) {
		if (controller.signal.aborted) return aborted();
		const message = error instanceof Error ? error.message : String(error);
		const status = error instanceof transcriptions.TranscriptionWireError ? error.status : 400;
		return codedErrorResponse(status, "invalid_request_error", message);
	}
	if (controller.signal.aborted) return aborted();

	const model = await resolveGatewayModel(bootOpts.resolveModel, parsed.modelId, caller);
	if (controller.signal.aborted) return aborted();
	if (!model) {
		return codedErrorResponse(404, "invalid_request_error", `Unknown model: ${parsed.modelId}`);
	}
	if (model.api !== "openai-transcriptions") {
		const detail =
			model.api === "local-inference"
				? `Model ${parsed.modelId} runs on-device only and cannot be served by the auth gateway`
				: `Model ${parsed.modelId} does not support audio transcription`;
		return codedErrorResponse(400, "invalid_request_error", detail);
	}

	const client = resolveClientIdentity(req.headers);
	const sessionId = deterministicUuid(`transcriptions\u0000${model.provider}/${model.id}`);
	const apiKey = await resolveGatewayApiKey(
		bootOpts,
		model,
		sessionId,
		controller.signal,
		peer,
		gatewayLogContext(requestId, caller, "transcriptions", model.provider, model.id),
	);
	if (controller.signal.aborted) return aborted();
	if ("status" in apiKey) {
		return codedErrorResponse(apiKey.status, apiKey.type, apiKey.message);
	}
	let account = resolveGatewayAccount(apiKey);
	let credentialId = apiKey.credentialId;

	logger.debug("auth-gateway request", {
		requestId,
		format: "transcriptions",
		model: model.id,
		resolvedProvider: model.provider,
		resolvedModel: model.id,
		stream: false,
		peer,
		...gatewayRequestLogFields(bootOpts, apiKey),
	});

	const outcomes = gatewayAttemptOutcomes(bootOpts, model, client, requestId);
	try {
		const result = await transcribeAudio(model, parsed.request, {
			apiKey: buildGatewayApiKeyResolver(
				bootOpts,
				model,
				sessionId,
				apiKey,
				controller.signal,
				"transcriptions",
				peer,
				resolved => {
					account = resolveGatewayAccount(resolved);
					credentialId = resolved.credentialId;
				},
				bootOpts.onUsageLimit,
				outcomes.onAttemptFailed,
				gatewayLogContext(requestId, caller, "transcriptions", model.provider, model.id),
			),
			fetch: bootOpts.fetch,
			signal: controller.signal,
		});
		recordGatewayUsage(bootOpts, model, client, result.usage, { requestId, outcome: "ok", account, credentialId });
		return json(
			200,
			transcriptions.encodeResponse(result),
			gatewayResponseHeaders(model, { requestId, costUsd: result.usage.cost.total, startedAt }),
		);
	} catch (error) {
		outcomes.recordFinal(credentialId, error, controller.signal.aborted ? "aborted" : "error");
		if (controller.signal.aborted) return aborted();
		const classified = classifyGatewayError(error);
		logGatewayRequestFailure(
			gatewayLogContext(requestId, caller, "transcriptions", model.provider, model.id),
			classified.status,
			credentialId,
		);
		return codedErrorResponse(classified.status, classified.type, classified.message);
	}
=======
import { isTranscriptionApi, transcribeAudio } from "../../transcription";
import type { TranscriptionResult } from "../../transcription/types";
import type { AuthGatewayRouteOptions } from "../dispatch";
import { handleUnaryGatewayRoute, type UnaryGatewayRoute } from "./unary";

const ROUTE: UnaryGatewayRoute<transcriptions.TranscriptionParsedRequest, TranscriptionResult> = {
	format: "transcriptions",
	failure: "transcription",
	parse: transcriptions.parseRequest,
	parseErrorStatus: error => (error instanceof transcriptions.TranscriptionWireError ? error.status : 400),
	unsupported: (model, modelId) => {
		if (isTranscriptionApi(model.api)) return undefined;
		return model.api === "local-inference"
			? `Model ${modelId} runs on-device only and cannot be served by the auth gateway`
			: `Model ${modelId} does not support audio transcription`;
	},
	call: (model, parsed, options) => transcribeAudio(model, parsed.request, options),
	encode: result => transcriptions.encodeResponse(result),
};

/** OpenAI-compatible `POST /v1/audio/transcriptions` gateway handler. */
export function handleTranscriptions(bootOpts: AuthGatewayRouteOptions, req: Request, peer: string): Promise<Response> {
	return handleUnaryGatewayRoute(ROUTE, bootOpts, req, peer);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
}
