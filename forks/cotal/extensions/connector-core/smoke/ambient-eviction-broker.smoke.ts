/**
 * Authenticated Plane-3 overflow: each channel copy reaches the real durable before the next
 * publication. Observe the eviction record at the durable ack, then reconnect and inspect the
 * broker's ack floor. A waiting DM stays unacknowledged and is redelivered after room is freed.
 *
 * Run: pnpm smoke:ambient-eviction-broker
 */
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { jetstreamManager } from "@nats-io/jetstream";
import { connect, credsAuthenticator, type NatsConnection } from "@nats-io/transport-node";
import {
  CotalEndpoint, DEV_OWNER, createSpaceAuth, dlvDurable, dlvStream, dmDurable, dmStream,
  isReachable, mintCreds, mintLifecycleUid, newIdentity, provisionAgent, seedChannelRegistry,
  serverConfig, setupSpaceStreams, type CotalMessage, type Delivery, type MessageMeta,
} from "@cotal-ai/core";
import { SMOKE_BROKER_TOKEN, awaitBrokerReady, killAndAwaitExit, teardownOnSignal } from "@cotal-ai/smoke-kit";
import { MAX_INBOX, MeshAgent, type InboxItem } from "../src/agent.js";
import type { AgentConfig } from "../src/config.js";
import { cotalToolSpecs } from "../src/tool-specs.js";
import { pickFreePort } from "./_free-port.js";

const port = await pickFreePort();
const servers = `nats://127.0.0.1:${port}`;
const space = "ambienteviction";
const channel = "team.flood";
const overflow = 30;
const dir = mkdtempSync(join(tmpdir(), SMOKE_BROKER_TOKEN));
const auth = await createSpaceAuth(space);
writeFileSync(join(dir, "server.conf"), serverConfig(auth, [auth], { transport: { kind: "plaintext" }, port, storeDir: join(dir, "js") }));
const broker = spawn("nats-server", ["-c", join(dir, "server.conf")], { stdio: "ignore" });
const releaseBroker = teardownOnSignal(broker, dir);
let mgr: CotalEndpoint | undefined;
let daemon: CotalEndpoint | undefined;
let pub: CotalEndpoint | undefined;
let agent: MeshAgent | undefined;
let observer: NatsConnection | undefined;
let passed = 0;
const check = (name: string, condition: boolean, extra?: unknown): void => {
  assert.ok(condition, `${name}${extra === undefined ? "" : ` — ${JSON.stringify(extra)}`}`);
  passed++;
  console.log(`  ✓ ${name}`);
};
async function until(name: string, condition: () => boolean | Promise<boolean>, timeout = 15_000): Promise<void> {
  const end = Date.now() + timeout;
  while (!(await condition())) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${name}`);
    await sleep(25);
  }
}

try {
  await awaitBrokerReady(() => isReachable(servers), { servers, attempts: 50, delayMs: 200 });
  const mgrIdentity = newIdentity();
  const mgrCreds = await mintCreds(auth, mgrIdentity, "provisioner");
  await setupSpaceStreams({ servers, space, creds: mgrCreds });
  await seedChannelRegistry({ servers, space, creds: mgrCreds, file: { defaults: { replay: true }, channels: { [channel]: { deliveryClass: "durable" } } } });
  mgr = new CotalEndpoint({ space, servers, creds: mgrCreds, card: { name: "manager", kind: "endpoint" }, consume: false, registerPresence: false, watchPresence: false });
  mgr.on("error", () => {});
  await mgr.start();

  const delivery = new CotalEndpoint({ space, servers, creds: await mintCreds(auth, newIdentity(), "delivery"), channels: [], consume: false, watchPresence: true, registerPresence: false, card: { name: "delivery", role: "delivery", kind: "endpoint" } });
  daemon = delivery;
  delivery.on("error", () => {});
  await delivery.start();
  await delivery.startPlane3((owner, uid) => delivery.aclForOwner(owner, uid));

  const receiverId = newIdentity();
  const publisherId = newIdentity();
  const receiverUid = mintLifecycleUid();
  const publisherUid = mintLifecycleUid();
  const acl = { subscribe: [channel], allowSubscribe: [channel], allowPublish: [channel] };
  const receiverCreds = await provisionAgent(mgr, auth, receiverId, { ...acl, role: "generalist", lifecycleUid: receiverUid });
  const publisherCreds = await provisionAgent(mgr, auth, publisherId, { subscribe: [], allowSubscribe: [], allowPublish: [channel], lifecycleUid: publisherUid });
  const cfg: AgentConfig = { space, name: "Otto", role: "generalist", servers, creds: receiverCreds, ...acl, kind: "agent", tls: false, id: receiverId.id, lifecycleUid: receiverUid };
  const receiver = new MeshAgent(cfg);
  agent = receiver;
  receiver.on("error", () => {});
  const incoming: InboxItem[] = [];
  receiver.on("incoming", (item: InboxItem) => incoming.push(item));
  const status = cotalToolSpecs(cfg).find((spec) => spec.name === "cotal_connection_status");
  assert(status, "cotal_connection_status spec exists");
  const publisher = new CotalEndpoint({ space, servers, creds: publisherCreds, watchPresence: false, card: { name: "flooder", kind: "agent", id: publisherId.id }, channels: [], lifecycleUid: publisherUid });
  pub = publisher;
  publisher.on("error", () => {});

  // Wrap the real durable ack before MeshAgent's message listener receives it. The snapshot is
  // synchronous at the exact commit call, so a later status read cannot hide reversed ordering.
  const durableSeen = new Set<string>();
  const acked: Array<{ id: string; count: number | undefined }> = [];
  let observingEvictions = true;
  receiver.ep.prependListener("message", (message: CotalMessage, d: Delivery, meta?: MessageMeta) => {
    if (!d.durable || meta?.kind !== "channel") return;
    durableSeen.add(message.id);
    const ack = d.ack;
    d.ack = () => {
      if (observingEvictions) acked.push({ id: message.id, count: receiver.ambientEvictionReport()?.channels.find((row) => row.channel === channel)?.count });
      ack();
    };
  });

  observer = await connect({ servers, authenticator: credsAuthenticator(new TextEncoder().encode(mgrCreds)), inboxPrefix: `_INBOX_${mgrIdentity.id}` });
  const jsm = await jetstreamManager(observer);
  const dlvName = dlvDurable(DEV_OWNER, receiverId.id, receiverUid);
  const dmName = dmDurable(DEV_OWNER, receiverId.id, receiverUid);
  const dlvInfo = () => jsm.consumers.info(dlvStream(space), dlvName);
  const dmInfo = () => jsm.consumers.info(dmStream(space), dmName);

  await publisher.start();
  receiver.start();
  await receiver.waitUntilConnected();
  await until("durable membership", () => receiver.ep.hasDurableMembership(channel));
  await publisher.unicast(receiver.id, "waiting-dm");
  await until("waiting DM", () => receiver.peekInbox().some((item) => item.text === "waiting-dm"));
  check("waiting DM is broker-unacknowledged", (await dmInfo()).num_ack_pending === 1);

  const sent: string[] = [];
  for (let i = 0; i < MAX_INBOX + overflow; i++) {
    const id = (await publisher.multicast(`flood-${i}`, { channel })).id;
    sent.push(id);
    // This barrier ensures even the oldest evicted item owns its actual JetStream ack handle.
    await until(`durable copy ${i}`, () => durableSeen.has(id));
  }
  const held = new Set(receiver.peekInbox().map((item) => item.id));
  const evicted = sent.filter((id) => !held.has(id));
  const evictedSet = new Set(evicted);
  check("the authenticated flood overflows the inbox", receiver.inboxCount() === MAX_INBOX && evicted.length > 0, { count: receiver.inboxCount(), evicted: evicted.length });
  check("the waiting DM survives overflow", receiver.peekInbox().some((item) => item.text === "waiting-dm") && (await dmInfo()).num_ack_pending === 1);
  check("each evicted durable records its loss before its ack", acked.length === evicted.length && acked.every((entry, i) => evictedSet.has(entry.id) && entry.count === i + 1), acked);
  await until("eviction ack floor", async () => (await dlvInfo()).ack_floor.stream_seq >= evicted.length);
  const before = await dlvInfo();
  check("broker acknowledged precisely the evicted durable prefix", before.ack_floor.stream_seq === evicted.length && before.num_ack_pending === sent.length - evicted.length && before.num_pending === 0, before);

  const report = receiver.ambientEvictionReport();
  const row = report?.channels.find((entry) => entry.channel === channel);
  const stamps = incoming.filter((item, index, all) => evictedSet.has(item.id) && all.findIndex((candidate) => candidate.id === item.id) === index).map((item) => item.ts);
  check("status counts each evicted message on its channel", row?.count === evicted.length && row.countCapped === false && report?.channels.length === 1, report);
  check("status preserves oldest and newest sender times", stamps.length === evicted.length && row?.oldestMessageAt === Math.min(...stamps) && row.newestMessageAt === Math.max(...stamps), { row, stamps });
  const statusText = (await status.run(receiver, cfg, {})).text;
  const statusRow = JSON.parse(statusText).ambientEvictions?.channels.find((entry: { channel: string }) => entry.channel === channel);
  check("connection status exposes the exact count and sender times", statusRow?.count === evicted.length && statusRow.oldestMessageAt === new Date(Math.min(...stamps)).toISOString() && statusRow.newestMessageAt === new Date(Math.max(...stamps)).toISOString(), statusRow);

  observingEvictions = false;
  const seenBefore = incoming.length;
  const reconnected = await receiver.reconnect();
  check("the real endpoint reconnects", reconnected.ok, reconnected);
  await receiver.waitUntilConnected();
  // A fresh durable channel message is a same-consumer delivery barrier, unlike a DM on another stream.
  const barrier = (await publisher.multicast("post-reconnect-barrier", { channel })).id;
  await until("post-reconnect durable barrier", () => durableSeen.has(barrier));
  const after = await dlvInfo();
  check("broker retains the acknowledged eviction floor after reconnect", after.ack_floor.stream_seq >= before.ack_floor.stream_seq && after.delivered.stream_seq > before.delivered.stream_seq, after);
  check("acknowledged durable copies did not replay", !incoming.slice(seenBefore).some((item) => evictedSet.has(item.id)));
  check("eviction report survives reconnect", receiver.ambientEvictionReport()?.channels.find((entry) => entry.channel === channel)?.count === evicted.length + 1);
  check("waiting DM remains present and unacknowledged", receiver.peekInbox().some((item) => item.text === "waiting-dm") && (await dmInfo()).num_ack_pending === 1);

  // Clear only channel entries, retaining the DM. Its native ack timeout must redeliver it.
  receiver.drainInboxDeliveries(receiver.peekInbox().filter((item) => item.kind === "channel").map((item) => item.recvKey));
  const dmEvents = incoming.filter((item) => item.text === "waiting-dm").length;
  await until("waiting DM broker redelivery", async () => incoming.filter((item) => item.text === "waiting-dm").length > dmEvents && (await dmInfo()).num_redelivered > 0, 75_000);
  check("unacknowledged DM redelivers with room and remains pending", receiver.peekInbox().some((item) => item.text === "waiting-dm") && (await dmInfo()).num_ack_pending === 1);
  console.log(`\nAMBIENT EVICTION BROKER PASSED (${passed} checks)`);
} finally {
  await agent?.stop().catch(() => {});
  await pub?.stop().catch(() => {});
  await daemon?.stop().catch(() => {});
  await mgr?.stop().catch(() => {});
  await observer?.close().catch(() => {});
  await killAndAwaitExit(broker);
  releaseBroker();
  rmSync(dir, { recursive: true, force: true });
}
