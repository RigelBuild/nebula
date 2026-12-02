/**
 * HOLDER RESTART PROOF. A real holder seat (HolderRuntime driving wave-seat-holder, a systemd user
 * unit) keeps running across a test Manager restart when its seat-record JSON is absent. The
 * successor Manager leaves the active lifecycle slot and the holder processes alone, and a DM sent
 * after the restart is received by the same seat process.
 *
 * Only the test Manager is stopped and restarted. The holder unit uses a throwaway prefix, never the
 * production wave-seat-* units. The seat-record JSON is removed after the first manager stops, so the
 * successor starts with no seat record.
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
const SEAT = `rproof-${token}`;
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

/** Live and not a zombie. Same user, so kill(pid, 0) is an existence probe; no signal is sent. */
const alive = (pid: number): boolean => {
  try { process.kill(pid, 0); } catch { return false; }
  try { return !/\) Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return false; }
};

const space = `rproof-${randomUUID().slice(0, 8)}`;
const auth = await createSpaceAuth(space);
let broker!: Broker;
const root = mkdtempSync(join(tmpdir(), "holder-restart-ws-"));
const home = mkdtempSync(join(tmpdir(), "holder-restart-home-"));
const receipt = join(root, "receipts.jsonl");
const seatScript = join(repoRoot, "bin", "smoke", "lang-supervise-live-seat.mjs");
const seatStderr = join(root, "seat.stderr");
const seatExit = join(root, "seat.exit");
mkdirSync(join(root, ".cotal", "agents"), { recursive: true });
saveSpaceAuth(authDir(root), auth);
writeFileSync(join(root, ".cotal", "agents", `${SEAT}.md`), `---\nname: ${SEAT}\n---\n`);
process.env.COTAL_HOME = home;
process.env.WAVE_SEAT_SOCKET_DIR = join(root, "sockets");

const readReceipts = (): Receipt[] => {
  if (!existsSync(receipt)) return [];
  return readFileSync(receipt, "utf8").split("\n").filter((line) => line !== "").map((line) => {
    const row: unknown = JSON.parse(line);
    if (!isReceipt(row)) throw new Error(`malformed receipt row: ${line}`);
    return row;
  });
};
const waitForDm = async (id: string, text: string, from: string, pid: number): Promise<boolean> => {
  const end = Date.now() + 30_000;
  while (Date.now() < end) {
    if (readReceipts().some((r) => r.dm === id && r.text === text && r.from === from && r.kind === "dm" && r.pid === pid)) return true;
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
    const env: Record<string, string> = {
      COTAL_SPACE: o.space, COTAL_SERVERS: String(o.servers ?? broker.servers), COTAL_CREDS: String(o.creds),
      COTAL_ID: String(o.id), COTAL_NAME: o.name, COTAL_RECEIPT: receipt, COTAL_EXIT_FILE: seatExit,
      CORE_DIST: coreDist, PATH: process.env.PATH ?? "",
      ...(o.lifecycleUid ? { COTAL_LIFECYCLE_UID: o.lifecycleUid } : {}),
    };
    return { command: "/bin/sh", args: ["-c", "exec \"$1\" \"$2\" 2>\"$3\"", "seat", process.execPath, seatScript, seatStderr], env };
  },
};
registerSeat(holderStub);

type ManagedRow = { id: string; handle: { kind: string; reference?: RuntimeReference } };
/** Test seam: the managed-seat map is private to Manager. Read it by name, as manager-reconcile-ownership.smoke.ts does. */
const managedSeat = (m: Manager, name: string): ManagedRow | undefined =>
  (m as unknown as { agents: Map<string, ManagedRow> }).agents.get(name);

/** Read the slot through the provisioner rail, as manager-reconcile-ownership.smoke.ts does. */
const readSlot = async (): Promise<StaticManagedSlotRow | undefined> => {
  const creds = await mintCreds(auth, newIdentity(), "provisioner");
  const nc = await connect({ servers: broker.servers, ...standaloneConnectOpts({ creds, tls: false }), maxReconnectAttempts: 0 });
  try {
    const kvm = new Kvm(nc);
    const t = staticLifecycleTransport(await kvm.open(recordsBucket(space)), await kvm.open(epAuthBucket(space)));
    return (await readStaticSlot(t, DEV_OWNER, SEAT))?.row;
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
console.log(`unit prefix: ${prefix} (seat unit: ${prefix}${SEAT})  space: ${space}  receipts: ${receipt}`);

let manager: Manager | undefined;
let successor: Manager | undefined;
let delivery: DeliveryDaemon | undefined;
let sender: CotalEndpoint | undefined;
let provisioner: CotalEndpoint | undefined;
let brokerStarted = false;
let holderPid = 0, agentPid = 0;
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
  const spawned = await manager.startAgent({ name: SEAT, agent: "holder-stub", cwd: repoRoot, events: false });
  check("the holder seat is spawned by the manager", spawned.ok === true, spawned);

  const row1 = managedSeat(manager, SEAT);
  const ref = row1?.handle.reference;
  check("the live seat is a holder handle with a holder reference", row1?.handle.kind === "holder" && ref?.kind === "holder", row1?.handle);
  if (row1 === undefined || ref === undefined) throw new Error("no holder seat to prove");
  const parts = ref.id.split(":");
  holderPid = Number(parts[1]);
  agentPid = Number(parts[3]);
  const seatPrincipal = principalKey(DEV_OWNER, row1.id).key;
  console.log(`  holder reference: ${ref.id}  holderPid=${holderPid} agentPid=${agentPid}`);
  check("the holder and agent processes are alive before the restart", alive(holderPid) && alive(agentPid), { holderPid, agentPid });

  const slotBefore = await readSlot();
  check("the active lifecycle slot names the holder reference", slotBefore?.phase === "active" && slotBefore.runtime?.kind === "holder" && slotBefore.runtime.id === ref.id, slotBefore);

  const dm1 = await sender.unicast(seatPrincipal, "before-restart");
  check("a DM sent before the restart is received by the seat process", await waitForDm(dm1.id, "before-restart", senderPrincipal, agentPid), readReceipts());

  // Restart only the test manager. Its default stop releases a non-pty seat and leaves it running.
  await manager.stop();
  manager = undefined;
  check("the holder and agent processes survive the test manager's stop", alive(holderPid) && alive(agentPid), { holderPid, agentPid });

  // The missing-record case: no seat-record JSON exists when the successor starts.
  rmSync(seatRecordPath(root, space, SEAT), { force: true });
  check("no seat-record JSON exists when the successor starts", !existsSync(seatRecordPath(root, space, SEAT)));

  successor = new Manager({ space, servers: broker.servers, runtime: "holder", workspaceRoot: root });
  await successor.start();
  await waitForStartupSweep(successor);
  const slotAfter = await readSlot();
  check("the lifecycle slot stays active with the same holder reference", slotAfter?.phase === "active" && slotAfter.runtime?.id === ref.id, slotAfter);
  check("the holder PID is unchanged across the restart", alive(holderPid) && slotAfter?.runtime?.id.split(":")[1] === String(holderPid), { holderPid, slot: slotAfter?.runtime });
  check("the agent PID is unchanged across the restart", alive(agentPid), { agentPid });

  const dm2 = await sender.unicast(seatPrincipal, "after-restart");
  check("a DM sent after the restart is received by the same seat process", await waitForDm(dm2.id, "after-restart", senderPrincipal, agentPid), readReceipts());
  const joins = readReceipts().filter((r) => r.joined === true);
  const pids = new Set(readReceipts().map((r) => r.pid));
  check("the seat process joined exactly once and was never restarted", joins.length === 1 && pids.size === 1, { joins: joins.length, pids: [...pids] });
} catch (error) {
  fail++;
  console.log(`  ✗ FAIL: proof aborted: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await sender?.stop().catch(() => {});
  await provisioner?.stop().catch(() => {});
  await successor?.stop({ withAgents: true }).catch(() => {});
  await manager?.stop({ withAgents: true }).catch(() => {});
  // Explicit stop of the throwaway unit by its full name. Production wave-seat-* units are never named here.
  const unit = spawnSync("systemctl", ["--user", "stop", `${prefix}${SEAT}`], { encoding: "utf8", timeout: 30_000 });
  console.log(`  cleanup: systemctl --user stop ${prefix}${SEAT} -> exit ${unit.status ?? "none"}`);
  if (fail > 0) {
    const stderr = existsSync(seatStderr) ? readFileSync(seatStderr, "utf8") : "(not created)";
    const exit = existsSync(seatExit) ? readFileSync(seatExit, "utf8") : "(not recorded; process may have been signalled or never started)";
    console.log(`  seat launch exit: ${exit}\n  seat stderr:\n${stderr}`);
  }
  await delivery?.stop().catch(() => {});
  if (brokerStarted) await broker.stop().catch(() => {});
  rmSync(root, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
}

console.log(`\n${fail === 0 && pass > 0 ? "HOLDER RESTART PROOF OK ✅" : "HOLDER RESTART PROOF FAILED"}  (${pass} passed, ${fail} failed)`);
process.exit(fail === 0 && pass > 0 ? 0 : 1);
