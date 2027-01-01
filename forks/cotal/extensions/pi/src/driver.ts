import { randomUUID } from "node:crypto";
import { boundedValue, oneLine, reportedCondition, type PresenceCondition } from "@cotal-ai/core";
import type { InboxItem, MeshAgent } from "@cotal-ai/connector-core";
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
import { formatInjection, renderPendingTurnText } from "@cotal-ai/connector-core";
=======
import { fmtChannel, fmtFrom, formatInjection, goOnNote } from "@cotal-ai/connector-core";
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
import { InboxTurn } from "./inbox-turn.js";

const CUSTOM_TYPE = "cotal-inbox";
const BATCH_LIMIT = 32;
const DEFAULT_START_TIMEOUT_MS = 5_000;
// A non-terminal agent_end with a batch pending is continued this many times before the driver
// holds for operator intervention instead (issue #726: the hold's only exit was a turn nothing in
// the process could start).
const CONTINUATION_ATTEMPT_LIMIT = 2;
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
const CONTINUATION_BACKOFF_MS = 50;
const LOST_STEER_POLL_MS = 100;
// Longer than a host's post-run auto-compaction, after which it drains a queued steer.
const DEFAULT_LOST_STEER_SETTLE_MS = 120_000;
// A pending steer on an idle host is re-dispatched once its batch has waited this long.
const DEFAULT_LOST_STEER_MAX_WAIT_MS = 300_000;

const HISTORY_REFUSAL_MARKER = "Refusal (";
const HISTORY_REFUSAL_ACTIVITY =
  "provider refused this session's history; retries stopped — restart this seat with a fresh session (no --resume)";

function isHistoryRefusal(errorText: string | undefined): boolean {
  return errorText?.includes(HISTORY_REFUSAL_MARKER) ?? false;
}

function safeHeldReason(reason: string): string {
  if (reason.startsWith("steer queued")) return "steer_queued";
  if (reason === HISTORY_REFUSAL_ACTIVITY) return "history_refusal";
  if (reason.startsWith("Pi turn was aborted")) return "turn_aborted";
  if (reason.startsWith("Pi turn ended with")) return "turn_incomplete";
  if (reason.startsWith("Pi rejected Cotal dispatch")) return "dispatch_rejected";
  if (reason === "Pi ended before confirming a queued Cotal steer") return "unconfirmed_steer";
  return "other";
}

function safeStopReason(stopReason: string | undefined, aborted: boolean): string {
  if (aborted || stopReason === "aborted") return "aborted";
  if (stopReason === "stop" || stopReason === "toolUse" || stopReason === "length" || stopReason === "error")
    return stopReason;
  return "unknown";
}
=======
// How long Pi has to stay quiet after a failed turn before the driver continues it. Pi repeats most
// failed requests itself, by default after 2, 4 and 8 s, and each repeat is an agent start that ends
// this wait. A continuation sent earlier runs beside Pi's own repeat of the same turn.
const CONTINUATION_WAIT_MS = 10_000;
// A compaction Pi started for the failed turn gets this many waits, because it asks the model for a summary.
const COMPACTION_WAITS = 12;
// How a once task ends whose session is gone before its turn was through.
const REPLACED_NOTE = "Pi's session was replaced before the task was finished, and a once task is not run again";
// The most characters of Pi's error a terminal notice repeats, so a provider's long error body does
// not fill the screen.
const ERROR_EXCERPT_LIMIT = 300;
/** Pi's own error text on one bounded line, for the person at its terminal. */
function errorExcerpt(text: unknown): string {
  const line = typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
  return line ? oneLine(boundedValue(line, ERROR_EXCERPT_LIMIT)) : "";
}
// How often a due command checks again whether Pi settled after its last turn.
const SETTLE_POLL_MS = 10;
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff

type DriverState = "idle" | "dispatching" | "streaming" | "held" | "shuttingDown";

export interface CotalBatchDetails {
  version: 1;
  batchId: string;
  ids: string[];
  items?: InboxItem[];
  /** Goal ids of run turns in this batch; repeated goal text can be removed when rebuilding copies. */
  turnIds?: string[];
  suffix?: string;
  turnHeader?: string;
  turnFooter?: string;
  turnBlocks?: Record<string, string>;
}

export interface PiContextLike {
  signal?: AbortSignal;
  isIdle(): boolean;
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  hasPendingMessages(): boolean;
=======
  hasPendingMessages?(): boolean;
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
  hasUI: boolean;
  ui: { notify(message: string, level?: "info" | "warning" | "error"): void };
  shutdown(): void;
  abort(): void;
}

export interface PiHost {
  sendMessage(
    message: { customType: string; content: string; display: boolean; details: CotalBatchDetails },
    options: { triggerTurn: true; deliverAs: "steer" },
  ): void;
}

/** Stands in for a kept later copy that carries nothing new and sits after an assistant message. */
const ALREADY_DELIVERED_STUB = "Cotal batch already delivered above; no new items.";

interface Batch {
  id: string;
  ids: string[];
  content: string;
  started: boolean;
  confirmed: boolean;
  confirmedTurn?: object;
  /** Pi's session holds the batch: it stays there when the model then fails, so its content is sent once. */
  inSession?: true;
  watchdog?: ReturnType<typeof setTimeout>;
  /** When this batch was first held unconfirmed. Survives re-holds, so the lost-steer max wait is
   *  measured from the first hold rather than restarted by every later turn. */
  heldAt?: number;
  /** Run-turn goal ids riding this batch; they commit as surfaced only once the provider took the
   *  request carrying it (two-phase — a lost batch re-surfaces them instead of arming a `done` for
   *  unseen work). */
  turnIds?: string[];
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  /** Inbox items and run-turn blocks carried for the Pi renderer; re-sent unchanged on continuation. */
  items?: InboxItem[];
  suffix?: string;
  turnHeader?: string;
  turnFooter?: string;
  turnBlocks?: Record<string, string>;
=======
  /** The run turn is a once task, which is handed over at most once. */
  once?: true;
  /** The mention hint the batch carries. No inbox message stands for it. */
  nudge?: string;
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
}

function detailsOf(message: unknown): CotalBatchDetails | undefined {
  if (!message || typeof message !== "object") return undefined;
  const value = message as { role?: unknown; customType?: unknown; details?: unknown };
  if (value.role !== "custom" || value.customType !== CUSTOM_TYPE || !value.details || typeof value.details !== "object")
    return undefined;
  const details = value.details as Partial<CotalBatchDetails>;
  if (details.version !== 1 || typeof details.batchId !== "string" || !Array.isArray(details.ids)) return undefined;
  if (!details.ids.every((id) => typeof id === "string")) return undefined;
  return details as CotalBatchDetails;
}

function ownChannelEcho(mesh: MeshAgent, item: InboxItem): boolean {
  return item.kind === "channel" && item.fromId === mesh.id;
}

function wakeable(mesh: MeshAgent, item: InboxItem): boolean {
  if (ownChannelEcho(mesh, item)) return false;
  if (item.kind !== "channel" || item.mentionsMe) return true;
  return mesh.attention === "open";
}

/** Serialized Pi-owned delivery driver. No event callback calls the host send API outside this class. */
export class PiDriver {
  private readonly inbox: InboxTurn;
  private host?: PiHost;
  private context?: PiContextLike;
  private batches: Batch[] = [];
  private contextBatchIds = new Set<string>();
  private requestBatchIds = new Set<string>();
  private terminalEvidenceBatchIds = new Set<string>();
  private nudges: string[] = [];
  private presence = Promise.resolve();
  private activeSignal?: AbortSignal;
  private currentTurn?: object;
  /** Pi is running a turn: set at its agent start, cleared at its agent end. */
  private running = false;
  private pendingContinuation = false;
  private overflowRetry = false;
  private continuationAttempts = 0;
  private continuationTimer?: ReturnType<typeof setTimeout>;
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  private lostSteerTimer?: NodeJS.Timeout;
  private _state: DriverState = "idle";
  private heldReason?: string;
  private retryableErrorHold = false;
  /** The hold is a user abort. Only the next turn the user starts continues it. */
  private abortedHold = false;
  private inboundDuringTurn?: InboxItem;
  private knownAtTurnStart = new Set<string>();
  private knownAtErrorEnd = new Set<string>();
  private startHoldBatchId?: string;
  private runSeq = 0;
  private idlePublishSeq = 0;
  private _sessionStartedAt?: number;
  private readonly processStartedAt = Date.now() - process.uptime() * 1000;
  // Counts holds. A lost-steer watch stands down once a later hold replaces the one it was armed for.
  private holdSeq = 0;
=======
  /** A held delivery goes on by itself. Otherwise it waits for a turn that a person starts. */
  private goesOn = false;
  private _state: DriverState = "idle";
  private heldReason?: string;
  /** A batch's role requests are being taken; the take's own pump dispatches it. */
  private taking = false;
  /** A pump forced while a batch was being taken, so the take's own pump is forced too. */
  private forcedDuringTake = false;
  /** A queued command is being handed to Pi; nothing else is sent until Pi took it. */
  private commandTaking = false;
  /** The last thing this driver started was a command, so waiting messages go before the next one. */
  private lastWasCommand = false;
  private readonly startWaiters = new Set<() => void>();
  private readonly endWaiters = new Set<() => void>();
  private skillWait?: Promise<void>;
  /** A role request taken just as a skill change arrived keeps its place across the reload. */
  private skillBatch?: { force: boolean; taken: InboxItem[] };
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff

  constructor(
    private readonly mesh: MeshAgent,
    private readonly startTimeoutMs = DEFAULT_START_TIMEOUT_MS,
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    private readonly lostSteerSettleMs = DEFAULT_LOST_STEER_SETTLE_MS,
    private readonly lostSteerMaxWaitMs = DEFAULT_LOST_STEER_MAX_WAIT_MS,
=======
    private readonly pendingSteer: () => boolean = () => false,
    private readonly skills?: () => { pending: boolean; reloading: boolean; settle(): Promise<void> } | undefined,
    private readonly continuationWaitMs = CONTINUATION_WAIT_MS,
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
  ) {
    this.inbox = new InboxTurn(mesh);
  }

  get state(): DriverState {
    return this._state;
  }

  /** Opaque handle of the active pi turn while it is running and not aborting. */
  get activeTurn(): object | undefined {
    return this.running && this.currentTurn && this.context && !this.context.isIdle() && !this.activeSignal?.aborted
      ? this.currentTurn : undefined;
  }

  /** Whether a dispatched Cotal batch is still waiting for pi to dequeue it. */
  get hasUnstartedBatch(): boolean {
    return this.batches.some((batch) => !batch.started);
  }

  /** Pi and this driver have no turn, batch, take or command in flight, so Pi is not writing its
   *  session file. */
  get forkIdle(): boolean {
    return this._state === "idle" && this.context !== undefined && !this.running && this.context.isIdle() &&
      this.context.hasPendingMessages?.() !== true && !this.pendingSteer() &&
      this.batches.length === 0 && !this.taking && !this.commandTaking && !this.skills?.()?.reloading && this.mesh.queuedCommands === 0;
  }

  get skillIdle(): boolean {
    return this._state !== "shuttingDown" && !this.mesh.quiesced && !!this.context?.isIdle() && !this.running &&
      !this.skillBlocked && !this.pendingSteer() && !this.commandTaking && !this.taking;
  }

  private get skillBlocked(): boolean {
    return (this._state !== "held" && this.hasUnstartedBatch) || this.context?.hasPendingMessages?.() === true;
  }

  /** Why this agent cannot sleep now: Pi or this driver has a turn, batch, take or command in flight, or a workflow
   *  turn or turn pull is held on the mesh side. */
  get sleepRefusal(): string | undefined {
    if (this._state === "shuttingDown") return "driver is shuttingDown";
    const turnRefusal = this.mesh.quiesceTurnRefusalReason();
    if (turnRefusal) return turnRefusal;
    if (this._state !== "idle") return `driver is ${this._state}`;
    if (!this.context) return "Pi session context is not ready";
    if (this.running || !this.context.isIdle()) return "Pi turn is active";
    if (this.batches.length > 0) return "dispatched Cotal batch is still in flight";
    if (this.taking) return "role request take is in flight";
    return this.commandTaking || this.mesh.queuedCommands > 0 || this.context.hasPendingMessages?.() === true || this.pendingSteer() || this.skills?.()?.reloading
      ? "owner command is in flight" : undefined;
  }

  /** Cooperative sleep gate. The synchronous checkpoint runs only before a new latch, so a failed write leaves the
   *  gate down. */
  quiesce(beforeLatch?: () => void): { ok: true } | { ok: false; reason: string } {
    if (this.mesh.quiesced && this._state !== "shuttingDown") return { ok: true };
    const reason = this.sleepRefusal;
    if (reason) return { ok: false, reason };
    beforeLatch?.();
    this.mesh.quiesce();
    return { ok: true };
  }

  /** Lift the cooperative sleep gate and dispatch any traffic or commands held while quiesced. */
  async unquiesce(): Promise<{ ok: true }> {
    await this.mesh.unquiesce();
    this.pump();
    return { ok: true };
  }

  get reason(): string | undefined {
    return this.heldReason;
  }

  /** Return the current session's driver diagnostics without changing its held queue. */
  get status(): {
    heldReason?: string;
    unconfirmedBatchCount: number;
    processStartedAt: string;
    sessionStartedAt?: string;
  } {
    return {
      ...(this.heldReason !== undefined ? { heldReason: this.heldReason } : {}),
      unconfirmedBatchCount: this.batches.filter((batch) => !batch.confirmed).length,
      processStartedAt: new Date(this.processStartedAt).toISOString(),
      ...(this._sessionStartedAt !== undefined
        ? { sessionStartedAt: new Date(this._sessionStartedAt).toISOString() }
        : {}),
    };
  }

  bind(host: PiHost): void {
    this.host = host;
  }

<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  onSessionStart(context: PiContextLike): void {
    this._sessionStartedAt = Date.now();
=======
  /** `replaced` says that this is another session than the last one ({@link takeBack}). */
  onSessionStart(context: PiContextLike, replaced = false): void {
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    this.context = context;
    this.running = false;
    this.currentTurn = undefined;
    if (this._state === "shuttingDown") {
      context.shutdown();
      return;
    }
    if (replaced) this.takeBack();
    this.pump();
  }

  /** The session that these batches went to is gone, and the one that replaced it holds none of them. What they carried
   *  waits again and is sent in full, except a once task the model took: running it a second time is what its spawner
   *  could not see, so it ends as blocked. A hold that waits for a person still does, and then their next turn carries it. */
  private takeBack(): void {
    if (this.batches.length === 0) return;
    this.clearWatchdogs();
    for (const batch of this.batches) {
      this.mesh.releaseInFlight(batch.ids);
      if (batch.nudge) this.nudges.unshift(batch.nudge);
      if (!batch.turnIds) continue;
      if (batch.once && batch.confirmed)
        for (const turn of batch.turnIds) void this.mesh.yieldTurn("blocked", { turn, note: REPLACED_NOTE }).catch(() => {});
      this.mesh.releaseTurns(batch.turnIds);
      this.mesh.unsurfaceTurns(batch.turnIds);
    }
    this.batches = [];
    this.contextBatchIds.clear();
    this.requestBatchIds.clear();
    this.terminalEvidenceBatchIds.clear();
    this.pendingContinuation = false;
    this.continuationAttempts = 0;
    if (this._state === "held" && !this.goesOn) return;
    if (this.continuationTimer) clearTimeout(this.continuationTimer);
    this.continuationTimer = undefined;
    this.heldReason = undefined;
    this._state = "idle";
  }

  onSessionShutdown(): void {
    if (this.lostSteerTimer) {
      clearTimeout(this.lostSteerTimer);
      this.lostSteerTimer = undefined;
    }
    this.context = undefined;
    this.currentTurn = undefined;
  }

  onIncoming(item: InboxItem): void {
    if (this.batches.length > 0 && this._state !== "held" && this.automaticWakeable(item) &&
      !this.knownAtTurnStart.has(item.recvKey)) this.inboundDuringTurn = item;
    this.retryHeldErrorOnInbound(item);
    this.pump();
  }

  onWake(): void {
    this.pump();
  }

  onCommand(): void {
    this.pump();
  }

  onMentionWake(item: InboxItem): void {
    if (this._state === "shuttingDown") return;
    // The sender and channel go through the shared frame helpers: a peer writes its own name and
    // role, and a line break in either must not start a second line in the connector's voice.
    this.nudges.push(
      `Cotal: you were @mentioned on #${fmtChannel(item.channel)} by ${fmtFrom(item)} while focused. ` +
        "The body is held; read it with cotal_inbox and reply with cotal_send if warranted.",
    );
    if (this.nudges.length > BATCH_LIMIT) this.nudges.splice(0, this.nudges.length - BATCH_LIMIT);
    this.pump();
  }

  onAgentStart(context: PiContextLike): void {
    for (const notify of [...this.startWaiters]) notify();
    this.context = context;
    if (this._state === "shuttingDown") {
      context.shutdown();
      return;
    }
    this.activeSignal = context.signal;
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    this.knownAtTurnStart = new Set(this.inbox.peek().map((item) => item.recvKey));
=======
    this.currentTurn = {};
    this.running = true;
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    this.overflowRetry = false;
    this.runSeq++;
    if (this.pendingContinuation) {
      this.pendingContinuation = false;
      // An aborted steer Pi never started is not in this turn. Drop it so pump re-selects its
      // receive keys with the backlog; a copy Pi still queues is deduped in onContext.
      if (this.abortedHold) this.dropBatches((batch) => !batch.confirmed && !batch.started);
      this.abortedHold = false;
      this.heldReason = undefined;
      if (this.continuationTimer) {
        clearTimeout(this.continuationTimer);
        this.continuationTimer = undefined;
      }
      this._state = this.batches.some((batch) => !batch.confirmed) ? "dispatching" : "streaming";
    } else if (this._state === "held" && this.batches.length === 0) {
      this.heldReason = undefined;
      this._state = "streaming";
    } else if (this._state !== "held") {
      this._state = this.batches.some((batch) => !batch.confirmed) ? "dispatching" : "streaming";
    }
    this.enqueuePresence("working", this.activity("thinking"));
    if (this._state !== "held") this.pump(true);
    this.logLifecycle("agent_start", { batchIds: this.batches.map((batch) => batch.id) });
  }

  onMessageStart(message: unknown): void {
    if (this._state === "shuttingDown") return;
    const details = detailsOf(message);
    if (!details) return;
    const batch = this.batches.find((candidate) => candidate.id === details.batchId);
    if (!batch || batch.ids.length !== details.ids.length || !batch.ids.every((id, i) => id === details.ids[i])) return;
    const newlyStarted = !batch.started;
    batch.started = true;
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    if (newlyStarted) this.logLifecycle("batch_start", { batchId: batch.id });
=======
    batch.inSession = true;
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    // The batch is in Pi's session now. Its acceptance comes with the provider's answer, which a once
    // task's handoff bound does not measure.
    if (batch.turnIds) this.mesh.noteTurnsDispatched(batch.turnIds);
    if (this.contextBatchIds.has(batch.id)) {
      this.requestBatchIds.add(batch.id);
      this.terminalEvidenceBatchIds.add(batch.id);
    }
    clearTimeout(batch.watchdog);
    batch.watchdog = undefined;
    // Pi consumes a mid-run steer at its next turn boundary, which can land after the watchdog.
    if (this._state === "held" && this.startHoldBatchId === batch.id) {
      this.startHoldBatchId = undefined;
      this.heldReason = undefined;
      this._state = "dispatching";
      this.enqueuePresence("working", "thinking");
    }
  }

  onContext<T>(messages: readonly T[]): T[] | undefined {
    if (this._state === "shuttingDown") return undefined;
    const visible = new Set(messages.map(detailsOf).filter((details): details is CotalBatchDetails => Boolean(details)).map((d) => d.batchId));
    const candidates = this.batches.filter((batch) => !batch.confirmed && visible.has(batch.id));
    this.contextBatchIds = new Set(candidates.map((batch) => batch.id));
    this.requestBatchIds = new Set(candidates.filter((batch) => batch.started).map((batch) => batch.id));
    for (const id of this.requestBatchIds) this.terminalEvidenceBatchIds.add(id);
    return this.withoutSupersededBatches(messages);
  }

  onProviderResponse(status: number): void {
    if (this._state === "shuttingDown") return;
    if (status >= 200 && status < 300) {
      for (const id of this.requestBatchIds) {
        const batch = this.batches.find((candidate) => candidate.id === id);
        if (batch) this.confirm(batch);
      }
    } else {
      for (const id of this.requestBatchIds) this.logLifecycle("batch_provider_error", { batchId: id });
      for (const id of this.requestBatchIds) this.terminalEvidenceBatchIds.delete(id);
    }
    this.contextBatchIds.clear();
    this.requestBatchIds.clear();
    if (this._state !== "held") {
      this._state = "streaming";
      this.pump();
    }
  }

  onToolStart(name: string): void {
    if (this._state === "shuttingDown") return;
    // A transport without after_provider_response confirms nothing in onProviderResponse, but Pi runs a
    // tool only from a clean answer to the request that carried these batches. That answer accepts
    // them as a 2xx would, so they are confirmed here and the next batch can steer in before the run
    // ends; left unconfirmed, every later message waited for the whole run. Confirming surfaces their
    // run turns, and cotal_yield is itself a tool, so it must find them surfaced.
    for (const id of this.requestBatchIds) {
      const batch = this.batches.find((candidate) => candidate.id === id);
      if (batch && !batch.confirmed) this.confirm(batch);
    }
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    this.enqueuePresence("working", this.activity(`running ${name || "tool"}`));
=======
    this.enqueuePresence("working", `running ${name || "tool"}`);
    if (this._state !== "held") {
      this._state = "streaming";
      this.pump();
    }
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
  }

  onToolEnd(): void {
    if (this._state === "shuttingDown") return;
    this.enqueuePresence("working", this.activity("thinking"));
  }

<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  /** Mirror whether the session has running background work onto its presence card: `running` while
   *  jobs or subagents run, `idle` otherwise. Called on the host's `background_work_changed` event, or
   *  on the fallback read at session start, agent start, turn boundaries and tool ends. Queued on the
   *  presence chain like every other publish, so writes never overlap. */
  onBackgroundWork(jobs: number, agents: number): void {
    if (this._state === "shuttingDown") return;
    const running = jobs + agents > 0;
    this.presence = this.presence
      .then(() => this.mesh.setBackgroundWork(running))
      .catch(() => {});
  }

  onAgentEnd(messages: readonly unknown[], _context: PiContextLike): void {
=======
  onAgentEnd(messages: readonly unknown[], context: PiContextLike): void {
    for (const notify of [...this.endWaiters]) notify();
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    if (this._state === "shuttingDown") return;
    // Pi builds a new context for every event. The idle publish below waits on the context it is
    // handed and stands down once a later event replaced `this.context`, so the end's own context
    // must be the current one, or a turn ending without a Cotal batch never published idle.
    this.context = context;
    this.running = false;
    this.currentTurn = undefined;
    const lastAssistant = [...messages]
      .reverse()
      .find((message) => message && typeof message === "object" && (message as { role?: unknown }).role === "assistant") as
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
      | { stopReason?: string; usage?: { output?: number }; errorMessage?: string; errorStatus?: number }
=======
      | { stopReason?: string; errorMessage?: unknown; usage?: { output?: number } }
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
      | undefined;
    const aborted = this.activeSignal?.aborted === true;
    const turnEndActivity = aborted || lastAssistant?.stopReason === "aborted"
      ? "aborted"
      : lastAssistant?.stopReason === "error"
        ? (lastAssistant.errorStatus === undefined ? "error" : `error: provider ${lastAssistant.errorStatus}`)
        : undefined;
    this.logLifecycle("agent_end", {
      batchIds: this.batches.map((batch) => batch.id),
      reason: safeStopReason(lastAssistant?.stopReason, aborted),
    });
    this.activeSignal = undefined;
    this.contextBatchIds.clear();
    this.requestBatchIds.clear();
    if (!aborted && lastAssistant?.stopReason === "error" && isHistoryRefusal(lastAssistant.errorMessage)) {
      this.terminalEvidenceBatchIds.clear();
      this.pendingContinuation = false;
      this.inboundDuringTurn = undefined;
      this.hold(HISTORY_REFUSAL_ACTIVITY);
      return;
    }
    const terminal =
      !aborted &&
      (lastAssistant?.stopReason === "stop" ||
        lastAssistant?.stopReason === "toolUse" ||
        (lastAssistant?.stopReason === "length" && (lastAssistant.usage?.output ?? 0) > 0));

    // Pi's own error names the cause, such as a missing model provider. The person at this terminal
    // reads it with the held reason below. Presence is the whole space's and says only that the turn
    // failed: `failed` is the only code pi's stop reason supports.
    const excerpt = errorExcerpt(lastAssistant?.errorMessage);
    if (!aborted && lastAssistant?.stopReason === "error") {
      this.enqueueCondition(reportedCondition("failed", { source: "error" }));
    }

    if (!terminal) {
      this.terminalEvidenceBatchIds.clear();
      // An error or abort has ended the turn even if Cotal has no delivery batch to hold.
      if (this.batches.length === 0) {
        this.inboundDuringTurn = undefined;
        this.continuationAttempts = 0;
        this._state = "idle";
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
        if (!this.context) return;
        this.publishIdleWhenSettled(this.context, turnEndActivity);
=======
        // A turn with no batch of ours, such as an owner's turn that was stopped, still frees pi for
        // whatever queued behind it.
        this.pump();
        if (this._state === "idle") this.publishIdleWhenSettled(context);
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
        return;
      }
      this.pendingContinuation = true;
      if (aborted || lastAssistant?.stopReason === "aborted") {
        // The person who aborted is the party who continues: a plain hold, never an automatic retry.
        this.hold("Pi turn was aborted; Cotal delivery is retained until a proven clean continuation completes");
        this.abortedHold = true;
        return;
      }
      const reasonLabel = `Pi turn ended with ${lastAssistant?.stopReason ?? "an unknown stop reason"}`;
      if (this.continuationAttempts < CONTINUATION_ATTEMPT_LIMIT) {
        this.hold(`${reasonLabel}; Cotal delivery is retained until a proven clean continuation completes`, excerpt);
        this.scheduleContinuation();
      } else {
        this.hold(
          `${reasonLabel} after ${CONTINUATION_ATTEMPT_LIMIT} automatic continuation attempts; Cotal delivery ` +
            "needs intervention: start a new turn in this session, or replace the seat.",
        );
      }
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
      // `hold` clears eligibility, so arm the provider-error inbound retry after it (RIG-4249).
      this.retryableErrorHold = lastAssistant?.stopReason === "error";
      this.knownAtErrorEnd = new Set(this.inbox.peek().map((item) => item.recvKey));
      const inbound = this.inboundDuringTurn;
      this.inboundDuringTurn = undefined;
      if (inbound) this.knownAtErrorEnd.delete(inbound.recvKey);
      if (inbound) this.retryHeldErrorOnInbound(inbound);
=======
      this.hold(
        `${reasonLabel} after ${CONTINUATION_ATTEMPT_LIMIT} automatic continuation attempts; Cotal delivery ` +
          "needs intervention: start a new turn in this session, or replace the seat.",
        excerpt,
      );
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
      return;
    }

    for (const id of this.terminalEvidenceBatchIds) {
      const batch = this.batches.find((candidate) => candidate.id === id);
      if (batch) this.confirm(batch);
    }
    this.terminalEvidenceBatchIds.clear();
    this.pendingContinuation = false;
    this.knownAtErrorEnd.clear();
    this.retryableErrorHold = false;
    this.inboundDuringTurn = undefined;
    this.finalizeEnd();
  }

  onBeforeCompact(reason: string, willRetry: boolean): void {
    if (this._state === "shuttingDown") return;
    if (reason !== "overflow" || !willRetry) return;
    this.overflowRetry = true;
    if (this.continuationTimer) this.scheduleContinuation();
  }

  requestShutdown(): void {
    if (this._state === "shuttingDown") return;
    this._state = "shuttingDown";
    this.currentTurn = undefined;
    this.clearTimers();
    if (this.context) this.context.shutdown();
  }

  async quit(): Promise<void> {
    this._state = "shuttingDown";
    this.currentTurn = undefined;
    this.clearTimers();
    await this.presence.catch(() => {});
  }

  async flushPresence(): Promise<void> {
    await this.presence.catch(() => {});
  }

  /** Resolves true at Pi's next agent start, false when none came within `ms`. */
  nextTurnStart(ms: number): Promise<boolean> {
    return this.waitFor(this.startWaiters, ms);
  }

  /** Abort the turn Pi is running and wait for its end. Pi's agent end then holds or settles the
   *  delivery as it does for a turn its user stopped. */
  async interruptTurn(endMs: number): Promise<"interrupted" | "idle"> {
    if (!this.running || !this.context) return "idle";
    const ended = this.waitFor(this.endWaiters, endMs);
    this.context.abort();
    if (!(await ended)) throw new Error(`Pi did not end its turn within ${endMs / 1000} s of the abort`);
    return "interrupted";
  }

  private waitFor(waiters: Set<() => void>, ms: number): Promise<boolean> {
    return new Promise((resolve) => {
      const settle = (hit: boolean): void => {
        clearTimeout(timer);
        waiters.delete(notify);
        resolve(hit);
      };
      const notify = (): void => settle(true);
      const timer = setTimeout(() => settle(false), ms);
      timer.unref?.();
      waiters.add(notify);
    });
  }

  /** A queued command starts only while no turn runs and nothing of this driver's is in flight. A
   *  held delivery waits for a new turn, and a command may start one. Right after a command, waiting
   *  messages go first, so a stream of commands cannot hold the inbox back. */
  private commandDue(available: readonly InboxItem[]): boolean {
    if (this.mesh.queuedCommands === 0 || this.running || this.taking) return false;
    if (this._state === "held") return true;
    if (this._state !== "idle" || this.batches.length > 0) return false;
    return !this.lastWasCommand ||
      (this.nudges.length === 0 && !this.mesh.peekPendingTurns() && !available.some((item) => wakeable(this.mesh, item)));
  }

  private startCommand(context: PiContextLike): void {
    // Pi refuses a prompt while it settles after its last turn, which outlasts the agent end.
    if (!context.isIdle()) {
      setTimeout(() => this.pump(), SETTLE_POLL_MS).unref?.();
      return;
    }
    this.commandTaking = true;
    void this.mesh.dispatchNextCommand().then((outcome) => {
      this.commandTaking = false;
      if (outcome === "dispatched") this.lastWasCommand = true;
      this.pump();
    });
  }

  /** Dispatch the next batch. `taken` is a batch whose role requests were just taken for it, which
   *  goes out ahead of anything else so nothing taken waits behind a later choice. */
  private pump(force = false, taken?: InboxItem[]): void {
    if (!this.host || !this.context || this._state === "shuttingDown" || this.commandTaking || this.mesh.quiesced) return;
    if (this.waitForSkills(force, taken)) return;
    if (this.mesh.queuedCommands > 0 && this.commandDue(this.inbox.preview())) return this.startCommand(this.context);
    if (this._state === "held") return;
    if (this.batches.some((batch) => !batch.confirmed)) return;
    if (this.taking && !taken) {
      if (force) this.forcedDuringTake = true;
      return;
    }
    if (this.skillBatch) {
      force ||= this.skillBatch.force;
      taken ??= this.skillBatch.taken;
      this.skillBatch = undefined;
    }

    this.inbox.discardTombstoned();
    this.inbox.discardMatching((item) => ownChannelEcho(this.mesh, item));
    const reserved = new Set(this.batches.flatMap((batch) => batch.ids));
    const available = this.inbox.preview().filter((item) => !reserved.has(item.recvKey));
    // A pending run turn is directed-strength: it justifies a pump on its own, like a wakeable item.
    const turnPeek = this.mesh.peekPendingTurns();
    if (!force && this.nudges.length === 0 && !turnPeek && !available.some((item) => wakeable(this.mesh, item))) {
      if (this.batches.length === 0) this.publishIdleWhenSettled(this.context);
      return;
    }

    // A queued steer is still waiting. Only the turn that accepted this batch can take it off the stall clock.
    let batch: Batch | undefined;
    const inTurn = () => batch?.confirmedTurn !== undefined && batch.confirmedTurn === this.activeTurn && this._state !== "held";
    let ids: string[] = [];
    let items: InboxItem[] = [];
    let content: string | undefined;
    let nudge: string | undefined;
    // A taken batch whose takes left nothing that wakes goes out only when forced or with a run turn.
    // Otherwise the next batch is chosen again.
    if (taken?.length && (force || turnPeek || taken.some((item) => wakeable(this.mesh, item)))) {
      // Only what may be shown now: a request a redelivery sent back to wait for its take is not.
      const live = new Set(this.inbox.peek("automatic").filter((item) => !reserved.has(item.recvKey)).map((item) => item.recvKey));
      const items = taken.filter((item) => live.has(item.recvKey));
      ids = items.map((item) => item.recvKey);
      // Held for its turn like any other batch, or its ack wait runs out mid-turn (#5637).
      if (ids.length > 0 && !this.mesh.holdInFlight(ids, inTurn)) return;
      content = items.length > 0 ? formatInjection(items) : undefined;
    } else if (this.nudges.length > 0) {
      content = nudge = this.nudges.splice(0).join("\n");
    } else {
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
      items = this.inbox.select(reserved, BATCH_LIMIT);
=======
      const items = this.inbox.select(reserved, BATCH_LIMIT);
      // A role request is shown only once its take is recorded (SPEC §8.1), and only the batch
      // carrying it takes it. The take answers asynchronously, so its own pump dispatches the batch.
      if (this.inbox.holdsUntaken(items)) {
        this.taking = true;
        void this.inbox.take(items).then((shown) => {
          const forced = force || this.forcedDuringTake;
          this.taking = false;
          this.forcedDuringTake = false;
          this.pump(forced, shown);
        });
        return;
      }
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
      if (items.length === 0 && !turnPeek) return;
      ids = items.map((item) => item.recvKey);
      // The batch stays this seat's until its turn commits it: unheld, a role request's ack wait runs
      // out mid-turn and the broker hands it to another holder (#5637). At the hold ceiling, defer.
      if (ids.length > 0 && !this.mesh.holdInFlight(ids, inTurn)) return;
      content = items.length > 0 ? formatInjection(items) : undefined;
    }
    // The turns' permit, right before the dispatch with no await between. Without it, a once task
    // already handed over stays out of the batch.
    const turns = turnPeek && this.mesh.claimTurns(turnPeek.goalIds) ? turnPeek : undefined;
    if (turns) content = content ? `${content}\n\n${turns.text}` : turns.text;
    if (!content) return;

<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    const batch: Batch = {
      id: randomUUID(), ids, content, started: false, confirmed: false, items,
      ...(turns ? {
        turnIds: turns.goalIds,
        suffix: turns.text,
        ...(turns.blocks ? {
          turnHeader: turns.header ?? "",
          turnFooter: turns.footer ?? "",
          turnBlocks: turns.blocks,
        } : {}),
      } : {}),
    };
=======
    batch = { id: randomUUID(), ids, content, started: false, confirmed: false,
      ...(turns ? { turnIds: turns.goalIds, ...(turns.once ? { once: true } : {}) } : {}), ...(nudge ? { nudge } : {}) };
    this.lastWasCommand = false;
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    this.batches.push(batch);
    this._state = "dispatching";
    this.dispatch(batch);
  }

  private waitForSkills(force: boolean, taken?: InboxItem[]): boolean {
    const skills = this.skills?.();
    if (!skills || (!skills.pending && !skills.reloading)) return false;
    if (taken?.length) this.skillBatch = { force, taken };
    if (this.running) return true;
    if (this.skillWait || this.skillBlocked) return true;
    if (!this.skillIdle && !skills.reloading) {
      this.skillWait = new Promise((resolve) => setTimeout(resolve, SETTLE_POLL_MS).unref());
    } else {
      this.skillWait = skills.settle();
    }
    void this.skillWait.finally(() => {
      this.skillWait = undefined;
      this.pump(force);
    });
    return true;
  }

  /** The only call to `host.sendMessage`, the only thing that starts a Pi turn. Shared by `pump`
   *  (new content) and `continueBatch` (an already-batched one whose turn failed). */
  private dispatch(batch: Batch, content = batch.content): void {
    if (!this.host) return;
    this.logLifecycle("batch_dispatch", { batchId: batch.id });
    try {
      this.host.sendMessage(
        {
          customType: CUSTOM_TYPE,
          content,
          display: true,
          details: {
            version: 1,
            batchId: batch.id,
            ids: [...batch.ids],
            items: batch.items ?? [],
            ...(batch.turnIds ? { turnIds: [...batch.turnIds] } : {}),
            ...(batch.suffix !== undefined ? { suffix: batch.suffix } : {}),
            ...(batch.turnHeader !== undefined ? { turnHeader: batch.turnHeader } : {}),
            ...(batch.turnFooter !== undefined ? { turnFooter: batch.turnFooter } : {}),
            ...(batch.turnBlocks !== undefined ? { turnBlocks: batch.turnBlocks } : {}),
          },
        },
        { triggerTurn: true, deliverAs: "steer" },
      );
      // Only a dispatch that must start a turn is watched. A steer into a running turn starts at Pi's
      // next turn boundary, after whatever tool is running, and holding it at the deadline blocked
      // delivery for the rest of the run; one Pi never takes is caught when the run ends (finalizeEnd).
      if (!batch.started && !this.running) {
        batch.watchdog = setTimeout(() => {
          if (batch.started) return;
          const reason = `steer queued (batch ${batch.id})`;
          this.hold(reason, batch.id);
          this.startHoldBatchId = batch.id;
          // Pi may never start this steer, so re-dispatch it once Pi settles, as finalizeEnd does.
          this.watchLostSteer();
        }, this.startTimeoutMs);
        batch.watchdog.unref?.();
      }
    } catch (error) {
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
      this.logLifecycle("batch_dispatch_error", { batchId: batch.id });
      this.hold(`Pi rejected Cotal dispatch: ${error instanceof Error ? error.message : String(error)}`);
=======
      this.hold("Pi rejected Cotal dispatch", errorExcerpt(error instanceof Error ? error.message : String(error)));
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    }
  }

  private automaticWakeable(item: InboxItem): boolean {
    return wakeable(this.mesh, item) && this.inbox.peek("automatic").some((candidate) => candidate.recvKey === item.recvKey);
  }

  private retryHeldErrorOnInbound(item: InboxItem): void {
    if (this._state !== "held" || !this.retryableErrorHold || this.overflowRetry || !this.context || !this.host) return;
    if (!this.automaticWakeable(item) || this.knownAtErrorEnd.has(item.recvKey)) return;

    // The ended turn cannot confirm its batch; the inbox still owns every receive key.
    this.batches = [];
    this.retryableErrorHold = false;
    this.knownAtErrorEnd.clear();
    this.pendingContinuation = false;
    clearTimeout(this.continuationTimer);
    this.continuationTimer = undefined;
    this.heldReason = undefined;
    this._state = "idle";
    this.pump();
  }

  /** The messages a provider request carries. A lost steer re-dispatched after its settle window can
   *  still drain into Pi beside its replacement, so a delivery can sit in the request twice. A later
   *  copy is dropped only when no assistant message has appeared since the last kept Cotal copy.
   *  Otherwise the request would end on an assistant turn. Kept copies are rebuilt only when their
   *  retained metadata covers every new item and goal block. */
  private withoutSupersededBatches<T>(messages: readonly T[]): T[] | undefined {
    const seenIds = new Set<string>();
    const seenTurnIds = new Set<string>();
    const kept: T[] = [];
    let changed = false;
    let assistantSinceLastCopy = false;
    for (const message of messages) {
      if (message && typeof message === "object" && "role" in message && message.role === "assistant") {
        assistantSinceLastCopy = true;
        kept.push(message);
        continue;
      }
      const details = detailsOf(message);
      if (!details) {
        kept.push(message);
        continue;
      }
      const newIds = details.ids.filter((id) => !seenIds.has(id));
      const turnIds = details.turnIds ?? [];
      const newTurnIds = turnIds.filter((id) => !seenTurnIds.has(id));
      for (const id of details.ids) seenIds.add(id);
      for (const id of turnIds) seenTurnIds.add(id);
      const repeats = newIds.length < details.ids.length || newTurnIds.length < turnIds.length;
      if (!repeats) {
        kept.push(message);
        assistantSinceLastCopy = false;
        continue;
      }
      changed = true;
      const dropped = newIds.length === 0 && newTurnIds.length === 0;
      if (dropped && !assistantSinceLastCopy) continue;
      // Legacy batches without complete metadata can repeat text; retaining it avoids losing unseen work.
      const items = (details.items ?? []).filter((item) => newIds.includes(item.recvKey));
      if (items.length < newIds.length) {
        kept.push(message);
        assistantSinceLastCopy = false;
        continue;
      }
      const turnBlocks = details.turnBlocks;
      if (newTurnIds.length > 0 && (!turnBlocks || !newTurnIds.every((id) => typeof turnBlocks[id] === "string"))) {
        kept.push(message);
        assistantSinceLastCopy = false;
        continue;
      }
      const suffix = newTurnIds.length > 0 && turnBlocks
        ? renderPendingTurnText(details.turnHeader ?? "", newTurnIds.map((id) => turnBlocks[id] ?? ""), details.turnFooter ?? "")
        : undefined;
      const body = [items.length > 0 ? formatInjection(items) : undefined, suffix]
        .filter((part): part is string => part !== undefined)
        .join("\n\n");
      const rebuilt: CotalBatchDetails = {
        version: 1,
        batchId: details.batchId,
        ids: newIds,
        items,
        ...(newTurnIds.length > 0 ? { turnIds: newTurnIds } : {}),
        ...(suffix !== undefined ? { suffix } : {}),
        ...(details.turnHeader !== undefined ? { turnHeader: details.turnHeader } : {}),
        ...(details.turnFooter !== undefined ? { turnFooter: details.turnFooter } : {}),
        ...(turnBlocks ? { turnBlocks: Object.fromEntries(newTurnIds.flatMap((id) => {
          const block = turnBlocks[id];
          return block === undefined ? [] : [[id, block]];
        })) } : {}),
      };
      kept.push({ ...(message as object), content: body.length > 0 ? body : ALREADY_DELIVERED_STUB, details: rebuilt } as T);
      assistantSinceLastCopy = false;
    }
    return changed ? kept : undefined;
  }

  /** Surfacing at confirmation, not at agent end: a confirmation lets `pump` run mid-turn, which
   *  would steer a still-unsurfaced turn in again, and the model's own cotal_yield inside this Pi
   *  turn is refused for a turn that is not surfaced yet. */
  private confirm(batch: Batch): void {
    batch.confirmed = true;
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    this.logLifecycle("batch_confirm", { batchId: batch.id });
=======
    batch.confirmedTurn = this.currentTurn;
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    if (batch.turnIds) this.mesh.commitSurfacedTurns(batch.turnIds);
  }

  private finalizeEnd(): void {
    if (this._state === "shuttingDown") return;
    if (this.overflowRetry) return;
    const confirmed = this.batches.filter((batch) => batch.confirmed);
    const ids = confirmed.flatMap((batch) => batch.ids);
    this.inbox.commitConfirmed(ids);
    this.mesh.releaseInFlight(ids);
    for (const batch of confirmed) this.logLifecycle("batch_settle", { batchId: batch.id });
    this.batches = this.batches.filter((batch) => !batch.confirmed);

    if (this.batches.length > 0) {
      this.hold("Pi ended before confirming a queued Cotal steer");
      this.watchLostSteer();
      return;
    }

    this.continuationAttempts = 0;
    this._state = "idle";
    this.heldReason = undefined;
    this.pump();
    // `pump` may return without publishing idle; a second call supersedes pump's poller.
    if (this._state === "idle" && this.context) this.publishIdleWhenSettled(this.context);
  }

  /** Fires once when Pi stayed quiet for the whole wait, to continue the failed turn through the same
   *  host.sendMessage path `pump` uses, giving Pi a bounded number of real turns to clear the hold
   *  itself before the driver gives up and holds for intervention. */
  private scheduleContinuation(): void {
    this.goesOn = true;
    if (this.continuationTimer) clearTimeout(this.continuationTimer);
    this.continuationTimer = setTimeout(() => this.continueBatch(), this.continuationWaitMs * (this.overflowRetry ? COMPACTION_WAITS : 1));
    this.continuationTimer.unref?.();
  }

  private continueBatch(): void {
    this.continuationTimer = undefined;
    if (this._state !== "held" || !this.pendingContinuation || !this.host) return;
    // Newer Pi says that it still has a repeat of its own to make. No context means that Pi is changing the session.
    if (!this.context?.isIdle()) return this.scheduleContinuation();
    const skills = this.skills?.();
    if (skills?.pending) {
      if (!this.skillIdle) return this.scheduleContinuation();
      void skills.settle().then(() => this.continueBatch());
      return;
    }
    // The model may have taken every batch and failed later in the turn. That work is unfinished too.
    const batch = this.batches.find((candidate) => !candidate.confirmed) ?? this.batches.at(-1);
    if (!batch) return;
    // A re-dispatch takes the permit again. A once task's permit was spent on the first dispatch, so
    // its batch stays held: the manager ends that task and stops this seat. A task the model took keeps
    // its permit, and going on with it is no second start.
    if (!batch.confirmed && batch.turnIds && !this.mesh.claimTurns(batch.turnIds)) return;
    this.continuationAttempts++;
    batch.started = false;
    const held = this.batches.filter((candidate) => candidate.inSession);
    const goOn = held.length > 0 ? goOnNote(Math.max(1, held.flatMap((candidate) => candidate.ids).length)) : "";
    this.dispatch(batch, !goOn ? batch.content : batch.inSession ? goOn : `${goOn}\n\n${batch.content}`);
  }

<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  /** The start watchdog passes `queuedBatchId`: Pi still holds that steer, so the roster shows it
   *  working with a softer reason than a fault. The hold itself is unchanged. */
  private hold(reason: string, queuedBatchId?: string): void {
=======
  /** `piError` is for the person at this terminal alone: `reason` goes to the whole space. */
  private hold(reason: string, piError = ""): void {
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    if (this._state === "shuttingDown") return;
    this.holdSeq++;
    this.retryableErrorHold = false;
    this.abortedHold = false;
    this.startHoldBatchId = undefined;
    this._state = "held";
    this.goesOn = false;
    this.heldReason = reason;
    for (const batch of this.batches) {
      if (!batch.confirmed) this.logLifecycle("batch_hold", { batchId: batch.id, reason: safeHeldReason(reason) });
    }
    this.clearWatchdogs();
    // A once task in a batch Pi has not confirmed may have run in part: it is sealed and reported,
    // never dispatched again.
    for (const batch of this.batches) if (!batch.confirmed && batch.turnIds) this.mesh.releaseTurns(batch.turnIds);
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    const now = Date.now();
    for (const batch of this.batches) if (!batch.confirmed) batch.heldAt ??= now;
    if (queuedBatchId) this.enqueuePresence("working", reason);
    else this.enqueuePresence("waiting", reason);
    if (this.context?.hasUI) this.context.ui.notify(`Cotal delivery held: ${reason}`, "warning");
=======
    this.enqueuePresence("waiting", reason);
    if (this.context?.hasUI) this.context.ui.notify(`Cotal delivery held: ${piError ? `${reason.replace(/\.$/, "")}. Pi's error: ${piError}` : reason}`, "warning");
    // A command queued behind the turn that ended here, such as one its owner interrupted, starts now.
    if (this.mesh.queuedCommands > 0) queueMicrotask(() => this.pump());
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
  }

  /** A steer queued past the ended run's last poll stays in Pi's queue, and Pi's idle drain starts
   *  the turn that confirms it. Once Pi is idle with nothing queued, the batch is dropped and the
   *  inbox, which owns every receive key, dispatches again. That happens after the settle window,
   *  at once when a fresh automatic delivery waits behind the hold, or once the batch has waited the
   *  max wait. A copy Pi drains late is deduped by receive key in onContext. */
  private watchLostSteer(): void {
    clearTimeout(this.lostSteerTimer);
    this.lostSteerTimer = undefined;
    // Hosts build a fresh context per event, so watch the session-bound one, not agent_end's.
    const bound = this.context;
    if (!bound) return;
    const seq = this.runSeq;
    // Any later hold is terminal for its own reason (abort, refusal, attempt limit): never re-dispatch it here.
    const armedHold = this.holdSeq;
    let settledSince: number | undefined;
    const check = (): void => {
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
      this.lostSteerTimer = undefined;
      if (this._state !== "held" || this.runSeq !== seq || this.context !== bound || this.holdSeq !== armedHold) return;
      // The window covers post-run work (auto-compaction) before a host drains a steer it does not count.
      const settled = bound.isIdle() && !bound.hasPendingMessages();
      if (!settled) settledSince = undefined;
      else settledSince ??= Date.now();
      const heldAt = Math.min(...this.batches.filter((batch) => !batch.confirmed).map((batch) => batch.heldAt ?? Date.now()));
      // Past the max wait an idle Pi that still reports the steer pending is not going to start it.
      const due = (settledSince !== undefined &&
        (Date.now() - settledSince >= this.lostSteerSettleMs || this.freshAutomaticWaiting())) ||
        (bound.isIdle() && Date.now() - heldAt >= this.lostSteerMaxWaitMs);
      if (!due) {
        this.lostSteerTimer = setTimeout(check, LOST_STEER_POLL_MS);
        this.lostSteerTimer.unref?.();
        return;
      }
      this.dropBatches((batch) => !batch.confirmed);
      this.heldReason = undefined;
      this.startHoldBatchId = undefined;
      this._state = "idle";
      this.pump(true);
      if (this._state === "idle") this.publishIdleWhenSettled(bound);
    };
    this.lostSteerTimer = setTimeout(check, LOST_STEER_POLL_MS);
    this.lostSteerTimer.unref?.();
  }

  /** A wakeable automatic delivery no batch carries: new traffic the hold is keeping from the session. */
  private freshAutomaticWaiting(): boolean {
    const reserved = new Set(this.batches.flatMap((batch) => batch.ids));
    return this.inbox.peek("automatic").some((item) => !reserved.has(item.recvKey) && wakeable(this.mesh, item));
  }

  /** Forget batches the session does not carry. Their receive keys stay in the inbox, uncommitted,
   *  and their in-flight holds are released so the next batch takes its own. */
  private dropBatches(drop: (batch: Batch) => boolean): void {
    const dropped = this.batches.filter(drop);
    if (dropped.length === 0) return;
    for (const batch of dropped) {
      clearTimeout(batch.watchdog);
      batch.watchdog = undefined;
    }
    this.batches = this.batches.filter((batch) => !drop(batch));
    this.mesh.releaseInFlight(dropped.flatMap((batch) => batch.ids));
  }

  /** While held, every presence update keeps the hold visible instead of reading as normal work. */
  private activity(text: string): string {
    return this._state === "held" && this.heldReason ? `${text} · Cotal delivery held: ${this.heldReason}` : text;
  }

  private publishIdleWhenSettled(context: PiContextLike, activity?: string): void {
    const runSeq = this.runSeq;
    const idlePublishSeq = ++this.idlePublishSeq;
    const check = (): void => {
      if (this._state !== "idle" || this.runSeq !== runSeq || this.idlePublishSeq !== idlePublishSeq) return;
=======
      if (this._state !== "idle" || this.mesh.quiesced) return;
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
      if (this.context !== context) return;
      if (!context.isIdle()) {
        setTimeout(check, 10).unref?.();
        return;
      }
      this.enqueuePresence("idle", activity);
    };
    check();
  }

  private logLifecycle(event: string, details: Record<string, string | string[]>): void {
    console.info("cotal-pi-lifecycle", { event, ...details });
  }

  private enqueuePresence(status: "idle" | "working" | "waiting", activity?: string): void {
    // This write can go out after the next turn began.
    const turns = this.mesh.shownTurns();
    this.presence = this.presence
      .then(() => this.mesh.setStatus(status, activity, undefined, turns))
      .catch(() => {});
  }

  /** Ordered behind every status write, so a later turn's `working` (which clears it) cannot land
   *  before it. */
  private enqueueCondition(condition: PresenceCondition): void {
    this.presence = this.presence
      .then(() => this.mesh.setCondition(condition))
      .catch(() => {});
  }

  private clearWatchdogs(): void {
    for (const batch of this.batches) {
      if (batch.watchdog) clearTimeout(batch.watchdog);
      batch.watchdog = undefined;
    }
  }

  private clearTimers(): void {
    this.clearWatchdogs();
    if (this.continuationTimer) clearTimeout(this.continuationTimer);
    this.continuationTimer = undefined;
    this.skillBatch = undefined;
  }
}
