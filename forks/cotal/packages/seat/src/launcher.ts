import { spawn, spawnSync } from "node:child_process";
import { chmodSync, chownSync, closeSync, constants, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { discardSeatArtifacts } from "./artifacts.js";
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
import { assertSeatId, capabilityToken, exitPath, processStartToken, fencePath, processStatFields, readSeatFileNoFollow, recordPath, seatId, socketPath, type SeatRecord, readRecord } from "./record.js";
import { CONFIRM_TIMEOUT_MS, unattendedMs, assertSocketPathFits, unsupportedTransport } from "./protocol.js";
import { tryLockFd } from "./peercred.js";
import type { CustodianTestSeam } from "./custodian.js";
import { agentPrimaryGid, createSeatCgroup, moveIntoSeatCgroup, ownCgroup, removeSeatCgroup, trustedSetpriv, type SeatCgroup } from "./cgroup.js";
=======
import { assertSeatId, capabilityToken, exitPath, processStartToken, processStatFields, recordPath, seatId, socketPath, statRuns, writePrivate, type SeatRecord, readRecord } from "./record.js";
import { unattendedMs, assertSocketPathFits, unsupportedTransport } from "./protocol.js";
import { assignmentOf } from "./controller-fence.js";
import { holdLifecycleOf } from "./hold.js";
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff

export interface SeatLaunchSpec {
  command: string;
  args: string[];
  env?: Record<string, string>;
  confirm?: string;
  confirmBefore?: readonly import("./startup-confirm.js").StartupReply[];
  confirmReady?: readonly string[];
  confirmBlockers?: readonly import("./startup-confirm.js").StartupBlocker[];
  /** The launch's private temporary directories, recorded on the seat record (see SeatRecord). */
  artifacts?: string[];
}

export interface LaunchSeatOpts {
  root: string;
  name: string;
  spec: SeatLaunchSpec;
  cwd: string;
  /** A custody id the caller minted BEFORE this launch, so a durable record of the seat can exist
   *  before its processes do. Omitted mints one here, as before. It names a directory under
   *  `root`, so it must carry the seat-id shape and must not already hold a record. */
  id?: string;
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  /** Layer 3: the manager's delegated cgroup. The seat cgroup `<base>/seat-<id>` must not exist yet;
   *  the custodian is moved into it and spawns no child outside it. */
  cgroupBase?: string;
  /** The uid the custodian and its child run as. Omitted is this process's euid. A distinct uid needs
   *  euid 0: the seat directory is chowned to it and the custodian is spawned with its uid and gid. */
  agentUid?: number;
=======
  /** The space and Manager instance this seat is launched for, both or neither. A custodian
   *  launched without them serves only a protocol v1 controller. */
  space?: string;
  managerInstanceId?: string;
  /** The seat's lifecycle uid, for a seat its holder's release holds for the next claim with no time
   *  bound. Needs the assignment. Omitted, a release arms the unattended clock, as before. */
  holdLifecycleUid?: string;
  /** A program that starts the custodian for this launch, run as `program ...args node custodian ...`:
   *  a caller that must place the custodian outside its own process tree (a service manager's scope)
   *  passes it. `program` must be an absolute path and nothing resolves it on PATH; `args` are passed
   *  as they are, with no shell. `env` is added to the scrubbed environment the wrapper starts with
   *  (`PATH` and the run marker), for what the wrapper itself needs, such as a user bus address; a
   *  wrapper that execs the custodian hands it the same environment. Omitted, the custodian is
   *  spawned directly, as before. */
  wrapper?: { program: string; args: readonly string[]; env?: Readonly<Record<string, string>> };
  workScope?: import("./work-scope.js").WorkScopeRunner;
  ending?: import("./ending-file.js").RunEndingTarget;
}

/** The wrapper as given, or a refusal naming what is wrong with it. Nothing is resolved or rewritten. */
function checkedWrapper(wrapper: LaunchSeatOpts["wrapper"]): LaunchSeatOpts["wrapper"] {
  if (wrapper === undefined) return undefined;
  if (typeof wrapper.program !== "string" || !isAbsolute(wrapper.program))
    throw new Error("a custodian wrapper program must be an absolute path");
  if (!Array.isArray(wrapper.args) || wrapper.args.some((arg) => typeof arg !== "string" || arg.includes("\0")))
    throw new Error("a custodian wrapper's arguments must be strings with no NUL byte");
  for (const [key, value] of Object.entries(wrapper.env ?? {})) {
    if (!/^[A-Z_][A-Z0-9_]*$/.test(key) || key === "PATH" || key === "COTAL_RUN" || typeof value !== "string" || value.includes("\0"))
      throw new Error("a custodian wrapper's environment must name plain upper-case variables other than PATH and COTAL_RUN, with string values");
  }
  return wrapper;
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
}

function packageRoot(): string {
  return dirname(dirname(fileURLToPath(import.meta.url)));
}

/** Always the compiled entry. tsx loading `src/` must not spawn a missing `src/custodian.js`. */
function custodianEntry(): string {
  const path = join(packageRoot(), "dist", "custodian.js");
  if (!existsSync(path)) throw new Error(`custodian entry missing at ${path}; build @cotal-ai/seat first`);
  return path;
}

/**
 * The RUN this launch belongs to, as an argv marker a census can read straight out of
 * `/proc/<pid>/cmdline` (#1648).
 *
 * Orphan custodians carried the worktree path only as their cwd, so finding them meant walking
 * `/proc/*\/cwd`, which needs the right uid for every pid on the box and cannot say WHICH run left
 * one behind. `COTAL_RUN` names the run when a caller sets it (a suite runner, a CI job); otherwise
 * the launching process's own pid names it, which is still enough to tell one run's orphans from
 * another's. It goes on ARGV, not only in the environment: `/proc/<pid>/cmdline` is world-readable
 * while `/proc/<pid>/environ` is readable by the owner alone, so argv is the half a census can rely
 * on. It carries no secret: the launch JSON (token, provider keys) still arrives on stdin.
 */
export const RUN_MARKER_FLAG = "--cotal-run";

/** This process's parent, from `/proc/<pid>/stat` field 4. Undefined when the pid is gone. */
function parentOf(pid: number): number | undefined {
  const ppid = Number(processStatFields(pid)?.[1]);
  return Number.isSafeInteger(ppid) && ppid > 1 ? ppid : undefined;
}

/**
 * `COTAL_RUN` as the nearest ancestor set it, when this process no longer has it.
 *
 * A suite that builds a child environment scrubs every `COTAL_` key, which is the correct rule for
 * connection material and takes `COTAL_RUN` with it. The run is then invisible to the launcher, the
 * marker degrades to this process's pid, and the runner's census cannot attribute the custodian to
 * the run that started it. Measured: a child spawned through that scrub reported
 * `child_saw_COTAL_RUN: null` and `claimed_by_run_census: false`.
 *
 * The environment of an ancestor still has it, because the scrub copies rather than edits the
 * parent. `/proc/<pid>/environ` is readable by its owner, and every process in this chain belongs to
 * the same uid, so a short walk recovers the run without weakening the scrub or asking every suite
 * to remember an exception. Bounded to 16 hops so a pathological chain cannot spin, and it stops at
 * pid 1, which owns no run.
 */
function inheritedRun(startPid: number): string | undefined {
  let pid = parentOf(startPid);
  for (let hop = 0; hop < 16 && pid !== undefined; hop++) {
    try {
      const entry = readFileSync(`/proc/${pid}/environ`, "utf8")
        .split("\0")
        .find((s) => s.startsWith("COTAL_RUN="));
      const value = entry?.slice("COTAL_RUN=".length).trim();
      if (value) return value;
    } catch {
      // Not ours to read, or it exited mid-walk. Keep climbing: a readable ancestor may be further up.
    }
    pid = parentOf(pid);
  }
  return undefined;
}

export function runMarker(env: NodeJS.ProcessEnv = process.env, pid: number = process.pid): string {
  const named = env.COTAL_RUN?.trim() ?? (env === process.env ? inheritedRun(pid) : undefined);
  // Newlines and spaces would split one marker into two argv-looking tokens in a census.
  return named ? named.replace(/\s+/g, "_") : `pid-${pid}`;
}

/** The run marker carried by a live custodian, read back from its argv. Undefined when that pid is
 *  not a custodian started with one. This is the read side of {@link runMarker}: the census a
 *  reaper takes is this call over the pids it is considering. */
export function runMarkerOf(pid: number): string | undefined {
  let cmdline: string;
  try {
    cmdline = readFileSync(`/proc/${pid}/cmdline`, "utf8");
  } catch {
    return undefined;
  }
  const argv = cmdline.split("\0").filter((s) => s.length > 0);
  const at = argv.indexOf(RUN_MARKER_FLAG);
  if (at < 0) return undefined;
  return argv[at + 1];
}

function pidLive(pid: number | undefined): boolean {
  if (typeof pid !== "number" || pid <= 0) return false;
  const fields = processStatFields(pid);
  return fields !== undefined && statRuns(fields);
}

// Test seams: index.ts does not re-export these and the package `exports` map names only ".", so an
// installed consumer cannot reach them.
let testSeam: CustodianTestSeam | undefined;
export function setCustodianTestSeam(seam: CustodianTestSeam | undefined): void {
  testSeam = seam;
}

/** `afterFence`: pause after creating the fence, before its lock. `failMkdir`: throw at the seat mkdir.
 *  `beforeMove`: pause after spawning the custodian, before moving it into the seat cgroup.
 *  `failMove`: throw in place of that move. */
export interface LauncherTestSeam {
  afterFence?: { reached: string; release: string };
  failMkdir?: boolean;
  beforeMove?: { reached: string; release: string };
  failMove?: boolean;
}
let launcherSeam: LauncherTestSeam | undefined;
export function setLauncherTestSeam(seam: LauncherTestSeam | undefined): void {
  launcherSeam = seam;
}

// launchSeat is synchronous, so the hold sleeps in a child rather than on this event loop.
function holdLauncher(hold: { reached: string; release: string }): void {
  writeFileSync(hold.reached, String(process.pid));
  const holdBy = Date.now() + CONFIRM_TIMEOUT_MS;
  while (!existsSync(hold.release)) {
    if (Date.now() >= holdBy) throw new Error("test seam launcher hold was never released");
    spawnSync("sleep", ["0.025"], { stdio: "ignore" });
  }
}

export function launchSeat(opts: LaunchSeatOpts): SeatRecord {
  // The launch's artifacts were written under THIS process's temp dir. The custodian's environment
  // is scrubbed, so it is told the root rather than reading its own.
  const artifactRoot = resolve(tmpdir());
  const created: { cgroup?: SeatCgroup; spawned?: boolean } = {};
  try {
    return launchInto(opts, created, artifactRoot);
  } catch (e) {
    // Every throw before the spawn comes before any process exists, so no child will read the files.
    // A throw after it proves nothing about the child, which the custodian may have started; its
    // files are then the custodian's to remove once it sees that child exit.
    if (!created.spawned) discardSeatArtifacts(opts.spec.artifacts, artifactRoot);
    // rmdir only, never a kill: an empty cgroup goes, so a pending custodian finds it gone and exits.
    if (created.cgroup) {
      try {
        removeSeatCgroup(created.cgroup);
      } catch (rm) {
        const code = (rm as NodeJS.ErrnoException).code;
        if (code !== "ENOENT" && code !== "EBUSY") throw rm;
      }
    }
    throw e;
  }
}

function launchInto(opts: LaunchSeatOpts, created: { cgroup?: SeatCgroup; spawned?: boolean }, artifactRoot: string): SeatRecord {
  if (process.platform !== "linux") throw unsupportedTransport();
  const euid = process.geteuid?.() ?? -1;
  const agentUid = opts.agentUid ?? euid;
  if (!Number.isInteger(agentUid) || agentUid < 0) throw new Error(`agent uid ${agentUid} is not a uid`);
  let agent: { uid: number; gid: number } | undefined;
  if (agentUid !== euid) {
    if (euid !== 0) throw new Error(`a seat under agent uid ${agentUid} needs a manager with euid 0, not ${euid}`);
    const gid = agentPrimaryGid(agentUid);
    if (gid === undefined) throw new Error(`agent uid ${agentUid} is not in /etc/passwd and COTAL_SEAT_AGENT_GID names no gid`);
    agent = { uid: agentUid, gid };
  }
  // An agent that can never gain a capability cannot bypass the seat cgroup's mode bits, which is what
  // makes a reap provable. No trusted setpriv means no distinct-uid seat at all.
  const setpriv = agent ? trustedSetpriv() : undefined;
  if (agent && !setpriv) throw new Error("no root-owned setpriv: refusing to launch a seat under a distinct agent uid without no_new_privs");
  mkdirSync(opts.root, { recursive: true, mode: 0o700 });
  // The agent must reach its own seat directory and the fence; 0711 lets it traverse, not list.
  if (agent) chmodSync(opts.root, 0o711);
  const id = assertSeatId(opts.id ?? seatId());
  const token = capabilityToken();
  const socket = assertSocketPathFits(socketPath(opts.root, id));
  const recPath = recordPath(opts.root, id);
  // A reserved id is spawned once. Reusing one would launch a second custodian over a live seat's
  // record, and the reference the manager already recorded would then address the wrong processes.
  if (existsSync(recPath)) throw new Error(`seat ${id} already holds a custody record at ${recPath}; a custody id is used for one launch`);
  const fence = fencePath(opts.root, id);
  // `wx+` (O_CREAT|O_EXCL, read-write): an existing fence is an id an earlier launch or release used.
  const fenceFd = openSync(fence, "wx+", 0o644);
  let cgroup: SeatCgroup | undefined;
  let launchFd: number | undefined;
  const logPath = join(dirname(recPath), "custodian.log");
  const run = runMarker();
  try {
    const hold = launcherSeam?.afterFence;
    if (hold) holdLauncher(hold);
    const lockDeadline = Date.now() + CONFIRM_TIMEOUT_MS;
    while (!tryLockFd(fenceFd)) {
      if (Date.now() >= lockDeadline) throw new Error(`seat ${id} launch fence ${fence} stayed locked for ${CONFIRM_TIMEOUT_MS}ms; refusing to create the seat`);
      spawnSync("sleep", ["0.025"], { stdio: "ignore" });
    }
    if (readFileSync(fenceFd, "utf8").trim() === "sealed") throw new Error(`seat ${id} launch fence ${fence} is sealed; the seat was released`);
    if (launcherSeam?.failMkdir) throw new Error("test seam: seat mkdir failed");
    if (opts.cgroupBase !== undefined) {
      if (opts.cgroupBase !== ownCgroup()) throw new Error(`cgroup base ${opts.cgroupBase} is not this process's cgroup ${String(ownCgroup())}`);
      cgroup = created.cgroup = createSeatCgroup(opts.cgroupBase, id, agentUid);
    }
    mkdirSync(dirname(recPath), { mode: 0o700 });
    const payload = JSON.stringify({
      id,
      name: opts.name,
      command: opts.spec.command,
      args: opts.spec.args,
      env: opts.spec.env ?? {},
      cwd: opts.cwd,
      socket,
      token,
      recordPath: recPath,
      fence,
      logPath,
      confirm: opts.spec.confirm,
      confirmBefore: opts.spec.confirmBefore,
      confirmReady: opts.spec.confirmReady,
      confirmBlockers: opts.spec.confirmBlockers,
      ...(opts.spec.artifacts?.length ? { artifacts: opts.spec.artifacts, artifactRoot } : {}),
      run,
      unattendedMs: unattendedMs(),
      ...(cgroup ? { cgroup: cgroup.path } : {}),
      adopterUid: euid,
      ...(testSeam ? { testSeam } : {}),
    });
    const launchPath = join(dirname(recPath), "launch.json");
    const writeFd = openSync(launchPath, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try {
      writeFileSync(writeFd, payload);
    } finally {
      closeSync(writeFd);
    }
    launchFd = openSync(launchPath, constants.O_RDONLY | constants.O_NOFOLLOW);
    unlinkSync(launchPath);
    if (agent) chownSync(dirname(recPath), agent.uid, agent.gid);
  } catch (e) {
    if (launchFd !== undefined) closeSync(launchFd);
    throw e;
  } finally {
    closeSync(fenceFd);
  }
  const custodianArgv = [process.execPath, custodianEntry(), RUN_MARKER_FLAG, run];
  const argv = agent && setpriv
    ? [setpriv, "--reuid", String(agent.uid), "--regid", String(agent.gid), "--clear-groups", "--no-new-privs", "--bounding-set=-all", "--", ...custodianArgv]
    : custodianArgv;
  const child = spawn(argv[0] ?? "", argv.slice(1), {
    detached: true,
    stdio: [launchFd, "ignore", "ignore"],
    env: { PATH: process.env.PATH ?? "", COTAL_RUN: run },
  });
  created.spawned = true;
  closeSync(launchFd);
  child.unref();
  if (cgroup) {
    const hold = launcherSeam?.beforeMove;
    if (hold) holdLauncher(hold);
    // A reap or release that removed the empty cgroup first makes this throw ENOENT; the custodian
    // then sees the cgroup gone and exits with no child.
    if (child.pid === undefined) throw new Error("custodian spawn returned no pid; no seat cgroup move");
    if (launcherSeam?.failMove) throw new Error("test seam: seat cgroup move failed");
    moveIntoSeatCgroup(cgroup, child.pid);
  }
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    try {
      const rec = readRecord(recPath);
      if (rec.custodianPid > 0 && rec.childPid > 0) {
        // The record is agent-writable: the id, socket and token this launch generated win over its copies.
        return { ...rec, id, socket, token };
      }
    } catch {
      /* record not written yet */
    }
    if (!pidLive(child.pid)) {
      let err = "";
      try {
        err = readSeatFileNoFollow(logPath).trim();
      } catch {
        /* no log */
      }
      throw new Error(`custodian exited before ready: ${err || `pid ${String(child.pid)} gone`}`);
    }
    spawnSync("sleep", ["0.025"], { stdio: "ignore" });
  }
  throw new Error(`custodian did not write a seat record at ${recPath}`);
}

<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
/** The record of a seat about to be adopted. Refuses records naming another seat, and seats whose
 *  custodian recorded the child's exit or is gone, because they cannot be safely adopted. */
=======
/** Every refusal a launch can make, then the custodian's spawn. A throw here means no process exists. */
function startCustodian(opts: LaunchSeatOpts, artifactRoot: string) {
  if (process.platform !== "linux") throw unsupportedTransport();
  const assignment = assignmentOf(opts);
  const holdLifecycleUid = holdLifecycleOf(opts.holdLifecycleUid, assignment !== undefined);
  const wrapper = checkedWrapper(opts.wrapper);
  mkdirSync(opts.root, { recursive: true, mode: 0o700 });
  const id = assertSeatId(opts.id ?? seatId());
  const token = capabilityToken();
  const socket = assertSocketPathFits(socketPath(opts.root, id));
  const recPath = recordPath(opts.root, id);
  // A reserved id is spawned once. Reusing one would launch a second custodian over a live seat's
  // record, and the reference the manager already recorded would then address the wrong processes.
  if (existsSync(recPath)) throw new Error(`seat ${id} already holds a custody record at ${recPath}; a custody id is used for one launch`);
  mkdirSync(dirname(recPath), { recursive: true, mode: 0o700 });
  const logPath = join(dirname(recPath), "custodian.log");
  const run = runMarker();
  const payload = JSON.stringify({
    id,
    name: opts.name,
    command: opts.spec.command,
    args: opts.spec.args,
    env: opts.spec.env ?? {},
    cwd: opts.cwd,
    socket,
    token,
    recordPath: recPath,
    logPath,
    confirm: opts.spec.confirm,
    confirmBefore: opts.spec.confirmBefore,
    confirmReady: opts.spec.confirmReady,
    confirmBlockers: opts.spec.confirmBlockers,
    workScope: opts.workScope && { runner: opts.workScope, root: opts.root },
    ...(opts.ending ? { ending: opts.ending } : {}),
    ...(opts.spec.artifacts?.length ? { artifacts: opts.spec.artifacts, artifactRoot } : {}),
    run,
    ...assignment,
    ...(holdLifecycleUid === undefined ? {} : { holdLifecycleUid }),
    // Resolved HERE, not in the custodian: the custodian's environment is scrubbed to `PATH` plus the
    // run marker, so it cannot read an override the caller set.
    unattendedMs: unattendedMs(),
  });
  // Payload carries spec.env (provider keys) and the capability token.
  // argv is world-readable via /proc/<pid>/cmdline (0444). Inherit a 0600
  // file as stdin so the JSON never appears on argv. It is never written through a symlink.
  //
  // The run marker is the one thing deliberately ON argv, because that is the point of it: a census
  // must be able to attribute an orphan without the uid needed to read `/proc/<pid>/cwd`. It names a
  // run, never a credential.
  const launchPath = join(dirname(recPath), "launch.json");
  writePrivate(launchPath, payload);
  const launchFd = openSync(launchPath, "r");
  const custodian = [process.execPath, custodianEntry(), RUN_MARKER_FLAG, run];
  const [program, ...args] = wrapper ? [wrapper.program, ...wrapper.args, ...custodian] : custodian;
  const child = spawn(program!, args, {
    detached: true,
    stdio: [launchFd, "ignore", "ignore"],
    // COTAL_RUN is re-exported so a custodian's own descendants stay attributable to the same run,
    // and so `/proc/<pid>/environ` answers the same question argv does for a reader who can read it.
    env: { ...wrapper?.env, PATH: process.env.PATH ?? "", COTAL_RUN: run },
  });
  return { child, launchFd, launchPath, recPath, logPath };
}

/** The record of a seat about to be adopted. Refuses a seat nobody can adopt: one whose custodian
 *  recorded its child's exit, or whose custodian process is gone (its pid is free or reused), because
 *  a client of such a seat reports it running for ever and never proves its exit. Such a seat is
 *  reaped, not adopted. */
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
export function loadSeat(root: string, id: string): SeatRecord {
  const path = recordPath(root, id);
  const rec = readRecord(path);
  if (rec.id !== id) throw new Error(`seat record at ${path} names seat ${rec.id}, not ${id}; refusing to adopt it`);
  if (existsSync(exitPath(path))) throw new Error(`seat ${id} has exited (its custodian recorded the exit); reap it instead of adopting it`);
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  if (rec.custodianStart !== undefined && processStartToken(rec.custodianPid) !== rec.custodianStart)
    throw new Error(`seat ${id} cannot be adopted: its custodian (pid ${rec.custodianPid}) is gone; reap it instead`);
  return { ...rec, socket: socketPath(root, id) };
=======
  if (record.custodianStart !== undefined && processStartToken(record.custodianPid) !== record.custodianStart)
    throw new Error(`seat ${id} cannot be adopted: no process here is its custodian (pid ${record.custodianPid})`);
  return record;
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
}

export function readSeatFile(path: string): SeatRecord {
  return JSON.parse(readFileSync(path, "utf8")) as SeatRecord;
}
