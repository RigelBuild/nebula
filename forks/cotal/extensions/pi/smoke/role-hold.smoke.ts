/**
 * A pi seat keeps a role request it took for as long as its turn runs (#5637). Two shipped
 * PiDrivers on real MeshAgents hold the same role on a real JetStream broker. The first one's turn
 * outlasts three ack waits, and the second must never be handed the same request.
 *
 * A third seat, with no role, loses a steer Pi never starts ("steer queued") or has its
 * turn aborted, then receives a fresh DM. Each cell bounds its wait far inside the 120 s lost-steer
 * settle window, so only a prompt re-dispatch passes: every queued automatic delivery reaches the
 * session in one turn, the automatic queue empties and lastAutomaticDrainedAt moves.
 * Run: pnpm smoke:pi-role-hold
 */
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { jetstreamManager } from "@nats-io/jetstream";
import { connect } from "@nats-io/transport-node";
import { CotalEndpoint, isReachable } from "@cotal-ai/core";
import { MeshAgent } from "@cotal-ai/connector-core";
import { SMOKE_BROKER_TOKEN, awaitBrokerReady, freePort, teardownOnSignal } from "@cotal-ai/smoke-kit";
import { PiDriver, type CotalBatchDetails, type PiContextLike, type PiHost } from "../src/driver.js";
import { registerCotalTools } from "../src/tools.js";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PORT = await freePort();
const servers = `nats://127.0.0.1:${PORT}`;
const space = "piroleheld";
const ROLE = "builder";
/** Short so three ack waits fit in seconds; a held delivery is renewed at half of it. */
const ACK_WAIT_MS = 3_000;
const TASK = "ROLE_TASK_5637";

const dir = mkdtempSync(join(tmpdir(), SMOKE_BROKER_TOKEN));
const srv = spawn("nats-server", ["-js", "-p", String(PORT), "-sd", join(dir, "js")], { stdio: "ignore" });
const releaseBroker = teardownOnSignal(srv, dir);

let pass = 0;
const check = (name: string, cond: boolean, extra?: unknown) => {
  assert.ok(cond, `${name}${extra !== undefined ? ` — ${JSON.stringify(extra)}` : ""}`);
  pass++;
  console.log(`  ✓ ${name}`);
};
const waitFor = async (what: string, cond: () => boolean, ms = 10_000): Promise<void> => {
  for (let i = 0; i < ms / 100 && !cond(); i++) await sleep(100);
  if (!cond()) throw new Error(`timed out waiting for ${what}`);
};

type LifecycleLog = { event: string; batchId?: string; batchIds?: string[]; reason?: string; fields: string[] };
const lifecycleLogs: LifecycleLog[] = [];
function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id: unknown) => typeof id === "string");
}
const lifecycleLog = (value: unknown): LifecycleLog | undefined => {
  if (!value || typeof value !== "object" || !("event" in value) || typeof value.event !== "string") return undefined;
  const fields = Object.keys(value);
  if (fields.some((field) => !["event", "batchId", "batchIds", "reason"].includes(field))) return undefined;
  if ("batchId" in value && typeof value.batchId !== "string") return undefined;
  if ("batchIds" in value && !isStringArray(value.batchIds)) return undefined;
  if ("reason" in value && typeof value.reason !== "string") return undefined;
  return {
    event: value.event,
    fields,
    ...("batchId" in value && typeof value.batchId === "string" ? { batchId: value.batchId } : {}),
    ...("batchIds" in value && isStringArray(value.batchIds) ? { batchIds: value.batchIds } : {}),
    ...("reason" in value && typeof value.reason === "string" ? { reason: value.reason } : {}),
  };
};
const originalInfo = console.info.bind(console);
console.info = (...args: Parameters<typeof console.info>) => {
  if (args[0] === "cotal-pi-lifecycle") {
    const entry = lifecycleLog(args[1]);
    if (entry) lifecycleLogs.push(entry);
    return;
  }
  originalInfo(...args);
};

/** One Pi seat: the shipped driver over a real MeshAgent, wired as extension.ts wires it. The
 * fake host records each dispatch, can swallow a steer, or can simulate a provider error. */
function seat(name: string, opts: { role?: string; startTimeoutMs?: number } = { role: ROLE }) {
  const { role, startTimeoutMs } = opts;
  const mesh = new MeshAgent({
    space, name, id: name.toLowerCase(), kind: "agent", ...(role ? { role } : {}), servers,
    subscribe: [], allowSubscribe: [], allowPublish: [], tls: false, ackWaitMs: ACK_WAIT_MS,
  });
  mesh.on("error", () => {});
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  const driver = new PiDriver(mesh, startTimeoutMs);
=======
  const driver = new PiDriver(mesh);
  const ctx: PiContextLike = { isIdle: () => !turnOpen, hasUI: false, ui: { notify: () => {} }, shutdown: () => {}, abort: () => {} };
  const received: string[] = [];
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
  let turnOpen = false;
  const ctx: PiContextLike = { isIdle: () => !turnOpen, hasPendingMessages: () => false, hasUI: false, ui: { notify: () => {} }, shutdown: () => {} };
  const received: string[] = [];
  const state: { swallow: boolean; pending?: Parameters<PiHost["sendMessage"]>[0] } = { swallow: false };
  const startMessage = (message: Parameters<PiHost["sendMessage"]>[0]): void => {
    const custom = { role: "custom", customType: message.customType, details: message.details satisfies CotalBatchDetails };
    driver.onMessageStart(custom);
    driver.onContext([custom]);
    driver.onProviderResponse(200);
  };
  const host: PiHost = {
    sendMessage(message) {
      received.push(message.content);
      state.pending = message;
      if (state.swallow) return;
      queueMicrotask(() => {
        turnOpen = true;
        driver.onAgentStart(ctx);
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
        startMessage(message);
=======
        driver.onMessageStart(custom);
        driver.onContext([custom]);
        check("a role request awaiting provider acceptance still counts as waiting", mesh.automaticQueueStalledForMs() !== undefined);
        driver.onProviderResponse(200);
        check("the active turn's accepted request is off the stall clock", driver.activeTurn !== undefined && mesh.automaticQueueStalledForMs() === undefined);
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
      });
    },
  };
  mesh.on("incoming", (item) => driver.onIncoming(item));
  mesh.on("wake", () => driver.onWake());
  driver.bind(host);
  return {
    mesh, driver, received, state,
    start() { mesh.start(); driver.onSessionStart(ctx); },
    endTurn() { turnOpen = false; driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx); },
    /** The user starts a turn of their own. */
    userTurn() { turnOpen = true; driver.onAgentStart(ctx); },
    /** The user aborts the open turn. */
    abortTurn() { turnOpen = false; driver.onAgentEnd([{ role: "assistant", stopReason: "aborted" }], ctx); },
    errorTurn() {
      const pending = state.pending;
      if (!pending) throw new Error("Pi has no queued steer to start");
      turnOpen = true;
      driver.onAgentStart(ctx);
      const custom = { role: "custom", customType: pending.customType, details: pending.details satisfies CotalBatchDetails };
      driver.onMessageStart(custom);
      driver.onContext([custom]);
      driver.onProviderResponse(503);
      turnOpen = false;
      driver.onAgentEnd([{ role: "assistant", stopReason: "error", errorStatus: 503 }], ctx);
    },
    startQueuedSteer() {
      const pending = state.pending;
      if (!pending) throw new Error("Pi has no queued steer to start");
      turnOpen = true;
      driver.onAgentStart(ctx);
      startMessage(pending);
    }
  };
}

/** Far inside the 120 s lost-steer settle window: a delivery that lands only after it fails. */
const PROMPT_MS = 5_000;
const sent = (s: { received: string[] }, ...markers: string[]): boolean =>
  s.received.some((content) => markers.every((marker) => content.includes(marker)));
const lastAutomatic = (s: { mesh: MeshAgent }): number => s.mesh.lastAutomaticDrainedAt ?? 0;

const ann = seat("Ann"), ben = seat("Ben"), cal = seat("Cal", { startTimeoutMs: 200 });
const op = new CotalEndpoint({ space, servers, card: { name: "Op", kind: "agent", id: "op" }, channels: [] });
op.on("error", () => {});
let nc: Awaited<ReturnType<typeof connect>> | undefined;

try {
  await awaitBrokerReady(() => isReachable(servers), { servers, attempts: 50, delayMs: 200 });
  await op.start();
  ann.start(); ben.start(); cal.start();
  await waitFor("all pi seats to join the roster", () => ["Ann", "Ben", "Cal"].every((n) => op.getRoster().some((p) => p.card.name === n)));
  // A role consumer is bound by the first holder to start; let both finish binding before the send.
  await sleep(1_000);

  console.log("\n1. the holder whose turn is running keeps the role request");
  await op.anycast(ROLE, TASK);
  await waitFor("one pi seat to start a turn with the role request", () => [ann, ben].some((s) => s.received.some((c) => c.includes(TASK))));
  const first = ann.received.some((c) => c.includes(TASK)) ? ann : ben;
  const other = first === ann ? ben : ann;
  await sleep(ACK_WAIT_MS * 3);
  nc = await connect({ servers });
  const jsm = await jetstreamManager(nc);
  const held = await jsm.consumers.info(`TASK_${space}`, `svc_${ROLE}`);
  check("the other holder is never handed the request while the first one's turn runs",
    !other.received.some((c) => c.includes(TASK)), other.received);
  check("the role consumer redelivers nothing during a turn three ack waits long",
    held.num_redelivered === 0 && held.num_ack_pending === 1 && held.delivered.consumer_seq === 1,
    { redelivered: held.num_redelivered, ackPending: held.num_ack_pending, delivered: held.delivered.consumer_seq });

  console.log("\n2. the finished turn commits the request");
  first.endTurn();
  let done = await jsm.consumers.info(`TASK_${space}`, `svc_${ROLE}`);
  for (let i = 0; i < 50 && done.num_ack_pending !== 0; i++) { await sleep(100); done = await jsm.consumers.info(`TASK_${space}`, `svc_${ROLE}`); }
  const stream = await jsm.streams.info(`TASK_${space}`);
  check("the completed turn acknowledges the request and the work queue drops it",
    done.num_ack_pending === 0 && stream.state.messages === 0 && done.delivered.consumer_seq === 1,
    { ackPending: done.num_ack_pending, messages: stream.state.messages, delivered: done.delivered.consumer_seq });
  check("the other holder still never saw it", !other.received.some((c) => c.includes(TASK)), other.received);

  console.log("\n3. an awake idle seat with a lost steer drains its queue when a DM arrives");
  cal.state.swallow = true;
  const queuedLogStart = lifecycleLogs.length;
  await op.unicast("local.cal", "IDLE_LOST_13295");
  await waitFor("the idle seat to hold the lost steer", () => /steer queued/.test(cal.driver.reason ?? ""));
  const queuedLogs = lifecycleLogs.slice(queuedLogStart);
  const queuedDispatch = queuedLogs.find((entry) => entry.event === "batch_dispatch");
  const queuedHold = queuedLogs.find((entry) => entry.event === "batch_hold");
  check("queued-steer hold logs its stable batch ID and safe reason",
    Boolean(queuedDispatch?.batchId && queuedHold?.batchId === queuedDispatch.batchId && queuedHold.reason === "steer_queued"),
    queuedLogs);
  check("the held reason is reduced to its safe reason code",
    queuedLogs.every((entry) => entry.fields.every((field) => ["event", "batchId", "batchIds", "reason"].includes(field))),
    queuedLogs);
  cal.state.swallow = false;
  const idleBefore = lastAutomatic(cal);
  await op.unicast("local.cal", "IDLE_FRESH_13295");
  let idleOk = true;
  await waitFor("one turn carrying both queued DMs", () => sent(cal, "IDLE_LOST_13295", "IDLE_FRESH_13295"), PROMPT_MS).catch(() => { idleOk = false; });
  check("an awake idle seat hands every queued automatic delivery to the session in one turn, inside the bound",
    idleOk, cal.received);
  await sleep(100);

  cal.endTurn();
  await waitFor("the idle turn to commit", () => cal.mesh.inboxCount("automatic") === 0, PROMPT_MS).catch(() => {});
  check("the idle seat's automatic queue empties and lastAutomaticDrainedAt moves",
    cal.mesh.inboxCount("automatic") === 0 && lastAutomatic(cal) > idleBefore,
    { automaticCount: cal.mesh.inboxCount("automatic"), lastAutomaticDrainedAt: cal.mesh.lastAutomaticDrainedAt, idleBefore });

  const recoveryLogs = lifecycleLogs.slice(queuedLogStart);
  const recoveryDispatch = recoveryLogs.filter((entry) => entry.event === "batch_dispatch").at(-1);
  check("recovered batch starts, confirms, and settles with its stable ID",
    Boolean(recoveryDispatch?.batchId && recoveryLogs.some((entry) => entry.event === "batch_start" && entry.batchId === recoveryDispatch.batchId) &&
      recoveryLogs.some((entry) => entry.event === "batch_confirm" && entry.batchId === recoveryDispatch.batchId) &&
      recoveryLogs.some((entry) => entry.event === "batch_settle" && entry.batchId === recoveryDispatch.batchId)),
    recoveryLogs);

  console.log("\n4. an aborted turn with a retained steer drains everything in the user's next turn");
  cal.state.swallow = true;
  cal.userTurn();
  const abortLogStart = lifecycleLogs.length;
  await op.unicast("local.cal", "ABORT_LOST_13295");
  await waitFor("the mid-turn steer to be dispatched", () => sent(cal, "ABORT_LOST_13295"));
  cal.abortTurn();
  const abortLogs = lifecycleLogs.slice(abortLogStart);
  const abortDispatch = abortLogs.find((entry) => entry.event === "batch_dispatch");
  const abortEnd = abortLogs.find((entry) => entry.event === "agent_end");
  check("aborted turn logs its batch ID, end association, and safe reason",
    Boolean(abortDispatch?.batchId && abortEnd?.reason === "aborted" && abortEnd.batchIds?.includes(abortDispatch.batchId)),
    abortLogs);
  check("the abort holds the retained delivery", /aborted/.test(cal.driver.reason ?? ""), cal.driver.reason);
  const statusTools: Array<{ name: string; execute: (_id: string, params: unknown) => Promise<{ content: Array<{ text: string }> }> }> = [];
  const statusApi = { registerTool: (definition: (typeof statusTools)[number]) => statusTools.push(definition) } as unknown as ExtensionAPI;
  registerCotalTools(statusApi, cal.mesh, cal.mesh.config, cal.driver);
  const statusTool = statusTools.find((tool) => tool.name === "cotal_connection_status");
  if (!statusTool) throw new Error("Pi status tool was not registered");
  const statusBefore = await statusTool.execute("status", {});
  const heldStatus = JSON.parse(statusBefore.content[0]?.text ?? "null") as Record<string, unknown>;
  check("held status reports the Pi hold, one unconfirmed batch, and process/session start times",
    heldStatus.heldReason === cal.driver.reason && heldStatus.unconfirmedBatchCount === 1 &&
      typeof heldStatus.processStartedAt === "string" && typeof heldStatus.sessionStartedAt === "string",
    heldStatus);
  check("reading held status leaves the automatic queue and hold unchanged",
    cal.mesh.inboxCount("automatic") === 1 && cal.driver.state === "held" && cal.driver.reason === heldStatus.heldReason,
    { automaticCount: cal.mesh.inboxCount("automatic"), state: cal.driver.state, reason: cal.driver.reason });
  await op.unicast("local.cal", "ABORT_FRESH_13295");
  await waitFor("the fresh DM to queue", () => cal.mesh.peekInbox("automatic").some((i) => i.text.includes("ABORT_FRESH_13295")));
  check("the abort policy stands: new traffic does not auto-replay while held",
    !cal.received.some((c) => c.includes("ABORT_FRESH_13295")), cal.received);
  cal.state.swallow = false;
  const abortBefore = lastAutomatic(cal);
  cal.userTurn();
  let abortOk = true;
  await waitFor("the user's turn to carry both retained DMs", () => sent(cal, "ABORT_LOST_13295", "ABORT_FRESH_13295"), PROMPT_MS).catch(() => { abortOk = false; });
  check("the user's next turn carries the never-started retained steer and the fresh DM", abortOk, cal.received);

  await sleep(100);
  cal.endTurn();
  await waitFor("the continuation to commit", () => cal.mesh.inboxCount("automatic") === 0, PROMPT_MS).catch(() => {});
  check("after the continuation the automatic queue empties and lastAutomaticDrainedAt moves",
    cal.mesh.inboxCount("automatic") === 0 && lastAutomatic(cal) > abortBefore,
    { automaticCount: cal.mesh.inboxCount("automatic"), lastAutomaticDrainedAt: cal.mesh.lastAutomaticDrainedAt, abortBefore });

  console.log("\n5. provider error ends a turn with a retained delivery");
  cal.state.swallow = true;
  const errorLogStart = lifecycleLogs.length;
  await op.unicast("local.cal", "ERROR_TURN_19880");
  await waitFor("the error turn steer to be dispatched", () => sent(cal, "ERROR_TURN_19880"));
  cal.errorTurn();
  const errorLogs = lifecycleLogs.slice(errorLogStart);
  const errorDispatch = errorLogs.find((entry) => entry.event === "batch_dispatch");
  const errorBatchId = errorDispatch?.batchId;
  const errorStart = errorBatchId
    ? errorLogs.find((entry) => entry.event === "agent_start" && entry.batchIds?.includes(errorBatchId))
    : undefined;
  const errorEnd = errorBatchId
    ? errorLogs.find((entry) => entry.event === "agent_end" && entry.batchIds?.includes(errorBatchId))
    : undefined;
  const errorHold = errorBatchId
    ? errorLogs.find((entry) => entry.event === "batch_hold" && entry.batchId === errorBatchId)
    : undefined;
  check("provider error logs its stable batch ID and safe lifecycle reasons",
    Boolean(errorBatchId && errorStart?.batchIds?.includes(errorBatchId) &&
      errorEnd?.reason === "error" && errorEnd.batchIds?.includes(errorBatchId) && errorHold?.reason === "turn_incomplete"),
    errorLogs);
  check("provider error retains its delivery for a later clean turn",
    cal.driver.state === "held" && cal.mesh.inboxCount("automatic") === 1, cal.driver.status);
  check("provider response failure logs only its batch ID",
    errorLogs.some((entry) => entry.event === "batch_provider_error" && entry.batchId === errorBatchId), errorLogs);
  cal.startQueuedSteer();
  await sleep(100);
  cal.endTurn();
  await waitFor("the error-held delivery to commit", () => cal.mesh.inboxCount("automatic") === 0, PROMPT_MS);
  cal.state.swallow = false;
  check("a clean later turn commits the error-held delivery", cal.mesh.inboxCount("automatic") === 0, cal.mesh.inboxCount());

  console.log("\n6. a busy seat's DM reaches the session by the next boundary despite an unsurfaced steer");
  await op.unicast("local.cal", "BUSY_TURN_13295");
  await waitFor("the busy turn to start", () => sent(cal, "BUSY_TURN_13295"));
  await sleep(100);
  cal.state.swallow = true;
  await op.unicast("local.cal", "BUSY_LOST_13295");
  await waitFor("the mid-turn steer to be held", () => /steer queued/.test(cal.driver.reason ?? ""));
  await op.unicast("local.cal", "BUSY_FRESH_13295");
  await waitFor("the mid-turn DM to queue", () => cal.mesh.peekInbox("automatic").some((i) => i.text.includes("BUSY_FRESH_13295")));
  cal.state.swallow = false;
  cal.endTurn();
  // The boundary commits BUSY_TURN itself, so progress is measured from after it.
  const busyBefore = lastAutomatic(cal);
  let busyOk = true;
  await waitFor("the boundary to dispatch the held DMs", () => sent(cal, "BUSY_LOST_13295", "BUSY_FRESH_13295"), PROMPT_MS).catch(() => { busyOk = false; });
  check("the DM sent mid-turn reaches the session at the next boundary with the unsurfaced steer", busyOk, cal.received);
  await sleep(100);
  cal.endTurn();
  await waitFor("the recovered turn to commit", () => cal.mesh.inboxCount("automatic") === 0, PROMPT_MS).catch(() => {});
  check("after confirmation the automatic queue empties and lastAutomaticDrainedAt moves",
    cal.mesh.inboxCount("automatic") === 0 && lastAutomatic(cal) > busyBefore,
    { automaticCount: cal.mesh.inboxCount("automatic"), lastAutomaticDrainedAt: cal.mesh.lastAutomaticDrainedAt, busyBefore });
  check("no DM was committed twice or left behind", cal.mesh.inboxCount() === 0, cal.mesh.peekInbox());

  console.log(`\nPI ROLE HOLD SMOKE OK (${pass} passed, 0 failed)`);
} finally {
  await ann.driver.quit(); await ben.driver.quit(); await cal.driver.quit();
  await ann.mesh.stop().catch(() => {}); await ben.mesh.stop().catch(() => {}); await cal.mesh.stop().catch(() => {});
  await op.stop().catch(() => {});
  await nc?.close().catch(() => {});
  srv.kill("SIGKILL");
  await sleep(200);
  rmSync(dir, { recursive: true, force: true });
  releaseBroker();
}
process.exit(0);
