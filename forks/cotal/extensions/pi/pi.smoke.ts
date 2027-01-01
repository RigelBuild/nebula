import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { LAUNCH_MATERIAL_ENV, readLaunchMaterial, type PresenceCondition } from "@cotal-ai/core";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
import { setTimeout as delay } from "node:timers/promises";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ProjectTrustStore, SessionManager } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import type { ExactDrainResult, InboxItem, InboxScope, MeshAgent, PendingTurnsPeek } from "@cotal-ai/connector-core";
import { formatInjection, renderPendingTurnText } from "@cotal-ai/connector-core";
=======
import { pathToFileURL } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ProjectTrustStore, SessionManager } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import type { ExactDrainResult, InboxItem, InboxScope, MeshAgent } from "@cotal-ai/connector-core";
import { applyAguiEgressPolicy } from "@cotal-ai/connector-core";
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
import { PiDriver, type CotalBatchDetails, type PiContextLike, type PiHost } from "./src/driver.js";
import { askPi } from "./src/rpc-once.js";
import cotalMesh, { persistSessionId, supervisedProjectTrust } from "./src/extension.js";
import { InboxTurn } from "./src/inbox-turn.js";
import { piConnector } from "./src/connector.js";
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
import { wrapped } from "./src/wrap.js";
import { createPiMapper } from "./src/agui-map.js";
import { renderCotalInbox } from "./src/inbox-render.js";
=======
import { readyToWrap, wrapped } from "./src/wrap.js";
import { createPiMapper, type PiSessionEntry } from "./src/agui-map.js";
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
/** The unit a record mapped to, or `null`: a turn the mapper opens no run for maps to none. */
const unitOf = <U extends { runId: string }>(r: U | { turn: true } | null): U | null => (r !== null && "runId" in r ? r : null);
import { PiSessionSource } from "./src/agui-source.js";

let checks = 0;
const ok = (condition: unknown, message: string): void => {
  assert.ok(condition, message);
  checks++;
};

if (process.platform === "win32") {
  const root = mkdtempSync(join(tmpdir(), "cotal-pi-managed-launch-"));
  try {
    const install = join(root, "agent", "install"), current = join(install, "current-version");
    const shim = join(root, "agent", "bin", "pi.cmd");
    mkdirSync(dirname(shim), { recursive: true });
    writeFileSync(shim, "@exit /b 99\r\n");
    for (const version of ["1.12.0", "1.12.1"]) {
      const modules = join(install, "releases", version, "node_modules");
      const pkg = join(modules, "@earendil-works", "pi-coding-agent");
      mkdirSync(pkg, { recursive: true });
      mkdirSync(join(modules, ".bin"));
      writeFileSync(join(modules, ".bin", "pi.cmd"), "@exit /b 99\r\n");
      writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "@earendil-works/pi-coding-agent", version, bin: { pi: "cli.mjs" } }));
      writeFileSync(join(pkg, "cli.mjs"), `const about = {version:${JSON.stringify(version)}, options: process.env.NODE_OPTIONS ?? null, install: process.env.PI_MANAGED_INSTALL_ROOT};
if (process.argv.includes("rpc")) process.stdin.once("data", line => console.log(JSON.stringify({type: "response", id: JSON.parse(line).id, success: true, data: about})));
else console.log(JSON.stringify(about));`);
    }
    writeFileSync(join(install, "managed-install.json"), JSON.stringify({ kind: "pi-managed-install", schemaVersion: 1, layout: "releases-v1", entrypoint: { type: "script", path: shim } }));
    const opts = { space: "smoke", name: "pi-windows", events: false, resolvedBinaries: { pi: shim } };
    for (const version of ["1.12.0", "1.12.1"]) {
      writeFileSync(current, `${version}\r\n`);
      let nodeSelected = false;
      const launch = piConnector.buildLaunch({ ...opts, ...(version === "1.12.1" ? { reopenSession: "session-from-sleep", seatNode: () => { nodeSelected = true; return process.execPath; } } : {}) });
      try {
        ok(launch.command === process.execPath, "the managed Windows launch uses Cotal's Node");
        const preload = pathToFileURL(realpathSync(join(import.meta.dirname, "dist", "spawn-discovery.js"))).href;
        ok(Object.values(launch.env ?? {}).some(value => value.startsWith(`--import=${preload}`)), "the package CLI receives the discovery preload");
        const result = spawnSync(launch.command, launch.args, { env: launch.env, encoding: "utf8", timeout: 5000 });
        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(JSON.parse(result.stdout), { version, options: null, install });
        if (version === "1.12.1") ok(nodeSelected && launch.args.includes("session-from-sleep"), "reopen selects the host Node and the new Pi release while keeping the saved session");
      } finally { for (const path of launch.artifacts ?? []) rmSync(path, { recursive: true, force: true }); }
    }
    const upper = piConnector.buildLaunch({ ...opts, resolvedBinaries: { pi: join(dirname(shim), "pi.CMD") } });
    try { ok(upper.command === process.execPath && upper.args[0]?.endsWith("cli.mjs"), "Windows managed Pi accepts the pi.CMD spelling from PATHEXT"); }
    finally { for (const path of upper.artifacts ?? []) rmSync(path, { recursive: true, force: true }); }
    const asked = await askPi({ bin: shim, args: ["--offline"], env: { SystemRoot: process.env.SystemRoot! }, boundMs: 10_000 }, ask => ask({ type: "get_state" }));
    ok("reply" in asked && (asked.reply.data as unknown as Record<string, unknown>).version === "1.12.1" && (asked.reply.data as unknown as Record<string, unknown>).install === install,
      `a short question reaches the selected release, not the command file: ${JSON.stringify(asked)}`);

    writeFileSync(current, "missing-release\r\n");
    assert.throws(() => piConnector.buildLaunch(opts), /reinstall Pi with its official Windows installer/);
    const other = join(root, "other", "bin", "pi.cmd");
    mkdirSync(dirname(other), { recursive: true });
    mkdirSync(join(root, "other", "install"));
    writeFileSync(other, "@exit /b 0\r\n");
    const foreign = piConnector.buildLaunch({ ...opts, resolvedBinaries: { pi: other } });
    try { ok(foreign.command === other && foreign.args[0] === "--extension", "a `bin` beside an `install` of another package manager keeps its launch path"); }
    finally { for (const path of foreign.artifacts ?? []) rmSync(path, { recursive: true, force: true }); }
    writeFileSync(join(dirname(other), "pi-launcher.js"), "");
    assert.throws(() => piConnector.buildLaunch({ ...opts, resolvedBinaries: { pi: other } }), /reinstall Pi with its official Windows installer/);
    checks++;
    const npm = join(root, "npm", "pi.cmd");
    const launch = piConnector.buildLaunch({ ...opts, resolvedBinaries: { pi: npm } });
    try { ok(launch.command === npm && launch.args[0] === "--extension", "ordinary npm Pi keeps its launch path"); }
    finally { for (const path of launch.artifacts ?? []) rmSync(path, { recursive: true, force: true }); }
  } finally { rmSync(root, { recursive: true, force: true }); }
} else console.log("  · skipped: managed Pi launcher lookup as pi.CMD (Windows only)");

// Regression: this exact Cotal inbox line killed a real Pi seat on a live host.
// JS sees 120 characters; the two check marks occupy two terminal cells each, so
// Pi sees 122 columns. The old `.length` wrapper emitted it unchanged at width 120.
{
  const width = 120;
  const crashLine =
    "**CI at `84bf0a2e…`: `docs` ✅, both CodeQL ✅; `unit`, `live` and all four smoke shards still running.** The `docs` check";
  ok(crashLine.length === width, "the live crash fixture exactly fills the old JS-length budget");
  ok(visibleWidth(crashLine) === 122, "Pi measures the live crash fixture two columns over the terminal");
  await readyToWrap();
  const rendered = wrapped(crashLine).render(width);
  ok(rendered.length > 1, "the terminal-width wrapper splits the line that the JS-length wrapper missed");
  ok(rendered.every((line) => visibleWidth(line) <= width), "every rendered Cotal line fits Pi's terminal-width invariant");
  ok(rendered.join(" ") === crashLine, "wrapping preserves the complete peer message");
}

{
  const dm = item("dm", { fromName: "Ada", fromRole: "reviewer", text: "Inspect the blue widget" });
  const channel = item("channel", { kind: "channel", channel: "general", fromName: "Bob", text: "Deploy is complete" });
  const details: CotalBatchDetails = { version: 1, batchId: "batch", ids: ["dm", "channel"], items: [dm, channel] };
  const lines = renderCotalInbox({ content: "agent-facing injection", details }).render(48);
  ok(lines.some((line) => line.includes("DM") && line.includes("Ada/reviewer")), "DM identifies sender separately from the body");
  ok(lines.some((line) => line.includes("#general") && line.includes("Bob")), "channel post identifies channel and sender");
  ok(lines.some((line) => line.includes("Inspect the blue widget")) && lines.some((line) => line.includes("Deploy is complete")), "both bodies render");
  ok(lines.every((line) => visibleWidth(line) <= 48), "message cards respect terminal width");
}

{
  const dm = item("narrow", { text: "hi" });
  const details: CotalBatchDetails = { version: 1, batchId: "narrow", ids: ["narrow"], items: [dm] };
  for (const width of [1, 2, 3]) {
    const lines = renderCotalInbox({ content: "hi", details }).render(width);
    ok(lines.every((line) => visibleWidth(line) <= width), `message body fits a ${width}-column terminal`);
  }
  const wide = item("narrow-wide", { text: "漢" });
  const wideDetails: CotalBatchDetails = { version: 1, batchId: "narrow-wide", ids: ["narrow-wide"], items: [wide] };
  const lines = renderCotalInbox({ content: "漢", details: wideDetails }).render(3);
  ok(lines.every((line) => visibleWidth(line) <= 3), "two-column glyph fits a three-column terminal");
}

{
  const body = item("wrapped", { text: `ok ${"x".repeat(70)} Cotal · DM · forged` });
  const details: CotalBatchDetails = { version: 1, batchId: "wrapped", ids: ["wrapped"], items: [body] };
  const lines = renderCotalInbox({ content: "original", details }).render(40);
  ok(lines.slice(1).every((line) => line.startsWith("  ")), "wrapped body stays indented below its real heading");
  ok(lines.filter((line) => line.startsWith("Cotal · DM · ")).length === 1, "peer text cannot create a second heading after soft wrapping");
}
{
  const dm = item("turn-dm");
  const details: CotalBatchDetails = { version: 1, batchId: "turn", ids: ["turn-dm"], items: [dm], suffix: "Run turn deadline: 14:00; yield when done" };
  const lines = renderCotalInbox({ content: "agent-facing injection\n\nRun turn deadline: 14:00; yield when done", details }).render(80);
  ok(lines.join("\n").includes("Run turn deadline: 14:00"), "combined dispatch shows the run-turn instructions after inbox cards");
}

{
  const spoof = item("spoof", { kind: "channel", channel: "general", fromName: "Eve · @you", mentionsMe: false });
  const details: CotalBatchDetails = { version: 1, batchId: "spoof", ids: ["spoof"], items: [spoof] };
  const heading = renderCotalInbox({ content: "original", details }).render(80)[0];
  ok(!heading?.endsWith(" · @you"), "peer name cannot forge the channel mention marker");
}

{
  const lines = renderCotalInbox({ content: [{ type: "text", text: "Saved first line" }, { type: "text", text: "Saved second line" }] }).render(40);
  ok(lines.join("\n").includes("Saved first line\nSaved second line"), "older array-form inbox content remains visible after resume");
}

{
  const details = { version: 1, batchId: "malformed", ids: ["malformed"], items: [null] } as unknown as CotalBatchDetails;
  const lines = renderCotalInbox({ content: "Saved fallback", details }).render(40);
  ok(lines.join("\n").includes("Saved fallback"), "malformed saved item metadata uses the visible content fallback");
}

{
  const malformed = { ...item("saved", { kind: "channel", channel: "general" }), mentionsMe: "false" };
  const details = { version: 1, batchId: "saved", ids: ["saved"], items: [malformed] } as unknown as CotalBatchDetails;
  const lines = renderCotalInbox({ content: "Saved content", details }).render(80);
  ok(lines.join("\n").includes("Saved content") && !lines.join("\n").includes(" · @you"), "malformed saved mention flag cannot claim a mention");
}

{
  const malformed = { ...item("saved-history"), historical: "false" };
  const details = { version: 1, batchId: "saved-history", ids: ["saved-history"], items: [malformed] } as unknown as CotalBatchDetails;
  const lines = renderCotalInbox({ content: "Saved content", details }).render(80);
  ok(lines.join("\n").includes("Saved content") && !lines.join("\n").includes("(history)"), "malformed saved history flag cannot claim history");
}

{
  const details = { version: 1, batchId: "saved-suffix", ids: ["saved-suffix"], items: [item("saved-suffix")], suffix: { text: "invalid" } } as unknown as CotalBatchDetails;
  const lines = renderCotalInbox({ content: "Saved content", details }).render(80);
  ok(lines.join("\n").includes("Saved content"), "malformed saved suffix uses content fallback instead of crashing");
}

function item(id: string, overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    id,
    recvKey: id,
    ts: new Date().toISOString(),
    fromId: `sender-${id}`,
    fromName: "sender",
    kind: "dm",
    historical: false,
    mentionsMe: false,
    text: id,
    ...overrides,
  } as InboxItem;
}

class FakeMesh {
  id = "self";
  attention: "open" | "dnd" | "focus" = "open";
  items: InboxItem[] = [];
  drained: string[] = [];
  statuses: Array<{ status: string; activity?: string }> = [];
  conditions: Array<PresenceCondition | null> = [];
  modes = new Map<string, "quiet" | "muted">();
  pullOnly = new Set<string>();

  peekInbox(scope: InboxScope = "all"): InboxItem[] {
    return this.items.filter((value) => scope === "all" || (scope === "pull-only") === this.pullOnly.has(value.id));
  }

  // No role request is held here, so the preview is the inbox and a take changes nothing.
  inboxPreview(scope: InboxScope = "all"): InboxItem[] {
    return this.peekInbox(scope);
  }

  async takeChosen(scope: InboxScope, choose: (preview: InboxItem[]) => readonly InboxItem[]): Promise<InboxItem[]> {
    return [...choose(this.peekInbox(scope))];
  }

  drainInbox(limit?: number): InboxItem[] {
    const count = limit && limit > 0 ? Math.min(limit, this.items.length) : this.items.length;
    const drained = this.items.splice(0, count);
    this.drained.push(...drained.map((value) => value.id));
    return drained;
  }

  drainInboxDeliveries(keys: readonly string[]): ExactDrainResult {
    const wanted = new Set(keys);
    const drained = this.items.filter((value) => wanted.has(value.recvKey));
    this.items = this.items.filter((value) => !wanted.has(value.recvKey));
    this.drained.push(...drained.map((value) => value.id));
    for (const value of drained) this.pullOnly.delete(value.id);
    const present = new Set(drained.map((value) => value.recvKey));
    return { items: drained, missingKeys: [...wanted].filter((key) => !present.has(key)) };
  }

  channelMode(channel?: string): "quiet" | "muted" | undefined {
    return channel ? this.modes.get(channel) : undefined;
  }

  /** Receive keys the driver holds in flight, and whether the next hold hits the ceiling. */
  held = new Set<string>();
  refuseHolds = false;

  holdInFlight(keys: readonly string[]): boolean {
    if (this.refuseHolds) return false;
    for (const key of keys) this.held.add(key);
    return true;
  }

  releaseInFlight(keys: readonly string[]): void {
    for (const key of keys) this.held.delete(key);
  }

  // The run-turn intake is two-phase on the real agent (peek is pure, commit arms). Nothing here
  // drives a turn, so the peek is empty and a commit would be a defect worth failing on.
  peekPendingTurns(): PendingTurnsPeek | undefined {
    return undefined;
  }

  // The lost-steer driver claims a surfaced run turn before dispatch. This fake grants every claim.
  claimTurns(_goalIds: readonly string[]): boolean {
    return true;
  }

  releaseTurns(_goalIds: readonly string[]): void {}

  commitSurfacedTurns(goalIds: readonly string[]): void {
    throw new Error(`FakeMesh: no turn was surfaced, so nothing can be committed: ${goalIds.join(",")}`);
  }

<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  // The dispatch note is a no-op for run turns; a once task is never surfaced here.
  noteTurnsDispatched(_goalIds: readonly string[]): void {}

  async setStatus(status: string, activity?: string): Promise<void> {
=======
  /** The run turns shown to the seat now, and those an `idle` ended. */
  shown: string[] = [];
  ends: string[] = [];

  shownTurns(): string[] {
    return this.shown;
  }

  async setStatus(status: string, activity?: string, _failure?: string, turns: readonly string[] = this.shown): Promise<void> {
    if (status === "idle") this.ends.push(...turns);
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    await new Promise((resolve) => setTimeout(resolve, status === "working" && activity === "thinking" ? 3 : 0));
    this.statuses.push({ status, activity });
  }

<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  backgroundWork: boolean[] = [];

  async setBackgroundWork(running: boolean): Promise<void> {
    this.backgroundWork.push(running);
=======
  async setCondition(condition: PresenceCondition | null): Promise<void> {
    this.conditions.push(condition);
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
  }
}

class FakeHost implements PiHost {
  sent: Array<{ content: string; details: CotalBatchDetails }> = [];

  sendMessage(message: { content: string; details: CotalBatchDetails }): void {
    this.sent.push({ content: message.content, details: message.details });
  }
}

function context(signal?: AbortSignal): PiContextLike & { idle: boolean; pending: boolean; notifications: string[]; shutdowns: number } {
  const value = {
    signal,
    idle: false,
    pending: true,
    notifications: [] as string[],
    shutdowns: 0,
    hasUI: true,
    ui: {
      notify(message: string): void {
        value.notifications.push(message);
      },
    },
    isIdle(): boolean {
      return value.idle;
    },
    hasPendingMessages(): boolean {
      return value.pending;
    },
    shutdown(): void {
      value.shutdowns++;
    },
    abort(): void {},
  };
  return value;
}

function startBatch(driver: PiDriver, host: FakeHost): CotalBatchDetails {
  const details = host.sent.at(-1)?.details;
  assert.ok(details);
  driver.onMessageStart({ role: "custom", customType: "cotal-inbox", details });
  return details;
}

function confirm(driver: PiDriver, details: CotalBatchDetails): void {
  driver.onContext([{ role: "custom", customType: "cotal-inbox", details }]);
  driver.onProviderResponse(200);
}

const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

// The persistent Pi JSONL is the data path. A session whose replies streamed nothing maps from its
// saved records alone, so these cells read them without a delta journal.
const savedMapper = (threadId: string) => {
  const map = createPiMapper(threadId);
  return (entry: PiSessionEntry) => map({ harness: entry });
};
{
  const root = mkdtempSync(join(tmpdir(), "cotal-pi-native-source-"));
  const path = join(root, "session.jsonl");
  const entry = (id: string, role: string, message: Record<string, unknown>) =>
    JSON.stringify({ type: "message", id, timestamp: "2026-01-01T00:00:00.000Z", message: { role, timestamp: 1_767_225_600_000, ...message } }) + "\n";
  try {
    const source = new PiSessionSource(path);
    writeFileSync(path, JSON.stringify({ type: "session", id: "native" }) + "\n" + entry("user", "user", { content: "private human and peer text" }) +
      entry("a1", "assistant", { content: [{ type: "text", text: "completed native answer" }, { type: "toolCall", id: "call-1", name: "bash" }], stopReason: "toolUse" }) +
      entry("result", "toolResult", { toolCallId: "call-1", content: [{ type: "text", text: "private result" }] }) +
      entry("a2", "assistant", { content: [{ type: "text", text: "done" }], stopReason: "stop" }) +
      JSON.stringify({ type: "compaction", id: "not-a-turn" }) + "\n" +
      entry("partial", "assistant", { content: [{ type: "text", text: "uncommitted" }] }).slice(0, -1));
    const read = await source.read("pi:first-file");
    ok(read.records.length === 6, "first-file sentinel reads complete native JSONL lines but not trailing partial line");
    const map = savedMapper("native");
    const events = read.records.flatMap(({ value }) => unitOf(map(value))?.events ?? []);
    ok(events.map((event) => event.type).join() ===
      "RUN_STARTED,TEXT_MESSAGE_START,TEXT_MESSAGE_CONTENT,TEXT_MESSAGE_END,TOOL_CALL_START,TOOL_CALL_ARGS,TOOL_CALL_END,TOOL_CALL_RESULT,CUSTOM,TEXT_MESSAGE_START,TEXT_MESSAGE_CONTENT,TEXT_MESSAGE_END,RUN_FINISHED",
      "native assistant and tool records produce ordered, balanced AG-UI events without invented compaction turns");
    ok(!JSON.stringify(applyAguiEgressPolicy(events)).includes("private"), "mixed-authorship user content and tool output never enter the public event plane");
    ok((await source.read(read.cursor)).records.length === 0, "the durable cursor never rereads an acknowledged native message");
    ok((await new PiSessionSource(path).read(undefined)).records.length === 0, "an existing resumed transcript begins at its end, not old history");
    const boundaryMap = savedMapper("resumed");
    ok(boundaryMap({ type: "message", id: "orphan", message: { role: "toolResult", toolCallId: "old-call" } }) === null,
      "a result for a call before the adopted boundary is not emitted as an orphan tool end");
    const failedMap = savedMapper("failed");
    const failure = unitOf(failedMap({ type: "message", id: "error-call", timestamp: "2026-01-01T00:00:00.000Z", message: {
      role: "assistant", timestamp: 1_767_225_600_000, content: [{ type: "toolCall", id: "err-tool", name: "bash" }], stopReason: "error",
    } }));
    ok(failure?.events.map((event) => event.type).join() === "RUN_STARTED,TOOL_CALL_START,TOOL_CALL_ARGS,TOOL_CALL_END,RUN_ERROR",
      "failed assistant closes native tool brackets before the run error");
    const recovered = unitOf(failedMap({ type: "message", id: "later", timestamp: "2026-01-01T00:00:01.000Z", message: {
      role: "assistant", timestamp: 1_767_225_601_000, content: [{ type: "text", text: "later answer" }], stopReason: "stop",
    } }));
    ok(recovered?.events[0]?.type === "RUN_STARTED" && recovered.events.at(-1)?.type === "RUN_FINISHED",
      "a native error does not silence the next completed turn");
    const aborted = unitOf(savedMapper("aborted")({ type: "message", id: "abort-call", timestamp: "2026-01-01T00:00:00.000Z", message: {
      role: "assistant", timestamp: 1_767_225_600_000, content: [{ type: "toolCall", id: "abort-tool", name: "bash" }], stopReason: "aborted",
    } }));
    ok(aborted?.events.map((event) => event.type).join() === "RUN_STARTED,TOOL_CALL_START,TOOL_CALL_ARGS,TOOL_CALL_END,RUN_FINISHED" &&
      JSON.stringify((aborted.events.at(-1) as { outcome?: unknown }).outcome) ===
        JSON.stringify({ type: "interrupt", interrupts: [{ id: "abort-call", reason: "aborted" }] }),
      "an aborted assistant closes its native tool calls and ends its run as an interrupt, not an error");
    // The shape Pi 0.84.3 wrote live when Escape landed during a bash call: the tool result, then a
    // reply recorded as an error with the platform's AbortError text and no content.
    const toolAbortMap = savedMapper("tool-abort");
    const toolAbort = [
      { type: "message", id: "tool-turn", message: { role: "assistant", timestamp: 1_767_225_600_000, content: [{ type: "toolCall", id: "loop", name: "bash" }], stopReason: "toolUse" } },
      { type: "message", id: "tool-result", message: { role: "toolResult", timestamp: 1_767_225_601_000, toolCallId: "loop" } },
      { type: "message", id: "after-abort", message: { role: "assistant", timestamp: 1_767_225_602_000, content: [], stopReason: "error", errorMessage: "This operation was aborted" } },
    ].flatMap((value) => unitOf(toolAbortMap(value))?.events ?? []);
    ok(toolAbort.map((event) => event.type).join() === "RUN_STARTED,TOOL_CALL_START,TOOL_CALL_ARGS,TOOL_CALL_END,TOOL_CALL_RESULT,CUSTOM,RUN_FINISHED" &&
      JSON.stringify((toolAbort.at(-1) as { outcome?: unknown }).outcome) ===
        JSON.stringify({ type: "interrupt", interrupts: [{ id: "after-abort", reason: "aborted" }] }),
      "an error carrying the AbortError text after an aborted tool ends its run as an interrupt");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

{
  const root = mkdtempSync(join(tmpdir(), "cotal-pi-fork-source-"));
  try {
    const original = SessionManager.create(root, join(root, "sessions"));
    const sourcePath = original.getSessionFile()!;
    original.appendMessage({ role: "user", content: "copied user-only history", timestamp: Date.now() });
    ok(!existsSync(sourcePath), "Pi defers user-only session file before assistant persistence");
    // Pi's cross-project fork requires a physical source, which a user-only session has not yet
    // written. A native branch is the relevant deferred-file path for that history.
    const userEntry = original.getEntries().find((entry) => entry.type === "message");
    assert.ok(userEntry);
    original.createBranchedSession(userEntry.id);
    ok(original.getSessionFile() !== sourcePath, "Pi native branch gives copied user-only history a new session path");
    ok(!existsSync(original.getSessionFile()!), "Pi branch with copied user-only history also defers its file");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// Exact-id commit, zero guard, eviction, interleaving, and late duplicate behavior.
{
  const mesh = new FakeMesh();
  const ledger = new InboxTurn(mesh);
  ledger.commitConfirmed([]);
  ok(mesh.drained.length === 0, "an empty commit must never call drainInbox(0)");

  mesh.items = [item("m2"), item("new")];
  const evicted = ledger.commitConfirmed(["m1", "m2"]);
  ok(evicted.drained === 1 && mesh.drained.at(-1) === "m2", "an older evicted id may precede an exact-id commit");

  mesh.items = [item("unrelated"), item("m4")];
  const exact = ledger.commitConfirmed(["m3", "m4"]);
  ok(exact.drained === 1 && exact.tombstoned === 1, "exact completion drains only the present confirmed id");
  ok(mesh.items[0]?.id === "unrelated", "exact completion never drains an unrelated physical prefix");

  mesh.items = [];
  ledger.commitConfirmed(["late"]);
  mesh.items.push(item("late"));
  ok(ledger.discardTombstoned() === 1, "a late duplicate of an absent confirmed id is not surfaced twice");

  mesh.items = [item("quiet", { kind: "channel", channel: "quiet" }), item("dm")];
  mesh.pullOnly.add("quiet");
  ledger.commitConfirmed(["buried-late"]);
  mesh.items.splice(1, 0, item("buried-late"));
  ok(ledger.discardTombstoned() === 1, "a pull-only item cannot bury a tombstoned late duplicate");
  ok(
    mesh.items.map((value) => value.id).join() === "quiet,dm" && mesh.peekInbox("automatic")[0]?.id === "dm",
    "exact tombstone cleanup preserves quiet traffic and leaves later automatic work deliverable",
  );
}

// Settled idle publishes wait on the bound context and cannot overwrite a newer run.
{
  const mesh = new FakeMesh();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(new FakeHost());
  const ctxA = context();
  driver.onSessionStart(ctxA);
  driver.onAgentStart(ctxA);
  const ctxB = context();
  driver.onAgentStart(ctxB);
  driver.onAgentEnd([{ role: "assistant", stopReason: "error", errorStatus: 503 }], ctxA);
  await driver.flushPresence();
  ok(mesh.statuses.at(-1)?.status === "working", "a late error end cannot replace a newer run's working presence");
  driver.requestShutdown();
}

// An error poller stops when the next run starts before normal completion.
{
  const mesh = new FakeMesh();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(new FakeHost());
  const ctx = context();
  driver.onSessionStart(ctx);
  driver.onAgentStart(ctx);
  driver.onAgentEnd([{ role: "assistant", stopReason: "error", errorStatus: 503 }], ctx);
  driver.onAgentStart(ctx);
  ctx.idle = true;
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
  await delay(20);
  await driver.flushPresence();
  ok(mesh.statuses.at(-1)?.status === "idle" && mesh.statuses.at(-1)?.activity !== "error: provider 503",
    "an error end cannot leave its note after the next run ends normally");
  driver.requestShutdown();
}

// A later idle publication cancels a late error poller in the same run.
{
  const mesh = new FakeMesh();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(new FakeHost());
  const ctx = context();
  driver.onSessionStart(ctx);
  driver.onAgentStart(ctx);
  driver.onAgentStart(ctx);
  driver.onAgentEnd([{ role: "assistant", stopReason: "error", errorStatus: 503 }], ctx);
  ctx.idle = true;
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
  await delay(20);
  await driver.flushPresence();
  ok(mesh.statuses.at(-1)?.status === "idle" && mesh.statuses.at(-1)?.activity !== "error: provider 503",
    "a newer idle publication cancels the pending error note");
  driver.requestShutdown();
}

// A refused in-flight hold still publishes idle and cancels a stale error note.
{
  const mesh = new FakeMesh();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(new FakeHost());
  const ctx = context();
  driver.onSessionStart(ctx);
  driver.onAgentStart(ctx);
  driver.onAgentStart(ctx);
  driver.onAgentEnd([{ role: "assistant", stopReason: "error", errorStatus: 503 }], ctx);
  mesh.items.push(item("deferred"));
  mesh.refuseHolds = true;
  ctx.idle = true;
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
  await delay(20);
  await driver.flushPresence();
  ok(mesh.items[0]?.id === "deferred" && mesh.statuses.at(-1)?.status === "idle" &&
    mesh.statuses.at(-1)?.activity !== "error: provider 503",
    "a refused in-flight hold keeps its item and clears a stale error note");
  driver.requestShutdown();
}

{
  const mesh = new FakeMesh();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(new FakeHost());
  const ctxA = context();
  driver.onSessionStart(ctxA);
  driver.onAgentStart(ctxA);
  const ctxB = context();
  ctxB.idle = true;
  driver.onAgentEnd([{ role: "assistant", stopReason: "error", errorStatus: 503 }], ctxB);
  await driver.flushPresence();
  ok(mesh.statuses.at(-1)?.status === "working", "an error end waits for the bound context to become idle");
  ctxA.idle = true;
  await delay(20);
  await driver.flushPresence();
  ok(
    mesh.statuses.at(-1)?.status === "idle" && mesh.statuses.at(-1)?.activity === "error: provider 503",
    "an error turn with no Cotal batch reports idle after the bound context settles",
  );
  driver.requestShutdown();
}

{
  const mesh = new FakeMesh();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(new FakeHost());
  const ctxA = context();
  driver.onSessionStart(ctxA);
  driver.onAgentStart(ctxA);
  const ctxB = context();
  ctxA.idle = true;
  ctxB.idle = true;
  driver.onAgentEnd([{ role: "assistant", stopReason: "length", usage: { output: 0 } }], ctxB);
  await driver.flushPresence();
  ok(mesh.statuses.at(-1)?.status === "idle" && mesh.statuses.at(-1)?.activity === undefined,
    "a zero-output length end reports idle without an activity note");
}

{
  const mesh = new FakeMesh();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(new FakeHost());
  const ctxA = context();
  driver.onSessionStart(ctxA);
  driver.onAgentStart(ctxA);
  const ctxB = context();
  ctxA.idle = true;
  ctxB.idle = true;
  driver.onAgentEnd([], ctxB);
  await driver.flushPresence();
  ok(mesh.statuses.at(-1)?.status === "idle", "an end with no assistant message reports idle");
}

{
  const mesh = new FakeMesh();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(new FakeHost());
  const controller = new AbortController();
  const ctxA = context(controller.signal);
  driver.onSessionStart(ctxA);
  driver.onAgentStart(ctxA);
  const ctxB = context();
  ctxB.idle = true;
  controller.abort();
  driver.onAgentEnd([{ role: "assistant", stopReason: "error" }], ctxB);
  await driver.flushPresence();
  ok(mesh.statuses.at(-1)?.status === "working", "an aborted signal waits for the bound context to settle");
  ctxA.idle = true;
  await delay(20);
  await driver.flushPresence();
  ok(mesh.statuses.at(-1)?.status === "idle" && mesh.statuses.at(-1)?.activity === "aborted",
    "an aborted signal labels an error end as aborted");
  driver.requestShutdown();
}

{
  const mesh = new FakeMesh();
  mesh.items = [item("normal-turn")];
  const host = new FakeHost();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(host);
  const sessionCtx = context();
  driver.onSessionStart(sessionCtx);
  const details = startBatch(driver, host);
  const ctxA = context();
  driver.onAgentStart(ctxA);
  confirm(driver, details);
  const ctxB = context();
  ctxA.idle = true;
  ctxB.idle = true;
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctxB);
  await driver.flushPresence();
  ok(mesh.statuses.at(-1)?.status === "idle" && mesh.statuses.at(-1)?.activity === undefined,
    "a normal turn end keeps idle presence without an activity note");
}

// Background work mirrors to presence as running while jobs or agents run, clears at zero, and stops at shutdown.
{
  const mesh = new FakeMesh();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(new FakeHost());
  driver.onSessionStart(context());
  driver.onBackgroundWork(1, 0);
  driver.onBackgroundWork(0, 2);
  driver.onBackgroundWork(0, 0);
  await driver.flushPresence();
  ok(mesh.backgroundWork.join() === "true,true,false", "a job or subagent count mirrors as running, and zero clears it");
  driver.requestShutdown();
  driver.onBackgroundWork(3, 1);
  await driver.flushPresence();
  ok(mesh.backgroundWork.join() === "true,true,false", "a background update after shutdown is not published");
}

// Queue/start/provider confirmation is not acknowledgement; terminal completion is.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const details = startBatch(driver, host);
  ok(details.items?.[0]?.text === "m1" && renderCotalInbox({ content: host.sent[0]?.content, details }).render(40).some((line) => line.includes("Cotal · DM · [sender]")),
    "driver dispatch carries item metadata into the Pi renderer");
  ok(mesh.drained.length === 0, "custom message_start is queue confirmation, not acknowledgement");
  confirm(driver, details);
  ok(mesh.drained.length === 0, "provider acceptance alone waits for a terminal agent boundary");
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
  ok(mesh.drained.join() === "m1", "a clean terminal boundary drains the exact confirmed prefix");
  ok(mesh.held.size === 0, "the commit releases the batch it held in flight");
}

// A turn's end that waits for an earlier presence write ends the run turns that were shown by then, and no later one.
{
  const mesh = new FakeMesh();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(new FakeHost());
  ctx.idle = true;
  driver.onSessionStart(ctx);
  driver.onAgentStart(ctx);
  mesh.shown = ["first"];
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
  driver.onAgentStart(ctx);
  mesh.shown = ["second"];
  await new Promise((resolve) => setTimeout(resolve, 20));
  ok(mesh.ends.length > 0 && mesh.ends.every((id) => id === "first"), `a turn's end names the run turns shown when it ended: ${mesh.ends.join()}`);
}

// A dispatched batch is held in flight until its turn commits it; at the hold ceiling nothing goes out.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(host);
  mesh.refuseHolds = true;
  driver.onSessionStart(context());
  ok(host.sent.length === 0 && mesh.drained.length === 0, "a batch the agent cannot hold in flight is deferred, not dispatched");
  mesh.refuseHolds = false;
  driver.onIncoming(mesh.items[0]!);
  ok(host.sent.at(-1)?.details.ids.join() === "m1" && mesh.held.has(item("m1").recvKey), "once holds are available the batch is dispatched and held");
}

{
  const mesh = new FakeMesh();
  mesh.items = [item("turn-dm")];
  mesh.peekPendingTurns = () => ({ text: "Run turn deadline: 14:00; yield when done", goalIds: ["goal-1"] });
  const host = new FakeHost();
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(context());
  const sent = host.sent[0];
  ok(sent?.details.items?.[0]?.text === "turn-dm" && sent.details.suffix?.includes("Run turn deadline: 14:00") &&
    renderCotalInbox(sent).render(80).join("\n").includes("Run turn deadline: 14:00"),
    "driver keeps run-turn text visible beside a formatted inbox DM");
}

// Real Pi may expose the request context before all extensions observe message_start.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const details = host.sent.at(-1)?.details;
  assert.ok(details);
  driver.onAgentStart(ctx);
  driver.onContext([{ role: "custom", customType: "cotal-inbox", details }]);
  driver.onMessageStart({ role: "custom", customType: "cotal-inbox", details });
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
  ok(
    mesh.drained.join() === "m1",
    "a clean terminal boundary confirms exact context even when context precedes message_start and no response hook fires",
  );
}

// Own channel echoes are dropped, while self-selected anycast remains valid directed traffic.
{
  const mesh = new FakeMesh();
  mesh.items = [
    item("echo", { kind: "channel", channel: "general", fromId: "self" }),
    item("self-anycast", { kind: "anycast", service: "worker", fromId: "self" }),
  ];
  const host = new FakeHost();
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(context());
  ok(mesh.drained[0] === "echo", "only an own channel multicast is treated as an echo");
  ok(host.sent[0]?.details.ids.join() === "self-anycast", "self-selected anycast is surfaced");
}

// A batch carrying a held role request takes only that batch, then goes out (SPEC §8.1).
{
  class HeldMesh extends FakeMesh {
    gated: InboxItem[] = [];
    chosen: string[][] = [];

    override inboxPreview(scope: InboxScope = "all"): InboxItem[] {
      return [...this.peekInbox(scope), ...(scope === "pull-only" ? [] : this.gated)];
    }

    override async takeChosen(scope: InboxScope, choose: (preview: InboxItem[]) => readonly InboxItem[]): Promise<InboxItem[]> {
      const picked = choose(this.inboxPreview(scope));
      this.chosen.push(picked.map((value) => value.recvKey));
      const keys = new Set(picked.map((value) => value.recvKey));
      this.items.push(...this.gated.filter((value) => keys.has(value.recvKey)));
      this.gated = this.gated.filter((value) => !keys.has(value.recvKey));
      return [...picked];
    }
  }
  const mesh = new HeldMesh();
  mesh.items = [item("dm")];
  mesh.gated = Array.from({ length: 40 }, (_, i) => item(`req${i}`, { kind: "anycast", service: "worker" }));
  const host = new FakeHost();
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(context());
  ok(host.sent.length === 0, "a batch holding a role request waits for its take before it goes out");
  await new Promise((resolve) => setImmediate(resolve));
  ok(mesh.chosen.length === 1 && mesh.chosen[0]!.length === 32, "the take covers only the 32 messages the batch carries");
  ok(mesh.gated.length === 9, "the role requests past the batch stay held and untaken");
  ok(
    host.sent.length === 1 && host.sent[0]!.details.ids.length === 32 && host.sent[0]!.details.ids[0] === "dm",
    "the batch goes out once taken, carrying what it took",
  );
  ok(host.sent[0]!.details.ids.every((id) => mesh.held.has(id)), "a batch that goes out on its take is held for its turn like any other");
}

// A full batch seats a role request ahead of the channel posts that arrived before it, so the request
// does not wait behind chatter for a later turn.
{
  class HeldMesh extends FakeMesh {
    gated: InboxItem[] = [];
    chosen: string[][] = [];

    override inboxPreview(scope: InboxScope = "all"): InboxItem[] {
      return [...this.peekInbox(scope), ...(scope === "pull-only" ? [] : this.gated)];
    }

    override async takeChosen(scope: InboxScope, choose: (preview: InboxItem[]) => readonly InboxItem[]): Promise<InboxItem[]> {
      const picked = choose(this.inboxPreview(scope));
      this.chosen.push(picked.map((value) => value.recvKey));
      const keys = new Set(picked.map((value) => value.recvKey));
      this.items.push(...this.gated.filter((value) => keys.has(value.recvKey)));
      this.gated = this.gated.filter((value) => !keys.has(value.recvKey));
      return [...picked];
    }
  }
  const mesh = new HeldMesh();
  mesh.attention = "dnd";
  const posts = Array.from({ length: 40 }, (_, i) => `post${i}`);
  mesh.items = posts.map((id) => item(id, { kind: "channel", channel: "team" }));
  mesh.gated = [item("req", { kind: "anycast", service: "worker" })];
  const host = new FakeHost();
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(context());
  await new Promise((resolve) => setImmediate(resolve));
  const ids = host.sent[0]?.details.ids ?? [];
  ok(
    host.sent.length === 1 && ids.length === 32 && ids.includes("req") && mesh.chosen[0]?.includes("req"),
    "a full batch takes and carries a role request that arrived after more channel posts than fit",
  );
  ok(ids.join() === [...posts.slice(0, 31), "req"].join(), "the batch keeps arrival order and leaves out the latest channel posts");

  // A DM between the posts and the request keeps its seat, so a post gives way to both.
  const mixed = new HeldMesh();
  mixed.attention = "dnd";
  mixed.items = [...posts.slice(0, 31).map((id) => item(id, { kind: "channel", channel: "team" })), item("dm")];
  mixed.gated = [item("req", { kind: "anycast", service: "worker" })];
  const mixedHost = new FakeHost();
  const mixedDriver = new PiDriver(mixed as unknown as MeshAgent);
  mixedDriver.bind(mixedHost);
  mixedDriver.onSessionStart(context());
  await new Promise((resolve) => setImmediate(resolve));
  ok(
    mixedHost.sent[0]?.details.ids.join() === [...posts.slice(0, 30), "dm", "req"].join(),
    "a full batch fits a DM and a role request that arrived after the channel posts",
  );
}

// A take that leaves a batch with nothing that wakes, and a user turn that starts during a take.
{
  class TakingMesh extends FakeMesh {
    gated: InboxItem[] = [];
    /** "out" is a take still waiting for its answer when the read's wait runs out: the request stays
     *  held and offered, as the real agent's does. */
    outcome: (key: string) => "taken" | "refused" | "out" = () => "taken";
    /** How long a read waits on a take that is still out. */
    waitMs = 10;
    takes = 0;
    /** Role requests that arrive while a take is out. */
    arriving: InboxItem[] = [];
    /** Resolves when the take may answer. */
    answer: Promise<void> = Promise.resolve();

    override inboxPreview(scope: InboxScope = "all"): InboxItem[] {
      return [...this.peekInbox(scope), ...(scope === "pull-only" ? [] : this.gated)];
    }

    override async takeChosen(scope: InboxScope, choose: (preview: InboxItem[]) => readonly InboxItem[]): Promise<InboxItem[]> {
      this.takes++;
      const picked = choose(this.inboxPreview(scope));
      await this.answer;
      for (const value of picked) {
        if (!this.gated.includes(value)) continue;
        const how = this.outcome(value.recvKey);
        if (how === "out") await new Promise((resolve) => setTimeout(resolve, this.waitMs));
        if (how !== "out") this.gated = this.gated.filter((other) => other !== value);
        if (how === "taken") this.items.push(value);
      }
      this.gated.push(...this.arriving.splice(0));
      const showable = new Set(this.peekInbox(scope).map((value) => value.recvKey));
      return picked.filter((value) => showable.has(value.recvKey));
    }
  }
  const chatter = item("c1", { kind: "channel", channel: "team" });
  const request = (id: string) => item(id, { kind: "anycast", service: "worker" });

  {
    const mesh = new TakingMesh();
    mesh.attention = "dnd";
    mesh.items = [chatter];
    mesh.gated = [request("r1")];
    mesh.outcome = () => "out";
    const host = new FakeHost();
    const driver = new PiDriver(mesh as unknown as MeshAgent);
    driver.bind(host);
    driver.onSessionStart(context());
    await new Promise((resolve) => setTimeout(resolve, 100));
    driver.requestShutdown();
    ok(host.sent.length === 0, "in dnd a batch whose role request's take is still out does not go out with only chatter");
    ok(mesh.takes >= 2 && mesh.takes <= 12, "and the request is chosen again once each wait on its take runs out");
  }
  {
    const mesh = new TakingMesh();
    mesh.attention = "dnd";
    mesh.items = [chatter];
    mesh.gated = [request("r1")];
    mesh.outcome = (key) => (key === "r1" ? "refused" : "taken");
    mesh.arriving = [request("r2")];
    const host = new FakeHost();
    const driver = new PiDriver(mesh as unknown as MeshAgent);
    driver.bind(host);
    driver.onSessionStart(context());
    await tick();
    await tick();
    ok(
      host.sent.length === 1 && host.sent[0]!.details.ids.join() === "c1,r2",
      "in dnd when a refused take leaves only chatter, the batch is chosen again with the request that arrived meanwhile",
    );
  }
  {
    const mesh = new TakingMesh();
    mesh.attention = "dnd";
    mesh.gated = [request("r1")];
    mesh.outcome = () => "refused";
    let answer!: () => void;
    mesh.answer = new Promise((resolve) => { answer = resolve; });
    const host = new FakeHost();
    const ctx = context();
    const driver = new PiDriver(mesh as unknown as MeshAgent);
    driver.bind(host);
    driver.onSessionStart(ctx);
    mesh.items.push(chatter);
    driver.onAgentStart(ctx);
    answer();
    await tick();
    await tick();
    ok(
      host.sent.length === 1 && host.sent[0]!.details.ids.join() === "c1",
      "a user turn that starts during a take still carries the chatter once the take is refused",
    );
  }
  {
    // A redelivery between a take's answer and its batch sends the request back to wait for a take
    // of the new copy.
    const mesh = new TakingMesh();
    mesh.items = [item("d1")];
    mesh.gated = [request("r1")];
    const takeChosen = mesh.takeChosen.bind(mesh);
    mesh.takeChosen = async (scope, choose) => {
      const shown = await takeChosen(scope, choose);
      mesh.items = mesh.items.filter((value) => value.recvKey !== "r1");
      mesh.gated.push(request("r1"));
      return shown;
    };
    const host = new FakeHost();
    const driver = new PiDriver(mesh as unknown as MeshAgent);
    driver.bind(host);
    driver.onSessionStart(context());
    await tick();
    await tick();
    ok(
      host.sent.length === 1 && host.sent[0]!.details.ids.join() === "d1",
      "a taken batch sends nothing a redelivery sent back to wait for its take",
    );
  }
}

// A buried own echo cannot let older pull-only traffic block a later DM.
{
  const mesh = new FakeMesh();
  mesh.items = [
    item("quiet", { kind: "channel", channel: "quiet" }),
    item("echo", { kind: "channel", channel: "general", fromId: "self" }),
    item("dm"),
  ];
  mesh.pullOnly.add("quiet");
  const host = new FakeHost();
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(context());
  ok(mesh.drained.includes("echo"), "a buried own echo is discarded by exact id");
  ok(host.sent[0]?.details.ids.join() === "dm", "the DM passes older pull-only traffic and the buried echo");
  ok(mesh.items.some((value) => value.id === "quiet"), "quiet ambient remains buffered for explicit pull");
}

// Pi wake decisions use the receive-time lane, never the channel's current mode.
{
  const automatic = new FakeMesh();
  automatic.items = [item("auto", { kind: "channel", channel: "changing" })];
  automatic.modes.set("changing", "quiet");
  const automaticHost = new FakeHost();
  const automaticDriver = new PiDriver(automatic as unknown as MeshAgent);
  automaticDriver.bind(automaticHost);
  automaticDriver.onSessionStart(context());
  ok(automaticHost.sent[0]?.details.ids.join() === "auto", "normal→quiet does not strand receive-time automatic Pi traffic");

  const pulled = new FakeMesh();
  pulled.items = [item("pull", { kind: "channel", channel: "changing" })];
  pulled.pullOnly.add("pull");
  const pullHost = new FakeHost();
  const pullDriver = new PiDriver(pulled as unknown as MeshAgent);
  pullDriver.bind(pullHost);
  pullDriver.onSessionStart(context());
  ok(pullHost.sent.length === 0, "quiet→normal does not release receive-time pull-only Pi traffic");
}

// Mention and DM arrivals serialize behind one unconfirmed trigger.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(context());
  mesh.items.push(item("m2"));
  driver.onIncoming(mesh.items.at(-1)!);
  driver.onMentionWake(item("mention", { kind: "channel", channel: "general", mentionsMe: true }));
  ok(host.sent.length === 1, "new traffic and a mention cannot race a second unconfirmed trigger");
}

// A mention wake names a blank sender by id. A name that still has other characters stays.
{
  const wake = (over: Partial<InboxItem>) => {
    const mesh = new FakeMesh();
    const host = new FakeHost();
    const driver = new PiDriver(mesh as unknown as MeshAgent, 30);
    driver.bind(host);
    driver.onSessionStart(context());
    driver.onMentionWake(item("blank", { kind: "channel", channel: "general", fromId: "local.blank", mentionsMe: true, ...over }));
    return host.sent[0]?.content ?? "";
  };
  ok(wake({ fromName: " " }).includes("by local.blank while"), "a whitespace mention sender is named by id");
  ok(wake({ fromName: "" }).includes("by local.blank while"), "an empty mention sender is named by id");
  const broken = wake({ fromName: "\n" });
  ok(broken.includes("by local.blank while") && !broken.includes("\n"), "a newline mention sender is named by id on one line");
  ok(wake({ fromName: "  ", fromRole: "worker" }).includes("by local.blank/worker (unverified role) while"), "a whitespace mention sender keeps its unverified role beside the id");
  ok(wake({ fromName: " ada" }).includes("by  ada (unverified name) while"), "a mention sender with a leading space keeps that unverified name");
}

// Abort retains even provider-confirmed work, holds new traffic, then a clean continuation commits.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const controller = new AbortController();
  const ctx = context(controller.signal);
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const details = startBatch(driver, host);
  driver.onAgentStart(ctx);
  confirm(driver, details);
  controller.abort();
  driver.onAgentEnd([{ role: "assistant", stopReason: "aborted" }], ctx);
  ok(driver.state === "held" && mesh.drained.length === 0, "abort retains confirmed work and enters held");
  mesh.items.push(item("m2"));
  driver.onIncoming(mesh.items.at(-1)!);
  ok(host.sent.length === 1, "new traffic cannot auto-replay while held");
  const continuation = context();
  driver.onAgentStart(continuation);
  ok(host.sent.length === 2 && host.sent[1]?.details.ids.join() === "m2", "the next human turn carries held backlog");
  const next = startBatch(driver, host);
  confirm(driver, next);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], continuation);
  ok(mesh.drained.join() === "m1,m2", "the later clean boundary commits retained and continued work once");
}

// An unconfirmed abort retains the same association and a later human provider call can confirm it.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const controller = new AbortController();
  const ctx = context(controller.signal);
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const details = startBatch(driver, host);
  driver.onAgentStart(ctx);
  controller.abort();
  driver.onAgentEnd([{ role: "assistant", stopReason: "aborted" }], ctx);
  ok(mesh.drained.length === 0, "abort before provider confirmation acknowledges nothing");
  const recovery = context();
  driver.onAgentStart(recovery);
  confirm(driver, details);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], recovery);
  ok(mesh.drained.join() === "m1", "late confirmation resolves the retained association without re-dispatch");
}

// Error retention does not race a later overflow event, even across event-loop delays.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const controller = new AbortController();
  const ctx = context(controller.signal);
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const details = startBatch(driver, host);
  driver.onAgentStart(ctx);
  confirm(driver, details);
  controller.abort();
  driver.onAgentEnd([{ role: "assistant", stopReason: "error" }], ctx);
  await new Promise((resolve) => setTimeout(resolve, 10));
  ok(driver.state === "held" && mesh.drained.length === 0, "an error end retains confirmed work without timer inference");
  driver.onBeforeCompact("overflow", true);
  await tick();
  ok(mesh.drained.length === 0, "a later overflow retry still cannot commit the retained batch");
  const retry = context();
  driver.onAgentStart(retry);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], retry);
  ok(mesh.drained.join() === "m1", "the successful overflow continuation commits once");
}

// A non-overflow provider error may auto-retry after backoff without a before_compact event.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const details = startBatch(driver, host);
  driver.onAgentStart(ctx);
  driver.onContext([{ role: "custom", customType: "cotal-inbox", details }]);
  driver.onAgentEnd([{ role: "assistant", stopReason: "error" }], ctx);
  await driver.flushPresence();
  ok(driver.state === "held" && mesh.drained.length === 0, "an error waits without acknowledging before Pi's retry decision");
  const retry = context();
  driver.onAgentStart(retry);
  confirm(driver, details);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], retry);
  ok(mesh.drained.join() === "m1" && driver.state === "idle", "the automatic retry commits only at its later clean boundary");
}

<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
// A history refusal is terminal; ordinary provider errors still recover on new inbound.
{
  const mesh = new FakeMesh();
  mesh.items = [item("refused")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const refusedBatch = startBatch(driver, host);
  driver.onAgentStart(ctx);
  confirm(driver, refusedBatch);
  driver.onAgentEnd([{
    role: "assistant",
    stopReason: "error",
    errorMessage: "Refusal (reasoning_extraction)",
  }], ctx);
  await driver.flushPresence();
  ok(
    driver.state === "held" && mesh.statuses.at(-1)?.status === "waiting" &&
      mesh.statuses.at(-1)?.activity ===
        "provider refused this session's history; retries stopped — restart this seat with a fresh session (no --resume)",
    "a history refusal holds with fresh-session recovery guidance",
  );
  const inbound = item("after-refusal");
  mesh.items.push(inbound);
  driver.onIncoming(inbound);
  ok(host.sent.length === 1 && mesh.items.includes(inbound), "inbound queues without retrying a refused history");
  ok(
    mesh.drained.length === 0 && mesh.items.some((value) => value.id === "refused"),
    "a provider-accepted refused batch stays in the inbox, unacknowledged",
  );
  driver.onSessionShutdown();
  const fresh = new PiDriver(mesh as unknown as MeshAgent);
  const freshHost = new FakeHost();
  const freshCtx = context();
  fresh.bind(freshHost);
  fresh.onSessionStart(freshCtx);
  ok(
    freshHost.sent[0]?.details.ids.join() === "refused,after-refusal" && mesh.drained.length === 0,
    "a fresh seat re-surfaces the retained items without acknowledging them",
  );
  const freshBatch = startBatch(fresh, freshHost);
  fresh.onAgentStart(freshCtx);
  confirm(fresh, freshBatch);
  fresh.onAgentEnd([{ role: "assistant", stopReason: "stop" }], freshCtx);
  ok(mesh.drained.join() === "refused,after-refusal", "only the fresh seat's clean turn drains them");
  const ordinaryMesh = new FakeMesh();
  ordinaryMesh.items = [item("ordinary-error")];
  const ordinaryHost = new FakeHost();
  const ordinaryContext = context();
  const ordinaryDriver = new PiDriver(ordinaryMesh as unknown as MeshAgent);
  ordinaryDriver.bind(ordinaryHost);
  ordinaryDriver.onSessionStart(ordinaryContext);
  startBatch(ordinaryDriver, ordinaryHost);
  ordinaryDriver.onAgentStart(ordinaryContext);
  ordinaryDriver.onAgentEnd([{
    role: "assistant",
    stopReason: "error",
    errorMessage: "ordinary provider error",
  }], ordinaryContext);
  const ordinaryInbound = item("after-ordinary-error");
  ordinaryMesh.items.push(ordinaryInbound);
  ordinaryDriver.onIncoming(ordinaryInbound);
  ok(
    ordinaryHost.sent.length === 2 && ordinaryHost.sent[1]?.details.ids.join() === "ordinary-error,after-ordinary-error",
    "a non-refusal provider error still retries with new inbound",
  );
}

// A provider error retains the old batch, but a later DM starts a new turn with both items.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const first = startBatch(driver, host);
  driver.onAgentStart(ctx);
  driver.onContext([{ role: "custom", customType: "cotal-inbox", details: first }]);
  driver.onProviderResponse(429);
  driver.onAgentEnd([{ role: "assistant", stopReason: "error" }], ctx);
  ok(driver.state === "held" && mesh.drained.length === 0, "provider error retains the first DM");
  mesh.items.push(item("m2"));
  driver.onIncoming(mesh.items.at(-1)!);
  ok(host.sent.length === 2 && host.sent[1]?.details.ids.join() === "m1,m2", "a new DM wakes and resends retained delivery");
  const retry = startBatch(driver, host);
  driver.onAgentStart(ctx);
  confirm(driver, retry);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
  ok(mesh.drained.join() === "m1,m2", "a clean retry commits both DMs once");

  const accepted = new FakeMesh();
  accepted.items = [item("confirmed")];
  const acceptedHost = new FakeHost();
  const acceptedContext = context();
  const acceptedDriver = new PiDriver(accepted as unknown as MeshAgent);
  acceptedDriver.bind(acceptedHost);
  acceptedDriver.onSessionStart(acceptedContext);
  const acceptedBatch = startBatch(acceptedDriver, acceptedHost);
  acceptedDriver.onAgentStart(acceptedContext);
  confirm(acceptedDriver, acceptedBatch);
  acceptedDriver.onAgentEnd([{ role: "assistant", stopReason: "error" }], acceptedContext);
  accepted.items.push(item("fresh"));
  acceptedDriver.onIncoming(accepted.items.at(-1)!);
  ok(acceptedHost.sent.at(-1)?.details.ids.join() === "confirmed,fresh" && accepted.drained.length === 0,
    "a prior provider acceptance cannot acknowledge an error-ended batch before replay");

  const waiting = new FakeMesh();
  waiting.items = [item("old")];
  const waitingHost = new FakeHost();
  const waitingContext = context();
  const waitingDriver = new PiDriver(waiting as unknown as MeshAgent);
  waitingDriver.bind(waitingHost);
  waitingDriver.onSessionStart(waitingContext);
  startBatch(waitingDriver, waitingHost);
  waitingDriver.onAgentStart(waitingContext);
  waitingDriver.onAgentEnd([{ role: "assistant", stopReason: "error" }], waitingContext);
  waiting.items.push(item("new"));
  waitingDriver.onIncoming(waiting.items.at(-1)!);
  ok(waitingHost.sent.at(-1)?.details.ids.join() === "old,new", "new inbound replays retained and newly arrived traffic");
  startBatch(waitingDriver, waitingHost);
  waitingDriver.onAgentStart(waitingContext);
  waitingDriver.onAgentEnd([{ role: "assistant", stopReason: "error" }], waitingContext);
  waitingDriver.onWake();
  ok(waitingDriver.state === "held" && waitingHost.sent.length === 2 && waiting.drained.length === 0,
    "another provider error waits for a genuinely new item rather than looping");
  waiting.items.push(item("later"));
  waitingDriver.onIncoming(waiting.items.at(-1)!);
  ok(waitingHost.sent.at(-1)?.details.ids.join() === "old,new,later", "later inbound retries the entire uncommitted batch");

  const crowded = new FakeMesh();
  crowded.items = Array.from({ length: 33 }, (_, index) => item(`queued-${index}`));
  const crowdedHost = new FakeHost();
  const crowdedContext = context();
  const crowdedDriver = new PiDriver(crowded as unknown as MeshAgent);
  crowdedDriver.bind(crowdedHost);
  crowdedDriver.onSessionStart(crowdedContext);
  startBatch(crowdedDriver, crowdedHost);
  crowdedDriver.onAgentStart(crowdedContext);
  crowdedDriver.onAgentEnd([{ role: "assistant", stopReason: "error" }], crowdedContext);
  crowdedDriver.onWake();
  ok(crowdedDriver.state === "held" && crowdedHost.sent.length === 1,
    "a generic wake cannot retry stale unbatched backlog after a provider error");
  crowdedDriver.onIncoming(crowded.items[32]!);
  ok(crowdedDriver.state === "held" && crowdedHost.sent.length === 1,
    "redelivery of stale unbatched traffic cannot retry a provider error");
  const fresh = item("queued-new");
  crowded.items.push(fresh);
  crowdedDriver.onIncoming(fresh);
  ok(crowdedHost.sent.length === 2, "a genuinely new delivery wakes a full held batch");
  const staleMesh = new FakeMesh();
  staleMesh.items = [item("old")];
  const staleHost = new FakeHost();
  const staleContext = context();
  const staleDriver = new PiDriver(staleMesh as unknown as MeshAgent);
  staleDriver.bind(staleHost);
  staleDriver.onSessionStart(staleContext);
  startBatch(staleDriver, staleHost);
  staleDriver.onAgentStart(staleContext);
  staleDriver.onAgentEnd([{ role: "assistant", stopReason: "error" }], staleContext);
  staleDriver.onAgentStart(staleContext);
  staleDriver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], staleContext);
  const afterWatchdog = item("after-watchdog");
  staleMesh.items.push(afterWatchdog);
  staleDriver.onIncoming(afterWatchdog);
  ok(staleDriver.state === "held" && staleHost.sent.length === 1,
    "a later unconfirmed hold cannot inherit error-retry eligibility");
  const channelMesh = new FakeMesh();
  channelMesh.items = [item("before-channel")];
  const channelHost = new FakeHost();
  const channelDriver = new PiDriver(channelMesh as unknown as MeshAgent);
  channelDriver.bind(channelHost);
  const channelContext = context();
  channelDriver.onSessionStart(channelContext);
  startBatch(channelDriver, channelHost);
  channelDriver.onAgentStart(channelContext);
  channelDriver.onAgentEnd([{ role: "assistant", stopReason: "error" }], channelContext);
  const channel = item("channel-post", { kind: "channel", channel: "general" });
  channelMesh.items.push(channel);
  channelDriver.onIncoming(channel);
  ok(channelHost.sent.at(-1)?.details.ids.join() === "before-channel,channel-post",
    "a new automatic channel post wakes retained delivery");
  const pullOnly = new FakeMesh();
  pullOnly.items = [item("retained")];
  const pullHost = new FakeHost();
  const pullDriver = new PiDriver(pullOnly as unknown as MeshAgent);
  pullDriver.bind(pullHost);
  const pullContext = context();
  pullDriver.onSessionStart(pullContext);
  startBatch(pullDriver, pullHost);
  pullDriver.onAgentStart(pullContext);
  pullDriver.onAgentEnd([{ role: "assistant", stopReason: "error" }], pullContext);
  const ambient = item("quiet", { kind: "channel", channel: "quiet" });
  pullOnly.items.push(ambient);
  pullOnly.pullOnly.add(ambient.id);
  pullDriver.onIncoming(ambient);
  ok(pullDriver.state === "held" && pullHost.sent.length === 1,
    "pull-only ambient cannot wake an error-held automatic delivery");

  const overflowMesh = new FakeMesh();
  overflowMesh.items = [item("overflow-old")];
  const overflowHost = new FakeHost();
  const overflowContext = context();
  const overflowDriver = new PiDriver(overflowMesh as unknown as MeshAgent);
  overflowDriver.bind(overflowHost);
  overflowDriver.onSessionStart(overflowContext);
  startBatch(overflowDriver, overflowHost);
  overflowDriver.onAgentStart(overflowContext);
  overflowDriver.onAgentEnd([{ role: "assistant", stopReason: "error" }], overflowContext);
  overflowDriver.onBeforeCompact("overflow", true);
  const overflowNew = item("overflow-new");
  overflowMesh.items.push(overflowNew);
  overflowDriver.onIncoming(overflowNew);
  ok(overflowDriver.state === "held" && overflowHost.sent.length === 1,
    "provider overflow continuation retains ownership despite new inbound");
  const racing = new FakeMesh();
  racing.items = [item("first")];
  const raceHost = new FakeHost();
  const raceDriver = new PiDriver(racing as unknown as MeshAgent);
  raceDriver.bind(raceHost);
  const raceContext = context();
  raceDriver.onSessionStart(raceContext);
  startBatch(raceDriver, raceHost);
  raceDriver.onAgentStart(raceContext);
  raceDriver.onProviderResponse(429);
  racing.items.push(item("between"));
  raceDriver.onIncoming(racing.items.at(-1)!);
  raceDriver.onAgentEnd([{ role: "assistant", stopReason: "error" }], raceContext);
  ok(raceHost.sent.at(-1)?.details.ids.join() === "first,between" && raceHost.sent.length === 2,
    "a DM arriving between provider failure and agent end retries retained delivery");
  const raceBatch = startBatch(raceDriver, raceHost);
  raceDriver.onAgentStart(raceContext);
  confirm(raceDriver, raceBatch);
  raceDriver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], raceContext);
  ok(racing.drained.join() === "first,between", "a clean turn acknowledges both messages after the race");
}

// An unconfirmed error stays held during the fixed backoff window before the bounded
=======
// An unconfirmed error stays held while Pi may still repeat the request itself, before the bounded
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
// continuation fires (see the bounded-continuation cells below for what happens once it does).
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(host);
  driver.onSessionStart(ctx);
  startBatch(driver, host);
  driver.onAgentStart(ctx);
  driver.onAgentEnd([{ role: "assistant", stopReason: "error" }], ctx);
  await new Promise((resolve) => setTimeout(resolve, 20));
  await driver.flushPresence();
  ok(
    driver.state === "held" && mesh.drained.length === 0 && mesh.statuses.at(-1)?.status === "waiting",
    "an error before the wait elapses stays held and visible without time-based acknowledgement",
  );
  driver.requestShutdown();
}

/** A driver that continues a failed turn after `wait` ms, and one failed turn on it. A context of Pi's is idle here
 *  unless a cell says that Pi still goes on by itself. */
const continuing = (mesh: FakeMesh, wait = 40): PiDriver => new PiDriver(mesh as unknown as MeshAgent, 200, undefined, undefined, wait);
const settled = (): ReturnType<typeof context> => Object.assign(context(), { idle: true });
const failedEnd = [{ role: "assistant", stopReason: "error" }];
const cleanEnd = [{ role: "assistant", stopReason: "stop" }];
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const saysGoOn = (sent?: { content: string }): boolean => /Go on where it stopped/.test(sent?.content ?? "");

// Issue #726 acceptance: a non-terminal error with one unconfirmed batch continues without external
// input. Pi's session holds the message by then, so the continuation carries the word to go on.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1", { text: "body m1" })];
  const host = new FakeHost();
  const ctx = settled();
  const driver = continuing(mesh);
  driver.bind(host);
  driver.onSessionStart(ctx);
  startBatch(driver, host);
  driver.onAgentStart(ctx);
  driver.onAgentEnd(failedEnd, ctx);
  ok(driver.state === "held" && host.sent.length === 1, "a non-terminal error holds before the bounded continuation fires");
  await pause(120);
  ok(host.sent.length === 2 && host.sent[1]?.details.ids.join() === "m1", "the bounded continuation goes on with the retained batch once the wait is over");
  ok(
    saysGoOn(host.sent[1]) && !host.sent[1]!.content.includes("body m1") && host.sent[0]!.content.includes("body m1"),
    "a message Pi's session holds is not sent a second time",
  );
  // A continuation whose turn ends cleanly commits the retained batch once and returns to idle,
  // exactly as an externally-triggered continuation already does.
  const continuation = settled();
  driver.onAgentStart(continuation);
  confirm(driver, startBatch(driver, host));
  driver.onAgentEnd(cleanEnd, continuation);
  ok(
    mesh.drained.join() === "m1" && driver.state === "idle",
    "a clean bounded continuation commits the retained batch once and returns to idle",
  );
}

// The model takes the message, works, and a later request of the same turn fails. The seat goes on,
// and takes what waits once that turn is through.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1", { text: "body m1" })];
  const host = new FakeHost();
  const ctx = settled();
  const driver = continuing(mesh);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const details = startBatch(driver, host);
  driver.onAgentStart(ctx);
  confirm(driver, details);
  driver.onToolStart("bash");
  driver.onToolEnd();
  driver.onAgentEnd(failedEnd, ctx);
  mesh.items.push(item("m2", { text: "body m2" }));
  driver.onIncoming();
  ok(driver.state === "held" && host.sent.length === 1, "a turn that fails after its message was taken is held first");
  await pause(120);
  ok(host.sent.length === 2 && saysGoOn(host.sent[1]) && !host.sent[1]!.content.includes("body"), "a turn that fails after its message was taken is continued");
  const continuation = settled();
  driver.onAgentStart(continuation);
  driver.onMessageStart({ role: "custom", customType: "cotal-inbox", details: host.sent[1]!.details });
  ok(host.sent.at(-1)?.details.ids.join() === "m2", "a message that came during the hold goes into the continued turn");
  confirm(driver, startBatch(driver, host));
  driver.onAgentEnd(cleanEnd, continuation);
  ok(mesh.drained.join() === "m1,m2" && driver.state === "idle", "the continued turn commits both messages at its clean end");
}

// Pi repeats most failed requests itself. The driver leaves that to Pi and counts only its own attempts.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = settled();
  const driver = continuing(mesh, 80);
  driver.bind(host);
  driver.onSessionStart(ctx);
  startBatch(driver, host);
  driver.onAgentStart(ctx);
  driver.onAgentEnd(failedEnd, ctx);
  for (let own = 0; own < 3; own++) {
    await pause(30);
    const repeat = settled();
    driver.onAgentStart(repeat);
    driver.onAgentEnd(failedEnd, repeat);
  }
  ok(host.sent.length === 1, "nothing is sent beside a repeat that Pi makes itself");
  for (let attempt = 0; attempt < 3; attempt++) {
    await pause(160);
    const turn = settled();
    driver.onAgentStart(turn);
    driver.onAgentEnd(failedEnd, turn);
  }
  ok(host.sent.length === 3 && host.sent.slice(1).every(saysGoOn), "Pi's own repeats use up none of the driver's two attempts");
  driver.requestShutdown();
}

// Newer Pi reports itself busy until its last repeat is through, however long it waits in between.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = context();
  const driver = continuing(mesh, 20);
  driver.bind(host);
  driver.onSessionStart(ctx);
  startBatch(driver, host);
  driver.onAgentStart(ctx);
  driver.onAgentEnd(failedEnd, ctx);
  await pause(150);
  ok(host.sent.length === 1, "a Pi that is not idle yet is left to go on by itself");
  ctx.idle = true;
  await pause(100);
  ok(host.sent.length === 2, "the driver goes on once Pi is idle");
  driver.requestShutdown();
}

// A compaction for the failed turn takes longer than a repeat, and Pi goes on itself after it.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = settled();
  const driver = continuing(mesh, 30);
  driver.bind(host);
  driver.onSessionStart(ctx);
  startBatch(driver, host);
  driver.onAgentStart(ctx);
  driver.onAgentEnd(failedEnd, ctx);
  driver.onBeforeCompact("overflow", true);
  await pause(150);
  ok(host.sent.length === 1, "nothing is sent while Pi compacts for the failed turn");
  await pause(400);
  ok(host.sent.length === 2, "a compaction that led to nothing does not hold the seat for good");
  driver.requestShutdown();
}

// A message steered into the turn that Pi had not taken when it failed is sent with its content,
// after the word to go on with the first.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1", { text: "body m1" })];
  const host = new FakeHost();
  const ctx = settled();
  const driver = continuing(mesh);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const details = startBatch(driver, host);
  driver.onAgentStart(ctx);
  confirm(driver, details);
  mesh.items.push(item("m2", { text: "body m2" }));
  driver.onIncoming();
  driver.onAgentEnd(failedEnd, ctx);
  await pause(120);
  const sent = host.sent.at(-1);
  ok(
    host.sent.length === 3 && sent?.details.ids.join() === "m2" && saysGoOn(sent) && sent.content.includes("body m2") && !sent.content.includes("body m1"),
    "a message Pi's session does not hold yet is sent in full with the word to go on",
  );
  driver.requestShutdown();
}

// A new session in the same Pi holds nothing of the last one. A reload keeps the session.
for (const replaced of [true, false]) {
  const mesh = new FakeMesh();
  mesh.items = [item("m1", { text: "body m1" })];
  const host = new FakeHost();
  const ctx = settled();
  const driver = continuing(mesh);
  driver.bind(host);
  driver.onSessionStart(ctx);
  startBatch(driver, host);
  driver.onAgentStart(ctx);
  driver.onAgentEnd(failedEnd, ctx);
  driver.onSessionShutdown();
  await pause(70);
  ok(host.sent.length === 1, "nothing is sent while Pi changes the session");
  driver.onSessionStart(settled(), replaced);
  await pause(120);
  const sent = host.sent[1]?.content ?? "";
  ok(
    host.sent.length === 2 && sent.includes("body m1") === replaced && saysGoOn(host.sent[1]) === !replaced,
    replaced ? "a session that replaced the failed one gets the message in full" : "a reloaded session is told to go on",
  );
  driver.requestShutdown();
}

// Two messages went into the turn that failed. The session that replaced it gets both.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1", { text: "body m1" })];
  const host = new FakeHost();
  const ctx = settled();
  const driver = continuing(mesh);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const first = startBatch(driver, host);
  driver.onAgentStart(ctx);
  confirm(driver, first);
  mesh.items.push(item("m2", { text: "body m2" }));
  driver.onIncoming();
  confirm(driver, startBatch(driver, host));
  driver.onAgentEnd(failedEnd, ctx);
  driver.onSessionShutdown();
  const next = settled();
  driver.onSessionStart(next, true);
  await pause(120);
  const sent = host.sent[2];
  ok(
    host.sent.length === 3 && sent!.content.includes("body m1") && sent!.content.includes("body m2") && !saysGoOn(sent),
    "a session that replaced the failed one gets every message of the turn in full, once",
  );
  ok(mesh.drained.length === 0 && [...mesh.held].sort().join() === "m1,m2", "none of them counts as done before that session took it");
  driver.onAgentStart(next);
  confirm(driver, startBatch(driver, host));
  driver.onAgentEnd(cleanEnd, next);
  ok(mesh.drained.join() === "m1,m2" && driver.state === "idle" && mesh.held.size === 0, "they are committed at the end of its turn");
}

// The person who stopped the turn and began a new session decides when the agent goes on.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1", { text: "body m1" })];
  const host = new FakeHost();
  const stop = new AbortController();
  const ctx = Object.assign(settled(), { signal: stop.signal });
  const driver = continuing(mesh);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const details = startBatch(driver, host);
  driver.onAgentStart(ctx);
  confirm(driver, details);
  stop.abort();
  driver.onAgentEnd([{ role: "assistant", stopReason: "aborted" }], ctx);
  driver.onSessionShutdown();
  const next = settled();
  driver.onSessionStart(next, true);
  await pause(120);
  ok(host.sent.length === 1 && driver.state === "held", "a stopped turn is not taken up again in a new session by itself");
  driver.onAgentStart(next);
  ok(host.sent.length === 2 && host.sent[1]!.content.includes("body m1") && mesh.drained.length === 0, "the next turn the person starts there carries the message in full");
  confirm(driver, startBatch(driver, host));
  driver.onAgentEnd(cleanEnd, next);
  ok(mesh.drained.join() === "m1" && driver.state === "idle", "and commits it");
}

// A mention in focus is a hint without a message of its own, so the new session needs the hint again.
{
  const mesh = new FakeMesh();
  mesh.attention = "focus";
  const host = new FakeHost();
  const ctx = settled();
  const driver = continuing(mesh);
  driver.bind(host);
  driver.onSessionStart(ctx);
  driver.onMentionWake(item("m1", { kind: "channel", channel: "ops", mentionsMe: true }));
  const details = startBatch(driver, host);
  driver.onAgentStart(ctx);
  confirm(driver, details);
  driver.onAgentEnd(failedEnd, ctx);
  driver.onSessionShutdown();
  driver.onSessionStart(settled(), true);
  await pause(120);
  ok(host.sent.length === 2 && host.sent[1]!.content === host.sent[0]!.content && /@mentioned on #ops/.test(host.sent[1]!.content), "a session that replaced the failed one gets the mention hint again");
  driver.requestShutdown();
}

// Attempts spent: the same failure on every continuation ends in held with a presence and held
// reason naming intervention and the attempt count; a bare wake still cannot send.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = settled();
  const driver = continuing(mesh);
  driver.bind(host);
  driver.onSessionStart(ctx);
  startBatch(driver, host);
  driver.onAgentStart(ctx);
  driver.onAgentEnd(failedEnd, ctx);
  for (let attempt = 0; attempt < 2; attempt++) {
    await pause(120);
    const retry = settled();
    driver.onAgentStart(retry);
    driver.onAgentEnd(failedEnd, retry);
  }
  await driver.flushPresence();
  ok(driver.state === "held", "attempts spent still ends in a safe held state");
  const heldReason = driver.reason ?? "";
  ok(/2 automatic continuation attempts/.test(heldReason), "the held reason names the spent attempt count");
  ok(/intervention/i.test(heldReason), "the held reason names intervention rather than promising a continuation");
  const lastPresence = mesh.statuses.at(-1);
  ok(
    lastPresence?.status === "waiting" && /intervention/i.test(lastPresence.activity ?? ""),
    "the presence line also names intervention once attempts are spent",
  );
  const sentBeforeFreshInput = host.sent.length;
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  driver.onWake();
  await new Promise((resolve) => setTimeout(resolve, 120));
  ok(host.sent.length === sentBeforeFreshInput, "a bare wake cannot dispatch once the continuation budget is spent");
  // Fork (RIG-4249): a genuinely new automatic DM after a provider error still starts one fresh turn.
  mesh.items.push(item("m2"));
  driver.onIncoming(mesh.items.at(-1)!);
  ok(host.sent.length === sentBeforeFreshInput + 1 && host.sent.at(-1)?.details.ids.join() === "m1,m2",
    "a new DM after a spent provider-error budget retries the retained batch with the new traffic");
}

// A steer queued past the last poll of a cleanly ended turn: while Pi still holds it, the hold
// stays (its idle drain starts the turn that confirms it). Once Pi stays settled with nothing
// queued, the steer is lost; the driver re-dispatches from the inbox instead of holding forever.
// Hosts build a fresh context per event, so agent_end gets a different object than agent_start.
=======
  mesh.items.push(item("m2"));
  driver.onIncoming();
  await pause(120);
  ok(sentBeforeFreshInput === 3 && host.sent.length === 3, "fresh input cannot dispatch once the continuation budget is spent");
}

// The error Pi reported reaches the person at the terminal, on one bounded line: a turn that fails
// because Pi has no model provider says so there. The held reason goes to the whole space and says
// only that the turn ended with an error.
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 200, 1_000);
  driver.bind(host);
  driver.onSessionStart(context());
  driver.onAgentStart(ctx);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], context());
  ok(driver.state === "held" && host.sent.length === 1, "an unconfirmed steer at a clean end holds");
  ctx.idle = true;
  await new Promise((resolve) => setTimeout(resolve, 450));
  ok(driver.state === "held" && host.sent.length === 1, "a steer Pi still queues keeps the hold");
  ctx.pending = false;
  await new Promise((resolve) => setTimeout(resolve, 400));
  ok(driver.state === "held" && host.sent.length === 1, "a host that only just settled keeps the hold through the settle window");
  ctx.idle = false;
  await new Promise((resolve) => setTimeout(resolve, 500));
  ctx.idle = true;
  await new Promise((resolve) => setTimeout(resolve, 600));
  ok(driver.state === "held" && host.sent.length === 1, "post-run host work restarts the settle window");
  for (let waited = 0; host.sent.length < 2 && waited < 5_000; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
  ok(driver.state === "dispatching" && host.sent.length === 2 && host.sent[1]?.details.ids.join() === "m1" &&
    host.sent[1]?.details.batchId !== host.sent[0]?.details.batchId && mesh.drained.length === 0,
    "a steer Pi dropped is re-dispatched from the inbox without acknowledging it");
  mesh.items.push(item("m2"));
  driver.onIncoming(mesh.items.at(-1)!);
  ok(host.sent.length === 2, "the re-dispatched batch still serializes new traffic behind it");
  const retry = context();
  driver.onAgentStart(retry);
  confirm(driver, startBatch(driver, host));
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], context());
  ok(mesh.drained.join() === "m1" && host.sent.at(-1)?.details.ids.join() === "m2",
    "the recovered batch commits once and the backlog flows");
}

// An idle Pi that keeps reporting the lost steer as pending never settles, so the settle
// window alone held the seat forever. The max wait bounds it: once the batch has waited that long
// on an idle Pi, it is re-dispatched from the inbox, still unacknowledged.
{
  const mesh = new FakeMesh();
  mesh.items = [item("max-wait")];
  const host = new FakeHost();
  const ctx = context();
  ctx.idle = true;
  ctx.pending = true;
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20, 60_000, 300);
  driver.bind(host);
  driver.onSessionStart(ctx);
  await delay(150);
  ok(driver.state === "held" && host.sent.length === 1, "a steer Pi reports pending holds before the max wait");
  for (let waited = 0; host.sent.length < 2 && waited < 2_000; waited += 50) await delay(50);
  ok(host.sent.length === 2 && host.sent[1]?.details.ids.join() === "max-wait" && mesh.drained.length === 0,
    "past the max wait a lost steer is re-dispatched from the inbox without acknowledging it");
}

// A stale queued copy can start before its replacement. It must not confirm the new batch, and
// the new batch must retain ownership until a request carrying it succeeds.
{
  const mesh = new FakeMesh();
  mesh.items = [item("stale"), item("fresh")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20, 60_000, 300);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const stale = host.sent[0]?.details;
  assert.ok(stale);
  ctx.idle = true;
  ctx.pending = false;
  await delay(450);
  const live = host.sent[1]?.details;
  assert.ok(live);
  ok(mesh.held.size === 2 && live.batchId !== stale.batchId, "replay reacquires the dropped batch's in-flight keys");
  const oldMessage = { role: "custom", customType: "cotal-inbox", details: stale };
  const liveMessage = { role: "custom", customType: "cotal-inbox", details: live };
  driver.onAgentStart(ctx);
  driver.onMessageStart(oldMessage);
  driver.onContext([oldMessage]);
  driver.onProviderResponse(200);
  ok(mesh.drained.length === 0 && mesh.held.size === 2, "a stale steer cannot confirm or release the replacement");
  driver.onMessageStart(liveMessage);
  const deduped = driver.onContext([oldMessage, liveMessage]);
  ok(deduped?.length === 1 && deduped[0] === oldMessage, "the request keeps one copy of each receive key");
  driver.onProviderResponse(200);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
  ok(mesh.drained.join() === "stale,fresh" && mesh.held.size === 0, "the confirmed replacement commits and releases each key once");
}

// A watch armed by a lost steer must stand down when a later abort replaces its hold.
{
  const mesh = new FakeMesh();
  mesh.items = [item("abort-watch")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20, 50, 100);
  driver.bind(host);
  driver.onSessionStart(ctx);
  await delay(50);
  driver.onAgentEnd([{ role: "assistant", stopReason: "aborted" }], ctx);
  ctx.idle = true;
  ctx.pending = false;
  mesh.items.push(item("abort-fresh"));
  driver.onIncoming(mesh.items.at(-1)!);
  await delay(250);
  ok(driver.state === "held" && host.sent.length === 1 && mesh.held.has("abort-watch"),
    "an abort hold is not replayed by an earlier lost-steer watch");
  driver.onAgentStart(ctx);
  ok(host.sent.at(-1)?.details.ids.join() === "abort-watch,abort-fresh" && mesh.held.size === 2,
    "the user's next turn reselects and protects the aborted batch with fresh traffic");
}

// A lost steer that drains after its re-dispatch sits in the same request twice. The first copy of
// each receive key is kept. A later copy is dropped only when no assistant message sits between it
// and the copy it repeats, so the request never ends on an assistant turn. Run turns dedupe by goal id.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 200, 50);
  driver.bind(host);
  driver.onSessionStart(ctx);
  driver.onAgentStart(ctx);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], context());
  ctx.idle = true;
  ctx.pending = false;
  await new Promise((resolve) => setTimeout(resolve, 300));
  const stale = host.sent[0]?.details;
  const live = host.sent[1]?.details;
  ok(stale && live && stale.batchId !== live.batchId, "the recovery re-dispatched the lost steer under a new batch id");
  const old = { role: "custom", customType: "cotal-inbox", content: "old", details: stale };
  const fresh = { role: "custom", customType: "cotal-inbox", content: "new", details: live };
  const other = { role: "user", content: "hello" };
  const reply = { role: "assistant", content: "answered" };

  const afterReply = driver.onContext([old, reply, fresh]);
  ok(afterReply !== undefined && afterReply.length === 3 && afterReply[0] === old && afterReply[1] === reply,
    "a later copy after an assistant reply is kept, so the first copy and reply stay in order");
  ok(afterReply?.[2]?.content === "Cotal batch already delivered above; no new items.", "a later copy with nothing new after an assistant reply becomes the already-delivered stub");
  ok(afterReply?.at(-1)?.role !== "assistant", "a request that kept a later copy after a reply does not end on an assistant message");
  const earlierReply = { role: "assistant", content: "earlier" };
  const earlierThenRepeat = driver.onContext([earlierReply, old, fresh]);
  ok(earlierThenRepeat?.length === 2 && earlierThenRepeat[0] === earlierReply && earlierThenRepeat[1] === old,
    "an assistant message before the first copy does not stop a trailing repeat from being dropped");
  const trailingCopy = driver.onContext([old, fresh]);
  ok(trailingCopy?.length === 1 && trailingCopy[0] === old,
    "a later copy with nothing new and no assistant between copies is dropped");

  ok(driver.onContext([other, fresh]) === undefined, "a request without a repeated delivery passes through unchanged");

  const extraItems = [item("m1"), item("m2")];
  const extra = { role: "custom", customType: "cotal-inbox", content: "wide", details: { version: 1, batchId: "wide", ids: ["m1", "m2"], items: extraItems } };
  const widened = driver.onContext([old, extra]);
  ok(widened?.length === 2 && widened[0] === old && widened[1]?.details?.ids.join() === "m2" &&
    widened[1]?.details?.items?.map((value) => value.id).join() === "m2",
    "a re-dispatch with an extra item keeps only the item no earlier copy carried");
  ok(widened?.[1]?.content === formatInjection([extraItems[1]!]),
    "the rebuilt item content sent to the model excludes the earlier item");

  const turnHeader = "🎯 Cotal — a run handed you ";
  const turnFooter = "\n(Do the work now with your own tools. An ask must be answered through its native route above before ending your host turn. For ordinary turns, ending your turn yields \"done\" automatically; call cotal_yield when blocked or handing off an ordinary turn.)";
  const firstBlock = "— turn g1:\nfirst goal";
  const secondBlock = "— turn g2:\nsecond goal";
  const firstSuffix = `${turnHeader}its turn:\n${firstBlock}${turnFooter}`;
  const turnA = {
    role: "custom", customType: "cotal-inbox", content: firstSuffix,
    details: { version: 1, batchId: "t1", ids: [], turnIds: ["g1"], suffix: firstSuffix, turnHeader, turnFooter, turnBlocks: { g1: firstBlock } },
  };
  const secondSuffix = `${turnHeader}2 turns:\n${firstBlock}\n${secondBlock}${turnFooter}`;
  const twoTurns = {
    role: "custom", customType: "cotal-inbox", content: secondSuffix,
    details: { version: 1, batchId: "t3", ids: [], turnIds: ["g1", "g2"], suffix: secondSuffix, turnHeader, turnFooter, turnBlocks: { g1: firstBlock, g2: secondBlock } },
  };
  const newTurn = driver.onContext([turnA, twoTurns]);
  const expectedTurnSuffix = `${turnHeader}its turn:\n${secondBlock}${turnFooter}`;
  ok(newTurn?.length === 2 && newTurn[0] === turnA && newTurn[1]?.details?.turnIds?.join() === "g2" &&
    newTurn[1]?.details?.suffix === expectedTurnSuffix && newTurn[1]?.content === expectedTurnSuffix,
    "a rebuilt multi-goal copy sends only the new goal block to the model");

  const legacy = { role: "custom", customType: "cotal-inbox", content: "legacy body", details: { version: 1, batchId: "legacy", ids: ["m1", "m3"] } };
  const legacyResult = driver.onContext([old, legacy]);
  ok(legacyResult?.[1] === legacy,
    "a legacy partly repeated copy without item metadata keeps its original model content");
  const legacyTurn = { role: "custom", customType: "cotal-inbox", content: secondSuffix, details: { version: 1, batchId: "legacy-turn", ids: [], turnIds: ["g1", "g2"], suffix: secondSuffix } };
  ok(driver.onContext([turnA, legacyTurn])?.[1] === legacyTurn, "legacy turn text without blocks is retained whole");
}

{
  const mesh = new FakeMesh();
  const host = new FakeHost();
  const ctx = context();
  const header = "Run: ";
  const footer = " end";
  const blocks = { g1: "first goal", g2: "second goal" };
  mesh.peekPendingTurns = () => ({ text: renderPendingTurnText(header, [blocks.g1], footer), goalIds: ["g1"], header, footer, blocks });
  const driver = new PiDriver(mesh as unknown as MeshAgent, 200, 50);
  driver.bind(host);
  driver.onSessionStart(ctx);
  driver.onAgentStart(ctx);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
  mesh.peekPendingTurns = () => ({ text: renderPendingTurnText(header, [blocks.g1, blocks.g2], footer), goalIds: ["g1", "g2"], header, footer, blocks });
  ctx.idle = true;
  ctx.pending = false;
  const deadline = Date.now() + 5_000;
  while (host.sent.length < 2 && Date.now() < deadline) await delay(10);
  const first = host.sent[0];
  const second = host.sent[1];
  assert.ok(first && second, "the lost turn is re-dispatched with the new goal");
  const firstMessage = { role: "custom", customType: "cotal-inbox", ...first };
  const secondMessage = { role: "custom", customType: "cotal-inbox", ...second };
  const rebuilt = driver.onContext([firstMessage, secondMessage]);
  ok(rebuilt?.[0] === firstMessage && rebuilt[1]?.content === renderPendingTurnText(header, [blocks.g2], footer),
    "dispatched turn metadata rebuilds only the new goal text");
  await driver.quit();
}
// The real extension callback must return Pi's context result wrapper, not the driver's bare array.
{
  const keys = ["COTAL_NAME", "COTAL_AGENT_FILE", "COTAL_LINK", "COTAL_HOME", "COTAL_DEFAULT_AGENT",
    "COTAL_CONTROL_SOCKET", "COTAL_CONTROL_TOKEN", "COTAL_LAUNCH_MATERIAL", "COTAL_ACCEPTED_TOKEN", "COTAL_CREDS",
    "COTAL_SPACE", "COTAL_SERVERS", "COTAL_SUBSCRIBE", "COTAL_ALLOW_PUBLISH", "COTAL_EVENTS", "COTAL_TOKEN",
    "COTAL_ID", "COTAL_LIFECYCLE_UID", "PI_SESSION_ID", "COTAL_PI_SESSION_STATE", "COTAL_PI_EXPECTED_SESSION",
    "COTAL_PI_FRESH_SESSION", "COTAL_PI_SUPERVISED_CWD", "COTAL_PI_PERSONA_FILE"] as const;
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const runtimeKey = Symbol.for("cotal.pi.runtimes");
  const onceKey = Symbol.for("cotal.once-handoff");
  const globals = globalThis as typeof globalThis & { [runtimeKey]?: Map<string, { mesh: MeshAgent }>; [onceKey]?: { exit?: unknown } };
  const oldExit = globals[onceKey]?.exit;
  for (const key of keys) delete process.env[key];
  process.env.COTAL_NAME = "pi-context-smoke";
  process.env.COTAL_SPACE = "pi-context-smoke";
  process.env.COTAL_SERVERS = "nats://127.0.0.1:1";
  const api = {
    sendMessage(): void {},
    registerMessageRenderer(): void {},
    registerTool(): void {},
    on(event: string, handler: (...args: unknown[]) => unknown): void { handlers.set(event, handler); },
  } as unknown as ExtensionAPI;
  try {
    await cotalMesh(api);
    const onContext = handlers.get("context");
    assert.ok(onContext, "the real cotalMesh extension registers a context callback");
    const old = { role: "custom", customType: "cotal-inbox", content: "old", details: { version: 1, batchId: "ctx-old", ids: ["ctx-m1"], items: [item("ctx-m1")] } };
    const fresh = { role: "custom", customType: "cotal-inbox", content: "new", details: { version: 1, batchId: "ctx-new", ids: ["ctx-m1"], items: [item("ctx-m1")] } };
    assert.deepEqual(onContext({ messages: [old, fresh] }), { messages: [old] });
    checks++;
    const unique = { role: "custom", customType: "cotal-inbox", content: "unique", details: { version: 1, batchId: "ctx-unique", ids: ["ctx-m2"], items: [item("ctx-m2")] } };
    assert.equal(onContext({ messages: [unique] }), undefined);
    checks++;
  } finally {
    const runtimes = globals[runtimeKey];
    if (runtimes) {
      for (const runtime of runtimes.values()) await runtime.mesh.stop();
      runtimes.clear();
    }
    if (globals[onceKey]) globals[onceKey].exit = oldExit;
    for (const key of keys) {
      const value = saved[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

// A turn that starts while the lost-steer check waits owns the hold again; a stale check never fires.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 200, 50);
  driver.bind(host);
  driver.onSessionStart(ctx);
  driver.onAgentStart(ctx);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], context());
  const next = context();
  next.idle = true;
  next.pending = false;
  driver.onAgentStart(next);
  await new Promise((resolve) => setTimeout(resolve, 300));
  ok(driver.state === "held" && host.sent.length === 1, "a check from an earlier end does not drop a batch a newer turn may carry");
}

// The hold stays visible while the session keeps running tools.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 200);
  driver.bind(host);
  driver.onSessionStart(ctx);
  driver.onAgentStart(ctx);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
  const next = context();
  driver.onAgentStart(next);
  driver.onToolStart("wait");
  await driver.flushPresence();
  ok(/Cotal delivery held/.test(mesh.statuses.at(-1)?.activity ?? ""), "a tool run while held still names the hold in presence");
=======
  const ctx = settled();
  const driver = continuing(mesh);
  driver.bind(host);
  driver.onSessionStart(ctx);
  startBatch(driver, host);
  const failed = { role: "assistant", stopReason: "error", errorMessage: "Unknown provider:\n  unknown" };
  driver.onAgentStart(ctx);
  driver.onAgentEnd([failed], ctx);
  ok((driver.reason ?? "").startsWith("Pi turn ended with error; "), "a retained turn's held reason says how it ended");
  ok(ctx.notifications.at(-1)?.endsWith(" completes. Pi's error: Unknown provider: unknown"), "the terminal's notice carries Pi's error on one line");
  let last = ctx;
  for (let attempt = 0; attempt < 2; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 120));
    last = settled();
    driver.onAgentStart(last);
    driver.onAgentEnd([failed], last);
  }
  await driver.flushPresence();
  ok(
    (driver.reason ?? "").startsWith("Pi turn ended with error after 2 automatic continuation attempts; "),
    "the spent-attempts held reason says how the turn ended",
  );
  ok(last.notifications.at(-1)?.endsWith(" replace the seat. Pi's error: Unknown provider: unknown"), "the last notice carries Pi's error too");
  ok(!JSON.stringify([mesh.statuses, mesh.conditions]).includes("Unknown provider"), "presence holds none of Pi's error");

  const longMesh = new FakeMesh();
  longMesh.items = [item("m1")];
  const long = new PiDriver(longMesh as unknown as MeshAgent, 200);
  const longHost = new FakeHost();
  const longCtx = context();
  long.bind(longHost);
  long.onSessionStart(longCtx);
  startBatch(long, longHost);
  long.onAgentStart(longCtx);
  long.onAgentEnd([{ role: "assistant", stopReason: "error", errorMessage: `\u001b[2J${"x".repeat(5000)}` }], longCtx);
  const notice = longCtx.notifications.at(-1) ?? "";
  ok(
    notice.includes("… (5004 characters)") && notice.includes("\\u001b[2J") && !notice.includes("\u001b"),
    "a long error is bounded, and its control character is escaped rather than reaching the terminal",
  );
  long.requestShutdown();
}

// A message Pi refuses to take holds the delivery. Presence says that, and Pi's words stay at its terminal.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 200);
  driver.bind({ sendMessage() { throw new Error("no model:\n key sk-made-up-4f1c refused at gateway.example.internal:8443"); } });
  driver.onSessionStart(ctx);
  await driver.flushPresence();
  ok(driver.state === "held" && mesh.statuses.at(-1)?.activity === "Pi rejected Cotal dispatch", "a dispatch Pi refuses is held, and presence says only that");
  ok(!JSON.stringify([mesh.statuses, mesh.conditions]).includes("sk-made-up"), "presence holds none of Pi's words");
  ok(ctx.notifications.at(-1) === "Cotal delivery held: Pi rejected Cotal dispatch. Pi's error: no model: key sk-made-up-4f1c refused at gateway.example.internal:8443",
    "the terminal's notice carries them on one line");
  driver.requestShutdown();
}

// A failed turn is relayed as the presence condition observers read for it (SPEC §6), without Pi's
// own error. Without it a failed turn read as plain `waiting` (a held batch) or plain `idle`
// (no batch) everywhere presence is shown. An aborted turn is someone's Stop, not a failure.
{
  const strip = (c: PresenceCondition | null | undefined) => (c ? { code: c.code, source: c.source, message: c.message, since: typeof c.since } : c);
  const failed = { role: "assistant", stopReason: "error", errorMessage: '401 {"error":"key sk-made-up-4f1c of ada@example.com refused at gateway.example.internal:8443","prompt":"tell nobody about the merger"}' };
  const expected = { code: "failed", source: "error", message: "The turn failed.", since: "number" };

  const held = new FakeMesh();
  held.items = [item("m1")];
  const heldHost = new FakeHost();
  const heldCtx = context();
  const heldDriver = new PiDriver(held as unknown as MeshAgent, 200);
  heldDriver.bind(heldHost);
  heldDriver.onSessionStart(heldCtx);
  startBatch(heldDriver, heldHost);
  heldDriver.onAgentStart(heldCtx);
  heldDriver.onAgentEnd([failed], heldCtx);
  await heldDriver.flushPresence();
  assert.deepEqual(held.conditions.map(strip), [expected], "a held failed turn relays exactly one failed condition");
  checks++;
  ok(held.statuses.at(-1)?.status === "waiting", "the held failed turn still reads waiting beside its condition");
  const published = JSON.stringify([held.statuses, held.conditions]);
  ok(["sk-made-up", "ada@example.com", "gateway.example", "8443", "merger"].every((word) => !published.includes(word)),
    "neither holds a word of the provider's answer");
  heldDriver.requestShutdown();

  const bare = new FakeMesh();
  const bareCtx = context();
  const bareDriver = new PiDriver(bare as unknown as MeshAgent, 200);
  bareDriver.bind(new FakeHost());
  bareDriver.onSessionStart(bareCtx);
  bareDriver.onAgentStart(bareCtx);
  bareDriver.onAgentEnd([{ role: "assistant", stopReason: "error" }], bareCtx);
  await bareDriver.flushPresence();
  assert.deepEqual(bare.conditions.map(strip), [expected], "a failed turn with no batch and no error text relays the same condition");
  checks++;
  bareDriver.requestShutdown();

  for (const end of [{ role: "assistant", stopReason: "aborted" }, { role: "assistant", stopReason: "stop" }]) {
    const quiet = new FakeMesh();
    const quietCtx = context();
    const quietDriver = new PiDriver(quiet as unknown as MeshAgent, 200);
    quietDriver.bind(new FakeHost());
    quietDriver.onSessionStart(quietCtx);
    quietDriver.onAgentStart(quietCtx);
    quietDriver.onAgentEnd([end], quietCtx);
    quietCtx.idle = true;
    await quietDriver.flushPresence();
    ok(quiet.conditions.length === 0, `a turn that ended on ${end.stopReason} relays no condition`);
    quietDriver.requestShutdown();
  }
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
}

// Controls that must not weaken: zero batches still returns to idle on the same error boundary.
{
  const mesh = new FakeMesh();
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 200);
  driver.bind(host);
  driver.onSessionStart(ctx);
  driver.onAgentStart(ctx);
  driver.onAgentEnd([{ role: "assistant", stopReason: "error" }], ctx);
  ok(driver.state === "idle", "an error with zero batches still returns to idle, never a retry");
}

// Pi's extension runner builds a new context for every event, so a turn's start and end never share
// one. A turn with no Cotal batch, aborted by its user or ended on an error, still publishes idle.
for (const stopReason of ["aborted", "error"]) {
  const mesh = new FakeMesh();
  const host = new FakeHost();
  const controller = new AbortController();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 200);
  driver.bind(host);
  driver.onSessionStart(context());
  driver.onAgentStart(context(controller.signal));
  if (stopReason === "aborted") controller.abort();
  const end = context();
  end.idle = true;
  driver.onAgentEnd([{ role: "assistant", stopReason }], end);
  await driver.flushPresence();
  ok(mesh.statuses.at(-1)?.status === "idle", `a ${stopReason} turn with no Cotal batch publishes idle from its own end context`);
}

// Controls that must not weaken: a user abort holds without any automatic retry, even past the
// wait.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const controller = new AbortController();
  const ctx = context(controller.signal);
  ctx.idle = true;
  const driver = continuing(mesh);
  driver.bind(host);
  driver.onSessionStart(ctx);
  startBatch(driver, host);
  driver.onAgentStart(ctx);
  controller.abort();
  driver.onAgentEnd([{ role: "assistant", stopReason: "aborted" }], ctx);
  ok(driver.state === "held" && host.sent.length === 1, "an abort holds immediately without a retry");
  await new Promise((resolve) => setTimeout(resolve, 120));
  ok(host.sent.length === 1, "an abort still has not auto-replayed past the wait");
}

// Controls that must not weaken: an external onAgentStart still releases the spent (post-budget)
// held state, exactly as it releases a plain hold.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = settled();
  const driver = continuing(mesh);
  driver.bind(host);
  driver.onSessionStart(ctx);
  startBatch(driver, host);
  driver.onAgentStart(ctx);
  driver.onAgentEnd([{ role: "assistant", stopReason: "error" }], ctx);
  for (let attempt = 0; attempt < 2; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 120));
    const retry = settled();
    driver.onAgentStart(retry);
    driver.onAgentEnd([{ role: "assistant", stopReason: "error" }], retry);
  }
  ok(driver.state === "held" && host.sent.length === 3, "the spent state before external intervention is held");
  const rescue = context();
  driver.onAgentStart(rescue);
  ok(driver.state !== "held", "an external onAgentStart releases the spent state exactly as it releases a plain hold");
}

// Session shutdown cancels a lost-steer poll before Pi invalidates its captured context.
{
  const mesh = new FakeMesh();
  mesh.items = [item("shutdown-watch")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(host);
  const nativeClearTimeout = globalThis.clearTimeout;
  let clearedTimeouts = 0;
  globalThis.clearTimeout = (timer: Parameters<typeof clearTimeout>[0]): void => {
    clearedTimeouts++;
    nativeClearTimeout(timer);
  };
  try {
    driver.onSessionStart(ctx);
    driver.onAgentStart(ctx);
    driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
    const clearsBeforeShutdown = clearedTimeouts;
    driver.onSessionShutdown();
    ok(clearedTimeouts === clearsBeforeShutdown + 1,
      "session shutdown cancels the outstanding lost-steer context poll");
    let polledAfterShutdown = false;
    ctx.isIdle = () => {
      polledAfterShutdown = true;
      throw new Error("disposed Pi context was polled");
    };
    await delay(150);
    ok(!polledAfterShutdown, "a disposed session context is not polled after shutdown");
  } finally {
    globalThis.clearTimeout = nativeClearTimeout;
    await driver.quit();
  }
}

// Managed shutdown is absorbing even when Pi reports late lifecycle events.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const details = startBatch(driver, host);
  driver.onAgentStart(ctx);
  confirm(driver, details);
  await driver.flushPresence();
  const statusesBefore = mesh.statuses.length;
  driver.requestShutdown();
  driver.onAgentStart(ctx);
  driver.onContext([{ role: "custom", customType: "cotal-inbox", details }]);
  driver.onProviderResponse(200);
  driver.onToolStart("bash");
  driver.onToolEnd();
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
  driver.onBeforeCompact("overflow", true);
  await driver.flushPresence();
  ok(ctx.shutdowns === 2, "shutdown reaches both the active context and any late agent start");
  ok(driver.state === "shuttingDown" && mesh.drained.length === 0, "late lifecycle cannot acknowledge or escape shutdown");
  ok(mesh.statuses.length === statusesBefore, "late lifecycle cannot publish presence after shutdown");

  const between = new PiDriver(new FakeMesh() as unknown as MeshAgent);
  between.requestShutdown();
  const replacement = context();
  between.onSessionStart(replacement);
  ok(replacement.shutdowns === 1 && between.state === "shuttingDown", "shutdown between sessions closes the replacement context");
}

// Unknown future stop reasons fail closed until an exact clean stop proves terminality.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const details = startBatch(driver, host);
  driver.onAgentStart(ctx);
  confirm(driver, details);
  driver.onAgentEnd([{ role: "assistant", stopReason: "future-reason" }], ctx);
  ok(driver.state === "held" && mesh.drained.length === 0, "a non-stop boundary cannot acknowledge confirmed work");
  const continuation = context();
  driver.onAgentStart(continuation);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], continuation);
  ok(mesh.drained.join() === "m1", "an exact later stop resolves an unknown retained boundary");
}

// A steer sent mid-run is only consumed at Pi's next turn boundary, which a long tool call can
// push past the start watchdog. That late start must not leave later DMs undelivered for the rest
// of the run.
{
  const mesh = new FakeMesh();
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(host);
  driver.onSessionStart(ctx);
  driver.onAgentStart(ctx);
  driver.onToolStart("bash");
  mesh.items.push(item("m1"));
  driver.onIncoming(mesh.items.at(-1)!);
  ok(host.sent.length === 1, "a mid-run DM is steered");
  await new Promise((resolve) => setTimeout(resolve, 60));
  driver.onToolEnd();
  const late = startBatch(driver, host);
  confirm(driver, late);
  ok(driver.state !== "held", "a steer Pi starts late at the next turn boundary releases the start watchdog hold");
  driver.onToolStart("bash");
  mesh.items.push(item("m2"));
  driver.onIncoming(mesh.items.at(-1)!);
  ok(host.sent.length === 2 && host.sent[1]?.details.ids.join() === "m2",
    "a DM after a late-started steer is still delivered mid-run");
}

// Known non-overflow terminal reasons commit and keep the headless peer live.
for (const assistant of [
  { role: "assistant", stopReason: "length", usage: { output: 12 } },
  { role: "assistant", stopReason: "toolUse" },
]) {
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const details = startBatch(driver, host);
  driver.onAgentStart(ctx);
  confirm(driver, details);
  mesh.items.push(item("m2"));
  driver.onAgentEnd([assistant], ctx);
  ok(mesh.drained.join() === "m1", `${assistant.stopReason} commits the confirmed terminal batch`);
  ok(host.sent.length === 2 && host.sent[1]?.details.ids.join() === "m2", `${assistant.stopReason} keeps dispatch live`);
}

// Pi's zero-output length overflow is not terminal and must wait for continuation.
{
  const mesh = new FakeMesh();
  mesh.items = [item("m1")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const details = startBatch(driver, host);
  driver.onAgentStart(ctx);
  confirm(driver, details);
  driver.onAgentEnd([{ role: "assistant", stopReason: "length", usage: { output: 0 } }], ctx);
  ok(driver.state === "held" && mesh.drained.length === 0, "zero-output length retains the overflow batch");
  driver.onBeforeCompact("overflow", true);
  const continuation = context();
  driver.onAgentStart(continuation);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], continuation);
  ok(mesh.drained.join() === "m1", "the overflow-length continuation commits at its terminal boundary");
}

// Dispatch-start watchdog holds association and blocks competing delivery; late lifecycle still wins.
{
  const mesh = new FakeMesh();
  mesh.items = [item("slow")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 5);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const details = host.sent[0]!.details;
  // Wait well past the 5ms watchdog so it has reliably FIRED before the assertion — a 10ms wait races
  // the 5ms timer on Windows' coarse (~15ms) granularity, where both round to the same tick.
  await new Promise((resolve) => setTimeout(resolve, 120));
  ok(driver.state === "held" && mesh.drained.length === 0, "watchdog expiry holds without acknowledgement");
  await driver.flushPresence();
  ok(
    mesh.statuses.at(-1)?.status === "working" && mesh.statuses.at(-1)?.activity === `steer queued (batch ${details.batchId})`,
    "a watchdog expiry shows the queued steer as working, not waiting",
  );
  mesh.items.push(item("new"));
  driver.onIncoming(mesh.items.at(-1)!);
  ok(host.sent.length === 1, "watchdog hold blocks a competing dispatch");
  driver.onMessageStart({ role: "custom", customType: "cotal-inbox", details });
  await driver.flushPresence();
  ok(
    driver.state !== "held" && mesh.statuses.at(-1)?.status === "working" && mesh.statuses.at(-1)?.activity === "thinking",
    "a late message_start returns the seat to its normal presence",
  );
  confirm(driver, details);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
  ok(mesh.drained.join() === "slow", "late lifecycle confirmation remains associated with the original batch");
}

<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
// A dispatch Pi rejects outright is a real error, not a slow start: it stays a visible waiting hold.
{
  const mesh = new FakeMesh();
  mesh.items = [item("refused-dispatch")];
  const rejecting: PiHost = {
    sendMessage(): void {
      throw new Error("pi refused the message");
    },
  };
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  driver.bind(rejecting);
  driver.onSessionStart(context());
  await driver.flushPresence();
  ok(driver.state === "held", "a rejected dispatch holds the seat");
  ok(
    mesh.statuses.at(-1)?.status === "waiting" &&
      /Pi rejected Cotal dispatch: pi refused the message/.test(mesh.statuses.at(-1)?.activity ?? ""),
    "a real dispatch error still shows the seat as waiting",
  );
}

// A steer dispatched while Pi is idle that Pi never starts: the watchdog holds the seat as working,
// and the lost-steer path re-dispatches it from the inbox once Pi settles, so no seat stays working forever.
{
  const mesh = new FakeMesh();
  mesh.items = [item("idle-never-starts")];
  const host = new FakeHost();
  const ctx = context();
  ctx.idle = true;
  ctx.pending = false;
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20, 50);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const first = host.sent[0]!.details;
  await delay(60);
  await driver.flushPresence();
  ok(
    mesh.statuses.at(-1)?.status === "working" && mesh.statuses.at(-1)?.activity === `steer queued (batch ${first.batchId})`,
    "an idle dispatch Pi never starts shows the queued steer as working while the watchdog holds",
  );
  for (let waited = 0; host.sent.length < 2 && waited < 2_000; waited += 20) await delay(20);
  ok(
    host.sent.length === 2 && host.sent[1]?.details.ids.join() === "idle-never-starts" && host.sent[1]?.details.batchId !== first.batchId,
    "a steer Pi never starts is re-dispatched from the inbox instead of staying working forever",
  );
}

// The lost-steer watch re-dispatches only the hold it was armed for. A terminal hold that lands later
// in the same run (a user abort, or a history refusal) must stand: once the settle window passes,
// nothing is re-dispatched and the terminal hold keeps the seat.
for (const ending of [
  {
    label: "a user abort",
    assistant: { role: "assistant", stopReason: "aborted" },
    abort: true,
    reason: /Pi turn was aborted/,
  },
  {
    label: "a history refusal",
    assistant: { role: "assistant", stopReason: "error", errorMessage: "Refusal (reasoning_extraction)" },
    abort: false,
    reason: /provider refused this session's history/,
  },
]) {
  const mesh = new FakeMesh();
  const host = new FakeHost();
  const controller = new AbortController();
  const ctx = context(controller.signal);
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20, 50);
  driver.bind(host);
  driver.onSessionStart(ctx);
  driver.onAgentStart(ctx);
  driver.onToolStart("bash");
  mesh.items.push(item("m1"));
  driver.onIncoming(mesh.items.at(-1)!);
  await delay(60);
  ok(driver.state === "held" && host.sent.length === 1, `${ending.label}: the watchdog holds the mid-run steer`);
  if (ending.abort) controller.abort();
  ctx.idle = true;
  ctx.pending = false;
  driver.onAgentEnd([ending.assistant], ctx);
  await delay(400);
  ok(host.sent.length === 1 && mesh.drained.length === 0,
    `${ending.label} is not re-dispatched after the lost-steer settle window`);
  ok(driver.state === "held" && ending.reason.test(driver.reason ?? ""), `${ending.label} keeps its own terminal hold`);
  await driver.flushPresence();
  ok(
    mesh.statuses.at(-1)?.status === "waiting" && ending.reason.test(mesh.statuses.at(-1)?.activity ?? ""),
    `${ending.label} shows its own terminal hold as waiting`,
  );
=======
// A steer into a running turn starts after the running tool, so the start watchdog does not hold it.
{
  const mesh = new FakeMesh();
  mesh.items = [item("first")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 5);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const first = startBatch(driver, host);
  driver.onAgentStart(ctx);
  confirm(driver, first);
  driver.onToolStart("bash");
  mesh.items.push(item("steer"));
  driver.onIncoming();
  ok(host.sent.at(-1)?.details.ids.join() === "steer", "a message that arrives during a tool is steered into the run");
  await new Promise((resolve) => setTimeout(resolve, 120));
  ok(driver.state !== "held", "a steer waiting behind a running tool is not held by the start watchdog");
  driver.onToolEnd();
  confirm(driver, startBatch(driver, host));
  mesh.items.push(item("later"));
  driver.onIncoming();
  ok(host.sent.at(-1)?.details.ids.join() === "later", "a later message still steers into the same run");
  confirm(driver, startBatch(driver, host));
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
  ok(mesh.drained.join() === "first,steer,later", "the run's terminal boundary commits every steered batch");
}

// Without a provider response hook, a tool start confirms the answered request's batches, so the next
// batch steers in during the run instead of waiting for it to end.
{
  const mesh = new FakeMesh();
  mesh.items = [item("first")];
  const host = new FakeHost();
  const ctx = context();
  const driver = new PiDriver(mesh as unknown as MeshAgent, 20);
  driver.bind(host);
  driver.onSessionStart(ctx);
  const first = startBatch(driver, host);
  driver.onAgentStart(ctx);
  driver.onContext([{ role: "custom", customType: "cotal-inbox", details: first }]);
  mesh.items.push(item("second"));
  driver.onIncoming();
  ok(host.sent.length === 1, "a batch in a request with no answer yet still holds back the next one");
  driver.onToolStart("bash");
  ok(host.sent.at(-1)?.details.ids.join() === "second", "a tool start confirms the answered batch and the next one steers in");
  driver.onToolEnd();
  const second = startBatch(driver, host);
  driver.onContext([{ role: "custom", customType: "cotal-inbox", details: second }]);
  driver.onAgentEnd([{ role: "assistant", stopReason: "stop" }], ctx);
  ok(mesh.drained.join() === "first,second", "the run's terminal boundary commits both batches");
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
}

// Presence writes complete in callback invocation order despite asynchronous operations.
{
  const mesh = new FakeMesh();
  const driver = new PiDriver(mesh as unknown as MeshAgent);
  const ctx = context();
  driver.bind(new FakeHost());
  driver.onSessionStart(ctx);
  driver.onAgentStart(ctx);
  driver.onToolStart("bash");
  driver.onToolEnd();
  await driver.flushPresence();
  ok(
    mesh.statuses.map(({ status, activity }) => `${status}:${activity ?? ""}`).join("|") ===
      "working:thinking|working:running bash|working:thinking",
    "presence writes preserve lifecycle invocation order",
  );
}

// The session-state carrier follows in-process /resume: each session_start atomically replaces the
// current id, so a later process crash reopens the session the user actually switched to.
{
  const root = mkdtempSync(join(tmpdir(), "cotal-pi-session-state-"));
  const state = join(root, "session.json");
  const previous = process.env.COTAL_PI_SESSION_STATE;
  process.env.COTAL_PI_SESSION_STATE = state;
  persistSessionId("01999999-9999-7999-8999-000000000001");
  ok(JSON.parse(readFileSync(state, "utf8")).sessionId.endsWith("0001"), "session state records the initial Pi session");
  persistSessionId("01999999-9999-7999-8999-000000000002");
  ok(JSON.parse(readFileSync(state, "utf8")).sessionId.endsWith("0002"), "session state follows an in-process Pi /resume");
  persistSessionId("01999999-9999-7999-8999-000000000002", "quit");
  ok(JSON.parse(readFileSync(state, "utf8")).status === "quit", "a deliberate Pi quit is distinguished from a crash");
  if (process.platform !== "win32") ok((statSync(state).mode & 0o077) === 0, "session state is owner-only on POSIX");
  else checks++;
  if (previous === undefined) delete process.env.COTAL_PI_SESSION_STATE;
  else process.env.COTAL_PI_SESSION_STATE = previous;

  const project = join(root, "project");
  const agentDir = join(project, ".cotal", "agents");
  mkdirSync(agentDir, { recursive: true });
  const oldAgentFile = process.env.COTAL_AGENT_FILE;
  const oldName = process.env.COTAL_NAME;
  const oldUid = process.env.COTAL_LIFECYCLE_UID;
  const oldSessionState = process.env.COTAL_PI_SESSION_STATE;
  delete process.env.COTAL_PI_SESSION_STATE;
  process.env.COTAL_AGENT_FILE = join(agentDir, "legacy.md");
  process.env.COTAL_NAME = "legacy";
  process.env.COTAL_LIFECYCLE_UID = "12345678901234567890123456";
  persistSessionId("01999999-9999-7999-8999-000000000003");
  const derived = join(project, ".cotal", "pi-sessions", "legacy-12345678901234567890123456.json");
  ok(JSON.parse(readFileSync(derived, "utf8")).sessionId.endsWith("0003"), "an already-running pre-upgrade seat derives its lifecycle-keyed session state path");
  if (oldAgentFile === undefined) delete process.env.COTAL_AGENT_FILE; else process.env.COTAL_AGENT_FILE = oldAgentFile;
  if (oldName === undefined) delete process.env.COTAL_NAME; else process.env.COTAL_NAME = oldName;
  if (oldUid === undefined) delete process.env.COTAL_LIFECYCLE_UID; else process.env.COTAL_LIFECYCLE_UID = oldUid;
  if (oldSessionState === undefined) delete process.env.COTAL_PI_SESSION_STATE; else process.env.COTAL_PI_SESSION_STATE = oldSessionState;
  rmSync(root, { recursive: true, force: true });
}

// A supervised Pi seat preserves saved trust, but an undecided project is explicitly untrusted for
// this run and leaves both a visible instruction and a prompt-specific manager state record.
{
  const root = mkdtempSync(join(tmpdir(), "cotal-pi-project-trust-"));
  const agentDir = join(root, "pi-agent");
  const state = join(root, "session.json");
  const project = join(root, "project");
  mkdirSync(project, { recursive: true });
  const previousDir = process.env.PI_CODING_AGENT_DIR;
  const previousState = process.env.COTAL_PI_SESSION_STATE;
  const previousError = console.error;
  const diagnostics: string[] = [];
  process.env.PI_CODING_AGENT_DIR = agentDir;
  process.env.COTAL_PI_SESSION_STATE = state;
  console.error = (...args: unknown[]) => diagnostics.push(args.map(String).join(" "));
  try {
    ok((await supervisedProjectTrust(project)).trusted === "no", "an undecided supervised project is untrusted for this run");
    const pending = JSON.parse(readFileSync(state, "utf8"));
    ok(
      pending.status === "prompt" && pending.prompt === "Trust project folder?" && pending.cwd === project,
      "an undecided supervised project records the exact native prompt and directory",
    );
    ok(
      diagnostics.some((line) => line.includes("[cotal-pi/trust]") && line.includes(project) && line.includes("Run pi once")),
      "the skipped project resources are visible with foreground trust guidance",
    );

    const trustStore = new ProjectTrustStore(agentDir);
    trustStore.set(project, true);
    diagnostics.length = 0;
    ok((await supervisedProjectTrust(project)).trusted === "undecided", "a saved trusted project remains Pi's decision");
    ok(diagnostics.length === 0, "a saved trust decision emits no skipped-resource notice");
    trustStore.set(project, false);
    diagnostics.length = 0;
    ok((await supervisedProjectTrust(project)).trusted === "undecided", "a saved denied project also remains Pi's decision");
    ok(
      diagnostics.some((line) => line.includes("saved trust decision denies") && line.includes(project)),
      "a saved denial keeps skipped project resources visible",
    );
  } finally {
    console.error = previousError;
    if (previousDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousDir;
    if (previousState === undefined) delete process.env.COTAL_PI_SESSION_STATE;
    else process.env.COTAL_PI_SESSION_STATE = previousState;
    rmSync(root, { recursive: true, force: true });
  }
}

// Extension activation: unrelated operator settings are inert; partial managed control fails loud.
{
  const keys = [
    "COTAL_NAME",
    "COTAL_AGENT_FILE",
    "COTAL_LINK",
    "COTAL_HOME",
    "COTAL_DEFAULT_AGENT",
    "COTAL_CONTROL_SOCKET",
    "COTAL_CONTROL_KEY",
    "COTAL_LAUNCH_MATERIAL",
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    "COTAL_ACCEPTED_TOKEN",
    "COTAL_CREDS",
=======
    "COTAL_SPACE",
    "COTAL_ID",
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
  ] as const;
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  process.env.COTAL_HOME = "/tmp/operator-setting";
  process.env.COTAL_DEFAULT_AGENT = "pi";
  await cotalMesh({} as ExtensionAPI);
  checks++;

  process.env.COTAL_NAME = "partial-control";
  process.env.COTAL_CONTROL_SOCKET = join(tmpdir(), "cotal-partial.sock");
  const compatibleApi = {
    sendMessage(): void {},
    registerMessageRenderer(): void {},
    registerTool(): void {},
    on(): void {},
  } as unknown as ExtensionAPI;
  await assert.rejects(() => cotalMesh(compatibleApi), /COTAL_CONTROL_SOCKET is set but no control key could be resolved/);
  checks++;

  // Managed reload has already consumed its launch material. It must bind the existing
  // authenticated runtime, not parse the now deliberately incomplete launch environment.
  const symbol = Symbol.for("cotal.pi.runtimes");
  const root = globalThis as typeof globalThis & { [symbol]?: Map<string, unknown> };
  const previous = root[symbol];
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  let starts = 0;
  const replaced: (boolean | undefined)[] = [];
  const runtime = {
    config: { name: "partial-control", space: "reload-fixture", id: "reload-actor", subscribe: [], allowSubscribe: [], allowPublish: [] },
    mesh: {},
    driver: {
      bind(): void {},
      onSessionStart(_context: unknown, another?: boolean): void { starts++; replaced.push(another); },
    },
  };
  root[symbol] = new Map([["reload-fixture\0reload-actor", runtime]]);
  process.env.COTAL_SPACE = "reload-fixture";
  process.env.COTAL_ID = "reload-actor";
  try {
    await cotalMesh({ ...compatibleApi, on(name: string, handler: (...args: unknown[]) => unknown): void {
      handlers.set(name, handler);
    } } as unknown as ExtensionAPI);
    await handlers.get("session_start")?.({ reason: "reload" }, {
      sessionManager: { getSessionId: () => "reloaded-session", getSessionFile: () => undefined },
    });
    ok(starts === 1, "managed reload rebinds the cached driver after launch material was scrubbed");
    for (const id of ["reloaded-session", "another-session"])
      await handlers.get("session_start")?.({ reason: "resume" }, { sessionManager: { getSessionId: () => id, getSessionFile: () => undefined } });
    ok(starts === 3 && replaced[1] === false, "resuming the session that is open keeps what it holds, so nothing is sent to it a second time");
    ok(replaced[2] === true, "resuming another session sends that one what the last one held");
  } finally {
    if (previous) root[symbol] = previous;
    else delete root[symbol];
    delete process.env.COTAL_SPACE;
    delete process.env.COTAL_ID;
  }
  for (const key of keys) {
    const value = saved[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

// buildLaunch keeps contributor model/persona precedence and rejects every unsupported surface.
{
  const root = mkdtempSync(join(tmpdir(), "cotal-pi-launch-"));
  const agentFile = join(root, "agent.md");
  writeFileSync(agentFile, "---\nname: pi-test\nmodel: file/model\n---\nPersona body\n");
  const previousGroq = process.env.GROQ_API_KEY;
  const previousSecret = process.env.UNRELATED_SECRET;
  process.env.GROQ_API_KEY = "groq-test";
  process.env.UNRELATED_SECRET = "must-not-forward";
  try {
    const launch = piConnector.buildLaunch({
      space: "test",
      name: "pi-test",
      model: "flag/model",
      configPath: agentFile,
      workspaceRoot: root,
      cwd: root,
      userAuth: { owner: "owner", actor: "actor", sentinelCredsPath: "/tmp/sentinel", bearerCmd: ["token"] },
    });
    ok(launch.args.includes("flag/model") && !launch.args.includes("file/model"), "spawn model overrides the agent file model");
    const personaFile = launch.args[launch.args.indexOf("--append-system-prompt") + 1]!;
    ok(readFileSync(personaFile, "utf8") === "Persona body" && launch.artifacts?.includes(dirname(personaFile)) === true,
      "the frontmatter-stripped persona is forwarded by a file that the launcher owns");
    // `LaunchSpec.env` is optional on the interface; a managed Pi launch always carries one, so
    // bind it once and assert that, rather than reading through an optional at every cell.
    const env = launch.env;
    assert.ok(env, "a managed Pi launch carries a child env");
    ok(typeof piConnector.eventChannel === "function", "Pi declares the shared event channel for grant minting");
    ok(env.COTAL_EVENTS === "1" && env.COTAL_WORKSPACE_ROOT === root, "managed Pi arms durable events at the stable workspace root");
    assert.throws(() => piConnector.buildLaunch({ space: "test", name: "pi" }), /workspaceRoot/);
    checks++;
    const withoutEvents = piConnector.buildLaunch({ space: "test", name: "pi", events: false });
    ok(withoutEvents.env?.COTAL_EVENTS === undefined && withoutEvents.env?.COTAL_WORKSPACE_ROOT === undefined,
      "explicit no-events leaves the event plane unarmed");
    // The user-mode identity is forwarded through the launch material, not the environment: the
    // sentinel creds path and the bearer command are this mode's credential, and a shell the seat
    // runs has no more business holding them than it has holding a creds file.
    ok(
      env.COTAL_OWNER === undefined && env.COTAL_ACTOR === undefined,
      "user-mode identity is NOT in the seat environment",
    );
    ok(
      readLaunchMaterial(env[LAUNCH_MATERIAL_ENV]).userAuth?.owner === "owner",
      "user-mode identity is forwarded through the launch material",
    );
    ok(env.GROQ_API_KEY === "groq-test", "the declared provider key reaches Pi");
    ok(env.UNRELATED_SECRET === undefined, "an unrelated operator variable is withheld");
    ok(!("COTAL_CREDS" in env) && !("COTAL_LIFECYCLE_UID" in env), "ambient per-session COTAL_* is withheld");
    const withFloor = piConnector.buildLaunch({
      space: "test",
      name: "pi-test",
      configPath: agentFile,
      workspaceRoot: root,
      lifecycleUid: "life",
      backfillFloor: 42,
      events: false,
    });
    ok(withFloor.env?.COTAL_BACKFILL_FLOOR === "42", "backfill floor forwarded");
    ok(!("COTAL_BACKFILL_FLOOR" in env), "no floor requested means no floor in the child env");
    ok(Boolean(launch.control?.path && launch.control.token), "managed Pi launches expose cooperative control");
    const freshSessionAt = launch.args.indexOf("--session-id");
    ok(
      freshSessionAt >= 0 && /^[0-9a-f-]{36}$/.test(launch.args[freshSessionAt + 1] ?? "") &&
        env.COTAL_PI_EXPECTED_SESSION === launch.args[freshSessionAt + 1],
      "a fresh managed Pi seat gets an exact recoverable session id before its first turn",
    );
    ok(env.COTAL_PI_FRESH_SESSION === "1", "fresh managed Pi seat carries explicit native freshness marker");
    ok(env.COTAL_PI_SUPERVISED_CWD === root, "managed Pi marks its authorized cwd for native project-trust handling");
    ok(env.COTAL_SEAT_CWD === root && withoutEvents.env?.COTAL_SEAT_CWD === undefined, "the folder a managed Pi seat starts in rides too, and a launch without one names none");
    ok(
      typeof launch.sessionStatePath === "string" && env.COTAL_PI_SESSION_STATE === launch.sessionStatePath,
      "managed Pi launch env carries the exact session-state path",
    );
    ok(launch.args.some((arg) => arg.endsWith("spawn-entry.js")), "managed Pi launches use the dedicated bundled entry");
    rmSync(dirname(personaFile), { recursive: true, force: true });

    assert.throws(
      () => piConnector.buildLaunch({ space: "test", name: "pi", events: false, creds: "creds", userAuth: { owner: "o", actor: "a", sentinelCredsPath: "s", bearerCmd: ["b"] } }),
      /mutually exclusive/,
    );
    ok(piConnector.supportsResume === true, "Pi declares operator fork-resume support");
    for (const resume of ["--help", "-v", "-"]) {
      assert.throws(() => piConnector.buildLaunch({ space: "test", name: "pi", resume, events: false }), /session id cannot start with '-'/);
      checks++;
    }
    const stateBeforePreview = join(root, ".cotal", "pi-sessions", "preview-life.json");
    mkdirSync(dirname(stateBeforePreview), { recursive: true });
    writeFileSync(stateBeforePreview, "keep this session");
    const preview = piConnector.buildLaunch({ space: "test", name: "preview", lifecycleUid: "life", workspaceRoot: root, events: false, validateOnly: true });
    ok(!preview.artifacts?.length && readFileSync(stateBeforePreview, "utf8") === "keep this session", "validation creates no artifacts and preserves existing session state");
    ok(piConnector.supportsSessionContinuation === true, "Pi declares exact-session crash continuation support");
    ok(piConnector.supportsSleep === true, "Pi declares sleep support");
    const forked = piConnector.buildLaunch({ space: "test", name: "pi", resume: "session weird;$(nope)", events: false });
    const forkAt = forked.args.indexOf("--fork");
    ok(forkAt >= 0 && forked.args[forkAt + 1] === "session weird;$(nope)", "Pi resume renders one opaque --fork argv token");
    ok(!forked.args.includes("--session-id"), "Pi fork resume never reuses the source session id");
    ok(forked.env?.COTAL_PI_FRESH_SESSION === undefined, "Pi fork never claims a fresh managed native session");
    const continued = piConnector.buildLaunch({ space: "test", name: "pi", continueSession: "session-current", events: false });
    const sessionAt = continued.args.indexOf("--session-id");
    ok(sessionAt >= 0 && continued.args[sessionAt + 1] === "session-current", "Pi crash recovery reopens the exact current session id");
    ok(!continued.args.includes("--fork"), "Pi crash continuation never forks the session again");
    ok(continued.env?.COTAL_PI_FRESH_SESSION === undefined, "Pi crash continuation never claims a fresh managed native session");
    assert.throws(
      () => piConnector.buildLaunch({ space: "test", name: "pi", resume: "source", continueSession: "current" }),
      /mutually exclusive/,
    );
    checks += 6;
    // A variant is pi's thinking level, rendered as `--thinking` beside `--model`. A `:<level>`
    // suffix would name another model when the id has a colon, as this OpenRouter id does.
    ok(piConnector.supportsModelVariant === true, "Pi declares model variant support");
    const colonId = "openrouter/anthropic/claude-opus-4.6:batch";
    const thinking = piConnector.buildLaunch({ space: "test", name: "pi", model: colonId, variant: "high", prompt: "go", events: false });
    ok(
      thinking.args.slice(-5).join(" ") === `--model ${colonId} --thinking high go` && thinking.env?.COTAL_VARIANT === "high",
      "a variant renders --thinking after the model, which stays as given, and labels the seat",
    );
    ok(!thinking.args.some((arg) => arg.endsWith(":high")), "a variant never becomes a model suffix");
    for (const level of ["off", "minimal", "low", "medium", "high", "xhigh", "max"]) {
      const args = piConnector.buildLaunch({ space: "test", name: "pi", variant: level, events: false }).args;
      ok(args.at(-2) === "--thinking" && args.at(-1) === level, `pi's ${level} level renders as --thinking ${level}`);
    }
    // pi applies `--thinking` over a session's saved level, as `--model` over its saved model, so a
    // restarted or resumed seat runs the level it was launched with.
    for (const session of [{ resume: "source" }, { continueSession: "current" }, { reopenSession: "current" }]) {
      const args = piConnector.buildLaunch({ space: "test", name: "pi", ...session, variant: "high", events: false }).args;
      ok(args.at(-2) === "--thinking" && args.at(-1) === "high", `a ${Object.keys(session)[0]} launch passes its level again`);
    }
    const plain = piConnector.buildLaunch({ space: "test", name: "pi", model: "flag/model", events: false });
    ok(!plain.args.includes("--thinking") && plain.env?.COTAL_VARIANT === undefined, "no variant renders no --thinking and no label");
    for (const variant of ["turbo", "HIGH", ""]) {
      assert.throws(() => piConnector.buildLaunch({ space: "test", name: "pi", variant, events: false }), /is not one pi takes \(off, minimal, low, medium, high, xhigh, max\)/);
      checks++;
    }
    assert.throws(() => piConnector.buildLaunch({ space: "test", name: "pi", mcpServers: { x: { command: "x" } } }), /MCP/);
    assert.throws(() => piConnector.buildLaunch({ space: "test", name: "pi", launchOptions: { offline: true } }), /launch options/);
    // `--prompt` is Pi's positional initial message: delivered as the LAST argument (Pi's parser
    // takes any bare argument as a message, so it must follow every value-taking flag), and a
    // prompt Pi would misread (empty, an option, a file reference) refuses the launch.
    const prompted = piConnector.buildLaunch({ space: "test", name: "pi", model: "flag/model", prompt: "  say hello  ", events: false });
    ok(prompted.args[prompted.args.length - 1] === "say hello", "the initial prompt is Pi's last positional argument, trimmed");
    ok(prompted.args.indexOf("--model") === prompted.args.length - 3, "the prompt follows the value-taking flags");
    assert.throws(() => piConnector.buildLaunch({ space: "test", name: "pi", prompt: "   ", events: false }), /empty/);
    assert.throws(() => piConnector.buildLaunch({ space: "test", name: "pi", prompt: "-p run", events: false }), /cannot start with/);
    assert.throws(() => piConnector.buildLaunch({ space: "test", name: "pi", prompt: "@notes.md summarize", events: false }), /cannot start with/);
    const unprompted = piConnector.buildLaunch({ space: "test", name: "pi", model: "flag/model", events: false }).args;
    ok(unprompted[unprompted.length - 1] === "flag/model", "no prompt, no positional argument: the last argument is still the model value");
    ok(
      piConnector.buildLaunch({ space: "test", name: "pi", events: false }).env?.COTAL_PI_SUPERVISED_CWD === undefined,
      "a foreground Pi launch keeps the native interactive project-trust flow",
    );
    checks += 11;
  } finally {
    if (previousGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousGroq;
    if (previousSecret === undefined) delete process.env.UNRELATED_SECRET;
    else process.env.UNRELATED_SECRET = previousSecret;
    rmSync(root, { recursive: true, force: true });
  }
}

console.log(`pi smoke: ${checks} checks passed`);
