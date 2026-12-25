/**
 * RECONCILE-OWNERSHIP smoke (control-surface P2 item 3, slice 3b-2: demote the reconcile sole-authority).
 *
 * The boot sweep (`reconcileStaticLifecycles`) used to assume EVERY durable slot row was THIS manager's to
 * adjudicate — a single-manager assumption. Once the lease is demoted (3b-1) and two managers coexist in one
 * space, that sweep would sweep-terminalize a SIBLING manager's live-agent rows (the historical all-agents-kill
 * hazard, now cross-instance). The 3b-2 demotion: slot rows carry the owning LOGICAL instance id
 * (`ownerInstanceId`, stable across restart), and a manager reconciles ONLY its own rows. A legacy row (pre-3b-2,
 * no owner) predates multi-manager, so it is the single-manager past and any manager reconciles it. An orphaned
 * SIBLING row is reclaimed only by an explicit operator CAS takeover (ruling 1), never auto-adopted here.
 *
 * RED-FIRST: against the sole-authority reconcile, "the sibling's active row survives" FAILS by design (the
 * sweep terminalizes it). GREEN once the ownership filter skips rows this instance does not own.
 *
 * Run: pnpm smoke:manager-reconcile-ownership   (needs nats-server + node on PATH; boots its own broker)
 */
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "@nats-io/transport-node";
import { Kvm } from "@nats-io/kv";
import { Manager } from "../src/manager.js";
import {
  createSpaceAuth,
  mintCreds,
  newIdentity,
  principalKey,
  setupSpaceStreams,
  standaloneConnectOpts,
  DEV_OWNER,
  mintLifecycleUid,
  recordsBucket,
  epAuthBucket,
  type AgentHandle,
  type LaunchSpec,
  type Presence,
<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
  type StaticManagedSlotRow,
  gateObserve,
=======
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
} from "@cotal-ai/core";
import { staticLifecycleTransport, readStaticSlot, activateStaticLifecycle, casStaticSlot } from "../src/static-lifecycle.js";
import { agentLifecycleSecretFilePaths, agentSecretKeyForFile, workspaceSecretStore } from "@cotal-ai/workspace";
import { readSeatRecord, writeReleasedSeatReference } from "../src/resume.js";
import { bootBroker } from "./_boot-broker.js";
import { requestDeliveryAdminZeroMemberships } from "./_fake-delivery-admin.js";

let pass = 0, fail = 0;
const check = (name: string, cond: boolean, extra?: unknown): void => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ FAIL: ${name}`, extra !== undefined ? JSON.stringify(extra) : ""); }
};
const until = async (cond: () => Promise<boolean>, ms: number): Promise<boolean> => {
  const deadline = Date.now() + ms;
  for (;;) { if (await cond()) return true; if (Date.now() > deadline) return false; await new Promise((r) => setTimeout(r, 200)); }
};

const SELF = mintLifecycleUid();    // this reconciling manager's logical instance id
const SIBLING = mintLifecycleUid();  // a DIFFERENT live manager instance (its rows are off-limits)

const space = `reconcile-own-${randomUUID().slice(0, 8)}`;
const auth = await createSpaceAuth(space);
const broker = await bootBroker(auth);
const SERVERS = broker.servers;
const workspaceRoot = mkdtempSync(join(tmpdir(), "cotal-reconcile-own-ws-"));
mkdirSync(join(workspaceRoot, ".cotal", "agents"), { recursive: true });

// A reconcile-only Manager: mock the runtime + endpoint (reconcile stands up its OWN provisioner
// connection and reads the records KV directly), set auth + the persisted logical instance id.
const mgr = new Manager({ space, servers: SERVERS, runtime: "pty", workspaceRoot });
(mgr as unknown as { auth: unknown }).auth = auth;
(mgr as unknown as { managerInstanceId: string }).managerInstanceId = SELF;
const fakeSession = { cols: 80, rows: 24, backlog: () => Buffer.alloc(0), onData: () => () => {}, onExit: () => () => {}, write: () => {}, resize: () => {} };
const fakeHandle = (name: string): AgentHandle => ({ name, kind: "fake", status: () => "running", stop: () => {}, interrupt: () => {}, attach: () => fakeSession });
(mgr as unknown as { runtime: { kind: string; spawn: (n: string, s: LaunchSpec) => AgentHandle } }).runtime = { kind: "fake", spawn: (name) => fakeHandle(name) };
(mgr as unknown as { ep: Record<string, unknown> }).ep = {
  ref: () => ({ id: "smoke-mgr" }),
  on: () => {},
  off: () => {},
  waitForPresenceSnapshot: () => Promise.resolve(),
  getRoster: (): Presence[] => [],
  requestDeliveryAdmin: requestDeliveryAdminZeroMemberships,
};

const M = mgr as unknown as {
  agents: Map<string, unknown>;
  reconcileStaticLifecycles: () => Promise<void>;
  retirement: {
    retiredPrincipals: Set<string>;
  };
};

/** Write an ACTIVE slot row owned by `ownerInstanceId` (undefined = a legacy pre-3b-2 row), backed by
 *  NO live managed agent — exactly the shape reconcile would sweep-terminalize if it owned it. */
const writeActiveSlot = async (alias: string, ownerInstanceId: string | undefined): Promise<{ actor: string; uid: string }> => {
  const id = newIdentity();
  const uid = mintLifecycleUid();
  const creds = await mintCreds(auth, newIdentity(), "lifecycle-executor", { lifecycleExecutor: { owner: DEV_OWNER, actor: id.id, lifecycleUid: uid, alias } });
  const nc = await connect({ servers: SERVERS, ...standaloneConnectOpts({ creds, tls: false }), maxReconnectAttempts: 0 });
  try {
    const kvm = new Kvm(nc);
    const t = staticLifecycleTransport(await kvm.open(recordsBucket(space)), await kvm.open(epAuthBucket(space)));
    await activateStaticLifecycle(t, { owner: DEV_OWNER, alias, actor: id.id, lifecycleUid: uid, managerInstance: "smoke", ownerInstanceId: ownerInstanceId as unknown as string });
    const slot = await readStaticSlot(t, DEV_OWNER, alias);
    await casStaticSlot(t, { ...slot!.row, phase: "active" }, slot!.revision);
  } finally {
    await nc.drain().catch(() => nc.close());
  }
  return { actor: id.id, uid };
};

const readSlot = async (alias: string): Promise<StaticManagedSlotRow | undefined> => {
  const creds = await mintCreds(auth, newIdentity(), "provisioner");
  const nc = await connect({ servers: SERVERS, ...standaloneConnectOpts({ creds, tls: false }), maxReconnectAttempts: 0 });
  try {
    const kvm = new Kvm(nc);
    const t = staticLifecycleTransport(await kvm.open(recordsBucket(space)), await kvm.open(epAuthBucket(space)));
    return (await readStaticSlot(t, DEV_OWNER, alias))?.row;
  } finally {
    await nc.drain().catch(() => nc.close());
  }
};

const readIssuanceGateState = async (uid: string, actor: string, alias: string): Promise<string | undefined> => {
  const creds = await mintCreds(auth, newIdentity(), "lifecycle-executor", {
    lifecycleExecutor: { owner: DEV_OWNER, actor, lifecycleUid: uid, alias },
  });
  const nc = await connect({ servers: SERVERS, ...standaloneConnectOpts({ creds, tls: false }), maxReconnectAttempts: 0 });
  try {
    const kvm = new Kvm(nc);
    const t = staticLifecycleTransport(await kvm.open(recordsBucket(space)), await kvm.open(epAuthBucket(space)));
    return (await gateObserve(t, uid))?.row.state;
  } finally {
    await nc.drain().catch(() => nc.close());
  }
};

try {
  await setupSpaceStreams({ servers: SERVERS, space, creds: await mintCreds(auth, newIdentity(), "provisioner") });

  const own = await writeActiveSlot("own-agent", SELF);
  const sibling = await writeActiveSlot("sibling-agent", SIBLING);
  await writeActiveSlot("legacy-agent", undefined);

  check("all three slots are ACTIVE before reconcile",
    (await readSlot("own-agent"))?.phase === "active" && (await readSlot("sibling-agent"))?.phase === "active" && (await readSlot("legacy-agent"))?.phase === "active");

  await M.reconcileStaticLifecycles();

  // THE DEMOTION: a sibling manager's active row is NOT this instance's to adjudicate — it survives.
  check("the SIBLING instance's active row SURVIVES reconcile (not swept-terminalized) — the demotion",
    (await readSlot("sibling-agent"))?.phase === "active", { phase: (await readSlot("sibling-agent"))?.phase });
  check("the sibling's principal is NOT added to this manager's retirement/refusal index",
    !M.retirement.retiredPrincipals.has(principalKey(DEV_OWNER, sibling.actor).key));

  // OWN + LEGACY rows (no live agent backing them) ARE this instance's to reconcile → terminalized.
  check("this instance's OWN dead-but-active row is reconciled (terminalized)",
    await until(async () => (await readSlot("own-agent"))?.phase === "retired", 30_000), { phase: (await readSlot("own-agent"))?.phase });
  check("a LEGACY row (pre-3b-2, no owner) is reconciled as the single-manager past",
    await until(async () => (await readSlot("legacy-agent"))?.phase === "retired", 30_000), { phase: (await readSlot("legacy-agent"))?.phase });
  check("the OWN row's principal IS in the refusal index after its terminal",
<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
    M.retiredPrincipals.has(principalKey(DEV_OWNER, own.actor).key));

  // An active holder can outlive the manager even when its seat JSON was never written.
  const alias = "holder-agent";
  const identity = newIdentity();
  const uid = mintLifecycleUid();
  const reference = { kind: "holder", id: `${alias}:101:1:102:2` };
  const lifecycleCreds = await mintCreds(auth, newIdentity(), "lifecycle-executor", { lifecycleExecutor: { owner: DEV_OWNER, actor: identity.id, lifecycleUid: uid, alias } });
  const lifecycleNc = await connect({ servers: SERVERS, ...standaloneConnectOpts({ creds: lifecycleCreds, tls: false }), maxReconnectAttempts: 0 });
  try {
    const kvm = new Kvm(lifecycleNc);
    const transport = staticLifecycleTransport(await kvm.open(recordsBucket(space)), await kvm.open(epAuthBucket(space)));
    await activateStaticLifecycle(transport, { owner: DEV_OWNER, alias, actor: identity.id, lifecycleUid: uid, managerInstance: "smoke", ownerInstanceId: SELF });
    const slot = await readStaticSlot(transport, DEV_OWNER, alias);
    if (!slot) throw new Error("holder fixture slot was not created");
    await casStaticSlot(transport, { ...slot.row, phase: "active", runtime: reference }, slot.revision);
  } finally {
    await lifecycleNc.drain().catch(() => lifecycleNc.close());
  }
  const credsPath = agentLifecycleSecretFilePaths(workspaceRoot, space, alias, uid).creds;
  await workspaceSecretStore(workspaceRoot).put(agentSecretKeyForFile(credsPath, space), await mintCreds(auth, identity, "agent", { lifecycleUid: uid }));
  writeReleasedSeatReference(workspaceRoot, space, alias, { version: "cotal-released-seat/v1", lifecycleUid: uid, ...reference });
  check("holder fixture has no seat record", !existsSync(join(workspaceRoot, ".cotal", "seat-records", space, `${alias}.json`)));
  const adoptedReferences: unknown[] = [];
  const holderHandle = { ...fakeHandle(alias), kind: "holder", reference };
  (mgr as unknown as { runtime: unknown }).runtime = {
    kind: "holder", streamsTerminal: false, spawn: () => { throw new Error("unexpected spawn"); },
    adopt: (ref: unknown) => { adoptedReferences.push(ref); return holderHandle; },
  };
  let terminalCalls = 0;
  const internals = mgr as unknown as { attemptStaticReconcile: (...args: unknown[]) => Promise<unknown> };
  const attempt = internals.attemptStaticReconcile.bind(mgr);
  internals.attemptStaticReconcile = (...args) => { terminalCalls++; return attempt(...args); };
  await M.reconcileStaticLifecycles();
  check("boot sweep does not adopt a holder with no matching seat record", adoptedReferences.length === 0 && !M.agents.has(alias));
  const holderSlot = await readSlot(alias);
  check("boot sweep leaves the holder slot active with its runtime reference intact",
    holderSlot?.phase === "active" && JSON.stringify(holderSlot.runtime) === JSON.stringify(reference), { phase: holderSlot?.phase, runtime: holderSlot?.runtime });
  const holderGateState = await readIssuanceGateState(uid, identity.id, alias);
  check("boot sweep leaves the holder issuance gate open", holderGateState === "open", { state: holderGateState });
  check("boot sweep does not drive a static terminal", terminalCalls === 0, { terminalCalls });
  check("boot sweep does not mark the holder principal retired", !M.retiredPrincipals.has(principalKey(DEV_OWNER, identity.id).key));
  check("boot sweep does not write the missing seat record JSON", !existsSync(join(workspaceRoot, ".cotal", "seat-records", space, `${alias}.json`)) && readSeatRecord(workspaceRoot, space, alias) === undefined);

  // A released runtime reference can outlive its slot row. The startup sweep must report that
  // orphan without treating the absence of a row as permission to retire the running seat.
  const orphanAlias = "missing-slot-agent";
  const orphanUid = mintLifecycleUid();
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  const orphanRef = { kind: "holder", id: `fixture-${orphanUid}` };
  writeReleasedSeatReference(workspaceRoot, space, orphanAlias, { version: "cotal-released-seat/v1", lifecycleUid: orphanUid, ...orphanRef });
  let stopped = 0;
  let reaped = 0;
  const originalError = console.error;
  const diagnostics: string[] = [];
  try {
    (mgr as unknown as { runtime: unknown }).runtime = {
      kind: "holder", streamsTerminal: false,
      spawn: () => { throw new Error("unexpected spawn"); },
      adopt: () => ({ ...fakeHandle(orphanAlias), reference: orphanRef, status: () => child.exitCode === null && child.signalCode === null ? "running" : "exited", stop: () => { stopped++; child.kill(); } }),
      reap: async () => { reaped++; child.kill(); return { outcome: "reaped" }; },
    };
    check("missing-slot fixture has a running seat and no slot row", child.pid !== undefined && child.exitCode === null && child.signalCode === null && (await readSlot(orphanAlias)) === undefined);
    terminalCalls = 0;
    console.error = (...args: unknown[]) => { diagnostics.push(args.map(String).join(" ")); };
    await M.reconcileStaticLifecycles();
    console.error = originalError;
    check("startup sweep diagnoses the runtime reference with no slot", diagnostics.some((line) => line.includes(orphanAlias) && /slot/i.test(line)), diagnostics);
    check("startup sweep leaves the untracked seat running", child.exitCode === null && child.signalCode === null && stopped === 0 && reaped === 0, { stopped, reaped, exitCode: child.exitCode, signalCode: child.signalCode });
    check("startup sweep does not retire the untracked lifecycle", terminalCalls === 0 && (await readSlot(orphanAlias)) === undefined && existsSync(join(workspaceRoot, ".cotal", "seat-records", space, `${orphanAlias}.runtime-ref`)), { terminalCalls });
  } finally {
    console.error = originalError;
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
=======
    M.retirement.retiredPrincipals.has(principalKey(DEV_OWNER, own.actor).key));
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
} finally {
  await mgr.stop({ withAgents: true }).catch(() => {});
  await broker.stop().catch(() => {});
}

console.log(`\n${fail === 0 ? "RECONCILE-OWNERSHIP SMOKE OK ✅" : "RECONCILE-OWNERSHIP SMOKE FAILED (RED-FIRST until reconcile filters to own rows)"}  (${pass} passed, ${fail} failed)`);
process.exit(fail === 0 ? 0 : 1);
