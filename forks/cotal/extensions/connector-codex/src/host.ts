/**
 * Resident thin supervisor for the Codex host-mode peer (`dist/host.js`).
 *
 * Keeps the `codex app-server` child and WebSocket driver, the attached Codex TUI, the loopback
 * MCP HTTP listener and sessions, the authenticated control socket listener, and the immutable
 * launch custody open for the lifetime of the seat OS process, while dynamically importing the
 * versioned connector worker (`dist/host-worker.js`) from a verified private copy.
 */
import { createWriteStream, existsSync, mkdirSync, realpathSync, rmSync, type WriteStream } from "node:fs";
import { delimiter, join, resolve, sep } from "node:path";
import { hardenPrivate, loadAgentFile, openPrivateAppend } from "@cotal-ai/core";
import {
  briefing,
  configFromEnv,
  controlFromEnv,
  envFlag,
  scrubLaunchMaterial,
} from "@cotal-ai/connector-core";
import { AppServerDriver } from "./app-server.js";
import { findRollout } from "./agui-rollout.js";
import { forkApprovedCodexBundle, takeApprovedCodexFork } from "./approved-fork.js";
import { ASKING_THREAD, configOverrides, mcpOverrides, reasoningTurn } from "./codex-config.js";
import { codexProgram } from "./codex-program.js";
import { guardWidening, startRefusal } from "./fixed-options.js";
import { startCodexControlServer } from "./host-control-server.js";
import type { CodexSupervisorSurface, CodexWorkerHandle } from "./host-surface.js";
import { createCodexSwapCoordinator } from "./host-swap.js";
import { codexHostTui } from "./host-tui.js";
import { MCP_SERVER_NAME, MCP_TOKEN_ENV, startDelegatedCotalMcp, type DelegatedCotalMcpEndpoint } from "./mcp.js";
import { claimMcpCredentials, dropMcpCredentials, MCP_FILE_STORE_OVERRIDE } from "./mcp-credentials.js";
import { codexSeatHome, codexSessionCheckpoint, codexSessionTarget, persistCodexSession } from "./session.js";
import { watchCodexSkills } from "./seat-skills.js";
import { linkSignIn, operatorCodexHome } from "./sign-in-link.js";
import { deriveOwnAnchor, loadInitialWorker, type LoadedCodexWorker } from "./worker-loader.js";

const RESTART_WINDOW_MS = 120_000;
const MAX_RESTARTS = 3;
const SHUTDOWN_GRACE_MS = 5_000;

function onPath(bin: string): boolean {
  const exts = process.platform === "win32" ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";") : [""];
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    for (const ext of exts) if (existsSync(join(dir, bin + ext))) return true;
  }
  return false;
}

function createHostOutput() {
  let logSink: WriteStream | undefined;
  let feedEnabled = true;
  const writeLogLine = (line: string): void => {
    if (logSink) logSink.write(line);
    else process.stderr.write(line);
  };
  const log = (msg: string): void => writeLogLine(`[cotal-codex] ${msg}\n`);
  const tellOperator = (msg: string): void => {
    log(msg);
    if (logSink) process.stderr.write(`[cotal-codex] ${msg}\n`);
  };
  const handoffTerminal = (logPath: string, url: string, threadId: string): void => {
    if (logSink) return;
    process.stderr.write(
      `[cotal-codex] Managed conversation: ${threadId}. ` +
      `/new does not replace it. Return to this thread to use Cotal tools.\n`,
    );
    process.stderr.write(`[cotal-codex] handing the terminal to Codex — host log continues in ${logPath}\n`);
    logSink = createWriteStream(logPath, { fd: openPrivateAppend(logPath) });
    feedEnabled = false;
    log(`codex TUI attached to ${url} thread ${threadId}`);
  };
  const feed = (line: string): void => {
    if (feedEnabled) process.stdout.write(`${line.replace(/\r?\n/g, "\n    ")}\n`);
  };
  return { writeLogLine, log, tellOperator, handoffTerminal, feed };
}

function developerInstructions(config: ReturnType<typeof configFromEnv>, persona: string | undefined): string {
  const mesh = briefing(config, "codex");
  return persona ? `${persona}\n\n${mesh}` : mesh;
}

/** Whether `CODEX_HOME` leads to the agent's own folder, also over a link. What is in there is then nobody else's sign-in to replace. */
function leadsToAgentHome(operatorHome: string, agentHome: string): boolean {
  if (resolve(agentHome) === operatorHome) return true;
  let found: string;
  try {
    found = realpathSync.native(operatorHome);
  } catch (e) {
    const { code } = e as NodeJS.ErrnoException;
    if (code === "ENOENT" || code === "ENOTDIR") return false;
    throw new Error(`Cotal can't tell whether CODEX_HOME leads to this agent's own Codex folder: ${(e as Error).message}`, { cause: e });
  }
  return found === realpathSync.native(agentHome);
}

function prepareCodexHome(space: string, name: string): string {
  const dataRoot = process.env.COTAL_CODEX_HOME?.trim();
  if (!dataRoot) throw new Error("COTAL_CODEX_HOME is not set — the connector must pin the agent's data root");
  const agentHome = codexSeatHome(dataRoot, space, name);
  mkdirSync(agentHome, { recursive: true });
  hardenPrivate(agentHome, "dir");
  const operatorHome = operatorCodexHome();
  if (!leadsToAgentHome(operatorHome, agentHome)) {
    rmSync(join(agentHome, "auth.json"), { force: true });
    linkSignIn(operatorHome, agentHome);
  }
  return agentHome;
}

async function requireCodexProgram(
  codexBin: string,
  controlServer: ReturnType<typeof startCodexControlServer> | undefined,
  mcp: DelegatedCotalMcpEndpoint,
  loadedWorker: LoadedCodexWorker,
): Promise<void> {
  if (codexBin.includes(sep) || onPath(codexBin)) return;
  controlServer?.close();
  await mcp.close();
  loadedWorker.cleanup();
  throw new Error(`the codex connector needs \`${codexBin}\` on PATH — install the Codex CLI and authenticate it`);
}

function createSupervisorDriver(o: {
  config: ReturnType<typeof configFromEnv>;
  persona: string | undefined;
  codexHome: string;
  codexBin: string | undefined;
  baseOverrides: [string, string][];
  mcp: DelegatedCotalMcpEndpoint;
  mcpSignIn: boolean;
  requirePrimer: boolean;
  log: (msg: string) => void;
  hold: (request: import("./app-server.js").ServerRequest) => boolean;
}): AppServerDriver {
  const { config, persona, codexHome, codexBin, baseOverrides, mcp, log, hold } = o;
  const skills = watchCodexSkills(codexHome, () => driver);
  const driver: AppServerDriver = new AppServerDriver({
    hold,
    skills,
    cwd: process.cwd(),
    codexHome,
    configOverrides: [...baseOverrides, ...mcpOverrides(mcp), MCP_FILE_STORE_OVERRIDE],
    mcpSignIn: o.mcpSignIn,
    developerInstructions: developerInstructions(config, persona),
    threadSettings: config.askPermissions ? ASKING_THREAD : undefined,
    requirePrimer: o.requirePrimer,
    turnSettings: config.reasoningEvents ? reasoningTurn(baseOverrides) : undefined,
    extraEnv: { [MCP_TOKEN_ENV]: mcp.token },
    bin: codexBin,
    log,
  });
  const policy = { fixed: config.fixedOptions, policed: config.modelPolicy };
  driver.startGuard = (settings) => startRefusal(policy, settings);
  guardWidening(driver, policy, log);
  skills?.start();
  return driver;
}

<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
  /** Publishes this thread's activity as AG-UI events on `events.<owner>.<actor>`.
   *
   *  Armed by the launch or by a registration that requires events, so a seat with neither never
   *  reaches the broker for an event plane it has no grant for. The emitter is built LAZILY on the
   *  first adopt, because its source is the rollout file, whose path is not known until the thread
   *  exists, and because `start()` reaches the broker, work that must not run for a thread that
   *  never publishes. */
  const eventsArmed = eventPlaneArmed(config);
  /** TEST ONLY, and the reason it exists rather than a fixture doing this from outside.
   *
   *  The window this whole boundary rule is about is the emitter's own asynchronous setup: the
   *  bind captures where the stream starts, announces it, and only then does the setup below run
   *  and the first read happen. That window is a few tens of milliseconds wide, which is not a
   *  window a test can put a completed turn inside on purpose, so the only cell that could grade
   *  the rule was one that raced it and therefore graded nothing reliably. This widens the same
   *  window instead of simulating a different one, so what a fixture writes into it is what the
   *  running seat would have written into it.
   *
   *  Nothing outside a test sets this, and unset is not a shorter wait, it is no wait and no call:
   *  absent, empty, zero, negative, and unparseable all resolve to 0 and the branch below is not
   *  taken. */
  let startDelayMs = ((): number => {
    const ms = Number(process.env.COTAL_EVENTS_TEST_START_DELAY_MS ?? "");
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  })();
  // Test-only: holds the window between the persist and the first pump open so a fixture can
  // read the log there. Unset is no wait and no call.
  let postStartHoldMs = ((): number => {
    const ms = Number(process.env.COTAL_EVENTS_TEST_POST_START_HOLD_MS ?? "");
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  })();
  let events: AguiEmitterHolder<CodexRecord> | undefined;
  let mapper: CodexMapper | undefined;
  /** The adopted rollout path. A holder binds to ONE path and dies on a second, so every flush
   *  names the file the emitter is already reading rather than re-deriving it, and a NEW thread
   *  gets a new holder rather than a second adopt (see `bindEvents`). */
  let rollout: string | undefined;
  const newEventHolder = (startCursor: string): AguiEmitterHolder<CodexRecord> => {
    // The widening belongs to the first bind only: a restart's holder must exercise the ordinary
    // startup path, and repeating the test delay there adds no coverage.
    const holderStartDelayMs = startDelayMs;
    startDelayMs = 0;
    const holderPostStartHoldMs = postStartHoldMs;
    postStartHoldMs = 0;
    return new AguiEmitterHolder<CodexRecord>(
      async (rolloutPath: string) => {
        // A resumed rollout can be found before `agent.start()` connects, and the holder is terminal
        // on error, so wait for the link first, as the other connectors do.
        await agent.whenConnected(20_000);
        // The test-only widening of this setup, at the top of it so a fixture's write lands in the
        // real window rather than beside it. Zero unless a test set it, and zero does not await.
        if (holderStartDelayMs > 0) await new Promise<void>((r) => setTimeout(r, holderStartDelayMs));
        // The launch binds while `agent.start()` is still connecting in the background, and a start
        // against an unconnected endpoint is terminal for the holder, so it waits for the mesh as
        // the OpenCode and Claude Code holders do.
        await agent.whenConnected(MESH_READY_TIMEOUT_MS);
        // Throws rather than defaulting to the working directory: a write-ahead log written
        // somewhere no later start looks is a silent loss.
        const workspaceRoot = resolveEventsStateRoot(process.env);
        // The thread id is the rollout filename key, MEASURED equal to `session_meta.payload.id`
        // and to the `thread/start` id on a real app-server thread. Taken from the path this
        // emitter actually reads, so the log cannot be keyed to one thread while consuming
        // another's bytes.
        const threadId = (rolloutPath.match(/rollout-.*?-([0-9a-f-]{36})\.jsonl$/)?.[1]) ?? "";
        if (threadId === "") throw new Error(`cannot derive a thread id from rollout path ${rolloutPath}`);
        const principal = principalKey(agent.ep.principal.owner, agent.ep.principal.actor).key;
        const { walPath, subjectPath } = await ensureEventWalDir({ workspaceRoot, space: config.space, principal, threadId });
        const subjectFrontier = await FileSubjectFrontier.open(subjectPath, { space: config.space, principal });
        const wal = await EventWal.open(walPath, { space: config.space, threadId, principal, subjectMayExist: false });
        // `AguiEmitter.start` settles `pending` before the first pump. Seed the mapper from the
        // bracket state that will exist AFTER that recovery, not from the folded state before it:
        // a pending terminal closes the WAL's run without passing through this new mapper.
        const resumeRunId = wal.pending === null ? wal.brackets?.run : wal.pending.brackets.run;
        mapper = createCodexMapper({ threadId, mintRunId: () => randomUUID(), resumeRunId });
        // `startCursor` is the boundary this bind captured before it announced itself. Nothing
        // above writes it into the log: see `BoundStartSource` for what that buys and what it
        // costs. The wrapper is held in a variable rather than inlined because the persist below
        // keys on IT (#705), so removing the boundary substitution removes the persist with it
        // instead of leaving an outer copy that keeps writing the same value.
        const source = new BoundStartSource<CodexRecord>(new JsonlFileSource<CodexRecord>(rolloutPath), startCursor);
        const em = await AguiEmitter.start<CodexRecord>({
          endpoint: agent.ep,
          wal,
          subjectFrontier,
          source,
          map: mapper.map,
          onUnreadable: (gap) => log(`AG-UI source: skipped an unreadable rollout record at offset ${gap.offset} (${gap.bytes} bytes): ${gap.reason}`),
        });
        // #705: persist the boundary THE SOURCE SUBSTITUTES into the log right after a successful
        // start, and only when the log still has no cursor. Keyed on the wrapper itself, never on
        // the outer `startCursor`, because the invariant that matters is "what the emitter will
        // read is what the log now says", and only the source object knows the first half.
        // After start is safe because `AguiEmitter.start` awaits `recover()`, which settles any
        // pending frame before returning, so `advanceCursorOnly` never races a pending write.
        // Without this, a host killed between this line and the emitter's first pump leaves a
        // virgin log, and the next bind takes its boundary at the file's later end, dropping
        // whatever the thread appended in between.
        if (source instanceof BoundStartSource && wal.frontier.sourceCursor === undefined)
          await wal.advanceCursorOnly(source.start);
        // Test-only: holds the window between the persist above and the first pump open so a
        // fixture can read the log there. Unset is no wait and no call.
        if (holderPostStartHoldMs > 0)
          await new Promise<void>((r) => setTimeout(r, holderPostStartHoldMs));
        return em;
      },
      {
        onError: eventPlaneStopped({ log }),
        sourceEnd: (rolloutPath: string) => new JsonlFileSource<CodexRecord>(rolloutPath).end(),
        // A turn terminal closes a run the record stream never described. Without this the mapper
        // would attribute the next records to a run the published stream has already finished.
        onRunClosed: (runId: string) => mapper?.forgetOpenRun(runId),
      },
    );
  };

  // Presence is best-effort and must never throw into the turn loop — but it must also never
  // LIE. The mesh connect runs in the background, so an auto-prompt (`--prompt`) can open a real
  // turn while the endpoint is still connecting; dropping that "working" would leave the roster
  // showing the default `idle` for the whole first turn. So the latest desired status is latched
  // and replayed once the endpoint is up (last write wins — a stale one is never resurrected).
  type Presence = { status: "idle" | "working" | "waiting" | "offline"; activity?: string; presenceOnly?: boolean };
  let desired: Presence | undefined;
  let desiredCondition: PresenceCondition | null | undefined;
  let flushTimer: ReturnType<typeof setInterval> | undefined;
  // Presence writes go out IN CALL ORDER. `agent.setStatus("working")` clears the condition before
  // it publishes, and it awaits the connection first, so two fire-and-forget writes from one tick
  // can land in either order. Measured: a turn that failed in the tick it started published its
  // failure condition and then its own start's clear one millisecond later, and the presence
  // bucket (history 1) dropped the condition revision before any watcher read it. The chain keeps
  // the start's clear ahead of the failure's condition, so the condition is what the roster shows
  // until the NEXT turn starts.
  let presenceChain: Promise<void> = Promise.resolve();
  const inOrder = (write: () => Promise<void>): Promise<void> => {
    const next = presenceChain.then(write, write);
    presenceChain = next.catch(() => {});
    return next;
  };
  function armStatusFlush(): void {
    if (flushTimer) return;
    flushTimer = setInterval(() => {
      if ((!desired && desiredCondition === undefined) || !agent.connected) {
        if (!desired && desiredCondition === undefined) {
          clearInterval(flushTimer);
          flushTimer = undefined;
        }
        return;
      }
      const want = desired;
      const wantCondition = desiredCondition;
      desired = undefined;
      desiredCondition = undefined;
      clearInterval(flushTimer);
      flushTimer = undefined;
      inOrder(async () => {
        if (wantCondition !== undefined) await agent.setCondition(wantCondition);
        if (want) {
          if (want.presenceOnly) await agent.resetStatus(want.status, want.activity);
          else await agent.setStatus(want.status, want.activity);
        }
      })
        .catch(() => {
          if (!desired) desired = want;
          if (desiredCondition === undefined) desiredCondition = wantCondition;
          armStatusFlush();
        });
    }, STATUS_FLUSH_MS);
    flushTimer.unref?.();
  }
  const safeStatus = async (status: Presence["status"], activity?: string, presenceOnly = false): Promise<void> => {
    desired = { status, activity, presenceOnly };
    if (!agent.connected) return armStatusFlush();
    const want = desired;
    desired = undefined;
    await inOrder(async () => {
      try {
        // Requests are answered by the driver, not host-turn boundaries. Keep their waiting
        // presence from disarming the working-to-idle completion of the same native turn.
        // A later command or MCP item is not required for a completed turn to yield done.
        if (presenceOnly) await agent.resetStatus(status, activity);
        else await agent.setStatus(status, activity);
      } catch {
        if (!desired) desired = want;
        armStatusFlush();
      }
    });
  };

  const safeCondition = async (condition: PresenceCondition | null): Promise<void> => {
    desiredCondition = condition;
    if (!agent.connected) return armStatusFlush();
    const want = desiredCondition;
    desiredCondition = undefined;
    await inOrder(async () => {
      try {
        await agent.setCondition(condition);
      } catch {
        if (desiredCondition === undefined) desiredCondition = want;
        armStatusFlush();
      }
    });
  };

  let ready = false; // thread up — never drive before then
  /** Shared across app-server incarnations: a crash during launch must make the replacement await
   * the SAME mesh-readiness gate, not see a boolean and race ahead to a false `ready`. */
  let agentStart: Promise<void> | undefined;
  let shuttingDown = false; // a retirement owns the rest of this process (see shutdown() below);
  // declared here, with the rest of the loop's state, because the launch/restart tails read it to
  // decide whether they are still allowed to act — long before shutdown() itself is defined
  let driving = false; // re-entrancy guard around an in-flight turn/start
  let steering = false; // serialize steer batches
  let awaitingTurnEnd = false; // a driven turn is open — its surfaced ids ack at the boundary
  let surfaced: string[] = []; // EXACT ids fed into the open turn (start + steered)
  let briefed = false; // the boot channel briefing is prepended once
  let pendingPullHint: string | undefined; // focus @mention latch: its body was ack-dropped at
  // ingest, so a wake that can't run NOW must be remembered until a turn can carry it
  let steerSettled: Promise<unknown> = Promise.resolve(); // the last in-flight steer RPC — the
  // terminal handler waits on it so an accepted-but-unrecorded steer can never mis-ack
  let errorRetryTimer: ReturnType<typeof setTimeout> | undefined;
  let errorRetryMs = ERROR_RETRY_INITIAL_MS;

  function clearErrorRetry(resetDelay = false): void {
    if (errorRetryTimer) clearTimeout(errorRetryTimer);
    errorRetryTimer = undefined;
    if (resetDelay) errorRetryMs = ERROR_RETRY_INITIAL_MS;
  }

  function scheduleErrorRetry(): void {
    if (shuttingDown || errorRetryTimer || (agent.pendingWake() === 0 && !pendingPullHint)) return;
    const delay = errorRetryMs;
    errorRetryMs = Math.min(errorRetryMs * 2, ERROR_RETRY_MAX_MS);
    errorRetryTimer = setTimeout(() => {
      errorRetryTimer = undefined;
      if (driver.busy) return;
      // The latched pull hint has NO buffered inbox copy (its body was ack-dropped at ingest), so
      // pendingWake() can't see it — retry it explicitly, ahead of ordinary batches.
      if (pendingPullHint) void drive(pendingPullHint);
      else if (agent.pendingWake() > 0) void drive();
    }, delay);
    errorRetryTimer.unref?.();
  }

  /** Start a turn carrying the current automatic inbox batch (or `override` — a bare nudge that
   *  surfaces nothing to ack). Ack happens at the turn boundary, never here. */
  async function drive(override?: string): Promise<void> {
    // `shuttingDown` first: interrupting the live turn ends it, and that boundary would otherwise
    // re-drive the un-acked batch into a child we are in the middle of stopping — an endless
    // "app-server not running" retry that outlives the shutdown. The batch stays un-acked in the
    // stream instead (see the shutdown note below on what that does and does not promise).
    if (shuttingDown || !ready || driving || driver.busy || awaitingTurnEnd) return;
    driving = true;
    try {
      const parts: string[] = [];
      let ids: string[] = [];
      let turnIds: string[] = [];
      // Run turns ride the same composed injection; their ids commit as surfaced only once the
      // turn start is ACCEPTED below (two-phase — a failed start re-surfaces them, never a lie).
      const turnPeek = agent.peekPendingTurns();
      if (override) {
        parts.push(override);
      } else {
        const items = agent.peekInbox("automatic");
        if (items.length === 0 && !turnPeek) return;
        if (items.length > 0) {
          ids = items.map((i) => i.recvKey);
          const inj = formatInjection(items);
          if (inj) parts.push(inj);
        }
      }
      if (turnPeek) {
        turnIds = turnPeek.goalIds;
        parts.push(turnPeek.text);
      }
      if (parts.length === 0) return;
      if (!briefed) {
        briefed = true;
        const brief = agent.channelBriefing();
        if (brief) parts.unshift(brief);
      }
      surfaced = ids;
      // Arm BEFORE the await: the turn's end can race the turn/start response, and completeTurn
      // bails unless armed — arming after would drop the ack and wedge the loop.
      awaitingTurnEnd = true;
      await driver.startTurn(parts.join("\n\n"));
      // The turn ACCEPTED the pull hint — only now is the latch consumed. (A failed start keeps
      // it latched; the retry rail re-drives it, since no inbox copy can.)
      if (override && override === pendingPullHint) pendingPullHint = undefined;
      // Same acceptance commits the run turns: the injection is in the model's prompt now.
      if (turnIds.length) agent.commitSurfacedTurns(turnIds);
    } catch (e) {
      surfaced = [];
      awaitingTurnEnd = false;
      log(`drive failed: ${(e as Error).message}`);
      scheduleErrorRetry();
    } finally {
      driving = false;
=======
async function probeCodexAccount(driver: AppServerDriver, log: (msg: string) => void): Promise<void> {
  try {
    const acct = await driver.readAccount();
    // Codex's app-server reads no API key from the environment; only a saved login counts.
    if (acct.requiresOpenaiAuth !== false && !acct.account) {
      throw new Error(
        "codex reports no credentials (account/read: none) — run `codex login` (file-backed store), " +
        "or save an API key with `printenv OPENAI_API_KEY | codex login --with-api-key`; " +
        "refusing to join the mesh unauthenticated",
      );
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
    }
  } catch (e) {
    if ((e as Error).message.includes("no credentials")) throw e;
    log(`auth probe unavailable (${(e as Error).message}) — auth errors will surface on the first turn`);
  }
}

export async function runCodexHost(): Promise<void> {
  const out = createHostOutput();
  const config = configFromEnv();
  config.connector = "codex";
  const def = process.env.COTAL_AGENT_FILE?.trim() ? loadAgentFile(process.env.COTAL_AGENT_FILE.trim()) : undefined;
  const persona = def?.persona || undefined;
  const codexHome = prepareCodexHome(config.space, config.name);
  // Before Codex starts: MCP sign-in tokens of another lifecycle of this name go, or the seat does
  // not start (mcp-credentials.ts).
  const mcpSignIn = claimMcpCredentials(codexHome, config.lifecycleUid, out.log);
  const checkpoint = codexSessionCheckpoint(codexHome, config.lifecycleUid);
  const exactTarget = codexSessionTarget(process.env);
  const forkBundle = takeApprovedCodexFork();
  if (forkBundle && exactTarget) throw new Error("codex connector: an approved fork starts a new session, not a continued one");
  const codexBin = codexProgram(process.env.COTAL_CODEX_BIN?.trim() || process.env.COTAL_CODEX_RESOLVED_BIN?.trim() || "codex", process.env);
  const baseOverrides = configOverrides(config.model, config.variant, config.askPermissions === true, process.env.COTAL_CODEX_SERVICE_TIER?.trim() || undefined);
  const launchPrompt = process.env.COTAL_CODEX_PROMPT?.trim();
  const tuiEnabled = envFlag(process.env, "COTAL_CODEX_TUI") ?? process.stdout.isTTY === true;
  const control = controlFromEnv();
  const ownAnchor = deriveOwnAnchor(import.meta.url);

  let loadedWorker: LoadedCodexWorker = await loadInitialWorker(ownAnchor, codexHome);
  let activeWorker!: CodexWorkerHandle;
  let swapCoordinator: ReturnType<typeof createCodexSwapCoordinator> | undefined;
  let ready = false;
  let permissionRecoveryHeld = false;
  const permissionRecoveryListeners = new Set<(held: boolean) => void>();
  let shuttingDown = false;
  let establishedThread: string | undefined;
  let checkpointedThread: string | undefined;
  let forkedThread: string | undefined;
  let controlServer: ReturnType<typeof startCodexControlServer> | undefined;

  const mcp = await startDelegatedCotalMcp(
    { version: loadedWorker.mod.connectorVersion(), tools: [], async run() { return { isError: true, text: "worker not initialized" }; } },
    out.log,
    () => activeWorker?.boundThread(),
  );
  const driver = createSupervisorDriver({
    config, persona, codexHome, codexBin, baseOverrides, mcp, mcpSignIn,
    requirePrimer: checkpoint !== undefined,
    log: out.log,
    hold: (request) => activeWorker?.holdRequest(request) ?? false,
  });

  const logPath = join(codexHome, "host.log");
  const tui = codexHostTui({
    enabled: tuiEnabled,
    codexHome,
    bin: codexBin,
    ready: () => activeWorker?.isTuiReady() && driver.remote && driver.thread ? { remote: driver.remote, threadId: driver.thread } : undefined,
    handoff: (remote, threadId) => out.handoffTerminal(logPath, remote.url, threadId),
    error: (e) => out.tellOperator(`codex TUI failed to launch: ${e.message} (host log: ${logPath})`),
    quit: (code) => {
      if (code === 0) out.log("codex TUI exited (0) — leaving the mesh");
      else out.tellOperator(`codex TUI exited unexpectedly (${code}) — leaving the mesh; details in ${logPath}`);
      void shutdown(code === 0 ? 0 : 1);
    },
  });

  const superseded = (gen: number): boolean => {
    if (shuttingDown) {
      out.log(`app-server incarnation ${gen} stood down - a shutdown owns the rest of this process`);
      return true;
    }
    if (driver.isCurrent(gen)) return false;
    out.log(`app-server incarnation ${gen} was superseded - leaving the rest to the current one`);
    return true;
  };

  async function die(reason: string): Promise<never> {
    out.log(`fatal: ${reason}`);
    tui.stop();
    try { await driver.stop(); } catch { /* leaving anyway */ }
    try { await mcp.close(); } catch { /* leaving anyway */ }
    try { await activeWorker?.stopAgent(); } catch { /* leaving anyway */ }
    controlServer?.close();
    swapCoordinator?.cleanup();
    loadedWorker.cleanup();
    if (driver.lastOutput.trim()) out.log("the app-server wrote output before it stopped; it is not logged because it can carry MCP server settings");
    process.exit(1);
  }

  async function shutdown(code = 0): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    if (code === 0 && checkpointedThread) {
      try { persistCodexSession(checkpoint, checkpointedThread, "quit"); }
      catch (error) { out.log(`could not record Codex session quit: ${(error as Error).message}`); }
    }
    const forced = setTimeout(() => {
      out.log(`clean mesh leave did not finish in ${SHUTDOWN_GRACE_MS}ms — exiting anyway`);
      loadedWorker.cleanup();
      process.exit(code);
    }, SHUTDOWN_GRACE_MS);
    forced.unref?.();
    try { tui.stop(); } catch { /* ignore */ }
    try { await driver.interrupt(); await driver.stop(); } catch { /* ignore */ }
    try { await activeWorker?.shutdownDrain(); } catch { /* forced-exit timer owns deadline */ }
    try { await mcp.close(); } catch { /* ignore */ }
    // A clean exit takes the seat's MCP sign-ins with it: they last one lifecycle.
    if (code === 0) dropMcpCredentials(codexHome);
    try {
      await activeWorker?.stopAgent();
    } finally {
      controlServer?.close();
      loadedWorker.cleanup();
      clearTimeout(forced);
      process.exit(code);
    }
  }

  const surface: CodexSupervisorSurface = {
    config, persona, codexHome, checkpoint, codexBin, baseOverrides, launchPrompt, driver, tui, mcp,
    writeLogLine: out.writeLogLine,
    log: out.log,
    feed: out.feed,
    isStopping: () => shuttingDown,
    isReady: () => ready,
    isPermissionRecoveryHeld: () => permissionRecoveryHeld,
    watchPermissionRecoveryHeld: (listener) => {
      permissionRecoveryListeners.add(listener);
      return () => permissionRecoveryListeners.delete(listener);
    },
    setReady: (value: boolean) => { ready = value; },
    getCheckpointedThread: () => checkpointedThread,
    setCheckpointedThread: (threadId) => { checkpointedThread = threadId; },
    getEstablishedThread: () => establishedThread,
    setEstablishedThread: (threadId) => { establishedThread = threadId; },
    getExactTargetThread: () => exactTarget?.threadId,
    getForkedThread: () => forkedThread,
    onLatchCleared: () => swapCoordinator?.onLatchCleared(),
    die,
    requestShutdown: shutdown,
  };

  activeWorker = loadedWorker.mod.createCodexWorker(surface);
  mcp.setDelegate(activeWorker.mcpDelegate());
  swapCoordinator = createCodexSwapCoordinator({
    anchor: ownAnchor,
    codexHome,
    surface,
    getWorker: () => activeWorker,
    getLoaded: () => loadedWorker,
    commitWorker: (worker, loaded) => {
      activeWorker = worker;
      loadedWorker = loaded;
    },
    isStopping: () => shuttingDown,
    log: out.log,
  });

  let restartAt: number[] = [];
  driver.on("closed", (code: number) => {
    if (shuttingDown || driver.stopped) return;
    const openingThread = driver.thread;
    if (!establishedThread && openingThread && findRollout(codexHome, openingThread)) establishedThread = openingThread;
    tui.stop();
    ready = false;
    const unansweredSettings = driver.unansweredPermissionSettings;
    permissionRecoveryHeld = driver.hasUnansweredPermissionWrite;
    for (const listener of permissionRecoveryListeners) listener(permissionRecoveryHeld);
    if (permissionRecoveryHeld) driver.fencePermissionRecovery();
    activeWorker.onAppServerClosed(code);
    if (permissionRecoveryHeld) {
      out.log(`app-server exited (${code}) with an unanswered permission write for ${unansweredSettings.join(" and ")} — this runtime requires a deliberate stop and relaunch`);
      return;
    }
    const now = Date.now();
    restartAt = restartAt.filter((t) => now - t < RESTART_WINDOW_MS);
    restartAt.push(now);
    if (restartAt.length > MAX_RESTARTS) {
      void die(`app-server exited (${code}) — ${restartAt.length} crashes in ${RESTART_WINDOW_MS / 1000}s`);
      return;
    }
    out.log(`app-server exited (${code}) — restarting it (${restartAt.length}/${MAX_RESTARTS})`);
    void (async () => {
      const launch = driver.start(exactTarget?.threadId ?? forkedThread ?? establishedThread);
      const gen = driver.gen;
      let tid: string;
      try {
        tid = await launch;
        if (superseded(gen)) return;
        establishedThread = tid;
      } catch (e) {
        if (!superseded(gen)) await die(`app-server restart failed: ${(e as Error).message}`);
        return;
      }
      try { await driver.awaitMcpReady(MCP_SERVER_NAME, gen); }
      catch (e) { if (!superseded(gen)) await die(`app-server restarted without the cotal tools: ${(e as Error).message}`); return; }
      try { await activeWorker.comeOnline(tid, gen); }
      catch (e) { if (!superseded(gen)) await die(`app-server restarted but ${(e as Error).message}`); return; }
      if (superseded(gen)) return;
      ready = true;
      out.log(`app-server restarted — thread ${tid}`);
      tui.start();
      await activeWorker.onAppServerRestarted(tid, gen);
    })();
  });
  driver.on("error", (e: Error) => out.log(`app-server error: ${e.message}`));

  if (control) {
    controlServer = startCodexControlServer(control, {
      getWorker: () => activeWorker,
      onShutdown: () => void shutdown(),
      onUpgradeConnector: (frame) => swapCoordinator!.handleUpgrade(frame),
    });
  }
  scrubLaunchMaterial();
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
  process.on("SIGHUP", () => void shutdown());

  await requireCodexProgram(codexBin, controlServer, mcp, loadedWorker);

  let gen = -1;
  try {
    if (forkBundle) forkedThread = await forkApprovedCodexBundle({ codexHome, bundle: forkBundle, bin: codexBin, cwd: process.cwd(), configOverrides: baseOverrides });
    const launch = driver.start(exactTarget?.threadId ?? forkedThread);
    gen = driver.gen;
    const threadId = await launch;
    if (superseded(gen)) return;
    establishedThread = threadId;
    await probeCodexAccount(driver, out.log);
    await driver.awaitMcpReady(MCP_SERVER_NAME, gen);
    await activeWorker.comeOnline(threadId, gen);
    if (superseded(gen)) return;
    ready = true;
    await activeWorker.publishIdle();
    if (superseded(gen)) return;
    out.log(`ready — space="${config.space}" name="${config.name}"${config.role ? ` role="${config.role}"` : ""}`);
    tui.start();
    await activeWorker.startInitialDrive(launchPrompt);
  } catch (e) {
    if (gen >= 0 && superseded(gen)) {
      out.log(`initial launch did not finish (${(e as Error).message}) - the restart is completing it`);
      return;
    }
    tui.stop();
    await driver.stop().catch(() => {});
    await mcp.close().catch(() => {});
    await activeWorker.stopAgent().catch(() => {});
    controlServer?.close();
    swapCoordinator?.cleanup();
    loadedWorker.cleanup();
    throw e;
  }
}
