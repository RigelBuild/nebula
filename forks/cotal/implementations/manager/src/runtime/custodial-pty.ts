import { existsSync, lstatSync, mkdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
import { discardLaunchArtifacts, SeatExitedError, type AgentHandle, type AttachSession, type LaunchSpec, type RuntimeReference } from "@cotal-ai/core";
import type { ReleasableRuntime, RuntimeReapEvidence, RuntimeReleaseCheck } from "./index.js";
import { adoptSeatSync, agentCanReplace, agentPrimaryGid, CGROUP_DELEGATED_ENV, checkSeatRelease, exitPath, launchSeat, loadSeat, reapSeat, recordPath, removeSeatCustody, resolveCgroupBase, sealSeatLaunch, seatCgroupPath, seatId, unsupportedTransport, type SeatCgroup } from "@cotal-ai/seat";
=======
import { discardLaunchArtifacts, type AgentHandle, type AttachSession, type LaunchSpec, type RuntimeReference } from "@cotal-ai/core";
import type { CustodialRuntime, RuntimeReapEvidence } from "./index.js";
import { adoptSeatSync, launchSeat, loadSeat, readRecord, readRecordedSeatExit, reapSeat, recordPath, seatId, unsupportedTransport, type LaunchSeatOpts, type SeatHandle, type SeatRecord } from "@cotal-ai/seat";
import { withTimeout } from "../manager-timeout.js";
import { runEnding, type EndingLaunch } from "../seat-ending.js";
import { withOriginalGroup } from "./stopped-processes.js";
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff

/** Where custodial pty seats keep their records: `COTAL_SEAT_ROOT`, else `~/.cotal/seats`. */
export function custodyRoot(): string {
  return process.env.COTAL_SEAT_ROOT ?? join(homedir(), ".cotal", "seats");
}

export interface CustodialPtyRuntimeOpts {
  root?: string;
  /** Layer 3 base. Omitted resolves this process's own delegated cgroup at construction. */
  cgroupBase?: string;
  /** The uid seats run as. Omitted reads `COTAL_SEAT_AGENT_UID`, then this process's euid. */
  agentUid?: number;
}

function envAgentUid(): number | undefined {
  const raw = process.env.COTAL_SEAT_AGENT_UID?.trim();
  if (raw === undefined || raw === "") return undefined;
  const uid = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(uid)) throw new Error(`COTAL_SEAT_AGENT_UID=${JSON.stringify(raw)} is not a uid`);
  return uid;
}

/**
 * Linux pty runtime. Each seat runs under a detached custodian.
 * Linux `createRuntime("pty")` selects this class. Off Linux, spawn and adopt throw.
 */
export class CustodialPtyRuntime implements ReleasableRuntime {
  readonly kind = "pty" as const;
  readonly streamsTerminal = true;
  readonly supportsRelease = true;
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  readonly root: string;
  /** Undefined: layer 3 is off on this host, so every reap of a live seat stays retained. */
  readonly cgroupBase: string | undefined;
  readonly agentUid: number;

  constructor(opts: CustodialPtyRuntimeOpts = {}) {
    this.root = opts.root ?? custodyRoot();
    const euid = process.geteuid?.() ?? -1;
    this.agentUid = opts.agentUid ?? envAgentUid() ?? euid;
    // Fail at construction, not at the first spawn: launchSeat would refuse every seat anyway.
    if (this.agentUid !== euid && euid !== 0) throw new Error(`seat agent uid ${this.agentUid} differs from this manager's uid ${euid}; a distinct agent uid needs a manager running with euid 0`);
    // An explicit base still needs the operator's delegation declaration, or layer 3 stays off.
    const declared = process.env[CGROUP_DELEGATED_ENV] === "1";
    this.cgroupBase = process.platform !== "linux" || !declared ? undefined : (opts.cgroupBase ?? resolveCgroupBase());
    if (process.platform === "linux" && this.cgroupBase === undefined)
      console.error(`custodial pty: no delegated cgroup v2 base (set ${CGROUP_DELEGATED_ENV}=1 in a Delegate=yes unit whose own cgroup this euid can write); seat cgroups are off and reaps of live seats stay retained`);
=======
  readonly sleepPolicy = "stop" as const;
  /**
   * Private cache of active SeatRecords keyed by custody reference id, populated on spawn and adopt
   * and pruned on reap or release. Custody records are retained on disk across seat exit so that
   * reapSeat can verify kernel start identities and ensure the process group is gone even after a
   * manager process restarts. An unadopted reference without a pinned or on-disk record falls back
   * to fail-closed absent handling (RuntimeReapUnproven).
   */
  private readonly records = new Map<string, SeatRecord>();

  /** `assignment` names the space and Manager instance every seat this runtime launches serves, so
   *  its custodian accepts that Manager's protocol 2 claim. Without one, seats speak protocol 1. */
  constructor(
    private readonly root: string = custodyRoot(),
    private readonly assignment?: { space: string; managerInstanceId: string },
  ) {
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
    if (this.agentUid !== euid) assertCustodyRoot(this.root, this.agentUid, euid);
  }

  /** Derived from the base and the id, never read from a record. */
  private cgroupOf(reference: RuntimeReference): { cgroup: SeatCgroup } | Record<string, never> {
    return this.cgroupBase === undefined ? {} : { cgroup: { path: seatCgroupPath(this.cgroupBase, reference.id), agentUid: this.agentUid } };
  }

  /** The seat directory's owner is the uid that launched it, and the agent cannot change it. A seat
   *  launched under another uid must not have its containment tested for this one. No directory:
   *  nothing launched one, or a launch died before its mkdir. */
  private launchedUnderOtherUid(reference: RuntimeReference): number | undefined {
    try {
      const owner = lstatSync(join(this.root, reference.id)).uid;
      return owner === this.agentUid ? undefined : owner;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw e;
    }
  }

  /** Mint the custody id for a seat about to be launched. Nothing is written here: the id names a
   *  directory the custodian creates at launch, so a reserved id that is never spawned reaps as
   *  `absent`. The manager records this reference durably before it calls {@link spawn}. */
  reserve(): RuntimeReference {
    if (process.platform !== "linux") throw unsupportedTransport();
    return { kind: this.kind, id: seatId() };
  }

  spawn(name: string, spec: LaunchSpec, cwd: string, reference?: RuntimeReference): AgentHandle {
    return this.spawnWrapped(name, spec, cwd, reference, undefined);
  }

  /** {@link spawn}, with the custodian started through `wrapper` (see `LaunchSeatOpts.wrapper`), and held
   *  for the next claim after its holder releases it when `holdLifecycleUid` is given. */
  spawnWrapped(name: string, spec: EndingLaunch, cwd: string, reference: RuntimeReference | undefined, wrapper: LaunchSeatOpts["wrapper"], holdLifecycleUid?: string, workScope?: LaunchSeatOpts["workScope"]): AgentHandle {
    try {
      if (spec.headless) throw new Error("The custodial terminal runtime cannot supervise a headless connector.");
      if (process.platform !== "linux") throw unsupportedTransport();
      if (reference !== undefined && reference.kind !== "pty")
        throw new Error(`cannot spawn under runtime kind "${reference.kind}" with pty`);
    } catch (e) {
      // Refused before any process exists, so no child will read the launch's files (core
      // launch-artifacts). Every later refusal is launchSeat's, which removes them the same way.
      discardLaunchArtifacts(spec.artifacts);
      throw e;
    }
    const rec = launchSeat({
      root: this.root,
      name,
      spec: { command: spec.command, args: spec.args, env: spec.env ?? {}, confirm: spec.confirm, confirmBefore: spec.confirmBefore, confirmReady: spec.confirmReady, confirmBlockers: spec.confirmBlockers, artifacts: spec.artifacts },
      cwd,
      ...(reference ? { id: reference.id } : {}),
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
      ...(this.cgroupBase === undefined ? {} : { cgroupBase: this.cgroupBase }),
      agentUid: this.agentUid,
    });
    const seat = adoptSeatSync(rec);
    return { ...seat, release: () => seat.close() } as AgentHandle;
=======
      ...this.assignment,
      ...(wrapper ? { wrapper } : {}),
      workScope,
      ending: spec[runEnding],
      ...(holdLifecycleUid === undefined ? {} : { holdLifecycleUid }),
    });
    return this.claimRecord(rec);
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
  }

  adopt(reference: RuntimeReference): AgentHandle {
    if (process.platform !== "linux") throw unsupportedTransport();
    if (reference.kind !== "pty") throw new Error(`cannot adopt runtime kind "${reference.kind}" with pty`);
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    if (existsSync(exitPath(recordPath(this.root, reference.id))))
      throw new SeatExitedError(`custodial pty: seat ${reference.id} has exited`);
    const seat = adoptSeatSync(loadSeat(this.root, reference.id));
    return { ...seat, release: () => seat.close() } as AgentHandle;
=======
    const rec = loadSeat(this.root, reference.id);
    return this.claimRecord(rec);
  }

  async claimRunning(record: SeatRecord): Promise<AgentHandle & Pick<SeatHandle, "close" | "onSuperseded">> {
    const handle = this.claimRecord(record);
    try {
      const claim = await withTimeout(handle.custody(), 4_000, "the custodian did not confirm the seat claim in time");
      if (claim.protocol !== 2 || handle.status() !== "running") throw new Error("the custodian did not confirm a running seat under this Manager's claim");
      return handle;
    } catch (error) {
      handle.close();
      throw error;
    }
  }

  private claimRecord(rec: SeatRecord) {
    const seat = adoptSeatSync(rec);
    this.records.set(rec.id, rec);
    return withOriginalGroup({
      ...seat,
      close: () => {
        if (this.records.get(rec.id) === rec) this.records.delete(rec.id);
        seat.close();
      },
      release: () => {
        this.records.delete(rec.id);
        seat.release();
      },
      releaseConfirmed: (timeoutMs?: number) => {
        this.records.delete(rec.id);
        return seat.releaseConfirmed(timeoutMs);
      },
    }, rec.childPid);
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
  }

  async reap(reference: RuntimeReference): Promise<RuntimeReapEvidence> {
    if (process.platform !== "linux") throw unsupportedTransport();
    if (reference.kind !== "pty") throw new Error(`cannot reap runtime kind "${reference.kind}" with pty`);
    const other = this.launchedUnderOtherUid(reference);
    // Without its cgroup the reap cannot prove the seat gone, so it stays retained.
    if (other !== undefined) console.error(`custodial pty: seat ${reference.id} was launched under uid ${other}, not agent uid ${this.agentUid}; reaping it with no cgroup proof`);
    const evidence = await reapSeat(this.root, reference.id, other === undefined ? this.cgroupOf(reference) : {});
    // One to one: the seat's `stop` field describes the request it made and carries no proof.
    if (evidence.outcome === "absent") return { outcome: "absent" };
    if (evidence.outcome === "reaped") return { outcome: "reaped", detail: evidence.detail };
    return { outcome: "retained", reason: evidence.reason, detail: evidence.detail };
  }

  checkRelease(reference: RuntimeReference): RuntimeReleaseCheck {
    if (reference.kind !== "pty") throw new Error(`cannot release runtime kind "${reference.kind}" with pty`);
    return checkSeatRelease(this.root, reference.id, this.cgroupOf(reference));
  }

  sealRelease(reference: RuntimeReference): Promise<RuntimeReleaseCheck> {
    if (reference.kind !== "pty") throw new Error(`cannot release runtime kind "${reference.kind}" with pty`);
    return sealSeatLaunch(this.root, reference.id, this.cgroupOf(reference));
  }

  removeCustody(reference: RuntimeReference): void {
    if (reference.kind !== "pty") throw new Error(`cannot release runtime kind "${reference.kind}" with pty`);
    removeSeatCustody(this.root, reference.id);
  }
}

/** A distinct agent uid must traverse every ancestor of the custody root, or its custodian cannot open
 *  the launch fence; the default root under a root manager's home (`/root`) fails this. The root must be
 *  this euid's and no ancestor agent-replaceable, so a seat directory's owner is the uid that launched it. */
function assertCustodyRoot(root: string, agentUid: number, euid: number): void {
  const gid = agentPrimaryGid(agentUid);
  if (gid === undefined) throw new Error(`seat agent uid ${agentUid} is not in /etc/passwd and COTAL_SEAT_AGENT_GID names no gid`);
  const top = resolve(root);
  const st = lstatSync(top);
  if (!st.isDirectory() || st.uid !== euid) throw new Error(`custody root ${root} must be a directory owned by uid ${euid}, not ${st.uid}; refusing a root seat agent uid ${agentUid} could rearrange`);
  for (let dir = top; ; dir = dirname(dir)) {
    const d = statSync(dir);
    if (agentCanReplace(d, agentUid))
      throw new Error(`seat agent uid ${agentUid} can write ${dir}, at or above the custody root ${root}; set COTAL_SEAT_ROOT to a root it cannot rearrange`);
    // Spawned with no supplementary groups: only the owner, primary group and other bits apply.
    const bit = d.uid === agentUid ? 0o100 : d.gid === gid ? 0o010 : 0o001;
    if (dir !== top && (d.mode & bit) === 0)
      throw new Error(`seat agent uid ${agentUid} cannot traverse ${dir} above the custody root ${root}; set COTAL_SEAT_ROOT to a root it can reach`);
    if (dir === dirname(dir)) break;
  }
}

export type { AttachSession };

export function custodyStopWasRequested(reference: RuntimeReference | undefined): boolean {
  return process.platform === "linux" && reference?.kind === "pty" && /^[a-f0-9]{32}$/.test(reference.id) &&
    readRecordedSeatExit(custodyRoot(), reference.id)?.requested === true;
}

export function observedCustodyExit(reference: RuntimeReference, assignment: { name: string; space: string; instanceId: string }): AgentHandle | undefined {
  if (process.platform !== "linux" || reference.kind !== "pty") return undefined;
  try {
    const root = custodyRoot();
    const record = readRecord(recordPath(root, reference.id));
    if (record.name !== assignment.name || record.space !== assignment.space || record.managerInstanceId !== assignment.instanceId) return undefined;
    const exit = readRecordedSeatExit(root, reference.id);
    if (!exit || exit.requested) return undefined;
    return withOriginalGroup({
      kind: "pty", reference, name: record.name, pid: record.childPid,
      status: () => "exited", exitInfo: () => exit, stop: () => {}, interrupt: () => {},
      waitForExit: async () => {}, attach: () => { throw new Error("the original process exited"); },
    }, record.childPid);
  } catch { return undefined; }
}
