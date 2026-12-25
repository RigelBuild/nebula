import { embed } from "../../embeddings";
import type { EmbeddingResult } from "../../embeddings/types";
import * as embeddings from "../../providers/embeddings-server";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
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

/** OpenAI-compatible `POST /v1/embeddings` gateway handler. */
export async function handleEmbeddings(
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

	let parsed: embeddings.EmbeddingsParsedRequest;
	try {
		parsed = await embeddings.parseRequest(req);
	} catch (error) {
		if (controller.signal.aborted) return aborted();
		const message = error instanceof Error ? error.message : String(error);
		const status = error instanceof embeddings.EmbeddingsWireError ? error.status : 400;
		return codedErrorResponse(status, "invalid_request_error", message);
	}
	if (controller.signal.aborted) return aborted();

	const model = await resolveGatewayModel(bootOpts.resolveModel, parsed.modelId, caller);
	if (controller.signal.aborted) return aborted();
	if (!model) {
		return codedErrorResponse(404, "invalid_request_error", `Unknown model: ${parsed.modelId}`);
	}
	if (model.api !== "openai-embeddings") {
		return codedErrorResponse(400, "invalid_request_error", `Model ${parsed.modelId} does not support embeddings`);
	}

	const client = resolveClientIdentity(req.headers);
	const sessionId = deterministicUuid(`embeddings\u0000${model.provider}/${model.id}`);
	const apiKey = await resolveGatewayApiKey(
		bootOpts,
		model,
		sessionId,
		controller.signal,
		peer,
		gatewayLogContext(requestId, caller, "embeddings", model.provider, model.id),
	);
	if (controller.signal.aborted) return aborted();
	if ("status" in apiKey) {
		return codedErrorResponse(apiKey.status, apiKey.type, apiKey.message);
	}
	let account = resolveGatewayAccount(apiKey);
	let credentialId = apiKey.credentialId;

	logger.debug("auth-gateway request", {
		requestId,
		format: "embeddings",
		model: model.id,
		resolvedProvider: model.provider,
		resolvedModel: model.id,
		stream: false,
		peer,
		...gatewayRequestLogFields(bootOpts, apiKey),
	});
	const outcomes = gatewayAttemptOutcomes(bootOpts, model, client, requestId);
	try {
		const result = await embed(model, parsed.request, {
			apiKey: buildGatewayApiKeyResolver(
				bootOpts,
				model,
				sessionId,
				apiKey,
				controller.signal,
				"embeddings",
				peer,
				resolved => {
					account = resolveGatewayAccount(resolved);
					credentialId = resolved.credentialId;
				},
				bootOpts.onUsageLimit,
				outcomes.onAttemptFailed,
				gatewayLogContext(requestId, caller, "embeddings", model.provider, model.id),
			),
			fetch: bootOpts.fetch,
			signal: controller.signal,
		});
		recordGatewayUsage(bootOpts, model, client, result.usage, { requestId, outcome: "ok", account, credentialId });
		return json(
			200,
			embeddings.encodeResponse(result, parsed.modelId),
			gatewayResponseHeaders(model, { requestId, costUsd: result.usage.cost.total, startedAt }),
		);
	} catch (error) {
		outcomes.recordFinal(credentialId, error, controller.signal.aborted ? "aborted" : "error");
		if (controller.signal.aborted) return aborted();
		const classified = classifyGatewayError(error);
		logGatewayRequestFailure(
			gatewayLogContext(requestId, caller, "embeddings", model.provider, model.id),
			classified.status,
			credentialId,
		);
		return codedErrorResponse(classified.status, classified.type, classified.message);
	}
=======
import type { AuthGatewayRouteOptions } from "../dispatch";
import { handleUnaryGatewayRoute, type UnaryGatewayRoute } from "./unary";

const ROUTE: UnaryGatewayRoute<embeddings.EmbeddingsParsedRequest, EmbeddingResult> = {
	format: "embeddings",
	failure: "embeddings",
	parse: embeddings.parseRequest,
	parseErrorStatus: error => (error instanceof embeddings.EmbeddingsWireError ? error.status : 400),
	unsupported: (model, modelId) =>
		model.api === "openai-embeddings" ? undefined : `Model ${modelId} does not support embeddings`,
	call: (model, parsed, options) => embed(model, parsed.request, options),
	encode: (result, parsed) => embeddings.encodeResponse(result, parsed.modelId),
};

/** OpenAI-compatible `POST /v1/embeddings` gateway handler. */
export function handleEmbeddings(bootOpts: AuthGatewayRouteOptions, req: Request, peer: string): Promise<Response> {
	return handleUnaryGatewayRoute(ROUTE, bootOpts, req, peer);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
}
