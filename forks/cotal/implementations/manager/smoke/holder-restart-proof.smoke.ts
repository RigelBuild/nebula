/**
 * HOLDER RESTART PROOF. Three real holder seats (HolderRuntime driving wave-seat-holder, one systemd
 * user unit each) started by one test Manager keep running and stay reachable across its restart.
 *
 * Two seats keep their seat-record JSON: the successor Manager must take each one back under the same
 * name, identity and holder reference. The third seat's record is removed after the first manager
 * stops: it must keep running with an active lifecycle slot, and whether the successor manages it is
 * printed, not asserted. Every seat must keep its PIDs, join once, and receive only its own DMs, one
 * sent before the restart and one after.
 *
 * Only the test Manager is stopped and restarted. The holder units use a throwaway prefix, never the
 * production wave-seat-* units, and cleanup stops each one by its full name.
 *
 * Run from the repo root. COTAL_HOLDER_COMMAND is required; there is no skip-as-pass:
 *   COTAL_HOLDER_COMMAND=$(command -v wave-seat-holder) npx tsx implementations/manager/smoke/holder-restart-proof.smoke.ts
 * Needs nats-server, a systemd user manager, and a built @cotal-ai/core.
 */
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "@nats-io/transport-node";
import { Kvm } from "@nats-io/kv";
import {
  CotalEndpoint, createSpaceAuth, DEV_OWNER, epAuthBucket, mintCreds, mintLifecycleUid, newIdentity,
  principalKey, provisionAgent, recordsBucket, registry, setupSpaceStreams, standaloneConnectOpts,
  type Connector, type LaunchOpts, type LaunchSpec, type RuntimeReference, type StaticManagedSlotRow,
} from "@cotal-ai/core";
import { authDir, saveSpaceAuth, workspaceSecretStore } from "@cotal-ai/workspace";
import { Manager } from "../src/manager.js";
import { seatRecordPath } from "../src/resume.js";
import { readStaticSlot, staticLifecycleTransport } from "../src/static-lifecycle.js";
// Side-effect import: registers the holder RuntimeProvider with the core registry.
import "../../../extensions/zellij/src/holder.js";
import { bootBroker, type Broker } from "./_boot-broker.js";
import { bootDeliveryDaemon, type DeliveryDaemon } from "./_boot-delivery.js";

const holderCommand = process.env.COTAL_HOLDER_COMMAND;
if (holderCommand === undefined || holderCommand === "") {
  console.error("HOLDER RESTART PROOF REFUSED: COTAL_HOLDER_COMMAND is unset. Set it to the absolute path of wave-seat-holder.");
  process.exit(2);
}

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const coreDist = join(repoRoot, "packages", "core", "dist", "index.js");
const token = randomUUID().slice(0, 8);
type Seat = { name: string; keepRecord: boolean; receipt: string; stderr: string; exit: string };
const SENDER = "dm-sender";
// Both HolderRuntime and wave-seat-holder read this prefix from their inherited environment.
const prefix = `wave-seat-rproof-${token}-`;
process.env.WAVE_SEAT_UNIT_PREFIX = prefix;

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

let pass = 0, fail = 0;
const check = (name: string, cond: boolean, extra?: unknown): void => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ FAIL: ${name}`, extra === undefined ? "" : extra); }
};

type Receipt = { pid: number; joined?: boolean; dm?: string; text?: string; from?: string; kind?: string; error?: string };
const isReceipt = (v: unknown): v is Receipt =>
  typeof v === "object" && v !== null && "pid" in v && typeof v.pid === "number" &&
  (!["joined", "dm", "text", "from", "kind", "error"].some((key) => key in v && typeof Reflect.get(v, key) !== (key === "joined" ? "boolean" : "string")));

/** The process with this PID and start time is live and not a zombie, so a reused PID does not pass. */
const alive = (pid: number, startTime: string | undefined): boolean => {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const fields = stat.slice(stat.lastIndexOf(")") + 2).trim().split(" ");
    return fields[0] !== "Z" && fields[0] !== "X" && startTime !== undefined && fields[19] === startTime;
  } catch { return false; }
};

const space = `rproof-${randomUUID().slice(0, 8)}`;
const auth = await createSpaceAuth(space);
let broker!: Broker;
const root = mkdtempSync(join(tmpdir(), "holder-restart-ws-"));
const home = mkdtempSync(join(tmpdir(), "holder-restart-home-"));
const makeSeat = (name: string, keepRecord: boolean): Seat => ({
  name, keepRecord,
  receipt: join(root, `${name}.receipts.jsonl`), stderr: join(root, `${name}.stderr`), exit: join(root, `${name}.exit`),
});
const seats: readonly Seat[] = [
  makeSeat(`kept-a-${token}`, true),
  makeSeat(`kept-b-${token}`, true),
  makeSeat(`norec-${token}`, false),
];
const seatScript = join(repoRoot, "bin", "smoke", "lang-supervise-live-seat.mjs");
mkdirSync(join(root, ".cotal", "agents"), { recursive: true });
saveSpaceAuth(authDir(root), auth);
for (const seat of seats) writeFileSync(join(root, ".cotal", "agents", `${seat.name}.md`), `---\nname: ${seat.name}\n---\n`);
process.env.COTAL_HOME = home;
process.env.WAVE_SEAT_SOCKET_DIR = join(root, "sockets");

const readReceipts = (seat: Seat): Receipt[] => {
  if (!existsSync(seat.receipt)) return [];
  return readFileSync(seat.receipt, "utf8").split("\n").filter((line) => line !== "").map((line) => {
    const row: unknown = JSON.parse(line);
    if (!isReceipt(row)) throw new Error(`malformed receipt row: ${line}`);
    return row;
  });
};
const waitForDm = async (seat: Seat, id: string, text: string, from: string, pid: number): Promise<boolean> => {
  const end = Date.now() + 30_000;
  while (Date.now() < end) {
    if (readReceipts(seat).some((r) => r.dm === id && r.text === text && r.from === from && r.kind === "dm" && r.pid === pid)) return true;
    await sleep(200);
  }
  return false;
};

const registerSeat = registry.register.bind(registry);
const holderStub: Connector = {
  kind: "connector",
  name: "holder-stub",
  requires: ["node"],
  buildLaunch: (o: LaunchOpts): LaunchSpec => {
    const seat = seats.find((s) => s.name === o.name);
    if (seat === undefined) throw new Error(`holder-stub: unknown seat ${o.name}`);
    const env: Record<string, string> = {
      COTAL_SPACE: o.space, COTAL_SERVERS: String(o.servers ?? broker.servers), COTAL_CREDS: String(o.creds),
      COTAL_ID: String(o.id), COTAL_NAME: o.name, COTAL_RECEIPT: seat.receipt, COTAL_EXIT_FILE: seat.exit,
      CORE_DIST: coreDist, PATH: process.env.PATH ?? "",
      ...(o.lifecycleUid ? { COTAL_LIFECYCLE_UID: o.lifecycleUid } : {}),
    };
    return { command: "/bin/sh", args: ["-c", "exec \"$1\" \"$2\" 2>\"$3\"", "seat", process.execPath, seatScript, seat.stderr], env };
  },
};
registerSeat(holderStub);

type ManagedRow = { name: string; id: string; lifecycleUid: string; handle: { kind: string; reference?: RuntimeReference } };
/** Test seam: the managed-seat map is private to Manager. Read it by name, as manager-reconcile-ownership.smoke.ts does. */
const managedSeat = (m: Manager, name: string): ManagedRow | undefined =>
  (m as unknown as { agents: Map<string, ManagedRow> }).agents.get(name);

/** Read the slot through the provisioner rail, as manager-reconcile-ownership.smoke.ts does. */
const readSlot = async (name: string): Promise<StaticManagedSlotRow | undefined> => {
  const creds = await mintCreds(auth, newIdentity(), "provisioner");
  const nc = await connect({ servers: broker.servers, ...standaloneConnectOpts({ creds, tls: false }), maxReconnectAttempts: 0 });
  try {
    const kvm = new Kvm(nc);
    const t = staticLifecycleTransport(await kvm.open(recordsBucket(space)), await kvm.open(epAuthBucket(space)));
    return (await readStaticSlot(t, DEV_OWNER, name))?.row;
  } finally {
    await nc.drain().catch(() => nc.close());
  }
};

type SweepState = { staticReconcileLastSweep?: { kind: string; completedAt?: string; error?: string; failed: number }; staticReconcileSweepsInFlight: number };
const waitForStartupSweep = async (m: Manager): Promise<void> => {
  const state = m as unknown as SweepState;
  const end = Date.now() + 30_000;
  while (Date.now() < end) {
    const sweep = state.staticReconcileLastSweep;
    if (sweep?.kind === "startup" && sweep.completedAt && state.staticReconcileSweepsInFlight === 0) {
      if (sweep.error || sweep.failed) throw new Error(`startup reconciliation failed: ${sweep.error ?? `${sweep.failed} failures`}`);
      return;
    }
    await sleep(100);
  }
  throw new Error("startup reconciliation did not complete within 30 seconds");
};

console.log(`invocation: COTAL_HOLDER_COMMAND=${holderCommand} npx tsx implementations/manager/smoke/holder-restart-proof.smoke.ts`);
console.log(`unit prefix: ${prefix}  space: ${space}  seat units: ${seats.map((s) => `${prefix}${s.name}`).join(" ")}`);

type LiveSeat = {
  seat: Seat; row: ManagedRow; ref: RuntimeReference; principal: string;
  holderPid: number; holderStart: string | undefined; agentPid: number; agentStart: string | undefined;
  dms: string[]; managed?: boolean; holderAfter?: number; agentAfter?: number;
};
const live: LiveSeat[] = [];
const beforeText = (seat: Seat): string => `before-restart ${seat.name}`;
const afterText = (seat: Seat): string => `after-restart ${seat.name}`;

let manager: Manager | undefined;
let successor: Manager | undefined;
let delivery: DeliveryDaemon | undefined;
let sender: CotalEndpoint | undefined;
let provisioner: CotalEndpoint | undefined;
let brokerStarted = false;
try {
  broker = await bootBroker(auth);
  brokerStarted = true;
  const provisionerCreds = await mintCreds(auth, newIdentity(), "provisioner");
  await setupSpaceStreams({ servers: broker.servers, space, creds: provisionerCreds });
  provisioner = new CotalEndpoint({ space, servers: broker.servers, creds: provisionerCreds, channels: [], consume: false, watchPresence: false, registerPresence: false, card: { name: "provisioner", role: "manager", kind: "endpoint" } });
  await provisioner.start();
  delivery = await bootDeliveryDaemon({ space, servers: broker.servers, auth, reloadStoreIdentity: workspaceSecretStore(root).identity });

  // The sender is a real agent connection used only to publish a DM to the seat.
  const senderId = newIdentity();
  const senderUid = mintLifecycleUid();
  const senderCreds = await provisionAgent(provisioner, auth, senderId, { allowSubscribe: [], subscribe: [], lifecycleUid: senderUid });
  const senderPrincipal = principalKey(DEV_OWNER, senderId.id).key;
  sender = new CotalEndpoint({
    space, servers: broker.servers,
    creds: senderCreds,
    card: { id: senderId.id, name: SENDER, role: "worker", kind: "agent" },
    lifecycleUid: senderUid,
    channels: [], consume: false, registerPresence: false, watchPresence: false, watchChannels: false,
  });
  await sender.start();

  manager = new Manager({ space, servers: broker.servers, runtime: "holder", workspaceRoot: root });
  await manager.start();
  await waitForStartupSweep(manager);
  for (const seat of seats) {
    const { name } = seat;
    const spawned = await manager.startAgent({ name, agent: "holder-stub", cwd: repoRoot, events: false });
    check(`${name}: the holder seat is spawned by the manager`, spawned.ok === true, spawned);

    const row = managedSeat(manager, name);
    const ref = row?.handle.reference;
    check(`${name}: the live seat is a holder handle with a holder reference`, row?.handle.kind === "holder" && ref?.kind === "holder", row?.handle);
    if (row === undefined || ref === undefined) throw new Error(`${name}: no holder seat to prove`);
    // The reference is name:holderPid:holderStart:agentPid:agentStart.
    const parts = ref.id.split(":");
    const s: LiveSeat = {
      seat, row, ref, principal: principalKey(DEV_OWNER, row.id).key,
      holderPid: Number(parts[1]), holderStart: parts[2], agentPid: Number(parts[3]), agentStart: parts[4], dms: [],
    };
    live.push(s);
    console.log(`  ${name}: holder reference ${ref.id}`);
    check(`${name}: the holder and agent processes are alive before the restart`, alive(s.holderPid, s.holderStart) && alive(s.agentPid, s.agentStart), ref.id);
    const slot = await readSlot(name);
    check(`${name}: the active lifecycle slot names the holder reference`, slot?.phase === "active" && slot.runtime?.kind === "holder" && slot.runtime.id === ref.id, slot);
  }

  for (const s of live) {
    const dm = await sender.unicast(s.principal, beforeText(s.seat));
    s.dms.push(dm.id);
    check(`${s.seat.name}: a DM sent before the restart is received by its agent PID`, await waitForDm(s.seat, dm.id, beforeText(s.seat), senderPrincipal, s.agentPid), readReceipts(s.seat));
  }

  // Restart only the test manager. Its default stop releases a non-pty seat and leaves it running.
  await manager.stop();
  manager = undefined;
  for (const s of live) {
    const { name, keepRecord } = s.seat;
    check(`${name}: the holder and agent processes survive the test manager's stop`, alive(s.holderPid, s.holderStart) && alive(s.agentPid, s.agentStart), s.ref.id);
    const record = seatRecordPath(root, space, name);
    if (!keepRecord) rmSync(record, { force: true });
    check(`${name}: ${keepRecord ? "its" : "no"} seat-record JSON exists when the successor starts`, existsSync(record) === keepRecord);
  }

  successor = new Manager({ space, servers: broker.servers, runtime: "holder", workspaceRoot: root });
  await successor.start();
  await waitForStartupSweep(successor);
  for (const s of live) {
    const { name, keepRecord } = s.seat;
    const row = managedSeat(successor, name);
    s.managed = row !== undefined;
    if (keepRecord) {
      check(`${name}: the successor manages the seat under the same name`, row?.name === name, row?.name);
      check(`${name}: the successor holds the same identity`, row?.id === s.row.id && row.lifecycleUid === s.row.lifecycleUid, { id: row?.id, lifecycleUid: row?.lifecycleUid });
      check(`${name}: the successor holds the same holder reference`, row?.handle.reference?.kind === s.ref.kind && row.handle.reference.id === s.ref.id, row?.handle.reference);
    } else {
      console.log(`  ${name}: has no record; managed by the successor: ${s.managed ? "yes" : "no"}`);
    }
    const slot = await readSlot(name);
    check(`${name}: the lifecycle slot stays active with the same holder reference`, slot?.phase === "active" && slot.runtime?.kind === s.ref.kind && slot.runtime.id === s.ref.id, slot);
  }

  for (const s of live) {
    const dm = await sender.unicast(s.principal, afterText(s.seat));
    s.dms.push(dm.id);
    check(`${s.seat.name}: a DM sent after the restart is received by the same agent PID`, await waitForDm(s.seat, dm.id, afterText(s.seat), senderPrincipal, s.agentPid), readReceipts(s.seat));
    s.agentAfter = readReceipts(s.seat).find((r) => r.dm === dm.id)?.pid;
  }

  // Give a misrouted copy or a late rejoin time to reach a receipt file before the final reads.
  await sleep(1_000);
  for (const s of live) {
    const { name } = s.seat;
    const holderAlive = alive(s.holderPid, s.holderStart);
    if (holderAlive) s.holderAfter = s.holderPid;
    check(`${name}: the holder PID is alive and unchanged after the restart`, holderAlive, s.ref.id);
    check(`${name}: the agent PID is alive and unchanged after the restart`, alive(s.agentPid, s.agentStart), s.ref.id);
    const receipts = readReceipts(s.seat);
    const joins = receipts.filter((r) => r.joined === true).length;
    const pids = [...new Set(receipts.map((r) => r.pid))];
    check(`${name}: the seat joined exactly once with a single PID in its receipts`, joins === 1 && pids.length === 1 && pids[0] === s.agentPid, { joins, pids });
    const leaked = seats.filter((other) => other !== s.seat).flatMap((other) =>
      readReceipts(other).filter((r) => r.dm !== undefined && (s.dms.includes(r.dm) || r.text === beforeText(s.seat) || r.text === afterText(s.seat))).map((r) => ({ seat: other.name, ...r })));
    check(`${name}: no other seat received its DMs`, leaked.length === 0, leaked);
  }
} catch (error) {
  fail++;
  console.log(`  ✗ FAIL: proof aborted: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await sender?.stop().catch(() => {});
  await provisioner?.stop().catch(() => {});
  await successor?.stop({ withAgents: true }).catch(() => {});
  await manager?.stop({ withAgents: true }).catch(() => {});
  // Stop each throwaway unit by its full name. Production wave-seat-* units are never named here.
  for (const seat of seats) {
    const unitName = `${prefix}${seat.name}`;
    const unit = spawnSync("systemctl", ["--user", "stop", unitName], { encoding: "utf8", timeout: 30_000 });
    console.log(`  cleanup: systemctl --user stop ${unitName} -> exit ${unit.status ?? "none"}`);
    if (fail > 0) {
      const stderr = existsSync(seat.stderr) ? readFileSync(seat.stderr, "utf8") : "(not created)";
      const exit = existsSync(seat.exit) ? readFileSync(seat.exit, "utf8") : "(not recorded; process may have been signalled or never started)";
      console.log(`  ${seat.name} launch exit: ${exit}\n  ${seat.name} stderr:\n${stderr}`);
    }
  }
  await delivery?.stop().catch(() => {});
  if (brokerStarted) await broker.stop().catch(() => {});
  rmSync(root, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
}

console.log(`\n${fail === 0 && pass > 0 ? "HOLDER RESTART PROOF OK ✅" : "HOLDER RESTART PROOF FAILED"}  (${pass} passed, ${fail} failed)`);
for (const seat of seats) {
  const s = live.find((entry) => entry.seat === seat);
  const managed = s?.managed === undefined ? "unknown" : s.managed ? "yes" : "no";
  console.log(`seat ${seat.name}: record=${seat.keepRecord ? "yes" : "no"} successor-manages=${managed} holderPid=${s?.holderPid ?? "none"}->${s?.holderAfter ?? "none"} agentPid=${s?.agentPid ?? "none"}->${s?.agentAfter ?? "none"}`);
}
process.exit(fail === 0 && pass > 0 ? 0 : 1);
