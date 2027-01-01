import {
  discardLaunchArtifacts,
  ownedLaunchArtifactDirs,
  reclaimWithChild,
  registry,
  SpawnRefused,
  type AgentHandle,
  type AttachSession,
  type LaunchSpec,
  type Runtime,
  type RuntimeKind,
  type RuntimeProvider,
  type RuntimeReference,
  rejectionText,
} from "@cotal-ai/core";
import { CustodialPtyRuntime } from "./custodial-pty.js";
import { LegacyPtyRuntime } from "./pty.js";
import { ptyPlatformRefusal } from "./pty-platform.js";
import { HostedPtyRuntime } from "./hosted-pty.js";
import { unsupportedTransport, type EndingNote } from "@cotal-ai/seat";
import { manifestExtensionNames, materializeFromManifest, runtimeInstallHint } from "@cotal-ai/workspace";

export type { Runtime, RuntimeKind, AgentHandle, AttachSession } from "@cotal-ai/core";

/** Creating a seat handle can cross a private executor boundary. The runtime plugin interface
 * remains synchronous; the Manager waits for ownership before it exposes the new handle. */
export type ExecutionRuntime = Omit<Runtime, "spawn" | "spawnDelegated" | "adopt" | "reserve"> & {
  spawn(...args: Parameters<Runtime["spawn"]>): AgentHandle | Promise<AgentHandle>;
  spawnDelegated?(...args: Parameters<NonNullable<Runtime["spawnDelegated"]>>): AgentHandle | Promise<AgentHandle>;
  adopt?(...args: Parameters<NonNullable<Runtime["adopt"]>>): AgentHandle | Promise<AgentHandle>;
  reserve?(): RuntimeReference | Promise<RuntimeReference>;
};

export interface RuntimeExecution {
  defaultRuntime: ExecutionRuntime;
  loadRuntime(kind: string): Promise<ExecutionRuntime>;
}

export async function materializeSeatRuntime(asked: string, version: string, localLaunch = false): Promise<void> {
  if (!manifestExtensionNames("runtime").includes(asked)) throw new Error(runtimeInstallHint(asked));
  await materializeFromManifest<RuntimeProvider>({ kind: "runtime", name: asked }, { hint: ref => runtimeInstallHint(ref.name), expectedGeneration: version, localLaunch });
}

/** Adopt a durable handle, or refuse by name when this runtime has no adopt method. */
export function requireRuntimeAdopt(runtime: Runtime, reference: RuntimeReference): AgentHandle;
export function requireRuntimeAdopt(runtime: ExecutionRuntime, reference: RuntimeReference): AgentHandle | Promise<AgentHandle>;
export function requireRuntimeAdopt(runtime: ExecutionRuntime, reference: RuntimeReference): AgentHandle | Promise<AgentHandle> {
  if (typeof runtime.adopt !== "function")
    throw new Error(`runtime "${runtime.kind}" does not support adopt`);
  return runtime.adopt(reference);
}

/** What a {@link CustodialRuntime.reap} proved. `absent`: the custody record for that reference
 *  could not be read. That is a statement about ADDRESSABILITY, not about liveness, and the two are
 *  not the same fact: a custodian that dies after spawning its child and before writing the record
 *  leaves a LIVE seat and no record, and a stale or wrong reference looks for a record that exists
 *  at a different path. `retained`: the record was read, but nothing on this host could prove the
 *  seat's processes gone (`unprovable`), or a contained group still held members at the bound
 *  (`members-remain`). `reaped`: the seat's processes were proved gone. Only `reaped` proves
 *  anything about a process. */
export type RuntimeReapEvidence =
  | { outcome: "absent" }
  | { outcome: "reaped"; detail: string }
  | { outcome: "retained"; reason: "unprovable" | "members-remain"; detail: string };

/** Why a reap did not prove a seat gone. `no-reference`: no custody reference reached the reap at
 *  all, so there was nothing to address. The other three are the runtime's own outcomes. */
export type RuntimeUnprovenReason = "absent" | "no-reference" | "unprovable" | "members-remain";

/** A reap that could not PROVE the seat gone, thrown by {@link requireRuntimeReap} on an `absent` or
 *  `retained` outcome so no caller can render it as a disposal it did not make. Carries the
 *  reference (when one existed) and the reason, so the operator has what to search for and why. */
export class RuntimeReapUnproven extends Error {
  readonly reference: RuntimeReference | undefined;
  readonly reason: RuntimeUnprovenReason;
  constructor(runtimeKind: string, reference: RuntimeReference | undefined, reason: RuntimeUnprovenReason, detail?: string) {
    const ref = reference === undefined ? "no custody reference" : `${reference.kind}:${reference.id}`;
    const why =
      reason === "absent"
        ? `runtime "${runtimeKind}" holds no custody record for ${ref}, so the seat it addresses is NOT proved gone; ` +
          `a custodian that died before writing its record leaves a live seat behind this same outcome`
        : reason === "no-reference"
          ? `runtime "${runtimeKind}" custodies its seats, but no custody reference reached this reap, so any seat it launched is NOT proved gone`
          : `runtime "${runtimeKind}" retained ${ref} (${reason}), so the seat it addresses is NOT proved gone`;
    super(detail === undefined ? why : `${why}: ${detail}`);
    this.name = "RuntimeReapUnproven";
    this.reference = reference;
    this.reason = reason;
  }
}

/**
 * A runtime that OWNS the processes it starts, durably enough to address them after the manager
 * that started them is gone.
 *
 * This is deliberately NOT on the core {@link Runtime} contract. Core hosts the extension contracts
 * so that any backend can implement them, and these two cannot be implemented by a backend that
 * delegates to an external surface: `tmux`, `cmux`, `orca` and `herdr` do not own a process to
 * signal or a custody record to pre-mint against, so the methods would have no meaning for them
 * rather than merely no implementation. `adopt` stays on the generic contract because "reattach to
 * a handle you created" is something a delegating backend could one day mean.
 *
 * `reserve` mints the custody reference BEFORE any process exists, so the caller can record it
 * durably and hand the same reference to `spawn`; the reference then precedes the processes it
 * addresses. `reap` signals only a process whose identity it verifies against its own record,
 * proves the seat and the work covered by its custody mechanism gone, and forgets the record.
 * Legacy PTY reap covers the original process group, not detached sessions; automatic restart
 * requires the separate Runtime.reapWork guarantee.
 */
export interface CustodialRuntime extends Runtime {
  reserve(): RuntimeReference;
  /** Also removes the launch artifacts (core launch-artifacts) the custody record still lists, once
   *  the seat is proved gone, even when another manager launched it. */
  reap(reference: RuntimeReference): Promise<RuntimeReapEvidence>;
}

/** Whether this backend can hand off process custody. */
export function isCustodialRuntime(runtime: Runtime): runtime is CustodialRuntime;
export function isCustodialRuntime(runtime: ExecutionRuntime): runtime is ExecutionRuntime & { reserve: NonNullable<ExecutionRuntime["reserve"]>; reap: CustodialRuntime["reap"] };
export function isCustodialRuntime(runtime: ExecutionRuntime): boolean {
  const r = runtime as Partial<CustodialRuntime>;
  return typeof r.reserve === "function" && typeof r.reap === "function";
}

/** What a release check found. `advisory` is census text, never proof. */
export type RuntimeReleaseCheck = { ok: true; advisory: string } | { ok: false; reason: "populated" | "launch-in-progress"; detail: string };

/** A custodial backend an operator can release a retained seat from: check, seal its launch, then
 *  remove its custody. None of these sends a signal. */
export interface ReleasableRuntime extends CustodialRuntime {
  checkRelease(reference: RuntimeReference): RuntimeReleaseCheck;
  sealRelease(reference: RuntimeReference): Promise<RuntimeReleaseCheck>;
  removeCustody(reference: RuntimeReference): void;
}

export function isReleasableRuntime(runtime: Runtime): runtime is ReleasableRuntime {
  const r = runtime as Partial<ReleasableRuntime>;
  return isCustodialRuntime(runtime) && typeof r.checkRelease === "function" && typeof r.sealRelease === "function" && typeof r.removeCustody === "function";
}

/** Reap an orphaned custody by reference, or refuse by name when this runtime does not custody its
 *  own processes. Absent and retained mean REFUSE, never "assume gone": the lifecycle stays held
 *  rather than retiring over a live seat. */
export async function requireRuntimeReap(
  runtime: ExecutionRuntime,
  reference: RuntimeReference,
  ending: EndingNote,
): Promise<{ outcome: "reaped"; detail: string }> {
  if (typeof (runtime as Partial<CustodialRuntime>).reap !== "function")
    throw new Error(`runtime "${runtime.kind}" does not support reap; the orphaned process for ${reference.kind}:${reference.id} cannot be proved gone`);
  const evidence = await (runtime as CustodialRuntime).reap(reference);
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  // The refusal this function's contract promises, made structural: only `reaped` leaves here, so
  // the return type carries no branch a caller could render as success.
  if (evidence.outcome === "absent") throw new RuntimeReapUnproven(runtime.kind, reference, "absent");
  if (evidence.outcome === "retained") throw new RuntimeReapUnproven(runtime.kind, reference, evidence.reason, evidence.detail);
  return evidence;
}

=======
  // The refusal this function's contract promises, made structural: `absent` never leaves here, so
  // the return type carries no branch a caller could render as success. Placing it at the callsites
  // instead left each one free to describe an unread record as a reaped process, which is what both
  // of them did.
  if (evidence.outcome === "absent") throw new RuntimeReapUnproven(runtime.kind, reference);
  if (!ending.confirmed && ending.kind === "requested")
    throw new Error("the seat ended, but its ending could not be saved and it may start again after a computer restart");
  return evidence;
}

/**
 * The built-in `pty` runtime on every platform. It spawns in-process and never starts a custodian
 * (#1391). On Linux it still adopts and reaps seats that an earlier `CustodialPtyRuntime` launched,
 * so a manager can drain custody records left by a pre-repair manager.
 */
class PtyRuntime extends LegacyPtyRuntime {
  private custodial?: CustodialPtyRuntime;

  private legacyCustody(): CustodialPtyRuntime {
    if (process.platform !== "linux") throw unsupportedTransport();
    return (this.custodial ??= new CustodialPtyRuntime());
  }

  override adopt(reference: RuntimeReference): AgentHandle {
    return this.legacyCustody().adopt(reference);
  }

  reap(reference: RuntimeReference): Promise<RuntimeReapEvidence> {
    return this.legacyCustody().reap(reference);
  }
}

>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
/** How a manager picks its backend. `auto` is the deterministic default — always `pty`. External
 *  runtimes are never auto-selected; choose one explicitly, which resolves
 *  the integration from the registry and fails loud if it isn't imported. No fallbacks. */
export type RuntimeMode = RuntimeKind | "auto";

/** Build the runtime a manager will spawn through. `pty` ships with the manager and is what `auto`
 *  resolves to. Every other name resolves a self-registered {@link RuntimeProvider}; an explicit
 *  provider that is absent or unreachable throws, never a silent fallback to pty. A `recorded` seat's
 *  provider may be unreachable: its reference tells whether it still runs, and a spawn checks again. */
export function createRuntime(mode: RuntimeMode, session: string, hosted?: { space: string; managerInstanceId: string }, recorded = false): Runtime {
  const backend = ownLaunchArtifacts(createBackend(mode, session, recorded));
  // A Manager in a service unit of its own keeps its terminal seats under custodians outside it.
  if (hosted && process.platform === "linux" && backend instanceof PtyRuntime) return new HostedPtyRuntime(backend, hosted);
  return backend;
}

function createBackend(mode: RuntimeMode, session: string, recorded: boolean): Runtime {
  const kind: RuntimeKind = mode === "auto" ? "pty" : mode;
  if (kind === "pty") {
    // node-pty's native spawn-helper hangs before exec under Bun — it never becomes the child, so
    // every agent wedges at "starting…" with no error. Fail loud rather than silently break the mesh:
    // the pty runtime is Node-only. External runtimes drive their own CLIs (no node-pty), so they're fine.
    if (process.versions.bun)
      throw new Error(
        `the pty runtime requires Node.js - the manager is running under Bun (v${process.versions.bun}), ` +
          `where @lydell/node-pty's spawn-helper hangs before exec and every agent wedges at "starting…". ` +
          `Run the manager under node, or install and select an external runtime.`,
      );
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    // The fork's custody contract: every Linux seat runs under a custodian.
    if (process.platform === "linux") return new CustodialPtyRuntime();
    return new LegacyPtyRuntime();
=======
    const refusal = ptyPlatformRefusal();
    if (refusal) throw new Error(refusal);
    return new PtyRuntime();
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
  }
  let provider: RuntimeProvider;
  try {
    provider = registry.resolve<RuntimeProvider>("runtime", kind);
  } catch {
    throw new Error(
      `unknown runtime "${kind}" - install its integration with \`cotal ext add <npm-package>\`, or import it in this composition root`,
    );
  }
  if (!recorded && !provider.available())
    throw new Error(`${kind} runtime requested but it is not reachable`);
  return provider.create({ session });
}

/**
 * The launcher's half of core launch-artifacts, installed on every runtime this module creates so it
 * holds for every backend: a spec's private files are removed only once the runtime has proved its
 * child gone.
 *
 * - A runtime that launches under a custodian hands the files
 *   to the seat's custodian, the parent of the child: it removes them when it sees that child exit,
 *   so they go on exit, stop and the custodian's own unattended timeout whether or not any manager
 *   is still alive. The runtime removes them on a refusal made before any process existed. The end
 *   of this manager's attach stream proves nothing, since a custodian that dies leaves its child
 *   running, so nothing here listens to it. Its reap, once it proves the seat gone, removes what the
 *   custody record still lists, which covers a custodian killed before its child exited and a
 *   removal that failed.
 * - Any other runtime, the built-in pty included, gets the spec through core `reclaimWithChild`, so
 *   a watcher beside the child removes the files once the child is gone even when this manager was
 *   killed. This manager also discards on the exit its attach session streams (the in-process pty).
 *   One that cannot attach (tmux, cmux, orca, herdr) is polled through `status()`, and its
 *   `waitForExit`, the proof every stop already awaits, confirms the exit before the files go.
 * - A spawn that throws {@link SpawnRefused} failed before it handed the spec's command to anything
 *   that could start it, so its files go at once. Any other throw is not proof that nothing
 *   started (a backend can fail after its child is up), so its files stay for the child's watcher,
 *   or for the OS temp reaper when no child started.
 * - A removal that fails is tried again every few seconds until it succeeds.
 */
function ownLaunchArtifacts(runtime: Runtime): Runtime {
  if (isCustodialRuntime(runtime)) return runtime;
  const spawn = runtime.spawn.bind(runtime);
  runtime.spawn = (name, spec, cwd, reference) => {
    let launch: LaunchSpec;
    try {
      launch = reclaimWithChild(spec);
    } catch (error) {
      removeOwned(name, ownedLaunchArtifactDirs(spec.artifacts));
      throw new SpawnRefused(rejectionText(error));
    }
    let handle: AgentHandle;
    try {
      handle = spawn(name, launch, cwd, reference);
    } catch (e) {
      if (e instanceof SpawnRefused) removeOwned(name, spec.artifacts);
      throw e;
    }
    try {
      if (spec.artifacts?.length) discardOnExit(name, handle, spec.artifacts);
    } catch (error) {
      if (error instanceof SpawnRefused) throw new Error(rejectionText(error), { cause: error });
      throw error;
    }
    return handle;
  };
  return runtime;
}

/** How often a handle with no exit stream is asked whether its child has exited, and how often a
 *  failed removal is tried again. */
const EXIT_POLL_MS = 5_000;

/** Remove artifacts whose child is proved gone or never started. Ownership ends when the removal
 *  succeeds, not when it is tried: a failure keeps a timer retrying it. */
export function removeOwned(name: string, artifacts: readonly string[] | undefined): void {
  if (!artifacts?.length) return;
  let retry: ReturnType<typeof setInterval> | undefined;
  const attempt = () => {
    try {
      discardLaunchArtifacts(artifacts);
    } catch (e) {
      if (!retry) {
        console.error(`! ${name}: ${rejectionText(e)}; trying again every ${EXIT_POLL_MS / 1000}s`);
        retry = setInterval(attempt, EXIT_POLL_MS);
        retry.unref();
      }
      return;
    }
    clearInterval(retry);
  };
  attempt();
}

function discardOnExit(name: string, handle: AgentHandle, artifacts: readonly string[]): void {
  let done = false;
  // Both the watcher and wrapped waitForExit can finish; cleanup must stay idempotent.
  const finish = () => {
    if (done) return;
    done = true;
    removeOwned(name, artifacts);
  };
  // Wrapped, never called at spawn: a runtime bounds its wait for a stop (tmux gives up after
  // seconds), so a wait started at spawn would give up on every seat that outlives that bound.
  const wait = handle.waitForExit?.bind(handle);
  if (wait) handle.waitForExit = () => wait().then(finish);
  watchProvedExit(handle, finish, () => !done);
}

/** Call `onExit` once the runtime proves `handle`'s child gone, until `watching` turns false. A
 *  handle with no exit stream is polled through `status()` and its `waitForExit` confirms the exit,
 *  so a seat that ends on its own is seen as well as one that is stopped. Returns false when the
 *  handle can do neither, so no exit of its child will ever be seen. */
export function watchProvedExit(handle: AgentHandle, onExit: () => void, watching: () => boolean): boolean {
  let session: AttachSession;
  try {
    session = handle.attach();
  } catch {
    return pollProvedExit(handle, onExit, watching, EXIT_POLL_MS);
  }
  let finished = false;
  let unsubscribe: (() => void) | undefined;
  const finish = () => {
    if (finished) return;
    finished = true;
    unsubscribe?.();
    if (watching()) onExit();
  };
  unsubscribe = session.onExit(finish);
  // A session may replay its exit during subscription, before returning its disposer.
  if (finished) unsubscribe();
  // A child that exited before the subscription may fire no event for it.
  else if (handle.status() === "exited") finish();
  return true;
}

/** Call `onExit` once `handle`'s `status()`, read every `pollMs`, says its child exited and its
 *  `waitForExit` confirms it, until `watching` turns false. Returns false when the handle has no
 *  `waitForExit`, so no exit of its child can be proved. */
export function pollProvedExit(handle: AgentHandle, onExit: () => void, watching: () => boolean, pollMs: number): boolean {
  if (!handle.waitForExit) return false;
  let waiting = false;
  const poll = setInterval(() => {
    if (!watching()) {
      clearInterval(poll);
      return;
    }
    if (waiting) return;
    const proof = exitProof(handle);
    if (!proof) return;
    waiting = true;
    proof.then(
      () => {
        clearInterval(poll);
        if (watching()) onExit();
      },
      () => {
        waiting = false;
      },
    );
  }, pollMs);
  poll.unref();
  return true;
}

/** `handle`'s `waitForExit` once its `status()` says its child exited, or undefined while the child
 *  runs, while `status()` throws, or when the handle has no `waitForExit`. */
export function exitProof(handle: AgentHandle): Promise<void> | undefined {
  const wait = handle.waitForExit?.bind(handle);
  // Called from a continuation so a wait that throws becomes a rejection.
  return wait && saysExited(handle) ? Promise.resolve().then(wait) : undefined;
}

/** Whether `handle`'s `status()` says that its child exited. A status that throws says nothing. */
export function saysExited(handle: AgentHandle): boolean {
  try {
    return handle.status() === "exited";
  } catch {
    return false;
  }
}
