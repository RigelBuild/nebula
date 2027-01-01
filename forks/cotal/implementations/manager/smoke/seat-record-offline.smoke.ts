import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { connectorServers, createSpaceAuth, loadCotalConfig, mintCreds, mintGeneration, mintAcceptedToken, mintLifecycleUid, newIdentity, STATIC_GENERATION_HORIZON_SEC, type AgentHandle, type IssuanceSeam } from "@cotal-ai/core";
import { ompConnector } from "../../../extensions/omp/src/connector.js";
import { agentLifecycleSecretFilePaths, createManagerInstanceIdentity, spaceSegment } from "@cotal-ai/workspace";
import { writeInlineSnapshot } from "../src/launch.js";
import { Manager } from "../src/manager.js";
import { readSeatRecord, seatRecordPath } from "../src/resume.js";
import { buildOfflineSeatRecords, recheckOfflineSeatRecords, type OfflineSeatRecordOptions, type OfflineSeatRecordResult } from "../src/seat-record-offline.js";

let failures = 0;
const check = (label: string, condition: boolean, extra?: unknown): void => {
  console.log(`${condition ? "ok" : "not ok"} - ${label}${condition ? "" : `: ${JSON.stringify(extra)}`}`);
  if (!condition) failures++;
};

const space = "offline-smoke";
const instanceId = "offlinemanager";
const names = ["alpha", "beta"] as const;
const auth = await createSpaceAuth(space);
const temporary: string[] = [];

interface Fixture {
  options: OfflineSeatRecordOptions;
  root: string;
  procRoot: string;
  /** Unix seconds at which every fixture seat process started. */
  started: number;
  rows: Record<string, unknown>[];
  seats: Map<string, { uid: string; pid: number; id: string; env: Record<string, string>; generation: string }>;
  savePs(at: number, rows?: Record<string, unknown>[]): void;
  writeProcess(name: string, startTicks?: number): void;
  saveFailure(loggedAt: number, prepareError?: string): void;
  sourcePath(name: string): string;
  setResume(name: string, value: unknown): void;
}

async function fixture(): Promise<Fixture> {
  const root = mkdtempSync(join(tmpdir(), "cotal-offline-records-"));
  temporary.push(root);
  const procRoot = join(root, "proc");
  const holderDir = join(root, "holders");
  const psFile = join(root, "ps.json");
  const exportFailureFile = join(root, "export-failure.json");
  // Fixture processes start after every file below was created.
  const started = Math.floor(Date.now() / 1000) + 100;
  mkdirSync(procRoot, { recursive: true });
  writeFileSync(join(procRoot, "stat"), `btime ${started}\n`);
  createManagerInstanceIdentity(root, space, () => ({ instanceId, serveIdentity: newIdentity() }));
  const seats: Fixture["seats"] = new Map();
  const rows: Record<string, unknown>[] = [];
  const argv = (pid: number, args: string[]): void => {
    mkdirSync(join(procRoot, String(pid)), { recursive: true });
    writeFileSync(join(procRoot, String(pid), "cmdline"), `${args.join("\0")}\0`);
  };
  const statLine = (pid: number, parent: number, ticks: number): string =>
    `${pid} (seat process) S ${[parent, ...Array<number>(17).fill(0), ticks].join(" ")}\n`;
  const writeProcess = (name: string, startTicks = 0): void => {
    const seat = seats.get(name)!;
    const dir = join(procRoot, String(seat.pid));
    writeFileSync(join(dir, "stat"), statLine(seat.pid, seat.pid + 1, startTicks));
    writeFileSync(join(dir, "environ"), Object.entries(seat.env).map(([key, value]) => `${key}=${value}`).join("\0"));
  };
  for (const [index, name] of names.entries()) {
    const identity = newIdentity();
    const uid = mintLifecycleUid();
    const pid = 1000 + index * 10;
    const cwd = join(root, "work", name);
    const persona = join(root, ".cotal", "agents", `${name}.md`);
    const sessionStatePath = join(root, ".cotal", "pi-sessions", `${name}-${uid}.json`);
    const credsPath = agentLifecycleSecretFilePaths(root, space, name, uid).creds;
    for (const path of [cwd, dirname(persona), dirname(sessionStatePath), dirname(credsPath)]) mkdirSync(path, { recursive: true });
    writeFileSync(persona, `---\nname: ${name}\nrole: worker\n---\nFixture seat.\n`);
    writeFileSync(sessionStatePath, JSON.stringify({ version: 1, sessionId: `session-${name}`, status: "running" }));
    const issued = { generation: mintGeneration(Math.floor(Date.now() / 1000) + STATIC_GENERATION_HORIZON_SEC), acceptedToken: mintAcceptedToken(), listing: true as const };
    const allowSubscribe = ["announcements"];
    const allowPublish = ["coordination.>"];
    const issuance = { mode: "renew", sources: [], accepted: {}, store: { confirm: async () => {} } } as unknown as IssuanceSeam;
    const creds = await mintCreds(auth, identity, "agent", { lifecycleUid: uid, role: "worker", allowSubscribe, allowPublish, expiresAt: Math.floor(Date.now() / 1000) + 86_400, issued, issuance });
    writeFileSync(credsPath, creds, { mode: 0o600 });
    const env = {
      COTAL_NAME: name, COTAL_ROLE: "worker", COTAL_SPACE: space, COTAL_LIFECYCLE_UID: uid, COTAL_MANAGER_INSTANCE: instanceId,
      COTAL_AGENT_FILE: persona, COTAL_EVENTS: "1", COTAL_PI_SESSION_STATE: sessionStatePath,
      COTAL_SUBSCRIBE: "announcements", COTAL_ALLOW_SUBSCRIBE: allowSubscribe.join(","), COTAL_ALLOW_PUBLISH: allowPublish.join(","),
    };
    seats.set(name, { uid, pid, id: identity.id, env, generation: issued.generation });
    argv(pid, ["omp", "--extension", "/x/node_modules/@cotal-ai/omp/dist/standalone.js", "--session-id", "x"]);
    symlinkSync(cwd, join(procRoot, String(pid), "cwd"));
    writeProcess(name);
    argv(pid + 1, ["node", "launcher"]);
    writeFileSync(join(procRoot, String(pid + 1), "stat"), statLine(pid + 1, pid + 2, 0));
    argv(pid + 2, ["tmux", "-S", join(holderDir, `${name}.sock`)]);
    rows.push({ name, id: `local.${identity.id}`, role: "worker", agent: "omp", space, status: "running", lifecycleUid: uid, cwd, pid, spawner: "local.operator", instanceId });
  }
  const savePs = (at: number, items = rows): void => {
    writeFileSync(psFile, JSON.stringify({ result: { items } }));
    utimesSync(psFile, at, at);
  };
  const saveFailure = (loggedAt: number, prepareError = "preservation incomplete: gamma: stale stop"): void => {
    writeFileSync(exportFailureFile, JSON.stringify({ attemptId: "attempt", loggedAt: new Date(loggedAt * 1000).toISOString(), prepareError }));
  };
  savePs(started + 10);
  saveFailure(started + 5);
  const options: OfflineSeatRecordOptions = {
    root, space, psFile, exportFailureFile, out: join(root, "out"), procRoot, holderDir,
    now: () => (started + 20) * 1000,
  };
  const sourcePath = (name: string): string => join(root, ".cotal", "agents", `${name}.md`);
  const setResume = (name: string, value: unknown): void => {
    const row = rows.find((item) => item.name === name);
    if (!row) throw new Error("fixture row missing");
    row.resume = value;
    savePs(started + 10);
  };
  return { options, root, procRoot, started, rows, seats, savePs, writeProcess, saveFailure, sourcePath, setResume };
}

const wrote = (f: Fixture): boolean => names.some((name) => existsSync(seatRecordPath(f.options.out, space, name)));
const refuses = async (label: string, seat: string, field: string, change: (f: Fixture) => void | Promise<void>): Promise<void> => {
  const f = await fixture();
  await change(f);
  const result: OfflineSeatRecordResult = buildOfflineSeatRecords(f.options);
  check(`${label}: refused on ${field}, nothing written`, !result.ok && result.findings[seat]?.includes(field) === true && !wrote(f), result.findings);
};

try {
  const f = await fixture();
  const preview = buildOfflineSeatRecords({ ...f.options, preview: true });
  check("preview proves every seat and writes nothing", preview.ok && preview.seats.length === 2 && !wrote(f), preview);
  const built = buildOfflineSeatRecords(f.options);
  check("build writes every record", built.ok && names.every((name) => readSeatRecord(f.options.out, space, name) !== undefined), built);
  check("records keep the writer's file mode", names.every((name) => (statSync(seatRecordPath(f.options.out, space, name)).mode & 0o777) === 0o600));
  check("live record directory is untouched", !existsSync(join(f.root, ".cotal", "seat-records")));
  const alpha = f.seats.get("alpha")!;
  const record = readSeatRecord(f.options.out, space, "alpha")!;
  check("record carries the credential's issuance and the current session", record.agent.identity.mode === "static"
    && record.agent.identity.issued?.generation === alpha.generation && record.agent.launch.sessionId === "session-alpha");

  const stale = recheckOfflineSeatRecords(f.options);
  check("recheck refuses a ps file saved before the build", !stale.ok && stale.findings["<inventory>"]?.includes("psFile older than the records") === true, stale.findings);
  f.savePs(f.started + 30);
  const same = recheckOfflineSeatRecords(f.options);
  check("recheck matches unchanged seats", same.ok && same.seats.length === 2, same.findings);
  f.writeProcess("alpha", 500);
  const restarted = recheckOfflineSeatRecords(f.options);
  check("recheck refuses a changed process start time", !restarted.ok && restarted.findings.alpha?.includes("process start time") === true, restarted.findings);
  f.writeProcess("alpha");
  rmSync(join(f.procRoot, String(f.seats.get("alpha")!.pid), "stat"));
  const gone = recheckOfflineSeatRecords(f.options);
  check("recheck refuses a PID that is gone", !gone.ok && gone.findings.alpha?.includes("pid") === true, gone.findings);
  f.writeProcess("alpha");
  f.rows[0]!.spawner = "local.someone-else";
  f.savePs(f.started + 30);
  const respawned = recheckOfflineSeatRecords(f.options);
  check("recheck compares spawner again", !respawned.ok && respawned.findings.alpha?.includes("record") === true, respawned.findings);
  f.rows[0]!.spawner = "local.operator";
  f.rows[0]!.lifecycleUid = mintLifecycleUid();
  f.savePs(f.started + 30);
  const moved = recheckOfflineSeatRecords(f.options);
  check("recheck refuses a changed lifecycle UID", !moved.ok && moved.findings.alpha !== undefined, moved.findings);

  await refuses("stale ps file", "alpha", "psFile", (x) => x.savePs(x.started - 1));
  await refuses("missing ps row", "beta", "missing ps row", (x) => x.savePs(x.started + 10, [x.rows[0]!]));
  await refuses("mismatched UID", "alpha", "lifecycleUid", (x) => { x.rows[0]!.lifecycleUid = mintLifecycleUid(); x.savePs(x.started + 10); });
  await refuses("mismatched PID", "alpha", "name", (x) => { x.rows[0]!.pid = x.seats.get("beta")!.pid; x.savePs(x.started + 10); });
  await refuses("duplicate row", "alpha", "duplicate name", (x) => x.savePs(x.started + 10, [...x.rows, x.rows[0]!]));
  await refuses("missing spawner", "alpha", "spawner", (x) => { delete x.rows[0]!.spawner; x.savePs(x.started + 10); });
  await refuses("session not running", "beta", "sessionId", (x) => writeFileSync(x.seats.get("beta")!.env.COTAL_PI_SESSION_STATE!, JSON.stringify({ version: 1, sessionId: "s", status: "quit" })));
  await refuses("credential without an issuance", "alpha", "issued", async (x) => {
    const seat = x.seats.get("alpha")!;
    const path = agentLifecycleSecretFilePaths(x.root, space, "alpha", seat.uid).creds;
    writeFileSync(path, await mintCreds(auth, newIdentity(), "agent", { lifecycleUid: seat.uid, allowSubscribe: ["announcements"] }), { mode: 0o600 });
  });
  await refuses("record wider than the credential", "alpha", "permissions", (x) => { x.seats.get("alpha")!.env.COTAL_ALLOW_PUBLISH = "coordination.>,svc.>"; x.writeProcess("alpha"); });
  await refuses("fresh seat launched after the export failure", "alpha", "unresolvedLaunchOptionKeys", (x) => {
    x.seats.get("alpha")!.env.COTAL_PI_FRESH_SESSION = "1";
    x.writeProcess("alpha");
    x.saveFailure(x.started - 1);
  });
  await refuses("launch option the persona does not declare", "alpha", "unresolvedLaunchOptionKeys", (x) => {
    const cmdline = join(x.procRoot, String(x.seats.get("alpha")!.pid), "cmdline");
    writeFileSync(cmdline, `${readFileSync(cmdline, "utf8")}--config\0/elsewhere.yml\0`);
    x.saveFailure(x.started - 1);
  });
  const marked = await fixture();
  marked.saveFailure(marked.started - 1);
  const byMarks = buildOfflineSeatRecords({ ...marked.options, preview: true });
  check("a resumed seat whose argv matches its persona is proven without the export", byMarks.ok, byMarks.findings);
  await refuses("export reported unsaved options", "alpha", "unresolvedLaunchOptionKeys", (x) => x.saveFailure(x.started + 5, "preservation incomplete: alpha: imperative launch options have no non-secret durable source (config)"));
  await refuses("connector other than omp", "alpha", "connector", (x) => { x.rows[0]!.agent = "claude"; x.savePs(x.started + 10); });
  await refuses("argv without the omp extension", "alpha", "connector", (x) => {
    writeFileSync(join(x.procRoot, String(x.seats.get("alpha")!.pid), "cmdline"), "claude\0--session-id\0x\0");
  });
  await refuses("fork provenance in ps row", "alpha", "forkSource", (x) => x.setResume("alpha", { source: "source-session" }));
  const homeSeat = await fixture();
  const homeRoot = mkdtempSync(join(tmpdir(), "cotal-home-catalog-"));
  temporary.push(homeRoot);
  const homeCatalog = join(homeRoot, ".cotal", "agents");
  mkdirSync(homeCatalog, { recursive: true });
  const homePersona = join(homeCatalog, "alpha.md");
  writeFileSync(homePersona, readFileSync(homeSeat.sourcePath("alpha"), "utf8"));
  homeSeat.seats.get("alpha")!.env.COTAL_AGENT_FILE = homePersona;
  homeSeat.writeProcess("alpha");
  const withHomeCatalog = buildOfflineSeatRecords({ ...homeSeat.options, homeCatalog, preview: true });
  check("explicit operator-home catalog persona is accepted", withHomeCatalog.ok, withHomeCatalog.findings);
  const withoutHomeCatalog = buildOfflineSeatRecords({ ...homeSeat.options, preview: true });
  check("operator-home catalog persona without option is refused on source",
    !withoutHomeCatalog.ok && withoutHomeCatalog.findings.alpha?.includes("source") === true, withoutHomeCatalog.findings);
  await refuses("manifest-materialized source", "alpha", "source", (x) => {
    const materialized = join(x.root, ".cotal", "run", "attempt", "agents", "alpha.md");
    mkdirSync(dirname(materialized), { recursive: true });
    writeFileSync(materialized, readFileSync(x.sourcePath("alpha"), "utf8"));
    x.seats.get("alpha")!.env.COTAL_AGENT_FILE = materialized;
    x.writeProcess("alpha");
  });
  await refuses("inline snapshot source", "alpha", "source", (x) => {
    const inline = writeInlineSnapshot(x.root, x.seats.get("alpha")!.uid, { name: "alpha", role: "worker", body: "Fixture inline." });
    x.seats.get("alpha")!.env.COTAL_AGENT_FILE = inline;
    x.writeProcess("alpha");
  });
  await refuses("catalog symlink into the runtime tree", "alpha", "source", (x) => {
    const runtime = join(x.root, ".cotal", "run", "attempt", "agents", "alpha.md");
    mkdirSync(dirname(runtime), { recursive: true });
    writeFileSync(runtime, readFileSync(x.sourcePath("alpha"), "utf8"));
    rmSync(x.sourcePath("alpha"));
    symlinkSync(runtime, x.sourcePath("alpha"));
    x.writeProcess("alpha");
  });
  const badIdentity = await fixture();
  const identityPath = join(badIdentity.root, ".cotal", spaceSegment(space), "manager-instance.json");
  writeFileSync(identityPath, "secret-fragment{", { mode: 0o600 });
  const cliPath = fileURLToPath(new URL("../src/seat-record-offline-cli.ts", import.meta.url));
  const cli = spawnSync(process.execPath, ["--import", "tsx", cliPath, "build", "--root", badIdentity.root, "--space", space,
    "--ps", badIdentity.options.psFile, "--export-failure", badIdentity.options.exportFailureFile,
    "--home-catalog", join(badIdentity.root, ".cotal", "agents"), "--out", badIdentity.options.out],
  { encoding: "utf8", timeout: 15_000 });
  check("CLI reports a damaged identity without printing file contents",
    cli.status === 1 && cli.stderr.includes("failed to read or write source files")
      && !`${cli.stdout}${cli.stderr}`.includes("secret-fragment"), `${cli.status}:${cli.stderr}`);
  const liveCli = spawnSync(process.execPath, ["--import", "tsx", cliPath, "build", "--root", badIdentity.root, "--space", space,
    "--ps", badIdentity.options.psFile, "--export-failure", badIdentity.options.exportFailureFile, "--out", badIdentity.root],
  { encoding: "utf8", timeout: 15_000 });
  check("CLI reports the live-target guard without redacting its message",
    liveCli.status === 1 && liveCli.stderr.trim() === "writing into the live workspace root needs the live flag", `${liveCli.status}:${liveCli.stderr}`);
  const failedWrite = await fixture();
  const recordsDir = join(failedWrite.options.out, ".cotal", "seat-records", space);
  const notePath = join(recordsDir, "offline-records.note");
  mkdirSync(recordsDir, { recursive: true });
  mkdirSync(notePath);
  let thrown: unknown;
  try { buildOfflineSeatRecords(failedWrite.options); } catch (error) { thrown = error; }
  check("failed note write removes both records and preserves the existing records directory and note path",
    thrown instanceof Error
      && !existsSync(seatRecordPath(failedWrite.options.out, space, "alpha"))
      && !existsSync(seatRecordPath(failedWrite.options.out, space, "beta"))
      && existsSync(recordsDir) && statSync(notePath).isDirectory(), thrown);
  const newOutput = await fixture();
  const newRecordsDir = join(newOutput.options.out, ".cotal", "seat-records", space);
  const originalError = new Error("manifest timestamp failed");
  let newThrown: unknown;
  try { buildOfflineSeatRecords({ ...newOutput.options, now: () => { throw originalError; } }); } catch (error) { newThrown = error; }
  check("failed write removes the empty records directory created by this run",
    newThrown === originalError && !existsSync(newRecordsDir)
      && !existsSync(join(newOutput.options.out, ".cotal", `offline-seat-records.${space}.json`)), newThrown);

  const livePath = await fixture();
  let guarded = false;
  try { buildOfflineSeatRecords({ ...livePath.options, out: livePath.root }); } catch { guarded = true; }
  check("writing into the live root needs the live flag", guarded && !existsSync(join(livePath.root, ".cotal", "seat-records")));

  // Round trip: the shipped parser, seatRecordFor and adoptSeat accept a built record, and the
  // renewal that follows keeps the issuance.
  const trip = await fixture();
  const result = buildOfflineSeatRecords({ ...trip.options, out: trip.root, live: true });
  check("live build writes into the live root", result.ok, result.findings);
  const seat = trip.seats.get("alpha")!;
  const manager = new Manager({ space, runtime: "pty", workspaceRoot: trip.root });
  const handle: AgentHandle = {
    name: "alpha", kind: "holder", pid: seat.pid, reference: { kind: "holder", id: "fixture" },
    status: () => "running", stop: () => {}, interrupt: () => {}, waitForExit: () => new Promise<void>(() => {}),
    attach: () => { throw new Error("no terminal"); },
  };
  const confirmed: string[] = [];
  const internal = manager as unknown as {
    auth: unknown;
    managerInstanceId: string;
    agents: Map<string, { issued?: { generation: string } }>;
    runtimeFor: () => unknown;
    withIssuer: (fn: (issuer: unknown) => Promise<unknown>) => Promise<unknown>;
    issuanceSeam: () => IssuanceSeam;
    seatRecordFor: (row: unknown) => unknown;
    adoptSeat: (row: unknown, record: unknown) => Promise<{ reason: string } | undefined>;
    renewManagedStaticCred: (agent: unknown) => Promise<void>;
  };
  internal.auth = auth;
  internal.managerInstanceId = instanceId;
  internal.runtimeFor = () => ({ kind: "holder", adopt: () => handle });
  internal.withIssuer = (fn) => fn({});
  internal.issuanceSeam = () => ({ mode: "renew", sources: [], accepted: {}, store: { confirm: async (ref: { generation: string }) => { confirmed.push(ref.generation); } } }) as unknown as IssuanceSeam;
  const row = { alias: "alpha", actor: seat.id, lifecycleUid: seat.uid, runtime: handle.reference };
  const found = internal.seatRecordFor(row);
  check("the manager matches the record to its slot", found !== undefined);
  const refusal = await internal.adoptSeat(row, found);
  check("adoptSeat accepts the built record", refusal === undefined, refusal);
  const credsPath = agentLifecycleSecretFilePaths(trip.root, space, "alpha", seat.uid).creds;
  const before = readFileSync(credsPath, "utf8");
  // A renewal inside the same second would sign identical bytes.
  await delay(1100);
  await internal.renewManagedStaticCred(internal.agents.get("alpha"));
  const renewed = readSeatRecord(trip.root, space, "alpha")!;
  check("renewal confirms and keeps the same issuance", confirmed[0] === seat.generation
    && readFileSync(credsPath, "utf8") !== before
    && renewed.agent.identity.mode === "static" && renewed.agent.identity.issued?.generation === seat.generation, confirmed);

  // `[]` must survive write, parse, adopt and renewal, and keep a declared server out of a resume.
  check("shareTools [] is written, parsed and kept through renewal",
    readFileSync(seatRecordPath(trip.root, space, "beta"), "utf8").includes('"shareTools":[]')
    && readSeatRecord(trip.root, space, "beta")?.agent.launch.shareTools?.length === 0
    && renewed.agent.launch.shareTools?.length === 0, renewed.agent.launch.shareTools);
  check("the derivation note sits beside the records", existsSync(join(dirname(seatRecordPath(trip.root, space, "alpha")), "offline-records.note")));
  writeFileSync(join(trip.root, ".cotal", "config.json"), JSON.stringify({ connectors: { omp: { mcpServers: { declared: { command: "true" } } } } }));
  const config = loadCotalConfig(trip.root);
  const shared = connectorServers(config, "omp", renewed.agent.launch.shareTools);
  check("a resume from [] shares no declared server", Object.keys(shared).length === 0, shared);
  // Events default on, so the launch needs the workspace root the manager always passes.
  const launch = { space, name: "alpha", workspaceRoot: trip.root };
  let launchError = "";
  try { temporary.push(...(ompConnector.buildLaunch({ ...launch, mcpServers: shared }).artifacts ?? [])); } catch (error) { launchError = String(error); }
  check("the omp connector launches with that selection", launchError === "", launchError);
  let mcpError = "";
  try { ompConnector.buildLaunch({ space, name: "alpha", workspaceRoot: trip.root, mcpServers: connectorServers(config, "omp", undefined) }); } catch (error) { mcpError = String(error); }
  check("without [] the declared server would be refused", mcpError.includes("MCP tool-sharing is not implemented"), mcpError);
} finally {
  for (const root of temporary) rmSync(root, { recursive: true, force: true });
}

if (failures) process.exit(1);
process.exit(0);
