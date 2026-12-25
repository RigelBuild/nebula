<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
import { AUTH_ROSTER_COMMAND, parseAuthRosterOutput } from "./roster-contract.js";
=======
import { EndpointHistory, type ChannelHistoryPageOptions } from "./endpoint-history.js";
export { MULTI_FILTER_BATCH, MULTI_FILTER_READ_CONCURRENCY } from "./endpoint-history.js";
import { type NativeConnectionBinding } from "./native-connection.js";
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
import { EventEmitter } from "node:events";
import {
  type NatsConnection,
} from "@nats-io/transport-node";
import {
  responderFromLease,
  responderFromProbe,
  type LivenessAnswer,
  type LivenessPlane,
  type ResponderState,
} from "./liveness.js";
<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
import { processRuntime } from "./process-runtime.js";
import { agentCredentialLifecycleUid, credsClaims, credsFingerprint, credsRenewalDelayMs, idFromCreds } from "./identity.js";
import { nativeCredsAuthenticator } from "./creds-authenticator.js";
import { armRenewal, renewalDeadlineMs, jitteredBackoffMs } from "./renewal.js";
import { requireBrokerFloor } from "./broker-floor.js";
import { withDeadline } from "./deadline.js";
import { inspectCredHealth } from "./provision.js";
import {
  parseSecretStoreIdentity,
  type SecretStoreIdentity,
} from "./secret-store.js";
import { BIND_SPLIT_REISSUES, resolveService, invokeCommand, goalFollowRefusal, submitAndFollowGoal, type ResolvedService, type SubmitAndFollowGoalOptions } from "./endpoint-invoke.js";
import type { GoalResultFact } from "./endpoint-action.js";
import { EpEnvelopeError, respondedButUnbound, replyRefusedBeforeEffect, replyTargetUnmapped, EP_BIND_REFUSED, type EpBindRefusedDetail } from "./endpoint-envelope.js";
=======
import { EndpointPresence, type CardMetaChanges, type PresenceView } from "./endpoint-presence.js";
export { PresenceWriteStuckError, type CardMetaChanges, type PresenceView } from "./endpoint-presence.js";
import { BIND_SPLIT_REISSUES, resolveService, type ResolvedService, type SubmitAndFollowGoalOptions } from "./endpoint-invoke.js";
import { EpEnvelopeError, respondedButUnbound, replyRefusedBeforeEffect, replyTargetUnmapped } from "./endpoint-envelope.js";
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
import { isRepeatSafeCommand } from "./endpoint-grants.js";
import type { EpCaller, EpPrincipal, IssuedCaller, PrincipalAuthority } from "./endpoint-subjects.js";
import { type EpPrincipalCommandDef } from "./endpoint-serve.js";
import { epPrincipalCall, type EpArgsFit } from "./endpoint-call.js";
import type { EndpointReply } from "./endpoint-envelope.js";
import type { CompiledContract } from "./schema-profile.js";
import { issuedPermitsSubject } from "./issued-authority.js";
import type { RegistryEndpointsInput, RegistryEndpointsOutput } from "./registry-contract.js";
import { listRegistryEndpoints } from "./registry-client.js";
import type { EpVerbTarget, EpAttributedReply } from "./endpoint-verbs.js";
import { isJetStreamMissing } from "./jetstream-missing.js";
import { assertValidName } from "./resolve.js";
<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
import { EVICT_PRINCIPALS_MAX } from "./evict.js";
import { DEFAULT_HEARTBEAT_MS, nextHeartbeat } from "./presence-heartbeat.js";
import { createSpaceStreams, dmDurableConfig, dlvDurableConfig, taskDurableConfig, fanoutDurableConfig, inboxReaderConfig, MANAGER_LEASE_TTL_MS, MANAGER_LEASE_ATTEMPT_MS, TTL_RECONCILE_CANARY_KEY, PRESENCE_STORAGE } from "./streams.js";
import { DELIVERY_LIMIT_HEADER, HISTORY_NO_COUNT, PLANE3_MAX_MSGS_PER_SUBJECT } from "./backup-config.js";
=======
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
import {
  JetStreamApiCodes,
  type JetStreamManager,
  type Consumer,
} from "@nats-io/jetstream";
import { type PushConsumer } from "@nats-io/jetstream";

import type {
  AgentCard,
  ChannelConfig,
  ControlReply,
  ControlRequest,
  ControlRequestInit,
  EndpointRef,
  Part,
  Presence,
  PresencePrompts,
  PresenceAgentEndpoint,
  PresenceSent,
  PresenceOptions, PresenceNativeControls,
  PresenceStatus,
  PresenceCondition,
  AttentionMode,
  ChannelMode,
  CotalMessage,
  PluginMentionPointer,
  DmHistoryRead,
  HistoryMessage,
  DeliveryClass,
  MembershipChange,
  MembershipSnapshot,
} from "./types.js";
import type { ReadGrant } from "./acls.js";
import type { DeliveryLeaseInfo, ManagerLeaseInfo } from "./lease.js";
import { protectedConnection } from "./broker-protected.js";
import { EndpointDeliveryLease } from "./endpoint-delivery-lease.js";
import { EndpointDeliveryPlane, type MaybePromise } from "./endpoint-delivery-plane.js";
import { EndpointControlPlane } from "./endpoint-control-plane.js";
import { EndpointMessaging, type MulticastOptions } from "./endpoint-messaging.js";
import { EndpointDurableBackstop } from "./endpoint-durable-backstop.js";
import { EndpointDurable } from "./endpoint-durable.js";
import { EndpointAnycast } from "./endpoint-anycast.js";
import { EndpointConsumers } from "./endpoint-consumers.js";
import { EndpointPrincipalServe } from "./endpoint-principal-serve.js";
import { EndpointSubscriptions, membershipConsumerReleased } from "./endpoint-subscriptions.js";
import { EndpointChannelDiscovery } from "./endpoint-channel-discovery.js";
import { EndpointChannelPositions, type PluginChannelPosition } from "./endpoint-channel-positions.js";
import { EndpointLiveness } from "./endpoint-liveness.js";
import { EndpointCredentials } from "./endpoint-credentials.js";
import { EndpointReconnect } from "./endpoint-reconnect.js";
import { EndpointConnection } from "./endpoint-connection.js";
import { EndpointProvisioning } from "./endpoint-provisioning.js";
import { EndpointBootMemberships } from "./endpoint-boot-memberships.js";
import type { EndpointParts } from "./endpoint-parts.js";
import { isRecord } from "./endpoint-inbound.js";
import { isCasLoss } from "./endpoint-records.js";
import { endpointUserInboxId, type EndpointIdentity } from "./endpoint-identity.js";
import { processRuntime } from "./process-runtime.js";
import { newConnectionState, type ConnectionState } from "./endpoint-connection-state.js";
import { newLifecycleState, type LifecycleState } from "./endpoint-lifecycle-state.js";
import { newCredentialState, type CredentialState } from "./endpoint-credential-state.js";
import { newChannelRegistryState, type ChannelRegistryState } from "./endpoint-channel-registry-state.js";
import { newDeliveryState, type DeliveryState } from "./endpoint-delivery-state.js";
import type { AnycastStatus } from "./anycast-requests.js";
import {
<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
  anycastSubject,
  assertValidOwnerToken,
  assertValidRole,
  CHANNEL_DEFAULTS_KEY,
  chatStream,
  chatHistDurable,
  chatSubject,
  historyReaderConsumer,
  calloutReaderId,
  HISTORY_READERS,
  controlServiceSubject,
  livenessSubject,
  livenessServeFilter,
  CONTROL_DELIVERY,
  CONTROL_DELIVERY_ADMIN,
  dmStream,
  dmDurable,
  dlvStream,
  dlvDurable,
  dlvSubject,
  dinboxSubject,
  inboxStream,
  parseDinboxPrincipal,
  FANOUT_DURABLE,
  INBOX_READER_DURABLE,
  leaseKey,
  managerBucket,
  MANAGER_LEASE_KEY,
  MANAGER_RENEWAL_LEASE_KEY,
  managerLeaseKey,
  chatWildcard,
  assertValidChannel,
  channelInAllow,
  membershipInAllow,
  isConcreteChannel,
  isChannelFamily,
  familiesCovering,
  normalizeMentions,
  parseSubject,
  isPrincipalOwnerToken,
  assertInboxConnId,
  type ParsedSubject,
  presenceBucket,
  channelBucket,
  isPresenceRow, assertPresenceRow, parsePresenceRow,
  membershipBucket,
=======
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
  MEMBERSHIP_FEED_KEY,
  spaceWildcard,
} from "./subjects.js";
import { isPermissionDenied } from "./permission-denied.js";
export { isPermissionDenied };
<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9

export const DEFAULT_SERVER = "nats://127.0.0.1:4222";
const PLANE3_FRAME_HEADER = "Cotal-Delivery-Frame";
/** How long the trusted writer reuses its read of the DLV count before reading it again. */
const DELIVERY_LIMIT_READ_MS = 5_000;

/** The DLV count a stored copy was written under, from its {@link DELIVERY_LIMIT_HEADER} (SPEC §8):
 *  a whole number of at least 1, null for `none`, and 1000 when the header is absent, since only a
 *  daemon from before the count was configurable writes a copy without it and its count was 1000.
 *  Throws on any other value. */
export function deliveryLimitOf(value: string | undefined): number | null {
  if (value === undefined || value === "") return PLANE3_MAX_MSGS_PER_SUBJECT;
  if (value === "none") return null;
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`plane-3 delivery: ${DELIVERY_LIMIT_HEADER} ${JSON.stringify(value)} is not a count`);
  return Number(value);
}

interface Plane3DeliveryFrame {
  version: 1;
  channel: string;
  msg: CotalMessage;
}

/** Space joined when none is given on the CLI (the `cotal-<space>` cmux tab, etc.). */
export const DEFAULT_SPACE = "main";

/** How many channel filters one multi-filter consumer create may carry.
 *
 *  A create names every requested channel in one request, so the request grows with the channel
 *  count and the CLIENT's request timeout is what gives way, not the broker: the create is never
 *  refused, it just does not answer. Measured on an isolated broker, one message per channel,
 *  `limit=5`: 70 filters answer in 43ms, 1,000 in 246ms, 5,000 in 5,345ms, and 10,000 does not
 *  answer at all, failing `timeout` after 5,023ms. Note 5,000 SUCCEEDED while taking longer than
 *  10,000 took to fail, which is what says the ceiling is on the create request rather than on the
 *  read: past roughly 5s the create itself is what times out.
 *
 *  1,000 is chosen from that sweep rather than from the failure point: it is a fifth of the largest
 *  count that still answered, and it answers in a quarter second, so a batch stays far away from
 *  both the timeout and the response-deadline budget the dashboard has to share with its DM read.
 *  A space with the 69 chat channels this was built for is still ONE read, so the round-trip claim
 *  in #1210 is unchanged at that size. */
export const MULTI_FILTER_BATCH = 1_000;

/** How many filter batches may be in flight at once. Bounded because the point of #1210 was to stop
 *  issuing one read per channel: a space large enough to need batches must not get the fan-out back
 *  under another name. */
export const MULTI_FILTER_READ_CONCURRENCY = 4;

/** A history reader's inactive threshold. It bounds only a reader whose delete never ran (its link
 *  dropped, or its process stopped), because every read deletes its readers when it ends. Five
 *  minutes is what the nats.js ordered consumers it replaces carried, and it keeps a reader alive
 *  across the gap between pulls on a slow link. */
const HISTORY_READER_INACTIVE_MS = 5 * 60_000;

/** The longest delay `setTimeout` honors, 2^31-1 ms. */
const MAX_TIMER_MS = 2_147_483_647;

/** One read's hold on a history-reader name (see {@link CotalEndpoint}'s `acquireHistoryReader`). */
type HistoryReader = {
  nc: NatsConnection;
  js: JetStreamClient;
  jsm: JetStreamManager;
  stream: string;
  pool: HistoryReaderSlots;
  slot: number;
  name: string;
  /** False once the hold is given back, so it is given back once. */
  held: boolean;
  /** True once a delete under the name failed, so the name may still hold this read's reader and is
   *  set aside rather than freed when the hold is given back. */
  left: boolean;
};

/** One stream's history-reader names under one reader id: the free slots, how many reads hold one,
 *  the reads waiting, and until when a read fails at once because the credential was refused a
 *  reader delete. A slot neither free nor held is set aside until a consumer under it would have
 *  expired. */
type HistoryReaderSlots = {
  readerId: string;
  free: number[];
  held: number;
  waiting: (() => void)[];
  refusedUntil: number;
};

export interface EndpointOptions {
  /** Trusted composition custody of each opened transport, including replacement epochs.
   * Called before binding so the owner can await its terminal closed signal on bind failure. */
  onConnection?: (nc: NatsConnection) => void;
  /** The collaboration to join. */
  space: string;
  /** Identity. `id` is generated if omitted. */
  card: Omit<AgentCard, "id"> & { id?: string };
  /** Opaque presence label. Omitted reads COTAL_ENVIRONMENT; null omits the label without reading it. */
  environment?: string | null;
  /** This incarnation's lifecycle UID (SPEC §13.1), minted ONCE per lifecycle by the provisioning
   *  authority (manager/CLI: `mintLifecycleUid()`) and PERSISTED with the agent — never re-minted per
   *  process, or a supervised restart would abandon the durable inbox. REQUIRED to bind/create the
   *  lifecycle-keyed messaging durables (`dm_…-<uid>`, `dlv_…-<uid>`, `chathist_…-<uid>`) — an
   *  endpoint without one (a pure operator/daemon connection) can not consume DM/chat history. */
  lifecycleUid?: string;
  /** The CHAT stream sequence this incarnation had reached before its preservation cut (a supervised
   *  preserve/resume, never a fresh join). The boot backfill reads only what came after it instead of
   *  the whole retained window. Core reads no environment variable for this — the caller (a launcher)
   *  resolves it and passes it explicitly. */
  backfillFloor?: number;
  /** The accepted-row token of this credential's issuance (SPEC 13.15). Set when the launcher
   *  minted the credential as an issuance: after connecting, the endpoint reads the generation the
   *  ISSUER bound under this token (a broker-enforced per-key read) and pins it into every caller
   *  rail it forms. A token that resolves to no row, or to another incarnation's reference, fails
   *  the connect: the rails would be refused at the broker anyway, and a silent legacy fallback is
   *  exactly what the versioned rail exists to rule out. */
  acceptedToken?: string;
  servers?: string;
  /** Connection token (soft-shared auth). Mutually exclusive with user/pass. */
  token?: string;
  /** Username/password auth (both required together). */
  user?: string;
  pass?: string;
  /** NATS user creds file *content* (JWT + nkey seed), or a SOURCE that mints/reads a fresh copy.
   *  When set, the endpoint authenticates as that user and adopts the creds' identity as its card.id.
   *
   *  A STRING is the ordinary static cred. A FUNCTION is the STANDING-RENEWAL seam for
   *  bounded-lifetime standing creds: the endpoint fetches before the first connect, re-fetches at
   *  75% of each JWT's lifetime (then swaps the connection onto the fresh cred with a controlled
   *  reconnect) and on rebuilds, and every (re)connect attempt presents the freshest copy — the
   *  broker's expiry-close is only the backstop for a missed swap.
   *  The two source shapes are the renewal classes: a seed-holder self-remints (the manager's
   *  supervisor), a seed-less daemon re-reads its manager-reminted creds file (delivery). A source
   *  requires explicit `card.id` (the pinned identity); every fetched cred MUST carry that same nkey
   *  or the endpoint fails loud — renewal may never silently swap identity. A fetch failure is
   *  emitted as a "warning" event and retried; the connection stays up until its current JWT expires,
   *  so a dead reminter is loud without instantly dropping the mesh. Node rethrows unhandled "error"
   *  events, so a retry notice must not use that channel (#891). Once the cached cred expires,
   *  the endpoint refuses to present it to the broker and keeps retrying the source with backoff. */
  creds?: string | (() => Promise<string>);
  /** USER-MODE auth: a validated Cotal user bearer (the JWT from `cotal login` → the IdP bridge), or a
   *  SOURCE that mints a fresh one. When set, the endpoint connects through the auth callout — presenting
   *  {@link sentinelCreds} + the bearer, the broker mints its scoped data-account JWT.
   *
   *  A STRING is a one-shot bearer for connection-lifetime ≤ bearer-lifetime callers (the CLI): the
   *  owner+actor PRINCIPAL is derived from it (`sub`, `act.actor`), and the connection dies at the
   *  bearer-bound JWT expiry. A FUNCTION is a bearer source for long-lived endpoints (spawned agents):
   *  the endpoint fetches before the first connect, renews at a random point between 50% and 80% of
   *  each token's lifetime (then swaps the connection onto it with a controlled reconnect) and on
   *  rebuilds, and every (re)connect attempt presents the freshest unexpired token — so reconnects
   *  outlive any single bearer, and none presents an expired one.
   *  A source requires explicit `card.owner` + `card.actor` (there is no bearer to derive them from at
   *  construction); every fetched bearer MUST carry that same principal or the endpoint fails loud.
   *  A fetch failure is emitted as one "warning" event per run of failures and retried on a jittered,
   *  capped backoff — the connection stays up until its current JWT expires, so a dead auth service
   *  surfaces loudly without instantly dropping the mesh. A failure that carries a numeric
   *  `retryAfterSeconds` is retried when those seconds have passed instead, not before.
   *  Node rethrows unhandled "error" events, so a retry notice must not use that channel (#891).
   *  Mutually exclusive with `creds`/`token`/`user`/`pass`; requires `sentinelCreds`. */
  bearer?: string | (() => Promise<string>);
  /** The shared, deny-all auth-account sentinel creds presented alongside {@link bearer} so the connect
   *  lands in the callout account (`createCalloutAuth().sentinelCreds`). Powerless on its own. */
  sentinelCreds?: string;
  /** Require a TLS connection to the server. */
  tls?: boolean;
  /** Native NATS PING interval for this endpoint's resident connection, in milliseconds.
   *  Defaults to 10 seconds. Pair with transportMaxPingOut. No probe connection. */
  transportPingIntervalMs?: number;
  /** Unanswered native PING count before the resident transport becomes stale. Defaults to 2.
   *  Pair with transportPingIntervalMs for bounded silent loss. */
  transportMaxPingOut?: number;
  /** How long the first connect may take before it fails with the transport's TimeoutError, in
   *  milliseconds. Omitted uses the transport's default. */
  transportConnectTimeoutMs?: number;
  /** Channels to subscribe to; the first concrete one is the default broadcast target. Omitted or
   *  empty ⇒ NO channels: the endpoint joins nothing, and {@link CotalEndpoint.multicast} refuses
   *  a call with no explicit channel rather than picking one. */
  channels?: string[];
  /** Presence heartbeat interval (ms). */
  heartbeatMs?: number;
  /** Presence liveness window (ms); a peer is considered gone after this. */
  ttlMs?: number;
  /** Publish our own presence (default true). */
  registerPresence?: boolean;
  /** Route roster reads through the service command instead of reading the presence bucket directly.
   *  Authenticated agents select this automatically; open-mode agents retain direct reads. */
  managerRoster?: boolean;
  /** Track the roster of peers with a live watch (default true). Every watcher receives every
   *  member's heartbeat, so a space of K watching members moves K² deliveries per heartbeat. An
   *  endpoint that only needs the roster when it acts sets this false and calls
   *  {@link CotalEndpoint.readPresence} instead (SPEC §6). */
  watchPresence?: boolean;
  /** Keep the channel registry cache (default true). An endpoint that watches presence watches the
   *  registry; a consumer that reads presence on demand reads the registry on demand too
   *  ({@link CotalEndpoint.readChannels}), and any other endpoint keeps no cache. A presence-only
   *  supervisor sets this false to track the roster WITHOUT opening the channel-registry cache — so
   *  its cred needs no channel-registry read grant (residual 2). A consumer always opens the
   *  registry, because the join-time replay decision reads it. */
  watchChannels?: boolean;
  /** Read presence and the channel registry ONCE at start instead of watching them (default false),
   *  for an endpoint that does one thing and stops (`cotal send`, a roster probe). Trusted direct
   *  reads use a batched Direct Get, which binds no consumer. Agents read their roster through the
   *  auth or manager service command instead. The roster and channel cache hold state only at
   *  start and never update, and no sweep runs. Requires `consume` and `registerPresence` false. */
  readOnce?: boolean;
  /** Consume ONLY this endpoint's own existing DM durable, for a credential that can read nothing
   *  else. The endpoint binds `dm_<owner>-<actor>-<uid>` and opens no channel registry, presence,
   *  KV, channel subscription, `dlv_` durable, history reader or JetStream manager. It never creates
   *  the durable: a missing one fails start with {@link DmDurableMissingError}, a refused bind with
   *  {@link DmBindRefusedError}. Each authenticated DM goes to `handler`, one at a time; the next is
   *  not read until the previous handler settles. The `message` event does not fire in this mode.
   *  {@link CotalEndpoint.stop} resolves only after the connection is closed and the running handler
   *  has settled; a rejecting handler still lets the connection close, and stop throws, keeping
   *  custody, when closure or settlement within `settleTimeoutMs` (default 30000) is unproved.
   *  A copy received after stop begins or after a reconnect replaces the connection is never
   *  handed to the handler and stays unacked for broker redelivery; an ack, nak or in-progress
   *  signal on a closed connection throws.
   *  Requires static or sourced creds or a bearer, `consume` true, `registerPresence`,
   *  `watchPresence` and `watchChannels` false, and no channels, role, `readOnce` or `acceptedToken`. */
  dmOnly?: DmOnlyOptions;
  /** Create inbound stream consumers (DM / chat / anycast). Default true; a pure observer sets false. */
  consume?: boolean;
  /** Initial per-channel attention overrides to publish in presence from the first heartbeat (the
   *  connector's file-default seed). Mirror only — never read back into delivery. */
  channelModes?: Record<string, ChannelMode>;
  /** How long an unacked (un-surfaced) message waits before redelivery (ms). */
  ackWaitMs?: number;
  /** Retire this instance's durable consumers after it's been gone this long (ms). */
  inactiveThresholdMs?: number;
}

/** A peer subscribed to a channel — broker truth (a chat-stream consumer) joined with
 *  presence for liveness. `live: false` is a stale ghost: the durable lingers (reconnect
 *  grace) but presence says the peer is gone/offline. */
export interface ChannelMember {
  id: string;
  name: string;
  role?: string;
  live: boolean;
}

/** Trust state of this endpoint's local presence roster. `fresh` remains for older consumers:
 * unpopulated is deliberately false so they fail toward unknown rather than treating a partial
 * reconnect snapshot as an authoritative absence verdict. */
export type PresenceView =
  | { state: "current"; fresh: true }
  | { state: "unpopulated"; fresh: false }
  | { state: "stale"; fresh: false; staleSince: number };

/** See {@link EndpointOptions.dmOnly}. */
export interface DmOnlyOptions {
  /** Receives each authenticated DM. A resolved promise does not ack: call `delivery.ack()`. A
   *  rejection is emitted as `error` and leaves the copy unacked, so the broker redelivers it. */
  handler: (msg: CotalMessage, delivery: Delivery, meta: MessageMeta) => void | Promise<void>;
  /** How long {@link CotalEndpoint.stop} waits for a running handler, in milliseconds. */
  settleTimeoutMs?: number;
}

/** A DM-only endpoint's own `dm_` durable does not exist. The endpoint never creates it. */
export class DmDurableMissingError extends Error {
  readonly code = "dm-durable-missing" as const;
  constructor(readonly stream: string, readonly durable: string) {
    super(`dm-durable-missing: durable "${durable}" on stream "${stream}" does not exist; a DM-only endpoint binds an existing durable and never creates one`);
    this.name = "DmDurableMissingError";
  }
}

/** The broker refused a DM-only endpoint's bind of its own `dm_` durable. No other credential or
 *  read path is tried. */
export class DmBindRefusedError extends Error {
  readonly code = "dm-bind-refused" as const;
  constructor(readonly stream: string, readonly durable: string, cause: unknown) {
    super(`dm-bind-refused: binding durable "${durable}" on stream "${stream}" was refused (${cause instanceof Error ? cause.message : String(cause)})`, { cause });
    this.name = "DmBindRefusedError";
  }
}

/** A presence bucket that has refused consecutive writes for at least one full presence TTL.
 * The condition is non-transient: ordinary heartbeat retry has already failed for the whole
 * liveness window, so callers should report the roster as last-known until a write succeeds. */
export class PresenceWriteStuckError extends Error {
  readonly code = "presence-write-stuck" as const;
  readonly transient = false as const;

  constructor(
    readonly bucket: string,
    readonly since: number,
    readonly consecutiveFailures: number,
    readonly ttlMs: number,
    readonly lastError?: string,
  ) {
    super(
      `presence writes to bucket ${JSON.stringify(bucket)} have failed ${consecutiveFailures} consecutive times for at least one TTL (${ttlMs}ms); the presence view is not live until a write succeeds or the broker store is repaired${lastError ? ` (last refusal: ${lastError})` : ""}`,
    );
    this.name = "PresenceWriteStuckError";
  }
}

/** Raw NATS transport liveness for the endpoint's CURRENT connection epoch. This is deliberately
 *  separate from the `connection` event, which means the full Cotal bind is ready. */
export interface TransportState {
  connected: boolean;
  /** The server nats.js named for this edge. Omitted when the runtime supplied none. */
  server?: string;
}

/**
 * Events: "message" (CotalMessage), "presence" (PresenceEvent), "roster" (Presence[]), "error" (Error),
 * "connection" ({ connected: boolean }) — true on every successful (re)bind (initial start, manual
 * reconnect, AND background self-heal), false the moment the connection drops (rebuild null window /
 * terminal close). Lets an in-process agent track connectedness off the endpoint's own (re)binds
 * instead of an imperative flag the self-heal path can't reach; "transport" ({ connected, server? })
 * is the lower-level NATS socket edge, true before the full bind finishes and false during an internal
 * nats.js reconnect without changing `connection` readiness. "stored-copies-full" ({ limit: number }): a
 * stored copy arrived with the store at the count the copy was written under ({@link deliveryLimitOf}),
 * so the store may have discarded older copies before this session read them; emitted for each such
 * copy. A lowering of the count or an age set on the store removes copies without this event.
 *
 * Callers MUST attach an "error" listener before `start()`: async faults (incl. NATS
 * permission denials, surfaced via `watchStatus`) are emitted as "error", and Node throws
 * synchronously on an unhandled "error" — a missing listener turns any such fault into a
 * process crash instead of a logged denial.
 */

/** Plane-3 trusted-reader redelivery ceiling: a dinbox entry that keeps failing re-auth-defer
 *  (unknown owner) or DELIVER transfer is `term()`d + surfaced after this many redeliveries, so one
 *  stuck/poison entry can't head-of-line the single shared reader forever. */
const READER_MAX_REDELIVERIES = 10;

/** A value or a promise of it — the Plane-3 `aclFor` reads the durable ACL registry FRESH per entry
 *  (async), so the reader/fan-out call sites await it. */
type MaybePromise<T> = T | Promise<T>;

/** Page size for the mediated history read when the caller names none — matches `channelHistory`'s
 *  own default, since the mediated read exists to be a drop-in for it. */
const READ_HISTORY_DEFAULT_LIMIT = 100;
/** Hard server-side ceiling on one mediated page. The caller PROPOSES a limit and the mediator
 *  decides: the reader is pooled and privileged, so an unbounded caller-chosen limit would let one
 *  request pull a channel's whole retained set through it. Clamped, not refused — a UI asking for
 *  more than a page should get a page, and `complete: false` already tells it more remains. */
const READ_HISTORY_MAX_LIMIT = 200;

/** One page of a mediated history read: the newest `limit` messages, oldest-first WITHIN the page.
 *
 *  `complete` is the honest-truncation signal and the reason this is not just `CotalMessage[]`:
 *  `true` means the page reaches the start of the channel's RETAINED history (nothing older is on
 *  the stream to read), `false` means older messages exist behind it. A caller that cannot tell
 *  those apart renders "there is more" as "this is the beginning of the conversation". It says
 *  nothing about messages already aged out by retention — no reader can see those. */
export type HistoryPage = { items: CotalMessage[]; complete: boolean };

/** The NEWEST prefix-from-the-end of `items` whose serialized `readHistory` reply fits `budget`
 *  bytes, order preserved. Returns `[]` when not even the newest single message fits — the caller
 *  must refuse loudly there rather than serve an empty page, which would read as "no history".
 *
 *  The `ControlReply` around the items rides the same NATS message, so it is charged too: items
 *  that fit on their own can still make a reply the broker refuses.
 *
 *  Measured in ENCODED bytes, not `string.length`: a page of multi-byte text would otherwise be
 *  undercounted and still overflow the broker. Same discipline as `assertFactFits`. */
export function fitHistoryPage(items: CotalMessage[], budget: number): CotalMessage[] {
  const enc = new TextEncoder();
  // The reply with no items, at its longer `complete` value.
  let used = enc.encode(JSON.stringify({ ok: true, data: { items: [], complete: false } satisfies HistoryPage })).length;
  let first = items.length; // index of the oldest kept item
  for (let i = items.length - 1; i >= 0; i--) {
    const size = enc.encode(JSON.stringify(items[i])).length + 1; // + the `,` separator
    if (used + size > budget) break;
    used += size;
    first = i;
  }
  return first === items.length ? [] : items.slice(first);
}

/** One feed entry, decoded the way {@link CotalEndpoint.readMembership} decodes it: the reserved
 *  heartbeat key carries `asOf`, every other key is one agent's record, and an undecodable record
 *  is a member change with no record (never a crash in the consumer callback). */
function membershipChange(e: KvEntry, update: boolean): MembershipChange {
  const operation = e.operation;
  if (e.key === MEMBERSHIP_FEED_KEY) {
    let asOf: number | undefined;
    if (operation === "PUT") { try { asOf = e.json<{ observedAt: number }>().observedAt; } catch { /* heartbeat garbled; leave undefined */ } }
    return { type: "heartbeat", revision: e.revision, update, asOf };
  }
  let member: MembershipEntry | undefined;
  if (operation === "PUT") {
    try {
      const rec = e.json<ChannelMembership>();
      member = { id: e.key, live: rec.live ?? [], durable: rec.durable ?? [], observedAt: rec.observedAt };
    } catch { /* undecodable: delivered as a change with no record */ }
  }
  return { type: "member", id: e.key, operation, revision: e.revision, update, member };
}

type MembershipFeedWatch = {
  onChange: (change: MembershipChange) => void;
  onClosed?: (err: Error) => void;
  iter?: { stop(): void };
  consumer?: PushConsumer;
  consumerStream?: string;
  consumerName?: string;
  stopped: boolean;
  arm: Promise<void>;
  stopPromise?: Promise<void>;
  resolveStop?: () => void;
  rejectStop?: (err: unknown) => void;
};
=======
import {
  isPublishPermissionDenied,
  kvWatchConsumer,
} from "./endpoint-dial.js";
export {
  DEFAULT_SERVER,
  isPublishPermissionDenied,
  wsServers,
  defaultProbeTimeoutMs,
  dialerFor, withBrokerStartupDial,
  isAuthRejection, unansweredDial,
  isReachable,
  type ProbeResult,
  probeConnect,
} from "./endpoint-dial.js";
import {
  resolveEndpointPrincipal,
  resolveEndpointSettings,
  type EndpointOptions,
  type TransportState,
  type ChannelMember,
  type HistoryPage,
  type PrincipalServe,
} from "./endpoint-options.js";
export {
  deliveryLimitOf,
  DEFAULT_SPACE,
  type EndpointOptions,
  type ChannelMember,
  type DmOnlyOptions,
  DmDurableMissingError,
  DmBindRefusedError,
  type TransportState,
  type HistoryPage,
  fitHistoryPage,
  type PrincipalServe,
} from "./endpoint-options.js";
import {
  historyMessageFromDelivery,
  isUsableMessageId,
  isFromSubjectSender,
  authenticatedMessage,
} from "./endpoint-messages.js";
export {
  isFromSubjectSender,
} from "./endpoint-messages.js";
export type { MulticastOptions } from "./endpoint-messaging.js";
export type { PluginChannelPosition } from "./endpoint-channel-positions.js";
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de

export class CotalEndpoint extends EventEmitter {
  readonly card: AgentCard;
  readonly space: string;
  readonly channels: string[];

<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
  private readonly servers: string;
  private readonly token?: string;
  private readonly user?: string;
  private readonly pass?: string;
  /** The creds source, when standing renewal is on (bounded supervisor/daemon creds); undefined for
   *  a static string. Mirrors {@link bearerSource} exactly — same fetch-ahead + pin + retry shape. */
  private readonly credsSource?: () => Promise<string>;
  /** The freshest creds — what every (re)connect attempt presents. Static callers set it once. */
  private currentCreds?: string;
  private credsTimer?: NodeJS.Timeout;
  /** Publish permissions presented on each watch's connection, refreshed only when it authenticates.
   *  Missing context preserves broker-checked cleanup for other supported authentication forms. */
  private readonly watchDeletePermissions = new WeakMap<object, () => IssuedSubjectPermission | undefined>();
  /** True in user mode (bearer string OR source) — gates the callout-shaped connect. */
  private readonly userMode: boolean = false;
  private readonly managerRoster: boolean;
  /** The bearer source, when auth refreshes (spawned agents); undefined for a one-shot string. */
  private readonly bearerSource?: () => Promise<string>;
  /** The freshest bearer — what every (re)connect attempt presents. */
  private currentBearer?: string;
  /** The expiry, in seconds, of the credential the latest connect attempt presented. The issuer
   *  keys a listing generation on it (SPEC 13.15), so a listing reads the row bound to the
   *  credential the broker admitted, never one adopted since. */
  private presentedExp?: number;
  /** Cancels the armed bearer renewal or retry. */
  private cancelBearerRenewal?: () => void;
  /** Consecutive failed bearer renewals: the retry's step, and whether this run of failures has
   *  already been surfaced. */
  private bearerRenewalFailures = 0;
  /** Whether the expired-bearer refusal has been surfaced for this outage. */
  private bearerRefusalSurfaced = false;
  /** When the held bearer was adopted: its lifetime's start when it carries no `iat`. */
  private bearerAdoptedAtMs = 0;
  /** Arms against the credential authenticated on the current wire. nats-core 3.4.0 discards the
   *  promise returned by its async transport-close continuation; if that continuation enters the
   *  reconnect dial loop with an expired JWT, its terminal auth error becomes an unhandled rejection.
   *  Cotal knows the JWT expiry, so it disables the library reconnect before the broker closes the
   *  transport. The endpoint's observed `closed()` supervisor remains responsible for rebuilding. */
  private authExpiryReconnectTimer?: NodeJS.Timeout;
  private readonly sentinelCreds?: string;
  private readonly tls: boolean;
  private readonly transportPingIntervalMs?: number;
  private readonly transportMaxPingOut?: number;
  private readonly transportConnectTimeoutMs?: number;
  private readonly heartbeatMs: number;
  private readonly ttlMs: number;
  private readonly doRegister: boolean;
  private readonly doWatch: boolean;
  private readonly doWatchChannels: boolean;
  private readonly readOnce: boolean;
  private readonly doConsume: boolean;
  private readonly dmOnly?: DmOnlyOptions;
  /** The DM-only handler now running, if any; stop awaits it. */
  private dmOnlyInFlight?: Promise<void>;
  private readonly ackWaitMs: number;
  private readonly inactiveThresholdMs: number;

  private nc?: NatsConnection;
  private readonly requestsAwaitingReply = new Map<NatsConnection, Set<(error: Error) => void>>();
  private readonly onConnection?: (nc: NatsConnection) => void;
  private js?: JetStreamClient;
  private jsm?: JetStreamManager;
  private kv?: KV;
  private channelKv?: KV;
  /** The presence/channel-registry watches' own handles. Each is an ORDERED push consumer: its idle
   *  heartbeat monitor lives on a JS timer independent of the connection, so a drain that doesn't
   *  `.stop()` it first leaves the monitor to fire into a closing connection every 30s, throwing
   *  `DrainingConnectionError` out of `reset()` on a timer nothing awaits. */
  private presenceWatchIter?: Awaited<ReturnType<KV["watch"]>>;
  private channelWatchIter?: Awaited<ReturnType<KV["watch"]>>;
  /** Consumer deletes of retired presence and channel-registry watches still in flight. A stop
   *  alone leaves each watch's ordered consumer on the broker for its five-minute inactive
   *  threshold (#3914), so {@link stop} and a live-epoch rebuild await these before they close the
   *  connection that carries them, as they do for the lease watch. */
  private readonly kvWatchDeletes = new Set<Promise<void>>();
  /** Presence and channel-registry watch binds still awaiting the broker. One that lands after
   *  {@link stop} or a rebuild moved the epoch retires its watch and starts that delete itself, so
   *  the same two paths wait for these first. */
  private readonly kvWatchBinds = new Set<Promise<unknown>>();
  /** The daemon's lease-loss watch (#1596): the INTENT that survives a connection rebuild, plus the
   *  live iterator. See {@link watchDeliveryLease}. */
  private leaseWatchIntent?: { shardIndex: number; onEvent: (info: DeliveryLeaseInfo | undefined) => void };
  private leaseWatchIter?: Awaited<ReturnType<KV["watch"]>>;
  /** Consumer deletes of retired lease watches still in flight. The stop handle cannot await its
   *  delete, so {@link stop} and a live-epoch rebuild await these before they close the connection
   *  that carries them (#3966). */
  private readonly leaseWatchDeletes = new Set<Promise<void>>();
  /** Lease-watch binds still awaiting the broker. One that lands after {@link stop} or a rebuild
   *  moved the epoch retires its watch and starts that delete itself, so the same two paths wait for
   *  these first. Each is bounded by the JetStream request timeout. */
  private readonly leaseWatchBinds = new Set<Promise<void>>();
  /** Plane-3 durable-membership registry KV — lazily opened by the privileged delivery daemon (or a
   *  short-lived provisioner). */
  private membersKv?: KV;
  private aclKv?: KV;
  private deliveryKv?: KV;
  private managerLeaseKv?: KV;
  /** Our revision of the per-space daemon-credential renewal lease (#1634), or undefined when we do
   *  not hold it. Cleared with the bound KV handle: a revision from a dead connection is not a lease
   *  we can prove we still hold. */
  private daemonRenewalLeaseRevision?: number;
  private membershipFeedKv?: KV;
  /** Caller-owned membership watches survive a connection rebuild as INTENT. Their iterators are
   *  connection-scoped and are stopped/re-created around the epoch swap. */
  private readonly membershipFeedWatches = new Set<MembershipFeedWatch>();
  /** The live `ctl.delivery` serve subscription (delivery daemon) — re-created on every (re)connect by
   *  {@link armDeliveryControl}; tracked so the stale one is dropped on reconnect. */
  private deliveryServeSub?: import("@nats-io/transport-node").Subscription;
  private deliveryAdminServeSub?: import("@nats-io/transport-node").Subscription;
  /** The lifecycles whose membership inventory this daemon has been asked for, as principal to uids
   *  (#4965). A durable join or leave bound to one of them is refused, so no row of a retiring lifecycle
   *  is written after its inventory read starts. An entry goes when a later inventory for the same
   *  principal finds its ACL row retired; an alias that never retires again keeps its one entry until
   *  the daemon restarts. This is the second layer of the fence: it covers a manager that does not
   *  narrow the ACL row before the inventory, on this daemon process only. The first is the ACL row
   *  each join re-reads around its write (`durableJoinFor`'s `aclFence`), which holds across daemons. */
  private readonly retiringLifecycles = new Map<string, Set<string>>();
  /** The durable joins and leaves running now, by `<principal>/<lifecycleUid>`: the writes an
   *  inventory of that lifecycle waits for before it reads. */
  private readonly membershipWrites = new Map<string, Set<Promise<unknown>>>();
  /** True once {@link quiescePlane3} has stopped serving this shard pending an ownership answer.
   *  Guards {@link armPlane3} so a RECONNECT cannot silently resume serving mid-question. */
  private plane3Quiesced = false;
  /** When set, this endpoint hosts the Plane-3 fan-out writer + trusted reader (the server-side delivery
   *  daemon). `aclFor` maps an owner id to its current read ACL (`allowSubscribe`) for the reader's
   *  re-authorization — read FRESH per entry from the durable ACL registry KV, hence async. */
  private plane3?: {
    aclFor: (owner: string, lifecycleUid: string) => MaybePromise<string[] | undefined>;
    /** Composition-root hook: reload+reconnect the membership feed's rw connection as part of an
     *  explicit `reloadCreds` (the feed owns its own connections, outside this endpoint). `expected`
     *  is the renewal owner's generation token for the rw cred (see {@link reloadCreds}). */
    reloadMembershipCreds?: (expected?: string) => Promise<unknown>;
    /** Composition-root hook: notified when delivery credentials have been successfully proved and adopted. */
    onDeliveryCredsAdopted?: () => void;
    /** Composition-root hook: the live-eviction executor — scan→KICK→verify a denied
     *  principal's connections via the daemon's $SYS observer/evictor creds (opened per call). */
    evictPrincipal?: (principal: string) => Promise<unknown>;
    /** Composition-root hook: {@link evictPrincipal} for a SET of denied principals in one shared
     *  scan→KICK→verify sweep, one result per principal in request order. */
    evictPrincipals?: (principals: string[]) => Promise<unknown>;
    /** Composition-root hook: the plane-claim liveness oracle (#29 HIGH 3) — answer whether the
     *  two claimed sealed-scanner connections are live/gone/unknown via the daemon's $SYS observer
     *  cred (opened per call; read-only, never the evictor). */
    planeConnLiveness?: (query: unknown) => Promise<unknown>;
    /** Composition-root hook: the freeze-holder liveness probe (#391) — answer whether ONE
     *  principal still holds any live connection, via the daemon's $SYS observer cred (opened per
     *  call). The READ half of {@link evictPrincipal}: read-only by construction, so a repair path
     *  can refuse on a live holder's behalf instead of killing it to find out. */
    principalLiveness?: (principal: string) => Promise<unknown>;
    /** Composition-root hook: name the SecretStore this daemon reloads standing creds from.
     *  The manager challenges it at start and before every remint so a two-root composition
     *  is refused rather than twelve hours later on a fingerprint mismatch. */
    reloadStoreIdentity?: () => SecretStoreIdentity;
    /** Composition-root hook: has the daemon finished starting? While it answers `false`,
     *  `reloadCreds` is refused with nothing adopted (#2304). The responder is bound and the lease
     *  reads ready before the rest of start-up is up, and an adoption accepted in that window
     *  schedules a resident reconnect underneath start-up awaits that are still pending on this
     *  connection. Absent means the composition has no such phase. */
    startupComplete?: () => boolean;
  };
  /** Local cache of the channel registry (key = channel token), kept by a KV watch or, on an
   *  endpoint that reads it on demand, by {@link readChannels}. */
  private readonly channelConfigs = new Map<string, ChannelConfig>();
  private channelDefaults: ChannelDefaults = {};
  /** The {@link readChannels} in flight; calls made before it settles share it. */
  private channelRead?: Promise<void>;
  /** Orders {@link readChannels} results: a read that settles after a newer one was applied is dropped. */
  private channelReadGeneration = 0;
  private channelReadApplied = 0;
  /** Serializes history reads ({@link collectHistory}): they share the fixed per-instance
   *  `chathist_<id>` consumer, so overlapping reads would delete/recreate it under one another. */
  private histLock: Promise<unknown> = Promise.resolve();
  private readonly subs: Subscription[] = [];
  /** The observer feeds {@link tap} was asked for. This is INTENT, re-subscribed by {@link bindTap}
   *  on every (re)connect: a rebuild after an outage the library could not ride out closes the old
   *  connection and every subscription on it, so a tap bound once went silent while the endpoint
   *  reported itself connected again. */
  private readonly taps: { readonly handler: (subject: string, msg: CotalMessage | undefined) => void; readonly subject: string }[] = [];
  /** The liveness responders {@link serveLiveness} was asked for, by plane. This is INTENT, re-bound
   *  by {@link bindLiveness} on every (re)connect: a rebuild closes the old connection and every
   *  subscription on it, so a responder bound once would leave its plane to the broker's
   *  no-responders answer, which a peer grades `unbound`, while this endpoint is connected and serving. */
  private readonly livenessResponders = new Map<LivenessPlane, { readState: () => Promise<ResponderState> | ResponderState; sub?: Subscription }>();
  private readonly streamMsgs: ConsumerMessages[] = [];
  /** Per-channel native core subscriptions (SPEC v0.3) — the manager-free live read path for boot +
   *  runtime channels (there is no per-instance chat durable). Keyed by channel so leave unsubscribes
   *  just one. */
  private readonly chatSubs = new Map<string, Subscription>();
  /** Channels whose core-sub the broker refused (async sub.allow violation) — read by the
   *  broker-confirmed join: a denied subscribe is NOT a successful join (SPEC conformance #13). */
  private readonly chatSubDenied = new Set<string>();
  /** Channels this session has a Plane-3 durable backstop for (per-channel join GENERATION, from
   *  durableJoin, so leave passes it back for the stale-leave guard). A durable channel's core-sub is
   *  NOT coverage-dropped — it stays a live wake-hint, dedup-coalesced with the Plane-3 durable copy by
   *  id-dedup. Drives the durable-state surface + routes leave to `durableLeave`. PERSISTS across
   *  reconnect (like `this.channels`): the membership record + the `dlv_<id>` durable are persistent so
   *  the backstop survives a reconnect on its own; the agent can't re-read the privileged members KV,
   *  so this in-memory mirror is kept, not rebuilt. Cleared only on full stop. */
  private readonly plane3Channels = new Map<string, number>();
  /** Channels whose live sub was REFUSED while they held a Plane-3 durable membership, whose §7
   *  tombstone has not yet confirmed (channel → join generation). {@link closeRefusedMembership} retries
   *  the tombstone until it lands; until then this is a `durable-unclosed` state surfaced via
   *  {@link pendingDurableLeaves} (the connector shows it in `cotal_channels`, never as ordinary
   *  absence). Persists across reconnect; cleared on tombstone success or full stop. */
  private readonly pendingDurableLeave = new Map<string, number>();
  /** Boot durable channels whose self-join hasn't yet established a membership (daemon down/absent at
   *  first connect, or a transient `durable:false`). {@link reconcileBootJoin} retries with capped
   *  backoff until the membership exists or the channel is left — so a first-connect daemon outage
   *  self-heals on recovery instead of leaving the channel silently live-only. Surfaced to the connector
   *  via {@link hasDurableMembership} (a joined durable channel NOT yet a member renders degraded). */
  private readonly pendingBootJoins = new Set<string>();
  /** The refusals a channel's live subscription callback received. nats.js hands a subscription
   *  refusal to the refused subscription's callback and then dispatches that same instance on the
   *  connection status, so the callback owns it (see {@link subscribeChat}) and watchStatus skips it. */
  private readonly chatSubRefusals = new WeakSet<PermissionViolationError>();
  /** Service iterators and connection status can receive the same subscription denial. */
  private readonly reportedSubRefusals = new WeakSet<PermissionViolationError>();
  /** `$JS.API.CONSUMER.DELETE.<stream>.<prefix>_` for each of this connection's own KV watches and
   *  running membership scans (see {@link recordOwnWatchConsumer}). */
  private readonly ownWatchDeletePrefixes = new Set<string>();
  /** Per stream, the history-reader names of this connection's current reader id and the reads
   *  waiting for one (see {@link acquireHistoryReader}). */
  private readonly historyReaderSlots = new Map<string, HistoryReaderSlots>();
  /** True until the first successful connect completes its boot backfill — distinguishes first-connect
   *  (backfill the boot channels' history) from a reconnect (reopen the core-subs, no re-backfill).
   *  Persists across reconnect (NOT connection-scoped). Replaces the legacy chat-durable consumed-cursor
   *  signal now that there is no per-instance chat durable. */
  private firstConnect = true;
  private heartbeatTimer?: ReturnType<typeof setInterval>;
  private sweepTimer?: ReturnType<typeof setInterval>;
  /** #1356: when the presence bucket started refusing writes; undefined once one succeeds. */
  private presenceWriteFailingSince?: number;
  /** #1356: the broker's last refusal message, kept alongside the start time for diagnosis. */
  private lastPresenceWriteError?: string;
  /** Consecutive latest-evidence refusals on the current connection epoch. A success resets it. */
  private presenceWriteFailures = 0;
  /** One named non-transient warning per failed run. A success re-arms it. */
  private presenceWriteEscalated = false;
  /** #1461: monotonic per-put generation on the presence path, so a settle can tell whether it is
   *  the latest evidence on its epoch. {@link publishPresence} snapshots it at put start and every
   * settle records its generation here: a settle is the latest evidence only while no put that
   * started after it has already settled. */
  private presencePutGeneration = 0;
  /** #1461: the generation of the newest presence put that has SETTLED (succeeded or rejected),
   * or `undefined` when none ever has. A put that is merely in flight is not evidence yet. */
  private presencePutSettled?: number;
  private readonly roster = new Map<string, Presence>();
  /** The {@link readPresence} in flight; calls made before it settles share it. */
  private presenceRead?: Promise<Presence[]>;
  /** Orders {@link readPresence} merges: a read that settles after a newer one was applied is dropped. */
  private presenceReadGeneration = 0;
  private presenceReadApplied = 0;
  /** Resolves when the current presence watch has consumed its complete initial KV snapshot. */
  private presenceSnapshot = Promise.resolve();
  /** False from connection reset until the watch marks the last entry in its initial replay. */
  private presenceSnapshotPopulated = false;
  /**
   * Observer-local age of the last presence-KV delivery (any key, including DEL/PURGE). Distinct
   * from each peer's `ts`: that is the publisher's heartbeat. Whole-bucket silence past TTL is
   * the observer going deaf, not  N  simultaneous deaths, and sweep must not treat it as the
   * latter (#1045).
   */
  private lastPresenceWatchAt = 0;
  /** Last emitted presence-view state. Suppresses duplicate `presence-view` events. */
  private presenceViewState: PresenceView["state"] = "unpopulated";
  /** A presence-watch rebind in flight (see {@link rebindStalePresenceWatch}); one at a time. */
  private presenceRebind?: Promise<void>;
  /** Bumped by every connection-scoped teardown and by {@link stop}. A presence or lease-watch bind
   *  that was awaiting the broker when the epoch moved belongs to a retired epoch: it releases the
   *  iterator it got and installs nothing (see {@link startPresenceWatch} and
   *  {@link bindDeliveryLeaseWatch}). */
  private presenceEpoch = 0;
  /** The current watch was bound onto a bucket with NO keys (see {@link markPresenceBucketEmpty}).
   *  Such a watch cannot deliver until someone writes, so its silence is not staleness. */
  private presenceWatchEmpty = false;
  /** Wall-clock of the last rebind attempt, so a bucket that is silent because it is EMPTY (or a
   *  broker that keeps refusing the consumer create) is retried once per TTL, not per sweep tick. */
  private presenceRebindAt = 0;
  private status: PresenceStatus = "idle";
  private activity?: string;
  /** When {@link status} or {@link activity} last changed. Heartbeats republish it unchanged. */
  private statusSince = Date.now();
  /** When {@link activity} last changed. A status change leaves it alone. */
  private activitySince?: number;
  /** Last harness-reported work progress. Carried by the next heartbeat, never published per event. */
  private activeAt?: number;
  private condition?: PresenceCondition;
  /** Advances on every condition change so an older in-flight put cannot be the final KV state. */
  private conditionRevision = 0;
  /** Read once at construction. Core publishes this opaque provider reference and never parses it. */
  private readonly environment?: string;
  /** Mirror of the connector's authoritative attention state, published in presence (advisory). The
   *  endpoint never reads these back into delivery — they exist only to broadcast. */
  private attentionMode?: AttentionMode;
  private channelModes?: Record<string, ChannelMode>;
  private stopped = false;
=======
  /** Identity and configuration fixed at construction. The constructor fills it; the parts hold it
   *  by reference and read it when they use it. */
  private readonly identity = { userMode: false } as EndpointIdentity;
  /** The connection and every handle opened on it. The connection part writes it, the rebuild writes it
   *  back, and the parts hold it by reference and read a field when they use it. */
  private readonly conn: ConnectionState = newConnectionState();
  /** Start, stop and rebuild state. The parts hold it by reference and read a field when they use it. */
  private readonly lifecycle: LifecycleState = newLifecycleState();
  /** The presented credential and its renewal. The parts hold it by reference and read a field when they use it. */
  private readonly cred: CredentialState = newCredentialState();
  /** The channel registry this endpoint has read. The parts hold it by reference and read a field when they use it. */
  private readonly channelRegistry: ChannelRegistryState = newChannelRegistryState();
  /** Subscriptions, consumers and responders on the connection. The parts hold it by reference and read a field when they use it. */
  private readonly delivery: DeliveryState = newDeliveryState();
  /** The parts, filled at the end of the constructor once every part exists. Parts read a peer from it at use. */
  private readonly parts = {} as EndpointParts;
  /** The plane-3 delivery daemon side of this endpoint (fan-out writer, trusted reader, control
   *  responders) and the agent's DELIVER pump. Every dependency is read when it is used. */
  private readonly deliveryPlane: EndpointDeliveryPlane = new EndpointDeliveryPlane(this.identity, this.conn, this.lifecycle, this.cred, this.delivery, {
    maxPayload: () => this.maxPayload,
    notLiveMsg: (...args) => this.notLiveMsg(...args),
    emit: (event, ...args) => this.emit(event, ...args),
  }, this.parts);
  private readonly history = new EndpointHistory(this.identity, this.conn, this.lifecycle, {
    notLiveMsg: () => this.notLiveMsg(),
    requireLifecycleUid: (operation) => this.requireLifecycleUid(operation),
    emit: (event, ...args) => this.emit(event, ...args),
    emitReplayError: (error) => { if (this.listenerCount("error")) this.emit("error", error); },
    decodeHistory: historyMessageFromDelivery,
    isRecord,
    isUsableMessageId,
    isFromSubjectSender,
    authenticatedMessage,
    isPublishPermissionDenied,
  }, this.parts);
  private readonly deliveryLease = new EndpointDeliveryLease(this.identity, this.conn, this.lifecycle, {
    notLiveMsg: () => this.notLiveMsg(),
    deleteWatchConsumer: (iter) => this.deleteOwnConsumer(kvWatchConsumer(iter)),
    recoverable: (error) => this.emitRecoverable(error),
    emit: (event, error) => this.emit(event, error),
  });
  private readonly presence = new EndpointPresence(this.identity, this.conn, this.lifecycle, {
    notLiveMsg: () => this.notLiveMsg(),
    emit: (event, value) => this.emit(event, value),
    recoverable: (error) => this.emitRecoverable(error),
    isPublishPermissionDenied,
  }, this.parts);
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
  private stopPromise?: Promise<void>;

  /** True when {@link actor} was SELF-MINTED at construction — a fresh random token, because the
   *  card declared no actor and no id and no creds named one. Such a principal differs on every
   *  restart, so nothing can be granted to it in advance and nothing durable may be keyed on it.
   *  Exposed via {@link actorIsEphemeral} so a caller deriving a per-agent resource name can refuse
   *  the mode instead of silently keying on a value that will not survive the process. */
  readonly actorIsEphemeral: boolean;

  /** This endpoint's wire principal (owner + actor tokens, §13.2) — what its minted grant rows
   *  pin. Public so a caller can build owner-mode target blocks for {@link invokeService}. */
  get principal(): { owner: string; actor: string } {
    return { owner: this.identity.owner, actor: this.identity.actor };
  }

  /** Class-queue splits this endpoint has hit and silently survived ({@link EndpointControlPlane.splitRecoveryCount}).
   *  Pull it, or listen for `split-recovered` — the event can be missed, the count cannot. */
  get splitRecoveryCount(): number {
    return this.controlPlane.splitRecoveryCount;
  }

  /** Mis-keyed or malformed presence rows this reader rejected. The warning event may be missed; the count cannot. */
  get presenceBindingDropCount(): number {
    return this.presence.bindingDropCount;
  }

  /** This endpoint's runtime id (SPEC §6 `runtime.id`): one per OS process and lifecycle UID, the one
   *  its presence carries and its principal-route subject names. State that must live exactly as long
   *  as one runtime keys on it. */
  get runtimeId(): string {
    return processRuntime(this.identity.ownLifecycleUid).id;
  }

  /** Whether the live connection protects what it carries now (SPEC 13.22): its transport reports an
   *  encrypted socket, or the server it uses is a loopback address. Read again on each call, so a
   *  reconnect to another server is seen. False with no connection. */
  connectionProtected(): boolean {
    return protectedConnection(this.conn.nc);
  }

  /** The endpoint's own lifecycle UID, REQUIRED for every lifecycle-keyed messaging resource; absent
   *  ⇒ loud refusal naming the operation (the hard cut of SPEC §13.1 — no alias-keyed fallback). */
  private requireLifecycleUid(what: string): string {
    if (!this.identity.ownLifecycleUid)
      throw new Error(
        `${what} requires this endpoint's lifecycleUid (EndpointOptions.lifecycleUid): dm/dlv/chathist broker resources are lifecycle-keyed names (SPEC 13.1)`,
      );
    return this.identity.ownLifecycleUid;
  }

  constructor(opts: EndpointOptions) {
    super();
<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
    /** Did the dev/static branch fall through to a random connId? Set on every path that assigns
     *  `connId` so the ephemeral verdict below can never read an unassigned value. */
    let selfMintedConnId = false;
    this.space = opts.space;
    this.managerRoster = opts.managerRoster === true || (opts.card.kind === "agent" && (opts.bearer !== undefined || opts.creds !== undefined || opts.token !== undefined || opts.user !== undefined || opts.pass !== undefined)) || (typeof opts.creds === "string" && agentCredentialLifecycleUid(opts.creds, opts.space) !== undefined);
    // A display name is the client-side handle a peer is addressed by; reject the reserved `/`
    // (the future owner/name separator) and surrounding whitespace at the one identity choke
    // point every join/spawn path flows through. A role is an address too, refused here before
    // presence can advertise it.
    assertValidName(opts.card.name);
    assertValidKind(opts.card.kind);
    if (opts.card.role !== undefined) assertValidRole(opts.card.role);
    // Auth mode is EITHER static creds (dev/no-login) OR a user bearer (login → callout) — never both.
    if (opts.bearer) {
      if (opts.creds || opts.token || opts.user || opts.pass)
        throw new Error("bearer (user-mode auth) is mutually exclusive with creds/token/user/pass");
      if (!opts.sentinelCreds)
        throw new Error("user-mode bearer requires sentinelCreds (the shared auth-account creds presented alongside it)");
    }
    if (opts.bearer) {
      // USER MODE. The owner+actor PRINCIPAL comes from the bearer (server-authored: owner is callout-
      // derived, actor is the spawn-ledger actor) — never from the card. The connection nkey is minted
      // per-connect by NATS and is unknown to the client pre-connect, so the client cannot key its inbox
      // on it; instead it picks its OWN random inbox NONCE (the connId), passes it as the connect `name`,
      // and the callout scopes `_INBOX_<connId>.>` on that. `card.id`, if given, must match the bearer.
      this.userMode = true;
      if (typeof opts.bearer === "function") {
        // Bearer SOURCE: no token exists yet, so the principal must be declared up front; every
        // fetched bearer is checked against it (refreshBearer), keeping the card honest for life.
        if (!opts.card.owner || !opts.card.actor)
          throw new Error("a bearer source requires explicit card.owner + card.actor (no bearer to derive them from at construction)");
        this.owner = opts.card.owner;
        this.actor = opts.card.actor;
        this.bearerSource = opts.bearer;
      } else {
        const claims = decodeBearerPrincipal(opts.bearer);
        if (opts.card.owner && opts.card.owner !== claims.owner)
          throw new Error(`card.owner ${opts.card.owner} != bearer owner ${claims.owner}`);
        if (opts.card.actor && opts.card.actor !== claims.actor)
          throw new Error(`card.actor ${opts.card.actor} != bearer actor ${claims.actor}`);
        this.owner = claims.owner;
        this.actor = claims.actor;
        this.currentBearer = opts.bearer;
      }
      this.connId = assertInboxConnId(`ibx${randomUUID().replace(/-/g, "")}`);
      this.sentinelCreds = opts.sentinelCreds;
      // User mode's actor is SERVER-AUTHORED (bearer claims or a declared card checked against
      // them), never self-minted — the ephemeral value here is the inbox nonce, which is the
      // connection id and not the principal.
      this.actorIsEphemeral = false;
    } else {
      // DEV / STATIC. Connection identity precedence: an explicit card.id, else the creds' identity, else
      // a random (dash-free, valid-actor-token) id. When both an id and creds are given they MUST name the
      // same nkey — else the connection would authenticate as one user while its grants name another. The
      // owner+actor PRINCIPAL defaults to owner = DEV_OWNER ("local"), actor = the connection id.
      if (typeof opts.creds === "function") {
        // Creds SOURCE (standing renewal): no cred exists yet, so the identity must be declared up
        // front; every fetched cred is checked against it (refreshCreds), so a renewal can never
        // silently swap the connection's nkey.
        if (!opts.card.id)
          throw new Error("a creds source requires an explicit card.id (no cred to derive the identity from at construction)");
        this.credsSource = opts.creds;
        this.connId = opts.card.id;
        selfMintedConnId = false;
      } else {
        const credId = opts.creds ? idFromCreds(opts.creds) : undefined;
        if (opts.card.id && credId && opts.card.id !== credId)
          throw new Error(`card.id ${opts.card.id} != creds identity ${credId} - they must be the same nkey`);
        this.currentCreds = opts.creds;
        selfMintedConnId = opts.card.id === undefined && credId === undefined;
        this.connId = opts.card.id ?? credId ?? randomUUID().replace(/-/g, "");
      }
      this.owner = opts.card.owner ?? DEV_OWNER;
      this.actor = opts.card.actor ?? this.connId;
      // The actor is EPHEMERAL only when it inherited a self-minted connId — a declared `card.actor`
      // is stable even on an otherwise identity-less connection. Recorded here, at the one site the
      // fallback fires, so no caller has to re-derive the precedence rule from the outside.
      this.actorIsEphemeral = opts.card.actor === undefined && selfMintedConnId;
    }
    // The incarnation's lifecycle UID (SPEC §13.1). AUTH mode (JWT creds/bearer) REQUIRES the
    // launcher to supply it — the dm/dlv/chathist durable names must match the exact names the
    // provisioner minted into the credential, so a self-minted uid would name a durable the cred
    // cannot bind; absent, `requireLifecycleUid` fails loud at the first consuming path. OPEN/token
    // mode is self-identifying (one process is one lifecycle, no provisioner, no ledger, no
    // same-alias respawn), so it mints its OWN uid here exactly as it self-assigns `connId`/`actor`
    // — NOT an alias fallback (a fresh CSPRNG uid), just the open-mode identity source.
    this.ownLifecycleUid =
      opts.lifecycleUid !== undefined
        ? assertLifecycleToken(opts.lifecycleUid)
        : this.authed
          ? undefined
          : mintLifecycleUid();
    if (opts.backfillFloor !== undefined) {
      if (!Number.isInteger(opts.backfillFloor) || opts.backfillFloor < 0)
        throw new Error(`EndpointOptions.backfillFloor must be a non-negative integer stream sequence, got ${opts.backfillFloor}`);
      this.backfillFloor = opts.backfillFloor;
    }
    if (opts.acceptedToken !== undefined) {
      if (!opts.creds) throw new Error("EndpointOptions.acceptedToken names a static issuance and needs creds beside it (SPEC 13.15)");
      this.acceptedToken = assertGeneration(opts.acceptedToken, "acceptedToken");
    }
    // `card.id` is the principal DOT-FORM `<owner>.<actor>` — the wire identity every `from.id` carries;
    // principalKey validates both tokens.
    const principal = principalKey(this.owner, this.actor);
    this.card = { ...opts.card, id: principal.key, owner: this.owner, actor: this.actor };
    this.environment =
      (opts.environment === undefined ? process.env.COTAL_ENVIRONMENT : opts.environment)?.trim() || undefined;
    this.servers = opts.servers ?? DEFAULT_SERVER;
    this.token = opts.token;
    this.user = opts.user;
    this.pass = opts.pass;
    this.tls = opts.tls ?? false;
    for (const [label, value] of [["transportPingIntervalMs", opts.transportPingIntervalMs], ["transportMaxPingOut", opts.transportMaxPingOut], ["transportConnectTimeoutMs", opts.transportConnectTimeoutMs]] as const) {
      if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0))
        throw new Error(`EndpointOptions.${label} must be a positive safe integer`);
    }
    if ((opts.transportPingIntervalMs === undefined) !== (opts.transportMaxPingOut === undefined))
      throw new Error("EndpointOptions transportPingIntervalMs and transportMaxPingOut must be configured together");
    this.onConnection = opts.onConnection;
    this.transportPingIntervalMs = opts.transportPingIntervalMs ?? 10_000;
    this.transportMaxPingOut = opts.transportMaxPingOut ?? 2;
    this.transportConnectTimeoutMs = opts.transportConnectTimeoutMs;
    // No implicit channel: an endpoint reads exactly what its caller lists. Omitted means none.
    this.channels = opts.channels ?? [];
    this.heartbeatMs = opts.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
    this.ttlMs = opts.ttlMs ?? 6000;
    this.doRegister = opts.registerPresence ?? true;
    this.doWatch = opts.watchPresence ?? !this.managerRoster;
    this.doWatchChannels = opts.watchChannels ?? true;
    this.doConsume = opts.consume ?? true;
    this.readOnce = opts.readOnce ?? false;
    if (this.managerRoster && this.doWatch && !this.readOnce)
      throw new Error("mediated roster watches are unavailable; disable watchPresence and poll readPresence through the roster service");
    if (this.readOnce && (this.doConsume || this.doRegister))
      throw new Error("EndpointOptions.readOnce requires consume and registerPresence false: a one-time read cannot keep a consumer's channel cache or its own presence current");
    if (opts.dmOnly !== undefined) {
      if (typeof opts.dmOnly.handler !== "function")
        throw new Error("EndpointOptions.dmOnly.handler must be a function");
      const settle = opts.dmOnly.settleTimeoutMs;
      if (settle !== undefined && (!Number.isSafeInteger(settle) || settle <= 0))
        throw new Error("EndpointOptions.dmOnly.settleTimeoutMs must be a positive safe integer");
      if (!this.authed)
        throw new Error("EndpointOptions.dmOnly requires creds or a bearer: it binds a provisioned durable and never creates one");
      if (!this.doConsume || this.doRegister || this.doWatch || this.doWatchChannels || this.readOnce)
        throw new Error("EndpointOptions.dmOnly requires consume true and registerPresence, watchPresence, watchChannels and readOnce false");
      if (this.channels.length || opts.card.role || opts.acceptedToken !== undefined)
        throw new Error("EndpointOptions.dmOnly takes no channels, role or acceptedToken: the endpoint reads only its own DM durable");
      this.requireLifecycleUid("EndpointOptions.dmOnly");
      this.dmOnly = opts.dmOnly;
    }
=======
    this.on("transport", (state: TransportState) => { this.conn.nativeBound = state.connected; });
    resolveEndpointPrincipal(opts, this.identity, this.cred);
    this.presence.configureEnvironment(
      (opts.environment === undefined ? process.env.COTAL_ENVIRONMENT : opts.environment)?.trim() || undefined);
    resolveEndpointSettings(opts, this.identity, this.cred);
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
    // Seed the presence mirror so file-default channel modes are visible from the first publish
    // (not only after the first runtime toggle). Mirror only — delivery reads the connector's state.
    this.presence.seedChannelModes(opts.channelModes);
    this.card = this.identity.card;
    this.space = this.identity.space;
    this.channels = this.identity.channels;
    this.actorIsEphemeral = this.identity.actorIsEphemeral;
    this.fillParts();
  }

  /** Fill the parts record once every part exists. Each part reads a peer from it at use, never in
   *  its own constructor. */
  private fillParts(): void {
    Object.assign(this.parts, {
      anycastRail: this.anycastRail,
      bootMemberships: this.bootMemberships,
      channelDiscovery: this.channelDiscovery,
      connection: this.connection,
      consumers: this.consumers,
      controlPlane: this.controlPlane,
      credentials: this.credentials,
      deliveryLease: this.deliveryLease,
      deliveryPlane: this.deliveryPlane,
      durable: this.durable,
      durableBackstop: this.durableBackstop,
      history: this.history,
      liveness: this.liveness,
      presence: this.presence,
      principalServe: this.principalServe,
      provisioning: this.provisioning,
      reconnection: this.reconnection,
      subscriptions: this.subscriptions,
    } satisfies EndpointParts);
  }

  ref(): EndpointRef {
    return { id: this.card.id, name: this.card.name, role: this.card.role };
  }

  /** True on any AUTHED broker (static creds OR user-mode bearer) — the gate every open-vs-auth
   *  branch keys on: authed endpoints OPEN pre-created streams/KVs and BIND pre-provisioned
   *  durables (creates are denied to agents); only the open dev broker lazy-creates. */
  private get authed(): boolean {
    return Boolean(this.cred.currentCreds || this.identity.credsSource) || this.identity.userMode;
  }

  start(): Promise<void> {
    return this.connection.start();
  }

  /**
   * A condition the endpoint is already surviving. Node rethrows `error` when no listener is
   * attached, so emitting retry notices on `error` killed hosts that the endpoint intended to
   * keep running (#891). `warning` is observable and never fatal without a listener.
   */
  private emitRecoverable(err: Error): void {
    this.emit("warning", err);
  }



  /** The bearer and credential renewal of this endpoint. Every dependency is read when it is used, so
   *  a field assigned after construction is seen. */
  private readonly credentials = new EndpointCredentials(this.identity, this.conn, this.lifecycle, this.cred, {
    emitRecoverable: (err) => this.emitRecoverable(err),
    reconnect: () => this.reconnect(),
    emit: (event, ...args) => this.emit(event, ...args),
    on: (event, listener) => { this.on(event, listener); },
    off: (event, listener) => { this.off(event, listener); },
  }, this.parts);

  /** The credential this endpoint presents on its next connect, checked as {@link credsForWire}
   *  checks it. A second connection under the same identity reads it on every attempt, so it
   *  presents each credential this endpoint adopts and never an expired one. */
  wireCreds(): string {
    return this.credentials.wireCreds();
  }

  /** Fetch, broker-prove and adopt the source credential, then refresh the same connection
   * once outgoing mux and named-reply requests are quiet. A busy timeout retains the connection
   * and adopted credential. Call again to retry. This does not tear down endpoint bindings.
   * A dropped connection that is being re-established carries no request, so it redials now
   * instead of after its backoff; the rebuild re-fetches a stale credential from the source. */
  refreshCredsRequestSafe(): Promise<void> {
    return this.credentials.refreshCredsRequestSafe();
  }

  /** EXPLICIT credential reload — the auditable adoption step of D5 class-2 standing renewal (served
   *  to the renewal owner via the delivery-admin rail). The PROOF-OF-RECORD is a DISPOSABLE PREFLIGHT
   *  connection that presents exactly the candidate: it succeeds only when the BROKER accepts this
   *  re-signed generation, and it runs BEFORE the live cache is touched. So a cred the broker refuses
   *  throws HERE (structured), the resident connection — and the delivery-admin rail this very reply
   *  rides — is never disturbed, and "file re-signed" can never masquerade as "daemon adopted".
   *  `expected` is the renewal owner's generation token (SHA-256 of the JWT it re-signed): a re-read
   *  that does not match is rejected before the preflight even runs. On success the candidate becomes
   *  the resident connection's next-presented cred; the wire swap is NOT forced here — the caller
   *  ({@link handleDeliveryAdmin}) schedules it AFTER the aggregate reply, because the responder rides
   *  this connection and reconnecting before the reply flushes would strand it (see
   *  adoption-false-green.smoke.ts). Returns the BROKER-ACCEPTED generation's window (identity/iat/exp):
   *  the resident wire swap is best-effort and self-healing (the 75% timer + the broker's expiry-close),
   *  NOT witnessed, so the caller must claim broker acceptance, not verified resident reauth. NEVER a
   *  fingerprint. */
  reloadCreds(expected?: string): Promise<{ identity: string; iat?: number; exp?: number }> {
    return this.credentials.reloadCreds(expected);
  }

  /** The connection bind and teardown of this endpoint. Every dependency is read when it is used, so a
   *  field assigned after construction is seen. */
  private readonly connection: EndpointConnection = new EndpointConnection(this.identity, this.conn, this.lifecycle, this.cred, this.channelRegistry, this.delivery, {
    authed: () => this.authed,
    requireLifecycleUid: (what) => this.requireLifecycleUid(what),
    emitRecoverable: (err) => this.emitRecoverable(err),
    emit: (event, ...args) => this.emit(event, ...args),
    listenerCount: (event) => this.listenerCount(event),
    deleteOwnConsumer: (consumer) => this.deleteOwnConsumer(consumer),
  }, this.parts);

  /** The rebuild and retry pacing of this endpoint. Every dependency is read when it is used, so a field
   *  assigned after construction is seen. */
  private readonly reconnection = new EndpointReconnect(this.conn, this.lifecycle, {
    rotateUserInbox: () => {
      const id = this.identity;
      if (id.userMode) id.connId = endpointUserInboxId(id.owner, id.actor, id.omitFromLiveMembership);
    },
    emit: (event, ...args) => this.emit(event, ...args),
  }, this.parts);

  /** Run the next rebuild attempt now if the endpoint is waiting out a {@link EndpointConnection.reestablishLoop}
   *  backoff, for a caller with work waiting on the link. After a long outage that backoff can run
   *  for up to a minute past the broker's return, and a send made in it waited for an attempt
   *  nobody had scheduled (#7408). Idle endpoints keep their spread-out retries. A no-op otherwise:
   *  a rebuild in flight is already the attempt, and a link nats.js is still reconnecting keeps
   *  its buffered publishes. */
  retryNow(): void {
    if (!this.lifecycle.stopped && this.lifecycle.reestablishing && !this.lifecycle.rebuildPromise) this.reconnection.kickBackoff();
  }

<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
  /** Resolve when this endpoint reports its transport connected again, or after `ms`. */
  private transportBack(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => { clearTimeout(timer); this.off("transport", seen); resolve(); };
      const seen = (state: TransportState) => { if (state.connected) done(); };
      const timer = setTimeout(done, ms);
      timer.unref?.();
      this.on("transport", seen);
    });
  }

  private armCredsRefresh(delayMs: number): void {
    if (this.stopped) return;
    clearTimeout(this.credsTimer);
    // 1s floor (vs the bearer's 5s): standing-renewal smokes exercise second-scale TTLs; production
    // lifetimes are hours+ so the floor never engages there. Node fires a delay above 2^31-1 ms after
    // 1 ms, and a terminal seat's credential can run to 2106, so a later renewal waits in steps of
    // that bound.
    this.credsTimer = delayMs > MAX_TIMER_MS
      ? setTimeout(() => this.armCredsRefresh(delayMs - MAX_TIMER_MS), MAX_TIMER_MS)
      : setTimeout(() => void this.renewCredsOnTimer(), Math.max(1_000, delayMs));
    this.credsTimer.unref?.();
  }

  /** Open the connection and bind everything that hangs off it: status watch, presence
   *  watch + heartbeat, channel registry, and the durable consumers. Re-runnable — a
   *  reconnect calls it again after {@link clearConnectionScoped}; every binding is
   *  idempotent (durables bind by name, JetStream dedups by msgID, KV opens are idempotent). */
  private async connectAndBind(): Promise<void> {
    try {
      await this.bindConnection();
    } catch (error) {
      await this.closeFailedBind();
      throw error;
    }
  }

  private async bindConnection(): Promise<void> {
    this.clearConnectionScoped();
    // Bearer-source endpoints fetch before the FIRST connect, and renew first on a rebuild whose
    // cached token is past its renewal window (a rebuild after a long outage would otherwise
    // present a dead bearer). While renewals are failing, their retry timer owns the source: a
    // fetch here too would add one call to the exchange per rebuild attempt.
    if (this.bearerSource) {
      if (!this.currentBearer) await this.refreshBearer(true);
      else if (this.bearerRenewalFailures === 0 && Date.now() >= bearerRenewalDeadlineMs(this.currentBearer, this.bearerAdoptedAtMs)) await this.refreshBearer();
    }
    // Creds-source endpoints likewise fetch before the FIRST connect, and re-fetch on a rebuild
    // whose cached cred is expired or inside its renewal window.
    if (this.credsSource) {
      const stale = !this.currentCreds || credsRenewalDelayMs(this.currentCreds) <= 0;
      if (stale) await this.refreshCreds(!this.currentCreds);
    }
    // Never dial with material we can already prove is dead. The refresh above is best-effort (a
    // failed renewal emits and retries rather than throwing, so a dead auth service does not
    // instantly drop a still-live mesh), which used to leave the connect below presenting an
    // EXPIRED bearer: a guaranteed denial that still costs a full auth-callout round trip, repeated
    // by the reestablish loop at a flat rate for as long as the process lives. Refuse here instead.
    // The loop's capped backoff paces the retries and re-enters this method, and a renewal that
    // starts working ends its wait; an endpoint with no bearer source cannot renew at all, and says
    // so. The refusal is surfaced once per outage: the loop retries a repeat without a notice.
    if (this.userMode) {
      try {
        this.bearerForWire();
        this.bearerRefusalSurfaced = false;
      } catch (e) {
        if (!this.bearerRefusalSurfaced) {
          this.bearerRefusalSurfaced = true;
          throw e;
        }
        throw new RepeatedRefusal((e as Error).message);
      }
    }
    // The CREDS refusal is NOT repeated here. It lives on the supply itself ({@link credsForWire}),
    // which the authenticator below re-reads per attempt, so it covers this dial AND the reconnects
    // nats.js runs on its own. Raising it early here too would only duplicate it on the one path
    // that was already covered, and a fourth dial site added later would silently miss the copy.
    // The refusal still surfaces on this path: the authenticator throws during the CONNECT, the
    // library closes that attempt, and the reestablish loop's capped backoff re-enters here — where
    // the source re-fetch above is what recovers a renewable endpoint.
    let watchDeletePermission: IssuedSubjectPermission | undefined;
    this.nc = await dialerFor(this.servers)({
      servers: this.servers,
      // Keep native failures without eagerly capturing a request-origin stack on every operation.
      noAsyncTraces: true,
      // In USER MODE the connection `name` carries the client-chosen inbox nonce (= connId) the callout
      // scopes `_INBOX_<connId>.>` on (see EndpointOptions.bearer); otherwise it's the display handle.
      name: this.userMode ? this.connId : `cotal:${this.card.name}`,
      // Per-CONNECTION inbox namespace (the "Private Inbox" pattern), keyed on the connection nkey
      // (NOT the owner+actor principal): the reply inbox is per-connection plumbing, and under the auth
      // callout the principal is unknown to the client pre-connect (owner is derived server-side) while
      // the connection id always is. nats.js routes ALL generated inboxes — request replies, JetStream
      // pull delivery, kv.watch ordered-consumer delivery — through this prefix. Paired with
      // sub.allow=[_INBOX_<connId>.>] it stops a peer from subscribing the wildcard inbox to sniff
      // others' DM deliveries. Set unconditionally so the prefix can never drift from the ACL.
      inboxPrefix: `_INBOX_${this.connId}`,
      ...(this.transportPingIntervalMs === undefined ? {} : { pingInterval: this.transportPingIntervalMs }),
      ...(this.transportMaxPingOut === undefined ? {} : { maxPingOut: this.transportMaxPingOut }),
      ...(this.transportConnectTimeoutMs === undefined ? {} : { timeout: this.transportConnectTimeoutMs }),
      // The bearer rides the CHECKED getter: nats.js re-evaluates the token authenticator per
      // (re)connect attempt, so internal reconnects present whatever refreshBearer last fetched,
      // and refuse a token that has expired since, as the creds getter does.
      // Creds ALWAYS ride the CHECKED getter, renewed or static, so every attempt — including the
      // reconnects nats.js performs on its own (the one the broker forces at JWT `exp`, and a dial
      // loop from an earlier drop that crosses `exp` mid-retry) — re-reads a credential that has
      // just been proven unexpired rather than whatever the cache happens to hold.
      // The gate is `!== undefined`, NOT truthiness. An EMPTY creds string is a caller that meant to
      // authenticate and supplied nothing; on a truthiness gate it fell through to `creds: undefined`
      // and dialed ANONYMOUSLY, so the broker answered `Authorization Violation` and the real fault
      // (an empty credential) was never named. Routing it into the checked getter fails it loud
      // instead. Anonymous access stays reachable the only way it should be: by passing no creds.
      ...authOpts({ token: this.token, user: this.user, pass: this.pass, creds: this.currentCreds !== undefined || this.credsSource ? () => this.presentCreds() : undefined, bearer: this.userMode ? () => this.presentBearer() : undefined, sentinelCreds: this.sentinelCreds, tls: this.tls,
        onCreds: (creds) => {
          watchDeletePermission = undefined;
          try {
            const nats = credsClaims(creds).nats;
            if (nats?.pub !== undefined)
              watchDeletePermission = importNativeSubjectPermissions({ pub: nats.pub }).publish;
          } catch {
            // Unknown/malformed claims cannot prove a denial. Keep the existing broker check.
          }
        },
      }),
    });
    // SPEC §13.12: the control surface requires nats-server >= 2.12; this runs on every
    // fresh connection, including the reconnects the library performs on its own here.
    this.watchDeletePermissions.set(this.nc, () => watchDeletePermission);
    this.ownedConnections.add(this.nc);
    const owned = this.nc;
    void owned.closed().then(() => this.ownedConnections.delete(owned));
    this.onConnection?.(this.nc);
    requireBrokerFloor(this.nc);
    this.armAuthExpiryReconnectFence(this.nc);
    this.watchStatus();
    this.js = jetstream(this.nc);

    // DM-only (EndpointOptions.dmOnly): the own DM durable is the whole binding. Nothing below runs:
    // no accepted-row read, presence, channel registry, JetStream manager, lease, membership,
    // Plane-3 or liveness responder, so the credential needs no row for any of them.
    if (this.dmOnly) {
      await this.bindDmOnly(this.dmOnly);
      if (this.stopped) return;
      this.emit("connection", { connected: true });
      return;
    }

    // Discovery of the issued generation (SPEC 13.15): the ISSUER wrote the accepted reference
    // under the token this launch was handed; the broker admits the read only under this
    // connection's own per-key grant. What comes back must name this incarnation, and a fresh
    // connection re-reads it: the generation is bound to the credential the transport presented,
    // never to a file that may have been replaced under it.
    if (this.acceptedToken !== undefined) {
      const ref = await readAcceptedRow(this.nc, this.space, this.acceptedToken);
      const uid = this.requireLifecycleUid("an issued endpoint");
      if (ref.owner !== this.owner || ref.actor !== this.actor || ref.uid !== uid)
        throw new Error(`the accepted row names ${ref.owner}.${ref.actor} (uid ${ref.uid}), not this endpoint ${this.owner}.${this.actor} (uid ${uid}); refusing to ride a foreign issuance (SPEC 13.15)`);
      this.issuedGeneration = ref.generation;
    }

    if (this.doWatch || this.doRegister || (!this.userMode && !this.managerRoster)) {
      const kvm = new Kvm(this.nc);
      // The presence bucket is a JetStream stream. Open mode lazily creates it; auth mode
      // OPENs it (it's pre-created at `cotal up`; KV stream-create is denied to agents).
      this.kv = this.authed
        ? await kvm.open(presenceBucket(this.space))
        : await kvm.create(presenceBucket(this.space), { ttl: this.ttlMs, storage: PRESENCE_STORAGE });
    }

    if (this.doWatch && this.readOnce) await this.readPresenceOnce();
    else if (this.doWatch) {
      await this.startPresenceWatch();
      this.sweepTimer = setInterval(
        () => this.sweep(),
        Math.max(500, Math.floor(this.ttlMs / 3)),
      );
    }

    // Open the channel registry bucket when we either watch it (live cache for the connector's
    // pull/display) or consume (the join-time replay decision reads it fresh). A presence-only
    // supervisor (watchChannels:false, consume:false) skips it entirely — it needs no channel cache,
    // so its scoped cred holds no channel-registry read (residual 2). Auth mode OPENs the bucket
    // pre-created at `cotal up`; open mode lazily creates it.
    const watchChannels = this.doWatch && this.doWatchChannels;
    if (watchChannels || this.doConsume) {
      this.channelKv = await openChannelRegistry(this.nc, this.space, { create: !this.authed });
      if (watchChannels) await (this.readOnce ? this.readChannelsOnce() : this.startChannelWatch());
      // A seat reads the registry on demand, as it reads the roster; this first read fills the cache
      // its boot briefing renders from.
      else if (this.readsChannelsOnDemand) await this.readChannels();
    }

    // Rebind the daemon's lease-loss watch onto the fresh connection (#1596). The intent survived
    // clearConnectionScoped; a bind that completes after a stop or another rebuild finds the epoch
    // moved and retires itself. The replay re-delivers the row's current state, so a change that
    // landed in the null window still reaches the trigger.
    if (this.leaseWatchIntent) await this.bindDeliveryLeaseWatch();

    // FAIL BEFORE PRESENCE (SPEC 13.1): an AUTHED endpoint that will register on the roster or
    // bind lifecycle-keyed consumers must hold its launcher-supplied lifecycle uid BEFORE anything
    // makes it visible - a missing uid must never leave a roster ghost that could not bind (false
    // readiness). Non-registering, non-consuming infra endpoints (a provisioner window, the
    // delivery daemon, one-shot CLI probes) bind no lifecycle-keyed names and stay outside the
    // rule; open/token mode self-minted at construction, so this only ever throws for a
    // mis-launched AUTH endpoint.
    if (this.authed && (this.doConsume || this.doRegister))
      this.requireLifecycleUid(this.doConsume ? "an authed consuming endpoint" : "an authed presence-registering endpoint");

    // Consumers bind BEFORE presence publishes: the durable bind is the broker's proof that this
    // incarnation's lifecycle-keyed names match its minted grants, so a wrong-uid launch dies
    // with NO presence ghost instead of advertising an agent that can never receive.
    if (this.doConsume) {
      this.jsm = await jetstreamManager(this.nc);
      // Open mode: lazily create the streams on the first endpoint. Auth mode: they are
      // pre-created at `cotal up` and STREAM.CREATE is denied to agents, so skip.
      if (!this.authed) await this.ensureStreams();
      await this.startConsumers();
    }

    // The register-only broker proof: a consuming agent proved its lifecycle by binding a
    // durable above, but an authed AGENT that only REGISTERS presence (consume:false) has bound
    // nothing yet, so a wrong-but-valid uid would grammar-pass requireLifecycleUid and then
    // advertise a ghost that can receive nothing. Prove the incarnation at the broker FIRST — an
    // exact info on this agent's own pre-provisioned dm_<owner>-<actor>-<uid> durable (the
    // manager/self-provision minted it under the SAME uid). A wrong uid names a durable that
    // does not exist, so the info throws and presence never publishes. Only for `kind: "agent"`
    // (a peer on the roster); pure `kind: "endpoint"` infra (manager, delivery, feedback intake)
    // holds no dm_ durable and stays exempt.
    if (this.doRegister && !this.doConsume && this.authed && this.card.kind === "agent") {
      const jsm = this.jsm ?? (this.jsm = await jetstreamManager(this.nc));
      const uid = this.requireLifecycleUid("an authed presence-registering agent");
      try {
        await jsm.consumers.info(dmStream(this.space), dmDurable(this.owner, this.actor, uid));
      } catch (e) {
        throw new Error(
          `lifecycle proof failed for ${this.card.id} (uid ${uid}): its dm_ durable is not present at the broker, so this incarnation's uid does not match its provisioned resources - refusing to publish presence (SPEC 13.1 fail-before-presence): ${(e as Error)?.message ?? String(e)}`,
        );
      }
    }

    if (this.doRegister) {
      // #1356: this await is bounded already — a refused presence write returns no response at all,
      // so it surfaces as the JetStream request TIMEOUT (~5s), once, with no retry here. What it did
      // NOT do was say what failed: the bare `timeout` names no bucket, no space and no subsystem,
      // and a launcher that catches it has nothing to act on. The lifecycle-proof failure a few lines
      // above throws a fully explanatory message; this one is held to the same standard. Still fails
      // rather than degrading — SPEC 13.1 fail-before-presence means a registering agent that cannot
      // publish presence must not come up as though it had.
      try {
        await this.publishPresence();
      } catch (e) {
        const detail = (e as Error)?.message ?? String(e);
        throw new Error(
          `presence registration failed for ${this.card.id}: the space's presence KV bucket "${presenceBucket(this.space)}" did not accept this endpoint's first write (${detail}). The bucket can be OPENED and WATCHED while refusing every write, so a healthy-looking connection does not rule this out; a broker whose store has latched refuses until it is restarted, and no client can clear it (#1356).`,
        );
      }
      // Beat at this endpoint's own phase. A repeating timer re-arms from the instant its callback
      // ran, and every timer run in one timers pass re-arms to the same instant, so the heartbeats of
      // many endpoints in one process that once coincided stay coincident and the loop takes the whole
      // batch in one tick (5088 endpoints in one process: 1 to 2 s stalls, with the put deadlines
      // expiring inside them). Re-arming from the scheduled beat keeps each endpoint's phase.
      const phase = Date.now();
      let beat = 0;
      const arm = () => {
        const next = nextHeartbeat(phase, this.heartbeatMs, beat, Date.now());
        beat = next.beat;
        const handle = setTimeout(() => {
          this.publishPresence().catch((e) => this.emitRecoverable(e as Error));
          if (this.heartbeatTimer === handle) arm();
        }, next.delayMs);
        this.heartbeatTimer = handle;
      };
      arm();
    }

    // Caller-owned membership watches are INTENT rather than one-connection iterators. Re-open them
    // before reporting the endpoint connected, so a successful reconnect does not leave the graph stale.
    await this.rearmMembershipWatches();

    // Re-arm Plane-3 (delivery-daemon-hosted fan-out + trusted reader + ctl.delivery) on every (re)connect — no-op unless this
    // endpoint hosts it. The first arm comes from startPlane3 (after start()); this re-binds the loops
    // a reconnect's clearConnectionScoped() tore down, so a broker blip doesn't silently kill the backstop.
    await this.armPlane3();

    // Re-bind the liveness responders on this connection, for armPlane3's reason: the rebuild closed
    // the old connection and the responders with it.
    for (const plane of this.livenessResponders.keys()) this.bindLiveness(plane);
    for (const tap of this.taps) this.bindTap(tap);

    // Bound and live — covers initial start, manual reconnect, AND background self-heal (every
    // path lands here). The single signal an in-process agent's connected flag tracks.
    //
    // The stopped guard: stop() can land in any await above. Both callers tear the fresh
    // connection back down (tearDownIfStopped), but an event has no undo, so a late
    // `connection: true` would be the last edge a listener ever sees on a stopped endpoint and
    // nothing follows it to correct the record. It belongs here rather than in a consumer because
    // every listener reads the same edge; MeshAgent carries its own `stopping` guard and so was
    // never the one exposed, which is the point.
    //
    // Measured for the start() caller by the broker suite's mid-bind cell. doRebuild is
    // also measured, by a separate cell that holds the rebuild's connectAndBind at
    // armPlane3 after a successful first bind and lands stop() in that window (#1028).
    // Shared-line reasoning is no longer the rebuild proof.
    if (this.stopped) return;
    this.emit("connection", { connected: true });
    if (this.nc) {
      for (const follower of this.activeGoalFollowers) {
        follower.reconnected(this.nc);
      }
    }
  }

  /** Tear down everything {@link connectAndBind} (re)creates, so a rebind can't leak a
   *  second heartbeat, double-pump a consumer, or keep stale roster ghosts. Caller-owned
   *  subs (tap/serve) are left alone — they aren't rebuilt here. */
  private clearConnectionScoped(): void {
    if (this.authExpiryReconnectTimer) {
      clearTimeout(this.authExpiryReconnectTimer);
      this.authExpiryReconnectTimer = undefined;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = undefined;
    }
    for (const msgs of this.streamMsgs) {
      try {
        msgs.stop();
      } catch {
        /* already closed with the connection */
      }
    }
    this.streamMsgs.length = 0;
    this.presenceEpoch++;
    this.presenceRebind = undefined;
    if (this.presenceWatchIter) this.retireKvWatch(this.presenceWatchIter);
    this.presenceWatchIter = undefined;
    if (this.channelWatchIter) this.retireKvWatch(this.channelWatchIter);
    this.channelWatchIter = undefined;
    this.stopDeliveryLeaseWatch();
    for (const sub of this.chatSubs.values()) {
      try {
        sub.unsubscribe();
      } catch {
        /* already closed with the connection */
      }
    }
    this.chatSubs.clear();
    this.chatSubDenied.clear();
    this.ownWatchDeletePrefixes.clear();
    this.roster.clear();
    // A read in flight on the old connection must not land in the new connection's roster.
    this.presenceRead = undefined;
    this.presenceReadGeneration++;
    this.presenceReadApplied = this.presenceReadGeneration;
    // #1356: the presence-refusal record is connection-scoped like everything else torn down here.
    // It says "the broker on THIS connection refuses writes to this bucket", so it cannot outlive the
    // connection that observed it. Left behind, a later failure on a different connection inherits it
    // and is reported as a bucket refusal — measured: a failed bind against an unreachable server
    // still printed the refusal sentence while `connectionIssue` already said "connection refused".
    this.clearPresenceWriteFailure();
    this.lastPresenceWatchAt = 0;
    this.presenceRebindAt = 0;
    this.presenceWatchEmpty = false;
    this.presenceSnapshotPopulated = false;
    this.emitPresenceViewIfChanged();
    this.channelConfigs.clear();
    this.channelDefaults = {};
    // A read in flight on the old connection must not land in the new connection's cache.
    this.channelRead = undefined;
    this.channelReadGeneration++;
    this.channelReadApplied = this.channelReadGeneration;
    for (const watch of this.membershipFeedWatches)
      watch.arm = watch.arm.catch(() => {}).then(() => this.disarmMembershipWatch(watch)).catch((err) => { this.emit("error", err as Error); });
  }

  /** A transport can connect before a later JetStream/KV/subscription bind fails. The caller will
   * retry the whole start, so release that partial epoch first instead of overwriting `nc` and
   * leaving one established socket behind per retry. `close()` is deliberate: a failed bind has no
   * graceful delivery contract to drain, and cleanup itself must not extend the retry failure.
   *
   * A throwing `close()` is not hypothetical: nats.js `NatsConnectionImpl.close()` awaits the
   * protocol close, which itself flushes outbound + tears down subscription state; any of those
   * that reject leaves the underlying TCP transport ESTABLISHED even though every client handle
   * on this endpoint has been cleared. The next `start()` on the same object then dials a fresh
   * connection while the old socket stays live on the broker (`/varz.connections` climbs once per
   * failed attempt). The recovery path is layered, from most graceful to most surgical, matching
   * nats-core's public surface (nats.d.ts: `close`, `drain`, `isClosed`; protocol.d.ts owns the
   * `transport` handle whose `close(err?)` is the socket teardown; transport.d.ts exposes a
   * synchronous `disconnect()` for the case where even close rejects). We only touch a private
   * (`nc.protocol.transport`) when the public API has already refused, and the ORIGINAL bind
   * error is re-raised at every layer. The close error is diagnostic noise. The bind error is
   * what the caller must see.
   *
   * The delivery-serve subs and `this.subs` array are handles created by a successful
   * `armDeliveryControl` on a PREVIOUS epoch; a bind failure on the retry never rewrites them
   * because arming is a late step. Left in place they point at a dead protocol and survive into
   * the next retry. The reviewer flagged this as an untested handle class. Zero them here so a
   * retry starts with the same empty state as a first attempt. */
  private async closeFailedBind(): Promise<void> {
    const failedNc = this.nc;
    if (failedNc) this.disableLibraryReconnect(failedNc);
    this.clearConnectionScoped();
    this.nc = undefined;
    this.js = undefined;
    this.jsm = undefined;
    this.kv = undefined;
    this.channelKv = undefined;
    this.membersKv = undefined;
    this.aclKv = undefined;
    this.membershipFeedKv = undefined;
    this.deliveryKv = undefined;
    this.managerLeaseKv = undefined;
    this.daemonRenewalLeaseRevision = undefined;
    // Handles that armDeliveryControl created on a previous connection: null them so a rebind
    // does not carry a dead protocol's subs forward. Best-effort unsubscribe first (the sub is
    // dead with its connection either way; unsubscribing an already-dead sub is a noop).
    if (this.deliveryServeSub) {
      try { this.deliveryServeSub.unsubscribe(); } catch { /* dead with the old connection */ }
      this.deliveryServeSub = undefined;
    }
    if (this.deliveryAdminServeSub) {
      try { this.deliveryAdminServeSub.unsubscribe(); } catch { /* dead with the old connection */ }
      this.deliveryAdminServeSub = undefined;
    }
    for (const sub of this.subs) {
      try { sub.unsubscribe(); } catch { /* dead with the old connection */ }
    }
    this.subs.length = 0;
    if (!failedNc) return;
    // The old status iterator is stale after nc is cleared, so its close cannot report this edge.
    // As in doRebuild, teardown itself must announce the no-nc window before closing the socket.
    this.emit("transport", { connected: false } satisfies TransportState);
    this.emit("connection", { connected: false });
    // Layered teardown, comments kept OUT of the code span below on purpose: the mutation fixture
    // bin/smoke/mutations/failed-bind-cleanup.json anchors on that span verbatim and the fixture
    // census (bin/smoke/mutation-fixtures.smoke.ts) reddens an anchor that crosses a comment line.
    //   Fast path: the public close resolved, the broker drops the connection on its own.
    //   Layer 1: nats.js exposes drain() as the sanctioned "close on error" path. It flushes
    //   outbound then closes, and unlike close() has its own idempotent guard against a half-closed
    //   protocol. If drain resolves the socket is gone.
    //   Layer 2: last resort. nats.js `NatsConnectionImpl.protocol.transport` (see
    //   node_modules/@nats-io/nats-core/lib/{nats,protocol,transport}.d.ts) is the TCP socket the
    //   dialer produced. Its `close(err?)` returns a Promise once the socket is torn down; its
    //   synchronous `disconnect()` forces the FIN without waiting. Reached only after the public
    //   API has already refused, guarded only against the shape not being what the pinned version
    //   documents.
    try {
      await failedNc.close();
      return;
    } catch { /* fall through to the layered fallback */ }
    if (!failedNc.isClosed?.()) {
      try {
        await failedNc.drain();
        return;
      } catch { /* both graceful paths refused, drop to the transport */ }
    }
    const proto = (failedNc as unknown as { protocol?: { transport?: {
      close?: (err?: Error) => Promise<void>;
      disconnect?: () => void;
      isClosed?: boolean;
    } } }).protocol;
    const transport = proto?.transport;
    if (transport && !transport.isClosed) {
      try {
        await transport.close?.();
      } catch { /* transport close itself threw, force it down synchronously below */ }
      if (!transport.isClosed) {
        try { transport.disconnect?.(); } catch { /* nothing left to try */ }
      }
    }
  }

  /** If stop() ran during a rebuild's `await connectAndBind`, the just-bound connection +
   *  heartbeat + supervisor would be left live on a stopped endpoint. Tear that fresh
   *  connection back down and report it. Reads `this.nc` in its own scope (a bare `this.nc`
   *  in doRebuild narrows to `never` via TS inlining connectAndBind's assignment). Returns
   *  true iff it tore something down (caller bails out of the rebuild). */
  private async tearDownIfStopped(): Promise<boolean> {
    if (!this.stopped) return false;
    const nc = this.nc;
    if (nc) this.disableLibraryReconnect(nc);
    this.clearConnectionScoped();
    await this.closeWithoutLibraryReconnect(nc);
    this.nc = undefined;
    return true;
  }

  /** Watch for a terminal close (nats.js has exhausted its own reconnect) and rebuild.
   *  Our own stop()/drain also resolves closed(), so the `stopped` guard keeps a clean
   *  shutdown from re-establishing. The identity guard (`this.nc !== nc`) no-ops a STALE
   *  supervisor — one whose connection reconnect()/rebuild already replaced — so only a
   *  close of the CURRENT connection triggers a rebuild. The rebuild itself is serialized
   *  with the manual path via {@link rebuild}. */
  private superviseConnection(): void {
    const nc = this.nc;
    if (!nc) return;
    void nc.closed().then((err) => {
      if (this.stopped) return;
      if (this.nc !== nc) return; // epoch-stale — a rebuild already swapped this connection
      // ORDER IS PART OF THE DIAGNOSTIC CONTRACT. MeshAgent retains endpoint errors only while it is
      // not bound, so readiness must turn false before the matching terminal-close error is emitted.
      // Reversing these two lines silently loses the only post-drop reason an agent can report.
      this.emit("connection", { connected: false });
      this.emit(
        "error",
        new Error(`mesh connection closed${err ? `: ${err.message || err.name}` : ""} - re-establishing`),
      );
      void this.reestablishLoop();
    });
  }

  /** Single serialized rebuild: drain the old connection and rebind via {@link connectAndBind},
   *  guarded so concurrent triggers (manual {@link reconnect}, the supervisor's closed(), the
   *  retry loop) coalesce onto ONE in-flight rebuild instead of racing two connectAndBinds and
   *  leaking a connection. Returns the shared promise; a second caller gets the in-flight one. */
  private rebuild(): Promise<void> {
    if (this.rebuildPromise) return this.rebuildPromise;
    const p = this.doRebuild().finally(() => {
      if (this.rebuildPromise === p) this.rebuildPromise = undefined;
    });
    this.rebuildPromise = p;
    return p;
  }

  /** The transition: stop the connection-scoped timers FIRST (so nothing live touches
   *  this.nc during the null window), drop the connection refs, close the old nc, then
   *  rebind + re-arm the supervisor on the fresh connection. clearConnectionScoped is
   *  idempotent, so connectAndBind's own call here is a noop. */
  private async doRebuild(): Promise<void> {
    const oldNc = this.nc;
    if (oldNc) this.disableLibraryReconnect(oldNc);
    this.reconnecting = true;
    try {
      this.clearConnectionScoped();
      // Manual reconnect still has a live old epoch: complete broker-consumer cleanup before close.
      // Terminal self-heal has an already-closed epoch: disarm retains stream/name for fresh cleanup,
      // and the KV watch consumers that closed with it are left to the broker's inactive threshold.
      if (oldNc && !oldNc.isClosed())
        await Promise.all([...[...this.membershipFeedWatches].map((watch) => watch.arm), this.settleDeliveryLeaseWatches(), this.settleKvWatches()]);
      this.nc = undefined;
      this.js = undefined;
      this.jsm = undefined;
      this.kv = undefined;
      this.channelKv = undefined;
      // Plane-3 KV handles are bound to the old connection too — drop them so the daemon re-opens them on
      // the fresh nc (else durableJoin/leave/list, the reader's ACL re-auth, and lease renew use a dead
      // handle after a reconnect).
      this.membersKv = undefined;
      this.aclKv = undefined;
      this.membershipFeedKv = undefined;
      this.deliveryKv = undefined;
      // The manager's liveness-lease handle too: left bound to the old connection, every renew and
      // re-read after a reconnect times out, and the manager reports its lease unknown for good.
      this.managerLeaseKv = undefined;
      this.daemonRenewalLeaseRevision = undefined;
      // This is an application-requested epoch teardown, not a transient nats.js blip. The old
      // status iterator is now stale by construction and its close is epoch-dropped, so this line is
      // the authoritative raw-liveness edge for the no-nc window until the new watcher seeds true.
      this.emit("transport", { connected: false } satisfies TransportState);
      this.emit("connection", { connected: false });
      await this.closeWithoutLibraryReconnect(oldNc);
      // stop() can arrive while the old epoch closes. Do not start another authentication
      // handshake after it: a terminal credential may already have expired in that window.
      // Keep old-epoch and late-epoch close failures outside this dial-only catch.
      if (this.stopped) return;
      try {
        await this.connectAndBind();
      } catch (error) {
        if (!this.stopped) throw error;
      }
      // stop() may have run during the await — don't leave a live connection + heartbeat +
      // supervisor on a stopped endpoint. (Reads this.nc in its own scope — a bare `this.nc`
      // here in doRebuild narrows to `never` via TS inlining connectAndBind's assignment.)
      // Re-arm on the fresh nc only after this stopped fence accepts it.
      if (await this.tearDownIfStopped()) return;
      this.superviseConnection();
    } finally {
      this.reconnecting = false;
    }
  }

  /** The ceiling {@link nextRetryDelayMs} grows to. A failure that outlives a couple of retries is
   *  a standing one (a down broker, a credential nothing can renew), and retrying it every few
   *  seconds forever is what turns one stuck client into a permanent flat load on the broker and its
   *  auth callout. */
  private static readonly RETRY_BACKOFF_CAP_MS = 60_000;

  /** The wait before the next rebuild attempt: {@link retryMs}, doubling per consecutive failure up
   *  to {@link RETRY_BACKOFF_CAP_MS}, then a random half of it taken off. A transient drop still
   *  recovers within retryMs, and endpoints refused together, as a broker restart or an auth limit
   *  refuses a host's agents, spread their retries instead of arriving at the callout at once. */
  private nextRetryDelayMs(): number {
    const delay = Math.min(this.retryMs * 2 ** this.retryAttempt, CotalEndpoint.RETRY_BACKOFF_CAP_MS);
    this.retryAttempt++;
    return Math.round(delay / 2 + Math.random() * (delay / 2));
  }

  /** Rebuild with backoff until it sticks or we're stopped. Interruptible: a manual
   *  {@link reconnect} kicks the backoff so the next attempt runs immediately instead of
   *  awaiting the full delay. One loop at a time ({@link reestablishing}); concurrent
   *  triggers coalesce via {@link rebuild}. */
  private async reestablishLoop(): Promise<void> {
    if (this.reestablishing) return;
    this.reestablishing = true;
    try {
      while (!this.stopped) {
        try {
          await this.rebuild();
          this.retryAttempt = 0; // reconnected — the next drop starts from retryMs again
          return; // success — re-armed; the supervisor re-triggers on the next terminal close
        } catch (e) {
          const delay = this.nextRetryDelayMs();
          // The broker never says why the auth callout refused a bearer, so a user-mode refusal is
          // named as one, with where the reason is, and paced like any other failure.
          if (!this.stopped && !(e instanceof RepeatedRefusal))
            this.emitRecoverable(this.userMode && isAuthRejection(e)
              ? new Error(`the broker refused this endpoint's bearer for ${this.owner}.${this.actor} - retrying in ${Math.ceil(delay / 1000)}s; the space's auth service logs why`, { cause: e })
              : e as Error);
          // A warning listener may stop the endpoint. A backoff armed after that holds the process
          // open for the whole delay, because the stop has already kicked the backoff it saw.
          if (this.stopped) return;
          await new Promise<void>((resolve) => {
            this.backoffResolve = resolve;
            this.backoffTimer = setTimeout(resolve, delay);
          });
        }
      }
    } finally {
      this.reestablishing = false;
    }
  }

  /** Cut an in-flight reestablish backoff short so the next attempt runs immediately, and
   *  clear its timer so it can't fire later on a stopped/restarted loop. */
  private kickBackoff(): void {
    this.backoffResolve?.();
    if (this.backoffTimer) {
      clearTimeout(this.backoffTimer);
      this.backoffTimer = undefined;
    }
  }

  /** Manual reconnect: tear down the current connection and rebuild, WITHOUT the permanent
   *  stop (stopped/stopping stay false). Serialized with the self-heal supervisor via
   *  {@link rebuild}, and interruptible — if a backoff is in flight, kick it so the attempt
   *  is now, not in retryMs. Throws if stopped. On failure, leaves {@link reestablishLoop}
=======
  /** Manual reconnect: retire the current connection and rebuild without stopping. Only
   *  already-sent endpoint requests can keep their reply waits for up to five seconds. Serialized via
   *  {@link EndpointReconnect.rebuild}, and interruptible — if a backoff is in flight, kick it so the attempt
   *  is now, not in retryMs. Throws if stopped. On failure, leaves {@link EndpointConnection.reestablishLoop}
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
   *  running in the background so the endpoint never stays dead, and rethrows so the caller
   *  can report it. */
  reconnect(): Promise<void> {
    return this.reconnection.reconnect();
  }

  /** Stop the endpoint and close its connection.
   *
   *  Every principal serve ends first: its handlers' `signal` aborts, and stop waits for each
   *  handler in flight until its request's deadline at most, so a handler that never settles does
   *  not hold stop open longer than 30 s, the route's cap on a deadline. A reply that comes after
   *  that is dropped.
   *
   *  The presence epoch moves first: a bind still awaiting the broker must find it moved
   *  before any await below gives it a window to install a watch on a stopped endpoint
   *  (see {@link EndpointPresence.startPresenceWatch}). */
  stop(opts?: { publishOffline?: boolean }): Promise<void> {
    return this.stopPromise ??= this.connection.stopOnce(opts?.publishOffline ?? true);
  }

  /** The native binding of every connection this endpoint holds. A host compares the list with a
   *  complete native census of the account to show that no other connection uses it. The list
   *  proves neither liveness nor the absence of other connections. A stopped endpoint whose
   *  connections all closed reports none. It throws while there is no settled answer: before
   *  start, during a start, rebuild or stop, while a credential transaction or its connection swap
   *  is pending, and while the connection is down or redialing. */
  nativeConnections(): NativeConnectionBinding[] {
    return this.connection.nativeConnections();
  }

  // ---- messaging -----------------------------------------------------------

  /** The messaging verbs of this endpoint: multicast, unicast, anycast and the event-payload
   *  channel. Every dependency is read when it is used, so a field assigned after construction is seen. */
  private readonly messaging = new EndpointMessaging(this.identity, this.conn, {
    notLiveMsg: () => this.notLiveMsg(),
    ref: () => this.ref(),
    emitRecoverable: (err) => this.emitRecoverable(err),
  }, this.parts);

  /** Multicast: broadcast to everyone on a channel. */
  async multicast(text: string, opts?: MulticastOptions): Promise<CotalMessage> {
    return this.messaging.multicast(text, opts);
  }

  /** {@link multicast}, plus the chat stream sequence the broker acknowledged for the entry it wrote,
   *  the handle `confirm-attach` names a post by. */
  async multicastWithAck(text: string, opts?: MulticastOptions): Promise<{ msg: CotalMessage; seq: number; duplicate: boolean }> {
    return this.messaging.multicastWithAck(text, opts);
  }

  /** The broker's live `max_payload` — the CEILING a frame is measured against, not a budget for a
   *  caller's own payload.
   *
   *  Exposed because the connection is private and callers outside core (a connector assembling a
   *  batched payload) otherwise have no way to learn the ceiling except by failing a publish.
   *  Throws rather than guessing a default: a wrong ceiling is worse than none, because it splits
   *  either too eagerly or too late and both look like working code.
   *
   *  THIS ALONE CANNOT SIZE A MESSAGE. The envelope this endpoint adds after the publish call, and
   *  the client's own headers, are charged against the same ceiling and the caller never sees them.
   *  Use {@link encodedSize}, which measures what will actually be sent. */
  get maxPayload(): number {
    return this.messaging.maxPayload;
  }

  /**
   * Verify the PRECONDITION {@link multicastExpecting} depends on: that the chat stream evaluates
   * the subject expectation BEFORE the `Nats-Msg-Id` dedup cache. **Throws if it cannot be
   * guaranteed.** Call before the first serialized append on a given endpoint.
   *
   * **The ordering follows the stream's REPLICATION FACTOR, not the deployment.** A standalone R1
   * stream and an R1 stream inside a real 3-node cluster both refuse a stale expectation with a CAS
   * error; only an R3 stream evaluates dedup first and answers a retry with `duplicate: true`. A
   * check written against cluster size would pass on exactly the deployment that breaks.
   *
   * Every stream Cotal creates is `num_replicas: 1`, from the same canonical config the restore path
   * uses, so the property holds by construction today. This exists because "by construction" is an
   * observation until something checks it: nothing in the wire contract reserves the replica factor.
   * A caller appending under a stale assumption does not fail loudly; it accepts a retry as success
   * and drops a message.
   *
   * Evidence is `smoke:cas-preflight-cluster`, which records the server version it measured against
   * rather than naming one here — the suites resolve `nats-server` from `PATH`, so a hardcoded
   * provenance ages into a claim about a machine that no longer exists.
   *
   * @throws if the stream is unreadable (no `STREAM.INFO` grant, or absent) or reports more than
   *   one replica. Never degrades to a warning: the failure it prevents is silent.
   */
  async assertExpectationSemantics(): Promise<void> {
    return this.messaging.assertExpectationSemantics();
  }

  /**
   * The bytes this frame will ACTUALLY put on the wire, to compare against {@link maxPayload}.
   *
   * Caller-side arithmetic is wrong in the dangerous direction: a split sized against the caller's
   * own payload produces a frame the broker REJECTS, and a rejected truncation makes the loss silent
   * again — the failure splitting exists to prevent.
   *
   * It lives on the surface that BUILDS the envelope so measurement and construction cannot drift
   * apart unnoticed: it shares {@link casEnvelope} with the publish path, sets the same two headers,
   * and lets the client's own encoder encode them rather than re-implementing the wire format.
   * `frame-size.smoke.ts` binary-searches a real broker's ceiling and requires this number to land
   * on it exactly.
   *
   * `expectedLastSubjectSeq` is a parameter because it is a header VALUE: sizing at 0 and publishing
   * at 123456 differ by five bytes.
   * `expectedLastMsgId` is measured when given, so a caller that may send it can size for it.
   *
   * Residual: `ts` is re-stamped at publish, so the two differ in value — not in length until
   * epoch-millis needs a 14th digit.
   */
  encodedSize(opts: {
    channel: string;
    parts: Part[];
    id: string;
    expectedLastSubjectSeq: number;
    expectedLastMsgId?: string;
    mentions?: string[];
    replyTo?: string;
    contextId?: string;
  }): number {
    return this.messaging.encodedSize(opts);
  }

  /**
   * Multicast with an OPTIMISTIC-CONCURRENCY expectation and a caller-chosen dedup id, returning
   * the `PubAck` fields instead of discarding them. The serialized-append primitive: two writers
   * racing one subject cannot interleave, because the loser's expectation no longer holds.
   *
   * **Why a separate method rather than options on {@link multicast}.** `multicast` mints a fresh
   * `id` per call and drops the ack; both are right for ordinary chat and both are fatal to a
   * caller that must retry an append idempotently. Keeping them apart means no existing caller
   * changes behaviour, and the stricter validation below applies only where a caller opted in.
   *
   * - `id` becomes the JetStream `Nats-Msg-Id`, so the SAME id may be republished on retry and the
   *   server dedups it within the stream's duplicate window. It is validated rather than trusted:
   *   it lands in a wire header, and the dedup cache is **stream-wide**, so a caller-supplied id is
   *   both an injection surface and a way to suppress another publisher's message.
   * - `expectedLastSubjectSeq` is the sequence this publisher believes is the subject's tip; `0`
   *   means "the subject must be empty". A mismatch throws, and the throw stays classifiable by the
   *   already-public {@link isCasLoss} — the error is deliberately **not wrapped**, since wrapping
   *   would hide the `err_code` that classification reads.
   * - `expectedLastMsgId`, when given, becomes `Nats-Expected-Last-Msg-Id`. The broker checks it after
   *   its dedup cache, so a fresh value nobody has published turns a publish into a probe: an id the
   *   cache holds answers `duplicate: true` with the stored sequence, and any other id is refused
   *   with error 10070 before anything is stored.
   *
   * @throws if the endpoint is not live, the channel is not concrete, `id` is malformed, `parts` is
   *   empty, or `expectedLastSubjectSeq` is not a non-negative safe integer.
   */
  async multicastExpecting(opts: {
    channel: string;
    parts: Part[];
    id: string;
    expectedLastSubjectSeq: number;
    expectedLastMsgId?: string;
    mentions?: string[];
    replyTo?: string;
    contextId?: string;
  }): Promise<{ message: CotalMessage; ack: { seq: number; duplicate: boolean } }> {
    return this.messaging.multicastExpecting(opts);
  }

  /** Publish a payload frame on this principal's forge-locked sibling event rail. */
  async publishEventPayload(opts: { parts: Part[]; id: string; expectedLastSubjectSeq: number }, retry = false): Promise<{ ack: { seq: number; duplicate: boolean } }> {
    return this.messaging.publishEventPayload(opts, retry);
  }

  /** Read payload history through a single native-filtered consumer, never through CHAT. */
  async eventPayloadHistory(owner: string, actor: string, opts?: { limit?: number; signal?: AbortSignal }): Promise<HistoryMessage[]> {
    return this.messaging.eventPayloadHistory(owner, actor, opts);
  }

  /** Verify the sibling stream and learn its actual message ceiling. A pre-upgrade space without
   *  the stream or its info-read permission returns null and emits a warning. Other authorization,
   *  transport and config errors throw. */
  async eventPayloadLimit(): Promise<number | null> {
    return this.messaging.eventPayloadLimit();
  }

  /** Unicast: direct message to one specific instance. */
  async unicast(
    instanceId: string,
    text: string,
    opts?: { parts?: Part[]; replyTo?: string; contextId?: string },
  ): Promise<CotalMessage> {
    return this.messaging.unicast(instanceId, text, opts);
  }

  /** Unicast, returning the JetStream publish ack alongside the message: the only truthful proof
   *  a sender has is that the broker stored the message at a sequence, never that anyone read it. */
  async unicastAttributed(
    instanceId: string,
    text: string,
    opts?: { parts?: Part[]; replyTo?: string; contextId?: string; addressFence?: { lifecycleUid: string; sequence: number } },
  ): Promise<{ msg: CotalMessage; ack: { seq: number; duplicate: boolean } }> {
    return this.messaging.unicastAttributed(instanceId, text, opts);
  }

  /** Anycast: deliver to ANY one instance of a service (role) — queue-group load balancing. */
  async anycast(
    service: string,
    text: string,
    opts?: { parts?: Part[]; replyTo?: string; contextId?: string },
  ): Promise<CotalMessage> {
    return this.messaging.anycast(service, text, opts);
  }

  /** Anycast, returning the JetStream publish ack alongside the message: the broker stored the
   *  request on the role's work queue at a sequence, which proves neither a holder nor a read. */
  async anycastAttributed(
    service: string,
    text: string,
    opts?: { parts?: Part[]; replyTo?: string; contextId?: string },
  ): Promise<{ msg: CotalMessage; ack: { seq: number; duplicate: boolean } }> {
    return this.messaging.anycastAttributed(service, text, opts);
  }

  /** Subscribe to a read-only observer feed. Defaults to the whole space; an observer under
   *  auth must pass `chatWildcard(space)` since its `sub.allow` only covers chat (DM/anycast
   *  stay confidential), and an admin must tap the messaging planes individually
   *  (`chat`/`inst`/`svc` — its enumerated `sub.allow` excludes the v0.4 endpoint rails,
   *  SPEC 13.9/13.11), otherwise the space-wildcard subscribe is denied and the feed dies.
   *
   *  A messaging frame (`chat`, `inst`, `svc`) is checked the way every other read of those planes
   *  is (SPEC §5): one whose payload sender is not the subject's sender is dropped, and one that
   *  passes carries the channel, recipient or role its subject names, not the payload's (#3741).
   *  A `chat`, `inst` or `svc` message whose parts cannot be read is dropped, as history drops it.
   *  Frames carrying stored-message headers are dropped on any subject. Handler exceptions emit
   *  `error`, and the feed keeps reading. Other frames reach the handler as decoded. */
  tap(
    handler: (subject: string, msg: CotalMessage | undefined) => void,
    opts?: { subject?: string },
  ): void {
    this.connection.addTap({ handler, subject: opts?.subject ?? spaceWildcard(this.space) });
  }

  // ---- control plane (request/reply) --------------------------------------

  /** The control plane and the service-invocation client of this endpoint. Every dependency is
   *  read when it is used, so a field assigned after construction is seen. */
  private readonly controlPlane = new EndpointControlPlane(this.identity, this.conn, this.lifecycle, this.cred, this.delivery, {
    authed: () => this.authed,
    notLiveMsg: () => this.notLiveMsg(),
    requireLifecycleUid: (what) => this.requireLifecycleUid(what),
    ref: () => this.ref(),
    reconnect: () => this.reconnect(),
    emit: (event, ...args) => this.emit(event, ...args),
  }, this.parts);

  /** Serve control requests for a service. Returns the subscription so a caller that re-registers on
   *  reconnect (the delivery daemon) can drop the stale one. `boundReply` is REQUIRED for any service
   *  whose responder holds a wildcard publish grant over the service subtree (the delivery daemon's
   *  `ctl.delivery.*.*.reply.>`): without it, an authenticated caller could set its reply target to a
   *  PEER's reply lane (`ctl.delivery.<victim>.reply.<n>`) and turn the responder into a confused
   *  deputy — the broker does NOT permission-check the requester's embedded reply subject. With it, a
   *  reply is published only when `m.reply` is under the AUTHENTICATED request subject
   *  (`${m.subject}.reply.…`), binding the reply to the broker-policed sender token.
   *
   *  Requests are answered one at a time, in arrival order. A request `concurrent` accepts is answered
   *  in its own time instead: it waits for none of the requests in front of it, including one still
   *  running, and holds up none behind it. Only for a request that shares no state with the service's
   *  other requests. */
  serveControl(
    service: string,
    handler: (req: ControlRequest) => Promise<ControlReply> | ControlReply,
    opts: { boundReply?: boolean; concurrent?: (req: ControlRequest) => boolean } = {},
  ): import("@nats-io/transport-node").Subscription {
    return this.controlPlane.serveControl(service, handler, opts);
  }

  /** Send a control request to a service and await its reply (client side). Like {@link EndpointControlPlane.requestDelivery},
   *  the reply rides a BOUNDED subject UNDER the request subject (`ctl.<service>.<id>.reply.<uuid>`), not
   *  the per-id `_INBOX`.
   *  `noMux` lets us name the reply subject while keeping NoResponders detection. The random suffix is
   *  defense-in-depth (a predictable suffix would let a peer target an in-flight named reply sub). The
   *  reply sits under the sender's OWN request subject, so the responder's `boundReply` guard accepts it. */
  async requestControl(
    service: string,
    req: ControlRequestInit,
    timeoutMs = 5000,
  ): Promise<ControlReply> {
    return this.controlPlane.requestControl(service, req, timeoutMs);
  }

  /** The caller this connection's endpoint requests ride as: the legacy triple, or the issued
   *  caller with its discovered generation (SPEC 13.15). It names the reply rail this connection's
   *  credential reads, which is where a manager's turn notice for it lands (SPEC 14.3). */
  serviceRailCaller(): EpCaller {
    return this.controlPlane.serviceRailCaller();
  }

  /** Follow this caller's goal on its standing connection, subscribing before submission.
   *  A submitter may use a separate short-lived control credential for the same caller triple;
   *  the accepted action's readiness budget can outlive that credential. This endpoint retains
   *  its existing credential renewal and caller-scoped progress grants. */
  async followServiceGoal(
    endpoint: string,
    submit: (signal?: AbortSignal) => Promise<EpAttributedReply>,
    deadlineMs = 10_000,
    opts: Pick<SubmitAndFollowGoalOptions, "reconcile" | "signal" | "prepare"> = {},
  ): Promise<EpAttributedReply> {
    return this.controlPlane.followServiceGoal(endpoint, submit, deadlineMs, opts);
  }

  /** Resolve a digest-verified invocation handle. `refresh` clears both class caches.
   *  An explicit `instanceId` bypasses those caches and requires its pinned grant. */
  async describeService(endpoint: string, opts: { deadlineMs?: number; signal?: AbortSignal; refresh?: boolean; instanceId?: string } = {}): Promise<ResolvedService> {
    return this.controlPlane.describeService(endpoint, opts);
  }

  /** Read command contracts without binding an invocation. */
  discoverService = this.controlPlane.discoverService.bind(this.controlPlane);

  /** The caller a registry listing rides (SPEC 13.15). An issued connection lists as itself. Any
   *  other connection reads the listing generation the issuer bound to the credential it presented,
   *  under the token its connection id and that credential's expiry derive. `undefined`: that
   *  credential carries no listing binding, because it predates listing issuance or has no expiry. */
  async listingCaller(): Promise<IssuedCaller | undefined> {
    return this.controlPlane.listingCaller();
  }

  /** One page of the registry's `endpoints` answer (SPEC 13.20) over this connection
   *  ({@link listRegistryEndpoints}). The describe rides this connection's own caller; the question
   *  rides the listing caller on an authed mesh. `unbound`: this credential carries no listing
   *  binding. */
  async listEndpoints(input: RegistryEndpointsInput, opts: { deadlineMs?: number; signal?: AbortSignal } = {}): Promise<
    | { unbound: true }
    | { unbound?: false; reply: EpAttributedReply; page?: RegistryEndpointsOutput }
  > {
    return this.controlPlane.listEndpoints(input, opts);
  }

  /** Ask the registry over `nc` under `listing`: this connection, or another of this caller triple
   *  such as a manager-call connection. The describe rides this connection, whose view holds the
   *  registry's describe. Every endpoint the page lists has its cached describe dropped, so the next
   *  describe of it reads the surface afresh. `unbound`: the broker refused the question under
   *  `listing`, whose credential holds no listing row. */
  async listEndpointsOver(
    nc: NatsConnection,
    listing: IssuedCaller | undefined,
    input: RegistryEndpointsInput,
    opts: { deadlineMs?: number; signal?: AbortSignal } = {},
  ): Promise<{ unbound: true } | { unbound?: false; reply: EpAttributedReply; page?: RegistryEndpointsOutput }> {
    return this.controlPlane.listEndpointsOver(nc, listing, input, opts);
  }

  /** GENERIC v0.4 service invoke over this endpoint's own connection: resolve
   *  the named endpoint's registered surface — describe, §13.7 store fetch, digest-verified
   *  recompile ({@link resolveService}; cached per endpoint name) — and invoke one command. The
   *  resolve is describe-bound currency, and a call that reaches the wrong incarnation is recovered
   *  two ways depending on WHO caught it — the difference between knowing the command did not run
   *  and only knowing someone answered:
   *   - the RESPONDER fenced it on the request's `bind` (§13.2, an `ok:false` reply marked
   *     {@link replyRefusedBeforeEffect}): the command did not run, so the bind is dropped and the
   *     call re-issued for any command, up to {@link BIND_SPLIT_REISSUES} times while each re-issue
   *     is refused the same way. If a re-issue cannot be resolved, the refusal
   *     surfaces — still saying the command did not run — naming the resolve failure as why the
   *     repair could not be attempted. An unpinned targeted call that reached a member holding no
   *     mapping for its target ({@link replyTargetUnmapped}) is repaired the same way, and when the
   *     re-issues run out, the latest such refusal is the one surfaced.
   *   - this CLIENT caught it on the reply ({@link respondedButUnbound}: a different instance,
   *     `failed-precondition`; the same instance at any other epoch, `expired`), which is what a
   *     responder too old to know the field produces. A live instance received and answered it, so
   *     the bind is dropped but the call is re-issued only for a command on the
   *     {@link isRepeatSafeCommand} allowlist; anything else surfaces, since a second attempt could
   *     duplicate its effect.
   *  A broker permission refusal marked `not-executed` rebuilds the connection and retries once
   *  within the original deadline. A second refusal stands. Responder errors and calls that may
   *  have run never trigger this repair.
   *  Errors from the responder come back structurally on the attributed reply
   *  (`reply.ok === false`); transport/validation refusals throw {@link EpEnvelopeError}. */
  async invokeService(
    endpoint: string,
    command: string,
    args?: Record<string, unknown>,
    opts: { target?: EpVerbTarget; deadlineMs?: number; follow?: boolean; signal?: AbortSignal; instanceId?: string; classInstanceId?: string; fitArgs?: EpArgsFit } = {},
  ): Promise<EpAttributedReply> {
    return this.controlPlane.invokeService(endpoint, command, args, opts);
  }

  /** Send a PRIVILEGED delivery-admin request to the server-side delivery daemon and await its reply
   *  (the D5 rail-split: `reloadCreds` now, the eviction executor next). Same bounded-reply shape as
   *  {@link EndpointControlPlane.requestDelivery}; the cred layer is the real gate — only the manager's supervisor profile
   *  holds the request-publish grant, so an agent calling this gets a broker denial, not a handler
   *  refusal. NoResponders (no daemon) surfaces as the thrown request error — callers decide whether
   *  that degrades (renewal falls back to the daemon's 75% re-read backstop) or fails. */
  requestDeliveryAdmin(op: string, args: Record<string, unknown>, timeoutMs = 5000): Promise<ControlReply> {
    return this.controlPlane.requestDeliveryAdmin(op, args, timeoutMs);
  }

  // ---- presence ------------------------------------------------------------

  getRoster(): Presence[] {
    return this.presence.getRoster();
  }

  /**
   * Read presence now. Authenticated agents use the roster command on auth in user mode and manager
   * otherwise; open-mode agents and trusted non-agent observers may use a direct read without a consumer.
   * A record that says `offline` or whose `ts` is past the liveness window reads offline. A peer an
   * earlier read saw that is gone from the bucket stays in the roster as offline, as a watch keeps
   * it. The result is also what {@link getRoster} returns until the next read.
   *
   * Calls made while a read is in flight share it, and every other call reads anew, so a verdict
   * never rests on a read that settled before it was asked. A failed read throws and changes
   * nothing. A credential that may not make the read is refused with the grant it lacks.
   */
  async readPresence(): Promise<Presence[]> {
<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
    if (this.doWatch && !this.readOnce)
      throw new Error("readPresence is for an endpoint that does not watch presence; this one keeps its roster live (getRoster)");
    const kv = this.kv;
    if (!this.nc) throw new Error(this.notLiveMsg());
    if (this.presenceRead) return this.presenceRead;
    const generation = ++this.presenceReadGeneration;
    const roster = (async () => {
      const read = new Map<string, Presence>();
      if (this.userMode || this.managerRoster) {
        const servingEndpoint = this.userMode ? "auth" : "manager";
        let after: string | undefined;
        do {
          const result = await this.invokeService(servingEndpoint, AUTH_ROSTER_COMMAND, after === undefined ? {} : { after });
          if (!result.reply.ok) throw new Error(`${servingEndpoint}.roster refused: ${result.reply.error.message}`);
          const page = parseAuthRosterOutput(result.reply.data);
          for (const row of page.rows) read.set(row.card.id, row.status === "offline" || Date.now() - row.ts > this.ttlMs ? this.toOffline(row) : row);
          if (page.next !== undefined && (page.rows.length === 0 || (after !== undefined && page.next <= after)))
            throw new Error(`${servingEndpoint} roster returned a non-advancing cursor`);
          after = page.next;
        } while (after !== undefined);
      } else {
        if (!kv) throw new Error("readPresence needs the presence bucket open");
        let entries: KvEntry[];
        try { entries = await lastKvEntries(kv); }
        catch (e) {
          if (!isPublishPermissionDenied(e)) throw e;
          throw new Error(`presence read refused for ${this.card.id}: this credential may not publish $JS.API.DIRECT.GET.KV_${presenceBucket(this.space)}, the on-demand roster read (SPEC Appendix B). A credential minted by an older issuer can lack this grant even when newly minted; upgrade the manager or auth service that issues credentials, then mint a new credential. Reusing credentials or reconnecting does not add the grant.`, { cause: e });
        }
        const at = Date.now();
        for (const e of entries) {
          if (e.key === TTL_RECONCILE_CANARY_KEY || e.operation === "DEL" || e.operation === "PURGE") continue;
          const p = this.decodePresence(e);
          if (p) read.set(e.key, p.status === "offline" || at - p.ts > this.ttlMs ? this.toOffline(p) : p);
        }
      }
      if (generation > this.presenceReadApplied) {
        this.presenceReadApplied = generation;
        for (const [id, p] of this.roster) if (!read.has(id)) read.set(id, p.status === "offline" ? p : this.toOffline(p));
        this.roster.clear();
        for (const [id, p] of read) this.roster.set(id, p);
      }
      return this.getRoster();
    })();
    this.presenceRead = roster;
    const settled = () => { if (this.presenceRead === roster) this.presenceRead = undefined; };
    roster.then(settled, settled);
    return roster;
=======
    return this.presence.readPresence();
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
  }

  /**
   * Trust state of THIS observer's presence watch, not of any peer. `unpopulated` means the
   * current watch has not completed its initial snapshot, so {@link getRoster} may be partial and
   * cannot support an absence verdict. `stale` means the whole bucket has been silent past the
   * liveness window, so the roster is last-known as of `staleSince`. `fresh` is false for both
   * unsafe states so consumers written before `state` was added degrade in the safe direction.
   */
  presenceView(): PresenceView {
    return this.presence.presenceView();
  }

  /** Wait until the current presence watch has consumed its initial KV snapshot. An observer that
   * does not register completes on an empty bucket at once. A registering one completes when its
   * own record arrives, and the timeout bounds that wait. */
  async waitForPresenceSnapshot(timeoutMs = 1_000): Promise<"snapshot" | "timeout"> {
    return this.presence.waitForPresenceSnapshot(timeoutMs);
  }

  async setActivity(activity: string): Promise<void> {
    return this.presence.setActivity(activity);
  }

  /** Set the status, and with `activity` the activity line too, in one presence write, so no peer sees
   *  the new activity beside the old status. */
  async setStatus(status: PresenceStatus, activity?: string): Promise<void> {
    return this.presence.setStatus(status, activity);
  }

  /** Record harness-reported work progress as `activeAt`. It writes nothing itself: the next heartbeat
   *  carries it, so a stream of events costs no presence writes. */
  noteActivity(at: number = Date.now()): void {
    return this.presence.noteActivity(at);
  }

  /** Publish a harness-reported condition, or clear it. Core stores the relay without interpretation. */
  async setCondition(condition: PresenceCondition | null): Promise<void> {
    return this.presence.setCondition(condition);
  }

  /** Publish the agent's global attention mode into presence (advisory observability). Mirror only —
   *  delivery decisions stay in the connector's authoritative state. */
  async setAttention(attention: AttentionMode): Promise<void> {
    return this.presence.setAttention(attention);
  }

  /** Publish the agent's per-channel attention overrides into presence (advisory). An empty map drops
   *  the field. Mirror only — never read back into delivery. */
  async setChannelModes(modes: Record<string, ChannelMode>): Promise<void> {
    return this.presence.setChannelModes(modes);
  }

  /** Overlay the host's live model and optional variant onto the card's display-only metadata, then
   *  republish presence. The mutated card is read live by every later publish, so even a pre-connect
   *  call surfaces on the first presence write. `provider` is the effective provider the connector
   *  reported serving the model; when omitted an existing `meta.provider` is left untouched. */
  async setCardModel(model: string, variant?: string, provider?: string): Promise<void> {
    return this.presence.setCardModel(model, variant, provider);
  }

  /** Overlay the session's working directory onto the card's display-only `meta.cwd`, then
   *  republish presence. Advisory display data; an empty string leaves the card unchanged. */
  async setCardCwd(cwd: string): Promise<void> {
    return this.presence.setCardCwd(cwd);
  }

  /** Apply `changes` to the card's advisory `meta`, each key set or removed with `undefined`, then
   *  republish presence once, so no record shows part of them. A call before the first connect
   *  shows on the first presence record; values the card already has change nothing. Throws on an
   *  empty key. */
  async setCardMeta(changes: CardMetaChanges): Promise<void> {
    return this.presence.setCardMeta(changes);
  }

  /** Change the card's display name, and its `meta` by `meta` as {@link setCardMeta} does, then
   *  republish presence at once in one record (SPEC §6). The principal stays as it is, and every
   *  later message carries the new `from.name`. Throws on a name {@link assertValidName} refuses; a
   *  name and meta the card already has change nothing. */
  async setCardName(name: string, meta?: CardMetaChanges): Promise<void> {
    return this.presence.setCardName(name, meta);
  }

  /** Overlay whether this session has running background work (a subagent or a background job) onto
   *  the card's display-only `meta.background`, then republish presence. `true` writes `"running"`;
   *  `false` writes `"idle"`. A seat with the publisher always carries one of the two, so an idle
   *  seat is told apart from an older host that never publishes the key. Advisory display data: no
   *  routing or access decision reads it. An unchanged value writes nothing. */
  async setCardBackground(running: boolean): Promise<void> {
    const meta: Record<string, unknown> = { ...(this.card.meta ?? {}) };
    const was = meta.background;
    meta.background = running ? "running" : "idle";
    if (was === meta.background) return;
    this.card.meta = meta;
    await this.publishPresence();
  }

  // ---- channel discovery ---------------------------------------------------

  /** The channel registry cache, its policy lookups and the registry watch that fills it, of this
   *  endpoint. Every dependency is read when it is used, so a field assigned after construction is seen. */
  private readonly channelDiscovery = new EndpointChannelDiscovery(this.identity, this.conn, this.channelRegistry, {
    notLiveMsg: () => this.notLiveMsg(),
    emitRecoverable: (err) => this.emitRecoverable(err),
    emit: (event, ...args) => this.emit(event, ...args),
  }, this.parts);

  /**
   * Read the channel registry from the broker now, for a consumer that reads presence on demand. One
   * batched Direct Get that binds no consumer, decoded as the watch decodes; the result replaces the
   * cache, so an entry removed since the last read is gone. {@link listChannels} and a join or leave
   * read through here first; other cache readers see the last read.
   *
   * Calls made while a read is in flight share it, and every other call reads anew. A failed read
   * throws and changes nothing. A credential that may not make the read is refused with the grant it lacks.
   */
  async readChannels(): Promise<void> {
    return this.channelDiscovery.readChannels();
  }

  /** This channel's registry config from the local cache (undefined if unset). */
  getChannelConfig(channel: string): ChannelConfig | undefined {
    return this.channelDiscovery.getChannelConfig(channel);
  }

  /** Effective replay-on-join policy for a channel: per-channel override ?? space default ??
   *  true. Reads the live cache, so it reflects runtime registry edits. */
  channelReplay(channel: string): boolean {
    return this.channelDiscovery.channelReplay(channel);
  }

  /** Effective replay window for a channel (per-channel override ?? space default), or undefined
   * for the full retained window. Only meaningful when {@link channelReplay} is true. */
  channelReplayWindow(channel: string): string | undefined {
    return this.channelDiscovery.channelReplayWindow(channel);
  }

  /** A channel's effective replay policy read straight from the registry bucket, for a caller that
   *  reads it right after start, before any watch cache has caught up, or that watches nothing. A
   *  wildcard reads the space defaults only. A space with no registry bucket has the built-in policy.
   *  `registered` says whether the channel has its own registry entry. */
  async channelReplayPolicy(channel: string): Promise<{ replay: boolean; window: string | null; registered: boolean }> {
    return this.channelDiscovery.channelReplayPolicy(channel);
  }

  /** Effective delivery class for a channel (per-channel override ?? space default ?? "durable"),
   *  from the live watch cache — drives the non-gating delivery-health surface (only durable-class
   *  channels have a Plane-3 backstop to report on). */
  channelDeliveryClass(channel: string): DeliveryClass {
    return this.channelDiscovery.channelDeliveryClass(channel);
  }

  // ---- dynamic subscription (join / leave mid-session) ---------------------

  /** Join, leave and channel listing, and the membership feed watches, of this endpoint. Every
   *  dependency is read when it is used, so a field assigned after construction is seen. */
  private readonly subscriptions: EndpointSubscriptions = new EndpointSubscriptions(this.identity, this.conn, this.lifecycle, this.channelRegistry, this.delivery, {
    authed: () => this.authed,
    notLiveMsg: () => this.notLiveMsg(),
    armJoin: (channels) => this.positions.armJoin(channels),
    watchConsumerDeleteDenied: (stream, name, owner) => this.watchConsumerDeleteDenied(stream, name, owner),
    deleteMembershipConsumer: (jsm, stream, name) => this.deleteMembershipConsumer(jsm, stream, name),
    emit: (event, ...args) => this.emit(event, ...args),
  }, this.parts);

  /** The channels this endpoint is currently subscribed to (live — reflects join/leave). */
  joinedChannels(): string[] {
    return this.subscriptions.joinedChannels();
  }

  /**
   * Join a channel mid-session: open a native core subscription (manager-free live read, broker-
   * confirmed against `sub.allow`), capture the stream frontier as the join watermark, backfill its
   * history if replay is on, and — for a `durable`-class channel or a family such as `review.>` when a
   * delivery daemon is present — request a Plane-3 durable backstop (via `ctl.delivery`). Any other
   * pattern stays live only, with a `reason`. Idempotent: re-joining is a no-op (no
   * re-backfill). Returns the backfill count + whether the durable backstop is active (+ a `reason`
   * when a durable channel couldn't get one).
   */
  async joinChannel(
    channel: string,
  ): Promise<{ joined: boolean; backfilled: number; durable: boolean; reason?: string }> {
    return this.subscriptions.joinChannel(channel);
  }

  /** Leave a channel mid-session — MANAGER-FREE for the live read: close the core subscription. For a
   *  Plane-3 durable channel, the membership is tombstoned FIRST at the leave cursor (SPEC §7: leave is
   *  a hard read boundary for the backstop — a pre-leave entry stays deliverable, `seq > leaveCursor` is
   *  denied). FAIL-CLOSED: if the tombstone can't be confirmed the call throws and the leave is NOT
   *  applied (live sub stays up, local mirror intact) so the caller can retry — never close the live
   *  read while the backstop keeps delivering. `legacyDiscoveryMessage` lets the caller supply the
   *  remedy when membership discovery predates lifecycle support, without changing the refusal. */
  async leaveChannel(channel: string, legacyDiscoveryMessage?: string): Promise<{ left: boolean }> {
    return this.subscriptions.leaveChannel(channel, legacyDiscoveryMessage);
  }

  /**
   * What the chat stream still holds and what removes the rest. `perSender` is the stream's
   * per-subject cap: a subject is one sender on one channel, and past the cap that sender's oldest
   * message on the channel is discarded. `maxAgeMs` is the stream's age limit. Each is `null` when
   * the stream sets none. `senders` counts each sender's retained messages per channel, so a sender
   * at the cap marks a channel whose retained history has lost that sender's older messages while
   * other senders' messages from the same time remain. `stream` is false when the chat stream does
   * not exist, which holds nothing. `lastSeq` is the stream's newest sequence, 0 when it has none.
   */
  async chatRetention(): Promise<{ perSender: number | null; maxAgeMs: number | null; oldestAt: string | null; senders: { channel: string; sender: string; messages: number }[]; stream: boolean; lastSeq: number }> {
    return this.subscriptions.chatRetention();
  }

  /** Whether this space's direct-message stream is on its broker. A missing stream is false.
   *  Any other failure, including a permission denial, is raised. */
  async dmStreamPresent(): Promise<boolean> {
    return this.subscriptions.dmStreamPresent();
  }

  /** One coherent channel model for dashboards: every channel that has messages OR a registry
   *  entry (configured-but-empty), each tagged with its {@link ChannelConfig}. Works even on
   *  observer endpoints (no consumers needed). */
  async listChannels(): Promise<{ channel: string; messages: number; config?: ChannelConfig }[]> {
    return this.subscriptions.listChannels();
  }

  /**
   * Who is a durable member of a channel — read from the privileged members registry (Plane-3),
   * joined with presence for liveness (a member whose peer is gone but lingering shows `live:false`,
   * not a phantom). Only CURRENT, ACTIVATED members (non-tombstoned, and past activation catch-up — a
   * join still completing or that failed catch-up reported durable:false and stays hidden here until
   * confirmed, so this surface never overstates membership). A row is a concrete channel or a family
   * (`review.>`, #5404). Asked for one channel, a family row counts when the channel is durable-class
   * and under it, and a principal with several rows is listed once. The map of every channel keys each
   * row as recorded, so a family's members sit under the family itself (`review.>`), not under each
   * channel it covers. `live`-class channels carry no durable record — membership there
   * is the live core-sub, not tracked here. Privileged read (the members KV is manager-write/read; agents hold no grant), so
   * it is served by the manager, not an agent capability.
   */
  async channelMembers(channel: string): Promise<ChannelMember[]>;
  async channelMembers(): Promise<Map<string, ChannelMember[]>>;
  async channelMembers(
    channel?: string,
  ): Promise<ChannelMember[] | Map<string, ChannelMember[]>> {
    return channel === undefined ? this.subscriptions.channelMembers() : this.subscriptions.channelMembers(channel);
  }

  /**
   * Snapshot the broker-sourced channel-membership feed (admin/observer read): every agent's
   * `{live, durable}` record plus `asOf` — the feed's freshness heartbeat (epoch ms of the daemon's last
   * successful poll, from the reserved {@link MEMBERSHIP_FEED_KEY}). `live` patterns are kept as-is
   * (wildcards preserved); the consumer expands them against the channel registry. `asOf` is undefined
   * when the feed has never been written (no daemon → the dashboard degrades to traffic-only).
   */
  async readMembership(): Promise<MembershipSnapshot> {
    return this.subscriptions.readMembership();
  }

  /** Watch the membership feed for changes (admin/observer): `onChange` receives every KV entry as a
   *  {@link MembershipChange} — the decoded member record (or its deletion), or the feed heartbeat's
   *  `asOf` — so a caller keeps its snapshot current without re-reading the bucket; the entries replayed
   *  when the watch (re)arms carry `update: false` and end with a `replayed` change. The async stop
   *  handle disarms local delivery before resolving. It deletes the broker consumer when permitted;
   *  a known-ungranted delete leaves it to native inactivity reclamation. A feed the cred can't read
   *  (or absent) surfaces as an `error` event and the dashboard keeps its last snapshot. */
  async watchMembership(onChange: (change: MembershipChange) => void, onClosed?: (err: Error) => void): Promise<{ stop(): Promise<void> }> {
    return this.subscriptions.watchMembership(onChange, onClosed);
  }


  /** Skip only a delete the authenticated connection's well-formed publish claims exclude.
   *  This is request avoidance, not authority: the broker still enforces every request we send. */
  private watchConsumerDeleteDenied(stream: string, name: string, owner: object | undefined): boolean {
    const permission = owner && this.conn.watchDeletePermissions.get(owner)?.();
    return Boolean(permission && !issuedPermitsSubject(permission, `$JS.API.CONSUMER.DELETE.${stream}.${name}`));
  }

  /** Delete one of this connection's own KV-watch consumers. A refused delete is the designed
   *  outcome for a profile without a stream-wide CONSUMER.DELETE (#691): the broker reaps the
   *  consumer at its inactive threshold. */
  private async deleteOwnConsumer(consumer: Consumer | PushConsumer): Promise<void> {
    const { stream_name, name } = await consumer.info(true);
    if (this.watchConsumerDeleteDenied(stream_name, name, consumer)) return;
    try { await consumer.delete(); }
    catch (e) {
      if (!isJetStreamMissing(e, JetStreamApiCodes.ConsumerNotFound) && !isPublishPermissionDenied(e)) throw e;
    }
  }

  /** Delete one membership-watch consumer, swallowing ONLY already-gone and a refused delete. */
  private async deleteMembershipConsumer(jsm: JetStreamManager, stream: string, name: string): Promise<boolean> {
    try { return await jsm.consumers.delete(stream, name); }
    catch (err) {
      if (membershipConsumerReleased(err)) return true;
      throw err;
    }
  }

  /** Fetch recent messages from a channel's JetStream backlog. `signal` cancels the active pull and
   *  reclaims its ephemeral consumer before the promise rejects. Returns `HistoryMessage[]`
   *  (#1413): every field present on a row was checked by the drain before the row was
   *  returned — a stored row missing `ts` / `space` / `parts` / `from.name` is dropped, never
   *  returned with that member silently `undefined`.
   *
   *  `publisher` reads only what that one principal published on the channel, by filtering on its
   *  own subject (`chat.<owner>.<actor>.<channel>`). The subject's sender slots are what the
   *  broker's publish permissions police, so on a mesh with permissions every row of such a read was
   *  published by that principal: the same guarantee a live subscription to that subject gives.
   *  Without it the read is the channel from any sender. */
  async channelHistory(
    channel: string,
    opts?: { limit?: number; signal?: AbortSignal; publisher?: { owner: string; actor: string } },
  ): Promise<HistoryMessage[]> {
    return this.history.channelHistory(channel, opts);
  }

  /** Read one concrete channel using this lifecycle's single-filter CHAT grant (SPEC §8/§9).
   *  No observer authority, presence or delivery ACL mirror is required. Returns the newest page,
   *  oldest-first, including this caller's own sends. `complete` says no older valid row remains.
   *  Reads have a ten-second budget, shortened by `signal`. Concurrent connections sharing this
   *  lifecycle wait for native consumer inactivity cleanup; they never delete another reader. */
  async channelHistoryPage(
    channel: string,
    opts?: ChannelHistoryPageOptions,
  ): Promise<HistoryPage> {
    return this.history.channelHistoryPage(channel, opts);
  }

  /**
   * The newest `limit` chat messages across concrete channels or one channel family, oldest-first within the page,
   * each tagged with the channel the BROKER delivered it on.
   *
   * The CHAT stream interleaves every channel into one sequence space. Consumers take sets of
   * filter subjects for the requested channels. Large filter sets are read in batches, and the
   * pages are merged by stream sequence to select the newest `limit` messages overall.
   *
   * **The broker does the filtering, so the wire carries only what is asked for.** A channel left
   * out of `channels` costs nothing: its messages are never delivered, so a space whose volume is
   * dominated by channels the caller does not want stays cheap.
   *
   * **The channel comes from the SUBJECT, never from the payload.** A message claims a `channel`
   * field, and this method ignores it: the tag is derived from the subject the broker routed the
   * message on, the same derivation {@link listChannels} uses to name a channel in the first place.
   *
   * A single channel family such as `events.>` uses one broker filter without enumerating its
   * concrete channels. Otherwise every channel must be concrete: mixing a family with other
   * filters, or using other wildcard patterns, is refused rather than risking overlapping filters.
   *
   * **The broker enforces read authority.** A multi-filter create
   * cannot encode its filter in the API subject, so it rides the bare
   * `$JS.API.CONSUMER.CREATE.<CHAT>` row that only the read-only dashboard profiles hold. An agent
   * credential pins the filter into the subject per channel and is denied here by the broker, which
   * is the correct answer: this method reads across channels, and an agent's read ACL is per
   * channel. A single filter uses the filter-bearing create subject, including a channel family,
   * so the broker checks the credential's grant for that filter. No additional authority is minted.
   */
  async multiChannelHistory(
    channels: readonly string[],
    opts?: { limit?: number; signal?: AbortSignal; batch?: number },
  ): Promise<{ channel: string; seq: number; msg: HistoryMessage }[]> {
    return this.history.multiChannelHistory(channels, opts);
  }

  /** Read a channel's recent history through the delivery daemon, using a provisioned ACL mirror.
   *  SPEC's ban on raw control-surface stream reads does not remove the single-channel CHAT grant.
   *  Human callers without an ACL mirror use {@link channelHistoryPage}; this method adds fresh
   *  mirror checks for provisioned readers. `items` is shape-identical to what {@link channelHistory}
   *  returns — the same `CotalMessage[]`, the same newest-N selection, the same oldest-first order
   *  within the page — so a caller migrates by reading `.items` and nothing else changes. The return
   *  is WRAPPED rather than bare precisely because of `complete`: a bare array cannot say whether
   *  older history remains behind it.
   *
   *  **Why this exists when `channelHistory` already works:** authorization. A consumer pins its
   *  authorization at CREATE time, so a caller whose read ACL is revoked mid-scroll keeps being served
   *  by the consumer it already holds. The mediator re-reads authorization on EVERY call (live
   *  registry row ∩ mint-time ceiling — SPEC §9.6), so a revocation stops the very next read and a
   *  registry-only widen cannot exceed the effective credential. That is the whole point of the verb;
   *  a mediator that cached the ACL would be a rename of the path it replaces.
   *
   *  **The caller never names itself.** The daemon takes the principal from the broker-authenticated
   *  request subject ({@link serveControl} fail-closes when the payload `from` disagrees), so there is
   *  no caller-supplied identity to forge.
   *
   *  A channel outside the caller's read ACL THROWS. It must never come back as an empty page: "you
   *  may not read this" and "there is nothing here" are different answers and only one is safe to
   *  render as an empty conversation.
   *
   *  Chat channels only — DM history is deliberately not served here (it is god-view-only today, a
   *  different authorization model, and one handler with two authz paths is the wrong shape on the
   *  surface where a mistake exposes private messages). */
  async readHistory(channel: string, opts?: { limit?: number }): Promise<HistoryPage> {
    return this.history.readHistory(channel, opts);
  }

  /** Reauthorize and fetch one retained plugin mention on the delivery service. */
  readPluginMentionHistory(pointer: PluginMentionPointer): Promise<CotalMessage | undefined> { return this.history.readPluginMentionHistory(pointer); }

  /** Fetch recent DMs (any sender→any recipient) from the space's DM backlog. `signal` cancels the
   *  active pull and reclaims its ephemeral consumer. God-view only:
   *  a normal agent/observer's ACL denies CONSUMER.CREATE on DM_<space>, so this throws-and-
   *  skips for them — only an `admin`-profile cred can read it. Returns `HistoryMessage[]`
   *  (#1413): every field present on a row was checked by the drain before the row was
   *  returned — a stored row missing `ts` / `space` / `parts` / `from.name` is dropped, never
   *  returned with that member silently `undefined`. */
  async dmHistory(opts?: { limit?: number; signal?: AbortSignal }): Promise<HistoryMessage[]> {
    return this.history.dmHistory(opts);
  }

  /** The newest `limit` DMs (100 by default) sent to or by any of `principals`, oldest first. Each
   *  principal is a concrete `<owner>.<actor>`; anything else throws, because a wildcard would widen
   *  the read to other principals' DMs. The broker filters on the DM subject, so every row's `to` or
   *  `from.id` is one of them. Only an `admin` credential may read the DM backlog. Where
   *  {@link dmHistory} returns an empty list for any other, this returns `denied`. */
  dmHistoryOf(principals: readonly string[], opts?: { limit?: number; signal?: AbortSignal }): Promise<DmHistoryRead> {
    return this.history.dmHistoryOf(principals, opts);
  }

  // ---- internals -----------------------------------------------------------

  /** The error message for a guard that finds the endpoint unbound: "reconnecting" during a
   *  rebuild's null window OR an inter-retry backoff (so a concurrent op reports the real
   *  reason, not "not started" — `reestablishing` spans the whole retry loop incl. backoff),
   *  else "endpoint not started" (genuine pre-start). */
  private notLiveMsg(): string {
    return this.lifecycle.reconnecting || this.lifecycle.reestablishing
      ? "reconnecting - try again shortly"
      : "endpoint not started";
  }

  /** Stream creation and the privileged DM, DELIVER and TASK durable provisioning of this endpoint.
   *  Every dependency is read when it is used, so a field assigned after construction is seen. */
  private readonly provisioning = new EndpointProvisioning(this.identity, this.conn, {
    authed: () => this.authed,
    notLiveMsg: () => this.notLiveMsg(),
  }, this.parts);

  /** Create this open space's message streams if they are not there yet, as a consuming endpoint
   *  does when it starts. For a sender that consumes nothing and may be the space's first
   *  participant (#7045). An authenticated broker's streams come from its setup, and its agents may
   *  not create them, so this throws there. */
  async ensureOpenSpaceStreams(): Promise<void> {
    return this.provisioning.ensureOpenSpaceStreams();
  }

  /**
   * Privileged: pre-create an agent's DM inbox durable (auth mode), so the agent can BIND
   * it without holding CONSUMER.CREATE on DM_<space>. The creator sets the filter to
   * inst.<targetId>.* — the agent never gets to choose it, which is what stops a peer from
   * creating a durable filtered to someone else's inbox. Idempotent (byte-identical config),
   * safe to call again on manager restart. The caller must be permissive on DM_<space>.
   */
  async provisionDmInbox(owner: string, actor: string, lifecycleUid: string): Promise<void> {
    return this.provisioning.provisionDmInbox(owner, actor, lifecycleUid);
  }

  /** Issuer check before exposing a new lifecycle's address or credentials. Invalidate the
   * predecessor before opening this activation revision. Reads consumer metadata, not DMs. */
  async assertDmAddressInbox(owner: string, actor: string, uid: string, activation: number): Promise<void> {
    return this.provisioning.assertDmAddressInbox(owner, actor, uid, activation);
  }

  /**
   * Privileged: pre-create an agent's bind-only Plane-3 DELIVER durable (`dlv_<id>`, filtered to
   * `dlv.<id>`), so the agent can BIND its per-member durable handoff without holding CONSUMER.CREATE
   * on the DLV stream. Same bind-only model as {@link provisionDmInbox}: the creator sets the filter,
   * the agent never does. The trusted reader transfers re-authorized copies onto `dlv.<id>`; the agent
   * acks them via native JetStream (SPEC §8). Idempotent. The caller must be permissive on DLV.
   */
  async provisionDlvInbox(owner: string, actor: string, lifecycleUid: string): Promise<void> {
    return this.provisioning.provisionDlvInbox(owner, actor, lifecycleUid);
  }

  /**
   * Privileged: pre-create a role's shared TASK work-queue durable (auth mode), so agents
   * of that role can BIND it without holding CONSUMER.CREATE on TASK_<space>. The creator
   * sets the filter to svc.<role>.> — agents never choose it, which stops cross-role drain.
   * Idempotent per role. The caller must be permissive on TASK_<space>.
   */
  async provisionTaskQueue(role: string): Promise<void> {
    return this.provisioning.provisionTaskQueue(role);
  }

  // ---- Plane-3: durable backstop (SPEC §8) — privileged, hosted by the server-side DELIVERY DAEMON ----
  //
  // Two daemon loops + two privileged membership ops (served to agents on `ctl.delivery`). The FAN-OUT
  // writer (routing, not auth) reads every chat message and copies it into each eligible owner's MIXED
  // inbox (`dinbox.<owner>`); the TRUSTED READER (the auth gate) re-authorizes each entry against the
  // CURRENT ACL + membership interval and TRANSFERS the authorized copy to the owner's per-member
  // DELIVER store (`dlv.<owner>`), which the agent binds + acks via native JetStream. The agent holds no
  // read on the mixed store. (v3: this all moved off the manager — the manager is lifecycle-only; it
  // records the read-ACL at mint via commitAcl.) See `.internal/research/stage4-impl-design.md`.

  /** The Plane-3 registries, manager and daemon-renewal leases, and durable membership writes of this
   *  endpoint. Every dependency is read when it is used, so a field assigned after construction is seen. */
  private readonly durableBackstop: EndpointDurableBackstop = new EndpointDurableBackstop(this.identity, this.conn, {
    authed: () => this.authed,
    notLiveMsg: () => this.notLiveMsg(),
  }, this.parts);

  /** Privileged ({@link DurableProvisioner}): record an agent's read ACL in the durable registry at
   *  provision/mint time — the same act as baking it into the JWT, persisted so the server-side
   *  delivery daemon can re-authorize the agent's durable entries and validate its runtime
   *  durable-joins without holding any in-memory ledger. Written ATOMICALLY ({@link writeAclRecord}),
   *  so a present record is always complete (`[]` = known no-read, never a half-write). */
  async commitAcl(targetId: string, lifecycleUid: string, allowSubscribe: string[]): Promise<void> {
    return this.durableBackstop.commitAcl(targetId, lifecycleUid, allowSubscribe);
  }

  /**
   * Raise the mint-time ACL ceiling. Provision/remint only — see {@link reissueAcl}.
   * Process discipline: call only in the same act that bakes `allowSubscribe` into the JWT; the
   * write is not crypto-bound to credential bytes.
   */
  async reissueAcl(targetId: string, lifecycleUid: string, allowSubscribe: string[], currentReads?: () => Promise<readonly string[]>, pluginChannelsEnabled?: boolean): Promise<string[]> {
    return this.durableBackstop.reissueAcl(targetId, lifecycleUid, allowSubscribe, currentReads, pluginChannelsEnabled);
  }

  /** Privileged: whoever edits the grant of a living agent calls this right after the edit, with the
   *  provisioning authority. It cuts the agent's read record down to the grant and never adds to it
   *  (see {@link narrowGrantedReads}). A throw means unconfirmed: keep the edit pending and call again. */
  async narrowGrantedReads(target: { owner: string; actor: string; lifecycleUid: string }, readGrant: () => Promise<ReadGrant>, opts?: { pluginChannelsEnabled?: boolean }): Promise<"narrowed" | "absent"> {
    return this.durableBackstop.narrowGrantedReads(target, readGrant, opts);
  }

  /** The server-side delivery daemon's fresh-per-entry ACL read: one LIFECYCLE's current read ACL
   *  (`allowSubscribe`) from the durable registry (exact key `<owner>.<actor>.<uid>`), or `undefined`
   *  if no record (an unknown lifecycle — the reader DEFERS, never drops). A present `[]` (known
   *  no-read) returns `[]` (the reader DROPS). */
  async aclForOwner(owner: string, lifecycleUid: string): Promise<string[] | undefined> {
    return this.durableBackstop.aclForOwner(owner, lifecycleUid);
  }

  /** Resolve an ALIAS to its single live lifecycle-keyed ACL row (`readAclForAlias`): the daemon's
   *  authz seam for callers that arrive with alias identity only (a `ctl.delivery` durable-join).
   *  THROWS {@link AmbiguousAclAlias} on two live rows — first-match would let a stale lifecycle
   *  authorize the successor (SPEC 13.1: at most one live lifecycle per alias). */
  async aclForAlias(principal: string): Promise<{
    allowSubscribe: string[];
    issuedAllowSubscribe: string[];
    lifecycleUid: string;
  } | undefined> {
    return this.durableBackstop.aclForAlias(principal);
  }

  /** Is this shard's lease row one THIS ENDPOINT INSTANCE wrote? The question a daemon whose renew
   *  just failed has to answer before it decides whether it still owns the shard.
   *
   *  Both halves are required. `holder` alone is not sufficient (a successor daemon re-reading the
   *  same creds file presents the same principal, so its row would read as ours), and `incarnation`
   *  alone is not sufficient either, it is a bare uuid with no claim to the principal, so a row
   *  bearing ours but a foreign holder is not something we should ever adopt. A row with NO
   *  incarnation predates the field and cannot be proven ours, which is the safe reading: it leads
   *  to the takeover path rather than to serving on someone else's claim. */
  ownsDeliveryLease(info: DeliveryLeaseInfo): boolean {
    return this.deliveryLease.ownsDeliveryLease(info);
  }

  /** Acquire the single-flight delivery lease for a shard via an ATOMIC CAS create, marked NOT-ready.
   *  THROWS if a live lease exists — a loud refusal-to-bind (the daemon exits), never a retry, so two
   *  daemons can't split a durable's delivery. A crashed holder's lease auto-expires (bucket TTL),
   *  freeing a re-acquire. Acquired BEFORE binding (single-flight gate); {@link markDeliveryLeaseReady}
   *  flips it ready AFTER the loops + `ctl.delivery` are bound. Returns the lease revision. */
  async acquireDeliveryLease(shardIndex: number): Promise<number> {
    return this.deliveryLease.acquireDeliveryLease(shardIndex);
  }

  /** Flip the held lease to READY (CAS `kv.update`) AFTER `startPlane3` has bound the loops + the
   *  `ctl.delivery` responder — so "lease ready" proves the responder is up, not just that the slot was
   *  claimed. Returns the new revision. */
  async markDeliveryLeaseReady(shardIndex: number, revision: number): Promise<number> {
    return this.deliveryLease.markDeliveryLeaseReady(shardIndex, revision);
  }

  /** Flip the held lease back to NOT-ready, the counterpart to {@link markDeliveryLeaseReady}, for a
   *  holder that has UNBOUND its loops and control responder but has not given up the shard.
   *
   *  `ready` is a claim about the RESPONDER, not about the row's existence: `ensureDelivery` waits on
   *  it and the channel-health surface reports it. A daemon that goes quiet to re-check its ownership
   *  still holds the key, so without this the space would be told a responder is up while nothing is
   *  bound, a readiness lie of exactly the kind #1318 is about, just pointed the other way. Keeping
   *  the row (rather than deleting it) is deliberate: the shard is still claimed, so no third daemon
   *  should be invited in; what is being withdrawn is only the claim to be answering. */
  async markDeliveryLeaseNotReady(shardIndex: number, revision: number): Promise<number> {
    return this.deliveryLease.markDeliveryLeaseNotReady(shardIndex, revision);
  }

  /** Renew the held lease (CAS `kv.update` against `revision`, keeping `ready:true`) to refresh it before
   *  the bucket TTL expires it. Returns the new revision. Throws if the revision moved (lost the lease —
   *  the daemon should exit). */
  async renewDeliveryLease(shardIndex: number, revision: number): Promise<number> {
    return this.deliveryLease.renewDeliveryLease(shardIndex, revision);
  }

  /** Release the held lease on clean shutdown so a replacement daemon re-acquires immediately. It
   *  deletes only the row at `revision`, and rejects when the release did not commit. `undefined`
   *  says this process holds no revision it can argue for, and releases nothing. See
   *  {@link EndpointDeliveryLease.releaseDeliveryLease}. */
  async releaseDeliveryLease(shardIndex: number, revision: number | undefined): Promise<void> {
    return this.deliveryLease.releaseDeliveryLease(shardIndex, revision);
  }

  /** Read a shard's delivery lease (the daemon-availability signal), or `undefined` if none is live.
   *  READ-ONLY surface — drives Component 6's `cotal_channels` delivery-health field (an agent reads it
   *  under its own cred, which holds lease-bucket read but no write). */
  async readDeliveryLease(shardIndex: number): Promise<DeliveryLeaseInfo | undefined> {
    return this.deliveryLease.readDeliveryLease(shardIndex);
  }

  /** Watch this shard's lease key and nothing else, for the daemon's loss trigger. Every event is a
   *  trigger and never a decision, and the watch survives a connection rebuild. Resolves a stop
   *  handle. See {@link EndpointDeliveryLease.watchDeliveryLease}. */
  async watchDeliveryLease(shardIndex: number, onEvent: (info: DeliveryLeaseInfo | undefined) => void): Promise<() => void> {
    return this.deliveryLease.watchDeliveryLease(shardIndex, onEvent);
  }

  /** The principal recorded as holding a shard's delivery lease, read by THIS process from the row,
   *  or `undefined` when no row is live or the read failed.
   *
   *  THE POINT IS WHO ESTABLISHES THE FACT. Everything a requester learns from a request/reply rail
   *  is something a responder chose to send, and the delivery-admin rail is queue-grouped, so any
   *  process permitted to serve it decides what arrives. The lease row is the other kind of fact: a
   *  KV key whose only writer is the `delivery` credential's own `lease.*` grant, read here under
   *  THIS endpoint's credential, which no reply on any rail participates in. A caller comparing an
   *  answerer against the holder needs that, rather than the answerer's word for which one it is.
   *
   *  `undefined` is a genuine unknown and is NEVER a statement that nobody holds the shard: a read
   *  that throws (a denied or unreadable bucket, a broker that will not answer) must not collapse
   *  into "nothing is there". Callers must treat it as a failure to determine (#1694). */
  async deliveryLeaseHolder(shardIndex: number): Promise<string | undefined> {
    return this.deliveryLease.deliveryLeaseHolder(shardIndex);
  }

  /** The lease row AND the KV revision it is at. The revision is the CAS token every renew and the
   *  CAS release are argued against, so a caller re-establishing ownership after a failed renew
   *  needs the BROKER's sequence, not the one it last cached: a renew can fail with its write
   *  already applied (a lost reply, a reconnect mid-request), which leaves the cached revision one
   *  behind forever and every subsequent CAS refused over a sequence this process itself moved ,
   *  read as somebody else's takeover, which is the #1318 misreading in a second costume.
   *
   *  ABSENT and UNREADABLE are different facts and this method keeps them apart (#1694): `undefined`
   *  means NO row is live (no key, or DEL/PURGE), while a key that EXISTS but does not parse as a
   *  {@link DeliveryLeaseInfo} THROWS. Folding the parse failure into `undefined` made a live-but-
   *  corrupt row read as "nothing there", and the store-identity challenge's absence settlement
   *  then certified a remint over a row it could not read. A caller that wants the old swallow
   *  (an owner testing "is this provably MINE") still gets its safe answer: an unparseable row is
   *  not provably anyone's, and catching here reads as `false` exactly as before. */
  async readDeliveryLeaseEntry(shardIndex: number): Promise<{ info: DeliveryLeaseInfo; revision: number } | undefined> {
    return this.deliveryLease.readDeliveryLeaseEntry(shardIndex);
  }
  /** Take or keep the per-SPACE daemon-credential renewal lease (#1634), returning whether THIS
   *  instance now holds it. One atomic CAS `create` per pass: it succeeds for whoever arrives first
   *  and throws for everyone else, so exactly one manager remints even when several share the
   *  daemon's store. The holder re-`update`s its own key by revision, which both keeps it and proves
   *  it never lost it. Losing the CAS is an ordinary outcome (a peer holds it) and returns false; it
   *  never fails a start. A crashed holder's key TTL-expires with the bucket, so the next pass hands
   *  the lease to a survivor with no operator step. */
  async holdDaemonRenewalLease(instanceId: string): Promise<boolean> {
    return this.durableBackstop.holdDaemonRenewalLease(instanceId);
  }

  /** Release the renewal lease on a clean stop so a peer takes over at once rather than at the TTL.
   *  CAS-guarded, so a lease we already lost is never deleted out from under its new holder. */
  async releaseDaemonRenewalLease(): Promise<void> {
    return this.durableBackstop.releaseDaemonRenewalLease();
  }

  /** Read the per-space daemon-credential renewal-lease row (the one {@link holdDaemonRenewalLease}
   *  CAS-writes), or `undefined` when nothing holds it. A `doctor auth --fix` that lost `hold` calls
   *  this through the SAME bucket the hold attempt opened, to name the live holder in its refusal —
   *  `managerLeaseKv` is private, so this is the exported read beside {@link readManagerLease}. */
  async readDaemonRenewalLease(): Promise<{ instanceId: string; since: number } | undefined> {
    return this.durableBackstop.readDaemonRenewalLease();
  }
  /** Acquire THIS logical instance's liveness lease via ATOMIC CAS create on its own per-instance key
   *  ({@link managerLeaseKey}). THROWS only if that SAME instance id already holds a live key (a same-root
   *  concurrent double-start, or a restart racing the crashed predecessor's not-yet-expired key) — a loud
   *  refusal, never a retry. A DIFFERENT instance (second workspace root ⇒ different id) creates its OWN
   *  key and coexists. A crashed holder's key auto-expires (bucket TTL). Returns the
   *  lease revision (for renew). */
  async acquireManagerLease(info: Omit<ManagerLeaseInfo, "since">): Promise<number> {
    return this.durableBackstop.acquireManagerLease(info);
  }
  /** Renew THIS instance's held key (CAS update against `revision`) before the bucket TTL expires it.
   *  Throws if the revision moved (lost the lease). Returns the new revision. */
  async renewManagerLease(info: Omit<ManagerLeaseInfo, "since">, revision: number): Promise<number> {
    return this.durableBackstop.renewManagerLease(info, revision);
  }
  /** Read THIS instance's OWN lease key, keyed (not the `lease.*` sweep {@link readManagerLease} does).
   *
   *  `undefined` means the key IS NOT THERE — a definite absence, established by a completed read.
   *  A read that could not be completed THROWS instead, so a caller can tell "it is gone" from "I could
   *  not find out". That distinction is the whole point of the method: a renew that got no answer has
   *  proved nothing, and only a definite answer here may be acted on.
   *
   *  `created` is the broker's write time of the row (epoch ms), which is what the bucket TTL counts
   *  from. */
  async readOwnManagerLease(instanceId: string): Promise<{ info: ManagerLeaseInfo; revision: number; created: number } | undefined> {
    return this.durableBackstop.readOwnManagerLease(instanceId);
  }
  /** Release THIS instance's key on clean shutdown so a same-id restart re-acquires immediately. CAS-guarded
   *  by `revision`: if we already LOST it (renew gap) the stored revision has moved, and the conditional
   *  delete is refused and rejects, like any broker failure; a shutdown that must finish anyway catches
   *  it. Keyed per instance, so a release NEVER touches a sibling manager's key (security pin 6). */
  async releaseManagerLease(instanceId: string, revision?: number): Promise<void> {
    return this.durableBackstop.releaseManagerLease(instanceId, revision);
  }
  /** Read a live manager liveness lease, or undefined if NONE (no manager instance holds the space). A
   *  presence/existence check for the CLI's `spawn -f` reuse and `waitLeaseGone`, which only need "is any
   *  manager here". Open-only — never creates the bucket, so a probe that finds no manager leaves none
   *  behind. (Instance-precise enumeration for the class scatter comes from the registration records KV
   *  in 3b-4, not this liveness bucket.)
   *
   *  MULTI-INSTANCE EXACT, and it has to be read that way rather than as a point get. Several managers
   *  may hold one space, each renewing its own `lease.<instanceId>`. A single `last_by_subj` over
   *  `lease.*` returns the newest message under the wildcard REGARDLESS OF KEY — so a stopping peer's
   *  DEL tombstone, being newest, answered "no manager here" while a sibling was alive and renewing.
   *  Only an explicit `kv.delete` writes that tombstone: a manager whose lease TTL-expires is removed by
   *  limits and leaves nothing behind, so the poisoning case was the ORDINARY one (stop a manager
   *  cleanly, then `spawn -f`), not the crash. Enumerating live entries collapses to the greatest
   *  revision PER KEY and drops keys whose final state is a marker, so a peer's DEL can only retire that
   *  peer's own key and can never mask a live one. */
  async readManagerLease(): Promise<ManagerLeaseInfo | undefined> {
    return this.durableBackstop.readManagerLease();
  }

  /** Privileged: one owner's NON-TOMBSTONED durable memberships as `{channel, generation, activated}` —
   *  the server-side delivery daemon serves this to a connecting agent (the `listMemberships` op on
   *  `ctl.delivery`). The agent seeds its leave mirror from the ACTIVATED ones (the confirmed backstops),
   *  but the non-activated ones are returned too so `leaveChannel` can discover + close a record that
   *  still routes under the pure-interval predicate (a crash-stuck pending activation) — without reading
   *  the privileged KV itself. */
  async ownerMemberships(owner: string, lifecycleUid: string): Promise<{ channel: string; generation: number; activated: boolean }[]> {
    return this.durableBackstop.ownerMemberships(owner, lifecycleUid);
  }

  /** Effective delivery class read AUTHORITATIVELY from the registry KV (not the watch cache) — so a
   *  `live`→`durable` flip is seen by fan-out without a cache-propagation gap (red-team MED-3), and a
   *  reader just started need not wait for the cache to fill. */
  async deliveryClassFresh(channel: string): Promise<DeliveryClass> {
    return this.durableBackstop.deliveryClassFresh(channel);
  }

  /**
   * Privileged durable-JOIN write (v3: the delivery daemon calls this from its `ctl.delivery` handler
   * after validating channel ⊆ the caller's read ACL): capture `joinCursor`, commit a `durable-active`
   * record (CAS + generation bump), then ACTIVATION CATCH-UP idempotently copies `(joinCursor, fence]`
   * into the owner inbox where `fence = max(frontier, fanoutDelivered)` — fan-out owns `seq > fence`.
   * Idempotent against a timeout-retry (an already-activated membership no-ops). Returns `{durable:false}`
   * only when a concurrent leave or rejoin superseded the activation. Catch-up copies what the stream
   * still holds and does not judge retention: a post the history limit removed before its copy was
   * taken is outside the durable guarantee (SPEC §4), and stream state cannot show which channel a
   * removed sequence belonged to.
   *
   * Runs on the daemon (which hosts the fan-out/reader loops + the members KV), so catch-up + the
   * activation fence read are in-process — no cross-process cursor read.
   *
   * `aclFence` (the `ctl.delivery` join always sets it) re-reads the lifecycle's exact ACL row
   * immediately before the write that creates or reopens its row, and again after it. When the channel
   * is no longer within that row, the join is refused, and a row it already wrote is removed first.
   * A retirement narrows that ACL row before it reads the lifecycle's inventory (fenceLifecycleAcl),
   * so a row written too late for the inventory removes itself, whichever daemon process wrote it.
   * Without the option the write is a privileged assertion that consults no ACL.
   */
  async durableJoinFor(
    owner: string,
    channel: string,
    lifecycleUid: string,
    opts: { aclFence?: boolean } = {},
  ): Promise<{ durable: boolean; reason?: string; generation?: number }> {
    return this.durableBackstop.durableJoinFor(owner, channel, lifecycleUid, opts);
  }

  /** The agent-side durable membership of this endpoint. Every dependency is read when it is used, so a
   *  field assigned after construction is seen. */
  private readonly durable: EndpointDurable = new EndpointDurable(this.identity, this.conn, this.lifecycle, this.delivery, {
    requireLifecycleUid: (what) => this.requireLifecycleUid(what),
    emitRecoverable: (err) => this.emitRecoverable(err),
  }, this.parts);

  /** Privileged durable-LEAVE write: tombstone the membership at `leaveCursor = frontier` so the
   *  backstop denies `seq > leaveCursor` while a pre-leave entry stays deliverable (SPEC §7 interval). */
  async durableLeaveFor(owner: string, channel: string, lifecycleUid: string, expectedGeneration?: number): Promise<void> {
    return this.durableBackstop.durableLeaveFor(owner, channel, lifecycleUid, expectedGeneration);
  }

  /** Start the Plane-3 fan-out writer + trusted reader on THIS (privileged, server-side delivery-daemon)
   *  endpoint, AND serve the `ctl.delivery` control service (runtime durable join/leave/list). `aclFor`
   *  maps an owner id to its current read ACL for the reader's re-authorization — read FRESH per entry
   *  from the durable ACL registry (async). Call once after connect; idempotent durable creation lets it
   *  resume on a daemon restart. Both the JS loops AND the `ctl.delivery` subscription are (re)bound by
   *  {@link EndpointDeliveryPlane.armPlane3} on EVERY (re)connect — a reconnect drains the old connection, so re-binding both
   *  is required, not optional (the responder would otherwise be lost on a broker blip). */
  async startPlane3(
    aclFor: (owner: string, lifecycleUid: string) => MaybePromise<string[] | undefined>,
    opts: Parameters<EndpointDeliveryPlane["startPlane3"]>[1] = {},
  ): Promise<void> {
    return this.deliveryPlane.startPlane3(aclFor, opts);
  }

  /** Stop serving Plane-3 WITHOUT tearing down the connection, so a daemon that has just learned its
   *  lease may no longer be its own can stop acting on the shard while it finds out for certain.
   *
   *  A COMPARE-AND-SWAP KEEPS ONE LEASE ROW; IT DOES NOT KEEP ONE SERVER. That distinction is the
   *  reason this exists, and it was a review finding. When a renew fails, the daemon re-reads the
   *  key and may then re-acquire it, and across that read-then-create it was still consuming the
   *  fan-out durable, still running the inbox reader, and still answering ctl.delivery. If a
   *  replacement acquired the shard in that window, both processes served the same durables until
   *  the loser's create was refused and its teardown finished. The old code did not have this
   *  window, because it began shutting down on the first renew failure; treating that failure as a
   *  question instead of a verdict is right, but asking the question while still serving is not.
   *
   *  So the daemon goes quiet FIRST and re-arms only once it has proof: `held` on a re-read, or a
   *  won atomic create. `unknown` stays quiet, the whole point is that not being able to ask is not
   *  permission to keep acting. Quiescing costs delivery latency for a few seconds; the alternative
   *  costs a SPLIT durable, which is a correctness failure rather than an availability one.
   *
   *  Deliberately not `stop()`: the connection, the lease KV handles and the control rails must stay
   *  up, because the daemon still has to ask the broker who owns the shard. */
  async quiescePlane3(): Promise<void> {
    return this.deliveryPlane.quiescePlane3();
  }

  /** Whether Plane-3 is currently quiesced: unbound, and refusing to re-bind until ownership is proven.
   *  Read-only. The flag is the daemon's own answer to "am I serving this shard", so a cell that asserts
   *  a recovery worked can check the endpoint's state rather than inferring it from a log line. */
  plane3IsQuiesced(): boolean {
    return this.deliveryPlane.plane3IsQuiesced();
  }

  /** Resume serving Plane-3 after {@link quiescePlane3}, once ownership has been re-established.
   *  Idempotent, and a no-op when the daemon was never quiesced.
   *
   *  The flag is cleared ONLY after every binding is up, and restored if any of them throws. Clearing
   *  it first looks equivalent and is not: `armPlane3` binds in four stages (`manager`, the two control
   *  responders, the fan-out consumer, the reader), so a failure at any one leaves the endpoint recorded
   *  as un-quiesced while some of those are missing. From there every later `rearmPlane3` returns at the
   *  `!plane3Quiesced` guard WITHOUT attempting to bind, and the caller goes on to flip the lease READY.
   *  That is a readiness lie surviving a transient broker error, the daemon claims a responder it does
   *  not have, which is the #1318 outage wearing the readiness flag instead of the exit path. */
  async rearmPlane3(): Promise<void> {
    return this.deliveryPlane.rearmPlane3();
  }

  /** The anycast request rail of this endpoint. Every dependency is read when it is used, so a field
   *  assigned after construction is seen. */
  private readonly anycastRail: EndpointAnycast = new EndpointAnycast(this.identity, this.conn, this.delivery, {
    authed: () => this.authed,
    emitRecoverable: (err) => this.emitRecoverable(err),
    notLiveMsg: () => this.notLiveMsg(),
    ref: () => this.ref(),
  }, this.parts);

  // ---- the peer-readable liveness surface (#1577) --------------------------

  /** The peer-readable liveness responders and the probe, of this endpoint. Every dependency is read
   *  when it is used, so a field assigned after construction is seen. */
  private readonly liveness = new EndpointLiveness(this.identity, this.conn, this.delivery, {
    notLiveMsg: () => this.notLiveMsg(),
    emitRecoverable: (err) => this.emitRecoverable(err),
    emit: (event, ...args) => this.emit(event, ...args),
  }, this.parts);

  /** Bind this endpoint as the liveness RESPONDER for one plane, answering presence and nothing
   *  else to any credentialed peer that asks (`live.<plane>.<owner>.<actor>`).
   *
   *  THE HANDLER IS THE PRIVACY BOUNDARY, and that is the entire reason this is a request/reply
   *  probe rather than a KV read grant. `readState` returns the responder's OWN verdict, derived
   *  from the lease it can already read; the LEASE ROW NEVER LEAVES THIS PROCESS. A peer therefore
   *  learns one enum about one plane and cannot learn the holder, the workspace root, the pid, the
   *  instance id, the runtime, or that any of those exist. Handing a peer the manager bucket instead
   *  would have handed it the operator's filesystem path and a pid to signal.
   *
   *  `queue`-grouped by plane, so several manager instances in one space answer a probe ONCE rather
   *  than N times. A queue group is correct here and would be wrong on a roster-style surface: the
   *  question is "is ANY responder bound", which any one member can answer.
   *
   *  THE ANSWER NAMES WHICH RESPONDER GAVE IT (`instance`), and that field exists because the queue
   *  group alone leaves a real ambiguity. Manager instances coexist per instance id by design, each
   *  member answers only about ITSELF, and the group delivers one probe to an arbitrary member. So
   *  when two instances hold opposite verdicts, identical probes alternate between them, and without
   *  a discriminator the two answers are indistinguishable from one instance changing state. With
   *  the field, a caller that probes more than once can see that two DIFFERENT responders answered
   *  and that the verdicts disagree. The field is the responder's own endpoint-scoped instance
   *  token, never the lease row's `instanceId`, its holder, its pid or its root: see
   *  {@link LivenessAnswer} for why none of those may cross the wire.
   *
   *  ONE PROBE STILL SAMPLES ONE MEMBER. This does not aggregate N instances, and a single probe
   *  cannot report a split; it makes the split OBSERVABLE to a caller that asks again, where before
   *  it was not observable at all.
   *
   *  BOUNDED REPLY, for the same confused-deputy reason `serveControl` documents: this responder
   *  holds a wildcard publish grant over `live.<plane>.*.*.reply.>`, so without the bound check an
   *  authenticated caller could name a PEER's reply lane as its reply target and have us publish
   *  into it. The broker does not permission-check a requester's embedded reply subject; we do.
   *
   *  A HANDLER THAT THROWS ANSWERS `unknown`, never silence and never health. Silence would reach
   *  the prober as a timeout, which it correctly grades `unknown` anyway — but only after burning
   *  the full deadline, and an operator staring at a hung probe learns less than one told plainly
   *  that the axis could not be checked.
   *
   *  THE BINDING IS KEPT AS INTENT and re-bound on every (re)connect, so a reconnect does not leave
   *  the plane answered by the broker's no-responders status while this endpoint is serving. A second
   *  call for the same plane replaces the first. */
  serveLiveness(plane: LivenessPlane, readState: () => Promise<ResponderState> | ResponderState): void {
    return this.liveness.serveLiveness(plane, readState);
  }

  /** Bind the liveness responder for the DELIVERY plane, grading itself from its own shard-0 lease
   *  through the shared classifier. The daemon is the one process that can answer this honestly: it
   *  knows its own incarnation, so a predecessor's `ready:true` corpse in the bucket classifies
   *  `stale` rather than as its own health.
   *
   *  It reads the lease at PROBE time rather than caching a flag set at bind time. A cached flag
   *  would answer `bound` for as long as this process lived, including after it had lost the shard
   *  and stood down — a responder that reports its intent instead of its state, which is the whole
   *  family of bug this issue is about. */
  serveDeliveryLiveness(shardIndex = 0): void {
    this.serveLiveness("delivery", async () =>
      responderFromLease(await this.readDeliveryLease(shardIndex), this.card.id));
  }

  /** Ask whether a responder is bound for `plane`, as a credentialed peer that need not own it.
   *
   *  EVERY WAY THIS CAN END IS CLASSIFIED, and the classification lives in ONE place
   *  ({@link responderFromProbe}) so no call site can invent its own mapping. Only the broker's own
   *  no-responders 503 becomes `unbound`. A timeout, a permission refusal, a transport failure and
   *  an unreadable reply ALL become `unknown`, because each is a failure to find out, and this
   *  issue exists because failures to find out were being reported as findings.
   *
   *  `noMux` with a named reply subject is required rather than stylistic: the muxed inbox would
   *  swallow the 503 into an ordinary timeout, and the 503 is the only outcome that carries a
   *  positive verdict. Collapsing it would leave a probe that can say `bound` or `unknown` and
   *  never `unbound` — an instrument that cannot report the failure it was built to report.
   *
   *  The reply rides `<request>.reply.<uuid>`, the sender's own subtree, so the responder's bound
   *  reply guard accepts it and the responder needs no broad inbox-publish grant to answer. */
  async probeLiveness(plane: string, timeoutMs = 2_000): Promise<LivenessAnswer> {
    return this.liveness.probeLiveness(plane, timeoutMs);
  }

  /**
   * Serve this process's `agent` endpoint on the principal route (SPEC 13.21, 13.22): the
   * `AGENT_CLUSTER` command set about this principal, addressed by its own principal, lifecycle UID
   * and runtime id, with no registration. `handlers` serves the cluster's commands with
   * `AGENT_CONTRACTS`; `describe` is built in.
   *
   * Serves under a user-auth or static credential, whose rows name who may call, and on an open mesh,
   * where the broker confines no caller (SPEC 13.21). Throws without a lifecycle UID, before start,
   * after stop begins, while already serving `agent`, for an `endpoint` or `cluster` field, or for
   * handlers that do not match the cluster's commands and contracts. It subscribes this process's
   * own subject with no queue group.
   *
   * `ready` is a positive check: it resolves only after the broker accepted the subscription
   * (subscribe, flush, and no permission violation for that subject), and rejects with the
   * refusal, which a credential minted before the rows existed gets. The serve is INTENT: every
   * replaced connection subscribes again and runs the check again, and a refusal there ends the
   * serve, resolves `failed` and clears the presence field. `stop` unsubscribes, aborts the
   * handlers' `signal`, and waits for each handler in flight until its request's deadline at most.
   */
  servePrincipal(spec: { handlers: EpPrincipalCommandDef[] }): PrincipalServe {
    if (this.lifecycle.stopped) throw new Error(this.notLiveMsg());
    return this.principalServe.servePrincipal(spec);
  }

  /** The principal serve and prompts of this endpoint. Every dependency is read when it is used, and
   *  every endpoint method is looked up at call time, so a member a caller replaced on the endpoint runs. */
  private readonly principalServe = new EndpointPrincipalServe(this.identity, this.conn, this.delivery, {
    emitRecoverable: (err) => this.emitRecoverable(err),
    requireLifecycleUid: (what) => this.requireLifecycleUid(what),
    notLiveMsg: () => this.notLiveMsg(),
  }, this.parts);

  /** Set this process's `prompts` presence field and write presence at once (SPEC §6): how many
   *  prompts it holds `open` or `sent`, and a counter that goes up by one each time a prompt opens or
   *  changes state. The field shows only while the `agent` endpoint is served and the broker accepted
   *  its subscription on the current connection. Until this is called it shows `open: 0` with the
   *  fresh `seq` the serve took from {@link nextPromptsSeq} when it started. Throws when the `agent`
   *  endpoint is not served, and a RangeError for a `seq` below one this runtime already used. */
  async setPromptsPresence(prompts: PresencePrompts): Promise<void> {
    return this.principalServe.setPromptsPresence(prompts);
  }

  /** Take the next `prompts` `seq` for this process's runtime (SPEC §6): 0 the first time, then one
   *  above every `seq` this process used under its runtime id, whichever endpoint object used it. A
   *  prompt desk takes every `seq` it shows from here. Throws without a lifecycle UID. */
  nextPromptsSeq(): number {
    return this.principalServe.nextPromptsSeq();
  }

  /** Set this process's `agentEndpoint` presence field (SPEC §6), and with `native` its `nativeControls` counter in the same record (`null` removes it).
   *  Shown under the same gate as `prompts`; written when changed. Throws when the `agent` endpoint is not served, and a TypeError for a bad flag. */
  async setAgentEndpointPresence(served: PresenceAgentEndpoint, native?: PresenceNativeControls | null): Promise<void> {
    return this.principalServe.setAgentEndpointPresence(served, native);
  }

  /** Set this process's `sent` presence field (SPEC §6): how many items its read-back store holds
   *  `queued` and the store's `seq`, shown under the same gate as `prompts`, or remove it with
   *  `undefined`. Presence is written when the value changed. Throws when the `agent` endpoint is not
   *  served, and a TypeError for a count that is not a non-negative safe integer. */
  async setSentPresence(sent: PresenceSent | undefined): Promise<void> {
    return this.principalServe.setSentPresence(sent);
  }

  /** Set this process's `options` (settings) or `nativeControls` (native controls) presence counter
   *  (SPEC §6), shown under the same gate as `prompts`, or remove it with `undefined`. Presence is
   *  written when it changed. Throws when the `agent` endpoint is not served, and a TypeError for a
   *  counter that is not a non-negative safe integer. */
  async setOptionsPresence(options: PresenceOptions | undefined): Promise<void> {
    return this.principalServe.setOptionsPresence(options);
  }
  async setNativeControlsPresence(native: PresenceNativeControls | undefined): Promise<void> { return this.principalServe.setNativeControlsPresence(native); }
  /** The `seq` a new read-back store starts at for this process's runtime (SPEC 13.22): 0 the first
   *  time, then one above every `sent` `seq` this process showed under its runtime id. Throws without a
   *  lifecycle UID. */
  nextSentSeqStart(): number {
    return this.principalServe.nextSentSeqStart();
  }

  /** Record that a read-back store of this process's runtime reached `seq`, shown in presence or not,
   *  so the next store starts above it (SPEC 13.22). Never lowers the record. */
  noteSentSeq(seq: number): void {
    this.principalServe.noteSentSeq(seq);
  }

  /**
   * Call one command of a principal's own endpoint on the principal route (SPEC 13.21), as this
   * endpoint's caller triple with the authority word its row covers. `principal` is the addressed
   * process: owner, actor, lifecycle UID and the `runtime.id` its presence publishes. Presence is
   * advisory, and a wrong value reaches a subject nobody serves or one this caller's row does not
   * cover. It cannot widen authority.
   *
   * The `agent` endpoint's contracts and `describe`'s are built in; any other endpoint needs
   * `contract`. Resolves the reply, whose `ok: false` is the agent's own refusal; throws
   * `unavailable` (`not-executed`) when nothing serves that process, `permission-denied`
   * (`not-executed`) when this credential holds no row for the request, and `deadline-exceeded`
   * (`unknown`) when no reply came. See {@link epPrincipalCall}.
   */
  async callPrincipal(call: {
    endpoint: string;
    principal: EpPrincipal;
    command: string;
    authority: PrincipalAuthority;
    args?: Record<string, unknown>;
    deadlineMs: number;
    contract?: { input: CompiledContract; output: CompiledContract };
    /** Output digests accepted by the downstream native-controls reader; omission selects legacy. */
    readerAccepts?: readonly string[];
    signal?: AbortSignal;
  }): Promise<EndpointReply> {
    return this.principalServe.callPrincipal(call);
  }

  /** Agent-side: request a Plane-3 durable backstop for a channel via the server-side delivery daemon (ctl.delivery). Throws
   *  when no privileged writer is present (open / no delivery daemon). 30s timeout — activation catch-up may
   *  run before the reply (the window is small, but a busy channel can take more than the 5s default). */
  durableJoinChannel(channel: string): Promise<{ durable: boolean; reason?: string; generation?: number }> {
    return this.durable.durableJoinChannel(channel);
  }

  /** Agent-side: release a Plane-3 durable backstop (tombstone membership at the leave cursor). Passes
   *  the join generation so a stale leave can't tombstone a newer rejoin (the delivery daemon validates
   *  it) AND this incarnation's lifecycleUid — membership rows are lifecycle-keyed (SPEC 13.1), and a
   *  leave must resolve the selected principal-owned row even after the ACL row was narrowed or purged. */
  durableLeaveChannel(channel: string, generation?: number, lifecycleUid?: string): Promise<void> {
    return this.durable.durableLeaveChannel(channel, generation, lifecycleUid);
  }

  /** Channels with a Plane-3 durable membership whose §7 tombstone is still pending after a refused live
   *  sub (see {@link EndpointDurable.closeRefusedMembership}) — surfaced by the connector as a `durable-unclosed` state so
   *  it is never presented as ordinary "not subscribed". */
  pendingDurableLeaves(): string[] {
    return this.durable.pendingDurableLeaves();
  }

  /** The status of one of this endpoint's own anycast requests, from the delivery daemon's record
   *  or, with no record, from the queue (SPEC §8.1). `id` narrows the answer to that request. Throws
   *  on an open mesh, which runs no delivery daemon. */
  anycastStatus(seq: number, id?: string): Promise<AnycastStatus> {
    return this.anycastRail.anycastStatus(seq, id);
  }

  /** Cancel one of this endpoint's own anycast requests while it waits. A request a holder already
   *  took is refused, and the returned status names the taker. */
  cancelAnycast(seq: number, id?: string): Promise<AnycastStatus> {
    return this.anycastRail.cancelAnycast(seq, id);
  }

  /** The boot durable self-join and its reconcile, and the membership read the leave path uses, of
   *  this endpoint. Every dependency is read when it is used, and every endpoint method is looked up
   *  at call time, so a test that replaces one on the endpoint is seen here. */
  private readonly bootMemberships = new EndpointBootMemberships(this.identity, this.lifecycle, this.delivery, {
    requireLifecycleUid: (what) => this.requireLifecycleUid(what),
    emitRecoverable: (err) => this.emitRecoverable(err),
  }, this.parts);

  /** Agent-side: current lifecycle memberships, or all principal-owned rows for an explicit channel,
   *  from the delivery service. The agent holds no read on the privileged members KV. `undefined` ⇒ NO control responder
   *  (open / no delivery daemon, so there is no Plane-3 and no memberships). THROWS on a responder-present RPC
   *  failure, so a caller can FAIL-CLOSED rather than mistaking a transient error for "no membership". */
  async fetchMemberships(channel?: string): Promise<{ channel: string; generation: number; activated: boolean; lifecycleUid?: string }[] | undefined> {
    return this.bootMemberships.fetchMemberships(channel);
  }

  /** True if this session holds an established Plane-3 durable membership for `channel` (in `plane3Channels`).
   *  Drives the membership-aware delivery-health surface: a joined durable channel that is NOT yet a member
   *  (boot self-join pending / daemon down) must render degraded, never "active" off a live lease alone. */
  hasDurableMembership(channel: string): boolean {
    return this.bootMemberships.hasDurableMembership(channel);
  }

  /** The durable consumers of this endpoint. Every dependency is read when it is used, so a field
   *  assigned after construction is seen. */
  private readonly consumers: EndpointConsumers = new EndpointConsumers(this.identity, this.conn, this.lifecycle, this.delivery, {
    authed: () => this.authed,
    notLiveMsg: () => this.notLiveMsg(),
    requireLifecycleUid: (what) => this.requireLifecycleUid(what),
    armJoin: (channels) => this.positions.armJoin(channels),
    emitRecoverable: (err) => this.emitRecoverable(err),
    emit: (event, ...args) => this.emit(event, ...args),
  }, this.parts);

  /** Where the chat stream and each plugin channel stand, and recall from a saved position. Every
   *  dependency is read when it is used. */
  private readonly positions = new EndpointChannelPositions(this.identity, this.conn, {
    channelRoutingMode: () => this.channelRoutingMode(),
    chatFrontier: () => this.chatFrontier(),
  }, this.parts);

  /** The route admitted on the current connection, or undefined while it is unknown. */
  channelRoutingMode(): "legacy" | "isolated" | undefined {
    return this.connection.channelRoutingMode();
  }

  /** Save a position for recall on this isolated plugin channel only. */
  async channelFrontier(channel: string, options: { bindEpoch: true }): Promise<PluginChannelPosition>;
  /** The CHAT stream frontier or the last matching plugin sequence. Never mix the two positions. */
  async channelFrontier(channel: string): Promise<number>;
  async channelFrontier(channel: string, options?: { bindEpoch: true }): Promise<number | PluginChannelPosition> {
    return options?.bindEpoch ? this.positions.bound(channel) : this.positions.channelFrontier(channel);
  }

  /** Current frontier of the ordinary chat stream, including on a non-consuming endpoint. */
  async chatFrontier(): Promise<number> {
    return this.consumers.chatFrontier();
  }

  /** Whether this connection's account has a JetStream stream of this name. A missing stream is
   *  false. Any other failure is thrown, so a caller does not treat an unread broker as absence. */
  streamRecorded(name: string): Promise<boolean> {
    return this.consumers.streamRecorded(name);
  }

  /** The bytes this connection's account holds in JetStream file storage, as `$JS.API.INFO`
   *  reports them. A broker's `max_file_store` cap counts every account it serves, so this is a
   *  lower bound on what that cap measures. */
  storedBytes(): Promise<number> {
    return this.consumers.storedBytes();
  }

  /** Pull a channel's retained posts after `sinceSeq`: the focus recall behind `cotal_inbox`. See
   *  {@link EndpointChannelPositions.recallChannel} for `dropped`, `seqs` and `unanswered`. */
  recallChannel(channel: string, sinceSeq: number | PluginChannelPosition): ReturnType<EndpointChannelPositions["recallChannel"]> {
    return this.positions.recallChannel(channel, sinceSeq);
  }

  /** #1356: the presence bucket has been refusing writes since this time, or `undefined` when the
   *  last publish succeeded. Cleared by a successful write that is the latest evidence on its
   *  epoch (#1461), so a survived blip reads as healthy and only a SUSTAINED failure carries a
   *  duration.
   *
   *  Presence writes are the CANARY, not the scope: the broker can disable JetStream account-wide
   *  while the NATS connection stays up, so a caller must not read this as "only presence is
   *  affected". It reports what was observed, not how far the fault extends. */
  presenceWriteFailure(): {
    since: number;
    forMs: number;
    error?: string;
    bucket: string;
    consecutiveFailures: number;
    stuck: boolean;
  } | undefined {
<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
    if (this.presenceWriteFailingSince === undefined) return undefined;
    return {
      since: this.presenceWriteFailingSince,
      forMs: Date.now() - this.presenceWriteFailingSince,
      error: this.lastPresenceWriteError,
      bucket: presenceBucket(this.space),
      consecutiveFailures: this.presenceWriteFailures,
      stuck: this.presenceWriteEscalated,
    };
  }

  /** Bind a presence watch on the current connection. Resolves the bound consumer's info when
   *  the watch was installed, undefined when the endpoint stopped or rebuilt while the bind was
   *  in flight: that bind's watch is retired by {@link bindKvWatch} and nothing is installed,
   *  because the epoch that asked for it is gone and the epoch that replaced it binds its own
   *  watch through {@link connectAndBind}. Without this fence a bind that completes after
   *  {@link stop} would resurrect a watch on a stopped endpoint, and one that completes after a
   *  rebuild would overwrite the fresh epoch's watch with a dead-connection iterator. */
  private async startPresenceWatch(): Promise<ConsumerInfo | undefined> {
    if (!this.kv) return undefined;
    let hydrated!: () => void;
    this.presenceSnapshot = new Promise<void>((resolve) => { hydrated = resolve; });
    const bound = await this.bindKvWatch(this.kv);
    if (!bound) {
      hydrated();
      return undefined;
    }
    const { iter, info } = bound;
    this.presenceWatchIter = iter;
    // A bucket with no keys replays nothing, so no entry carries the end-of-replay marker. For an
    // observer that does not register, that empty replay is the whole snapshot: nobody is present.
    // A registering observer is populated by its own record instead (see onPresenceBucketEmpty).
    const empty = info.num_pending === 0 && !this.doRegister;
    if (empty) {
      this.presenceSnapshotPopulated = true;
      hydrated();
      this.markPresenceBucketEmpty();
    }
    void (async () => {
      let ready = empty;
      for await (const e of iter) {
        // A rebind bound a newer watch: this one's remaining entries belong to a retired epoch.
        // Stop consuming them (the rebind stops the iterator too; this ends the loop first).
        if (this.presenceWatchIter !== iter) break;
        this.handleKvEntry(e);
        // @nats-io/kv marks the final initial replay entry isUpdate=true. Later updates stay true.
        if (!ready && e.isUpdate) {
          ready = true;
          this.presenceSnapshotPopulated = true;
          hydrated();
          this.emitPresenceViewIfChanged();
        }
      }
      hydrated();
    })().catch((e) => this.emit("error", e as Error));
    return info;
  }

  /** {@link EndpointOptions.readOnce}: fill the roster from a service command for authenticated
   *  agents or a direct read for open agents and trusted non-agent observers. Stale and offline
   *  records resolve as they do in a watch's initial replay. */
  private async readPresenceOnce(): Promise<void> {
    if (this.userMode || this.managerRoster) {
      const rows = await this.readPresence();
      this.presenceSnapshotPopulated = true;
      if (rows.length === 0) this.markPresenceBucketEmpty();
      else {
        this.lastPresenceWatchAt = Date.now();
        this.presenceWatchEmpty = false;
        this.emitPresenceViewIfChanged();
      }
      return;
    } else {
      if (!this.kv) return;
      for (const e of await lastKvEntries(this.kv)) this.handleKvEntry(e);
    }
    this.presenceSnapshotPopulated = true;
    // No record reached the roster (an empty bucket, or only the TTL canary): nobody is present.
    if (this.lastPresenceWatchAt === 0) this.markPresenceBucketEmpty();
    else this.emitPresenceViewIfChanged();
  }

  /**
   * Replace a presence watch that has gone silent past TTL while the connection is up. The new
   * ordered consumer starts from the bucket's current last-per-subject state, so a peer that is
   * heartbeating is re-observed within one replay and a peer that is gone is aged out by the
   * next sweep exactly as if the watch had never stalled. Rate-limited to one attempt per TTL
   * per observer, never overlapping, never on a stopped or rebuilding endpoint (those own their
   * watch through {@link connectAndBind}). A stop or rebuild that lands while the bind is in
   * flight retires it: {@link startPresenceWatch} retires the late watch and reports
   * nothing, since the epoch that was silent no longer exists. A failed bind is reported and
   * the view stays stale.
   */
  private rebindStalePresenceWatch(now: number): void {
    if (this.stopped || this.reconnecting || !this.kv || !this.nc || this.nc.isClosed()) return;
    if (this.presenceRebind || now - this.presenceRebindAt < this.ttlMs) return;
    this.presenceRebindAt = now;
    const old = this.presenceWatchIter;
    const epoch = this.presenceEpoch;
    this.presenceRebind = (async () => {
      try {
        const silentMs = now - this.lastPresenceWatchAt;
        // Bind the replacement FIRST. A rebind the broker refuses (stream gone, create denied) or
        // one a held link never answers must leave the old watch in place: on a plain stall that
        // watch is the one that recovers by itself, and its replay is still guarded against
        // expired PUTs. Only a successfully bound watch retires its predecessor.
        const info = await this.startPresenceWatch();
        // Retired mid-bind (stop or rebuild moved the epoch): the late watch is already
        // retired and the old watch was torn down by whoever moved the epoch. Nothing to
        // retire, nothing to report.
        if (!info) return;
        // The predecessor's consumer goes with it: left alone, every rebind of a silent bucket
        // would add one idle consumer to the presence stream per TTL (#3914).
        if (old && old !== this.presenceWatchIter) this.retireKvWatch(old);
        // A bucket with no keys replays nothing, so the new watch cannot refresh
        // `lastPresenceWatchAt` by delivering. It IS current knowledge: nobody is present. The
        // bind's consumer info carries the initial pending count for that one fact; nats.js's KV
        // watch placed the isUpdate marker from the same `info(true)`.
        if (info.num_pending === 0) await this.onPresenceBucketEmpty();
        this.emit("warning", new Error(
          `presence watch silent for ${silentMs}ms with the connection up; rebound it from the bucket's current state`,
        ));
      } catch (e) {
        // A bind the epoch swap itself rejected (connection drained under it) is not a fault of
        // the epoch that replaced it; only a refusal on a still-current epoch is reported.
        if (epoch === this.presenceEpoch) this.emit("error", e as Error);
      } finally {
        // An epoch swap already disowned this flight (and may own a successor's by now); only
        // a flight still in its own epoch clears the slot. Within one epoch there is one flight.
        if (epoch === this.presenceEpoch) this.presenceRebind = undefined;
      }
    })();
  }

  /** Watch the channel registry: replay existing keys, then stream updates, into the local
   *  cache. A failed bind throws out of connect; an entry that does not decode or validate is
   *  reported as a `warning` and dropped, so its channel resolves to the default policy. */
  private async startChannelWatch(): Promise<void> {
    if (!this.channelKv) return;
    const bound = await this.bindKvWatch(this.channelKv);
    if (!bound) return;
    const { iter } = bound;
    this.channelWatchIter = iter;
    void (async () => {
      for await (const e of iter) this.handleChannelEntry(e);
    })().catch((e) => this.emit("error", e as Error));
  }

  /** {@link EndpointOptions.readOnce}: fill the channel cache from one read of the registry. */
  private async readChannelsOnce(): Promise<void> {
    if (!this.channelKv) return;
    for (const e of await lastKvEntries(this.channelKv)) this.handleChannelEntry(e);
  }

  private handleChannelEntry(e: KvEntry): void {
    // Cleared before the decode, so an entry that does not decode resolves to the default as the
    // fresh registry reads do.
    const isDefaults = e.key === CHANNEL_DEFAULTS_KEY;
    if (isDefaults) this.channelDefaults = {};
    else this.channelConfigs.delete(e.key);
    if (e.operation === "DEL" || e.operation === "PURGE") return;
    try {
      if (isDefaults) this.channelDefaults = decodeChannelEntry(e);
      else this.channelConfigs.set(e.key, decodeChannelEntry(e));
    } catch (err) {
      this.emitRecoverable(new Error(`dropped channel registry entry for key ${JSON.stringify(e.key)}: ${(err as Error).message}`));
    }
  }

  /** The watch was just bound onto a bucket with no keys.
   *
   *  A NON-REGISTERING observer (a `cotal status` probe, a lease checker) has real knowledge:
   *  nobody is present. Every peer still in its roster is known gone (its key is not there to
   *  replay), so it is marked offline now rather than aged out against a delivery that cannot
   *  come; the silence gate is disarmed and the view reads current until the first write lands.
   *  Without that the empty-bucket view relapsed to stale one window later and rebound again on
   *  every window, one consumer create and one warning per TTL for as long as the mesh was empty.
   *
   *  A REGISTERING observer (the manager) is itself one of the keys that should be there. An
   *  empty bucket under it means the bucket was wiped since its last heartbeat (the stream
   *  recreation), and the same wipe took every peer's record: their absence says the bucket is
   *  new, not that they left. a reviewer reproduced the previous behaviour at default timing:
   *  the rebind landed ~0.9s after the recreation, the observer marked every peer AND ITSELF
   *  offline, and held the view current for up to one heartbeat, a false verdict `cotal ps`
   *  would print as `mesh offline`. So a registering observer re-publishes its own record NOW,
   *  which the new watch delivers, and lets the ordinary per-peer age-out run from that delivery:
   *  a peer that is still heartbeating rewrites its key within its own heartbeat interval and is
   *  re-observed live; one that is gone ages out exactly as after a plain rebind. The roster is
   *  not touched here and the view is not held; the delivery is what makes it current.
   *
   *  What neither branch covers: a consumer that dies again while the bucket is still empty is
   *  not detectable by silence, so the first write after that is missed until the observer
   *  restarts. */
  private async onPresenceBucketEmpty(): Promise<void> {
    if (this.doRegister) {
      // Our own key is missing from a bucket we write to: put it back. publishPresence throws on
      // a refused write; that surfaces through the rebind flight's error path with the epoch
      // fence intact, and the view stays stale, which is the honest state for an observer that
      // cannot even record itself.
      await this.publishPresence();
      return;
    }
    this.markPresenceBucketEmpty();
  }

  /** See {@link onPresenceBucketEmpty}: the non-registering branch. */
  private markPresenceBucketEmpty(): void {
    this.presenceWatchEmpty = true;
    this.lastPresenceWatchAt = 0;
    let changed = false;
    for (const [id, p] of this.roster) {
      if (p.status === "offline") continue;
      const offline = this.toOffline(p);
      this.roster.set(id, offline);
      this.emit("presence", { type: "offline", presence: offline });
      changed = true;
    }
    if (changed) this.emit("roster", this.getRoster());
    this.emitPresenceViewIfChanged();
  }

  private handleKvEntry(e: KvEntry): void {
    // Provisioning uses this one reserved key to prove the bucket's max_age is enforced (#404).
    // It is maintenance traffic, never a peer identity, an offline transition, or view freshness.
    if (e.key === TTL_RECONCILE_CANARY_KEY) return;
    this.lastPresenceWatchAt = Date.now();
    this.presenceWatchEmpty = false;
    if (e.operation === "DEL" || e.operation === "PURGE") {
      this.markOffline(e.key);
      return;
    }
    const p = this.decodePresence(e);
    if (p) this.applyPresence(e.key, p);
  }

  /** The record a presence PUT carries, or undefined when a reader must drop it (SPEC §6). The watch
   *  and {@link readPresence} decode through this one gate, so they drop the same records. */
  private decodePresence(e: KvEntry): Presence | undefined {
    const p = parsePresenceRow(e.string(), e.key);
    if (!p) {
      this.presenceBindingDrops++;
      this.emitRecoverable(new Error(`dropped presence entry for key ${JSON.stringify(e.key)}: not a usable presence row (a record with card.id equal to its KV key, a string card.name, a known status, a finite ts, string display fields and a condition with a string code)`));
      return undefined;
    }
    return p;
  }

  private applyPresence(id: string, raw: Presence): void {
    const prev = this.roster.get(id);
    const stale = Date.now() - raw.ts > this.ttlMs;
    // A watch recovering from a stall replays the bucket. Those PUTs still carry the publisher's
    // pre-stall timestamps, so they look TTL-expired even though the peers kept heartbeating on
    // the broker. Materializing them as offline is the empty-to-full flicker #1045 named: the
    // observer's catch-up, not N deaths. Keep last-known rows, stay view-stale, and wait for a
    // live timestamp (or an explicit offline/delete) before changing a known peer.
    if (stale && raw.status !== "offline") {
      if (prev) return;
      this.roster.set(id, this.toOffline(raw));
      this.emit("roster", this.getRoster());
      return;
    }
    if (this.presenceSnapshotPopulated) this.emitPresenceViewIfChanged();
    // Any offline materialization (a stale snapshot OR a graceful-leave record) drops the advisory
    // attention fields — an offline peer must not carry a stale `[focus]`/`locally muted` hint.
    const p: Presence =
      stale || raw.status === "offline" ? this.toOffline(raw) : raw;

    // First time we hear about an already-offline peer (stale snapshot): record quietly.
    if (!prev && p.status === "offline") {
      this.roster.set(id, p);
      this.emit("roster", this.getRoster());
      return;
    }

    // Heartbeat refresh with no real change: bump liveness quietly and don't
    // emit — otherwise the periodic keep-alive looks like a stream of "updates".
    // A CHANGED lifecycleUid is never a heartbeat: it is a NEW LIFECYCLE reusing the same principal (a
    // terminal same-name recreation — in user mode a retired lifecycle and its same-name successor
    // share `<owner>.<actor>`; a supervised respawn keeps the uid and is unaffected), so it MUST notify
    // watchers even when its status/activity match the prior lifecycle's lingering record. Omitting this
    // left a same-principal successor invisible to presence-event consumers (e.g. the manager's
    // readiness race), which then timed out "uncertain" on a healthy agent (#29).
    if (
      prev &&
      prev.status !== "offline" &&
      p.status !== "offline" &&
      prev.lifecycleUid === p.lifecycleUid &&
      sameRuntime(prev.runtime, p.runtime) &&
      prev.status === p.status &&
      prev.activity === p.activity &&
      sameCondition(prev.condition, p.condition) &&
      prev.environment === p.environment &&
      prev.attention === p.attention &&
      sameChannelModes(prev.channelModes, p.channelModes)
    ) {
      this.roster.set(id, p);
      return;
    }

    this.roster.set(id, p);
    const type: "join" | "update" | "offline" =
      p.status === "offline"
        ? "offline"
        : !prev || prev.status === "offline"
          ? "join"
          : "update";
    this.emit("presence", { type, presence: p });
    this.emit("roster", this.getRoster());
  }

  /** Materialize an OFFLINE presence record: drop the advisory attention fields. An offline peer must
   *  not show a stale `[focus]` or "locally muted #x" hint — SPEC: attention removed on offline sweep,
   *  channel modes reset on restart. `statusSince` goes too: it dated the live status, and an observer
   *  that derives offline from a stale heartbeat does not know when the peer left. `meta.background` goes
   *  too: a seat that quit cannot report running work. card, activity and ts are kept. */
  private toOffline(p: Presence): Presence {
    const meta = p.card.meta;
    const card = meta && "background" in meta
      ? { ...p.card, meta: Object.fromEntries(Object.entries(meta).filter(([key]) => key !== "background")) }
      : p.card;
    return { ...p, card, status: "offline", statusSince: undefined, attention: undefined, channelModes: undefined };
  }

  /** Mark a known peer offline (on KV delete/purge), keeping it in the roster. */
  private markOffline(id: string): void {
    const prev = this.roster.get(id);
    if (!prev || prev.status === "offline") return;
    const offline = this.toOffline(prev);
    this.roster.set(id, offline);
    this.emit("presence", { type: "offline", presence: offline });
    this.emit("roster", this.getRoster());
  }

  private emitPresenceViewIfChanged(): void {
    const view = this.presenceView();
    if (view.state === this.presenceViewState) return;
    this.presenceViewState = view.state;
    this.emit("presence-view", view);
  }

  private sweep(): void {
    const now = Date.now();
    // Whole-bucket silence past TTL is THIS observer going deaf. Real rosters do not lose every
    // peer in one window, and treating that silence as N offline verdicts empties an online-only
    // sidebar with nothing saying the window went blind (#1045). Gate the per-peer age-out on
    // watch freshness; surface the view as stale instead.
    if (this.lastPresenceWatchAt !== 0 && now - this.lastPresenceWatchAt > this.ttlMs) {
      this.emitPresenceViewIfChanged();
      // Staying stale is the right verdict for a held link (#1045), and the wrong END STATE when
      // the transport is up and the watch's own consumer is what died. Measured on a live deployment
      // 2026-09-09: the presence stream was deleted and recreated, its sequence restarted, and
      // every observer's ORDERED consumer re-created itself at the OLD start sequence (nats.js
      // 3.4.0 resets from its cursor). The broker kept sending idle heartbeats, so the client
      // never reset again, the iterator never closed, and the manager's roster stayed frozen at
      // the pre-recreation snapshot for hours: `cotal ps` read every older seat "mesh offline"
      // and every newer seat "not in roster" while all of them were heartbeating. The same
      // end state follows a plain consumer delete (an operator, or the 5-minute inactive
      // threshold after a long stall). Rebind the watch from the bucket's CURRENT state; a held
      // link's rebind fails or stays silent and the view simply stays stale, as before.
      this.rebindStalePresenceWatch(now);
      return;
    }
    let changed = false;
    for (const [id, p] of this.roster) {
      // A peer's own `ts` always trails the observer's last delivery, so "older than TTL by the
      // wall clock" alone ages peers out on the tick just before the whole-bucket gate above
      // trips (#1311's flap; measured as 3 offline verdicts per silence in the rebind suite).
      // Require that the watch itself delivered for a full TTL after this peer's last heartbeat:
      // then other peers were heard and this one was not, which is the only silence that is the
      // peer's rather than the observer's.
      if (p.status !== "offline" && now - p.ts > this.ttlMs && this.lastPresenceWatchAt - p.ts > this.ttlMs) {
        const offline = this.toOffline(p);
        this.roster.set(id, offline);
        this.emit("presence", { type: "offline", presence: offline });
        changed = true;
      }
    }
    if (changed) this.emit("roster", this.getRoster());
=======
    return this.presence.presenceWriteFailure();
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
  }
}
