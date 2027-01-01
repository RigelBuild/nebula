// Build seat records for a running manager that cannot export them (RIG-22804). Reads process
// identity, session state files, credential files, persona files and a saved `cotal ps --json`.
// It never calls the manager, stops a seat or renews a credential. Findings name fields only,
// because the sources hold credentials and accepted tokens.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, rmdirSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { DEV_OWNER, identityFromCreds, loadAgentFile, permissionsFor, writeSecretFileAtomic } from "@cotal-ai/core";
import { agentLifecycleSecretFilePaths, loadManagerInstanceIdentity } from "@cotal-ai/workspace";
import { z } from "zod";
import { readSeatRecord, seatRecordPath, writeSeatRecord, type SeatRecord } from "./resume.js";

export interface OfflineSeatRecordOptions {
  /** The workspace root the running manager serves. */
  root: string;
  space: string;
  /** A saved `cotal ps --json` reply. The only source for `spawner`, which lives in manager memory. */
  psFile: string;
  /** The failed export's result: `{ attemptId, loggedAt, prepareError }`. */
  exportFailureFile: string;
  /** Where records and their manifest go. Writing to `root` needs `live`. */
  out: string;
  live?: boolean;
  preview?: boolean;
  procRoot?: string;
  holderDir: string;
  /** Optional explicit operator-home persona catalog directory. */
  homeCatalog?: string;
  now?: () => number;
}

export interface OfflineSeatRecordResult {
  ok: boolean;
  /** Seats whose record was written (build), or matched (recheck). */
  seats: string[];
  /** Unproven or changed fields by seat. Any entry means nothing was written. */
  findings: Record<string, string[]>;
}

const psReply = z.object({
  result: z.object({
    items: z.array(z.object({
      name: z.string(), id: z.string(), role: z.string().optional(), agent: z.string(), space: z.string(),
      status: z.string(), lifecycleUid: z.string(), cwd: z.string(), pid: z.number().int().positive(),
      resume: z.object({ source: z.string().min(1) }).passthrough().optional(),
      spawner: z.string().min(1).optional(), instanceId: z.string(),
    })),
  }),
});
type PsRow = z.infer<typeof psReply>["result"]["items"][number];

const exportFailure = z.object({ attemptId: z.string().min(1), loggedAt: z.iso.datetime(), prepareError: z.string() });
const manifestSchema = z.strictObject({
  version: z.literal("cotal-offline-seat-records/v1"),
  builtAt: z.number(),
  seats: z.array(z.strictObject({ name: z.string(), lifecycleUid: z.string(), pid: z.number(), startTicks: z.string() })),
});
type ManifestSeat = z.infer<typeof manifestSchema>["seats"][number];

/** Beside the records, under a name no record reader opens. The record schema is strict, so the
 *  note cannot be a field. */
const NOTE_FILE = "offline-records.note";
const NOTE = "shareTools: [] in the records built by seat-record-offline is derived from the omp connector's code, "
  + "which refuses any shared MCP server. It was not read from the manager (RIG-22804).\n";

// Named variables only. The rest of a seat's environment holds secrets and is never retained.
const SEAT_ENV = [
  "COTAL_NAME", "COTAL_ROLE", "COTAL_SPACE", "COTAL_LIFECYCLE_UID", "COTAL_MANAGER_INSTANCE", "COTAL_AGENT_FILE",
  "COTAL_EVENTS", "COTAL_PI_SESSION_STATE", "COTAL_SUBSCRIBE", "COTAL_ALLOW_SUBSCRIBE", "COTAL_ALLOW_PUBLISH",
  "COTAL_CAPABILITIES", "COTAL_MODEL", "COTAL_PI_FRESH_SESSION",
] as const;
type SeatEnv = Partial<Record<(typeof SEAT_ENV)[number], string>>;

function pathWithin(directory: string, path: string): boolean {
  const relativePath = relative(directory, path);
  return relativePath === "" || (relativePath !== ".." && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath));
}

function isRuntimePersonaPath(root: string, resolvedPath: string): boolean {
  const runDir = join(root, ".cotal", "run");
  return existsSync(runDir) && pathWithin(realpathSync(runDir), resolvedPath);
}
const manifestPath = (out: string, space: string): string => join(out, ".cotal", `offline-seat-records.${space}.json`);
const sha256 = (path: string): string => createHash("sha256").update(readFileSync(path)).digest("hex");
const argvOf = (procRoot: string, pid: string | number): string[] =>
  readFileSync(join(procRoot, String(pid), "cmdline"), "utf8").split("\0").filter(Boolean);

function statFields(procRoot: string, pid: string | number): string[] {
  const stat = readFileSync(join(procRoot, String(pid), "stat"), "utf8");
  return stat.slice(stat.lastIndexOf(")") + 2).split(" ");
}

function seatEnv(procRoot: string, pid: number): SeatEnv {
  const env: SeatEnv = {};
  for (const line of readFileSync(join(procRoot, String(pid), "environ"), "utf8").split("\0")) {
    const at = line.indexOf("=");
    const key = SEAT_ENV.find((name) => name === line.slice(0, at));
    if (key) env[key] = line.slice(at + 1);
  }
  return env;
}

/** Names of the seat holders that are running, from their tmux socket arguments. */
function liveHolders(procRoot: string, holderDir: string): Set<string> {
  const names = new Set<string>();
  for (const pid of readdirSync(procRoot)) {
    if (!/^\d+$/.test(pid)) continue;
    let argv: string[];
    try {
      argv = argvOf(procRoot, pid);
    } catch {
      continue; // exited between the listing and the read, or another user's process
    }
    const socket = argv[argv.indexOf("-S") + 1];
    if (argv.includes("-S") && socket && dirname(socket) === holderDir && socket.endsWith(".sock"))
      names.add(basename(socket, ".sock"));
  }
  return names;
}

const side = z.object({ allow: z.array(z.string()).optional(), deny: z.array(z.string()).optional() }).optional();
const natsPermissions = z.object({ pub: side, sub: side });
const credentialClaims = z.object({ nats: natsPermissions });

const grantSets = (permissions: z.infer<typeof natsPermissions>): string[][] =>
  [permissions.pub, permissions.sub].flatMap((grant) => [[...(grant?.allow ?? [])].sort(), [...(grant?.deny ?? [])].sort()]);

interface Built { record: SeatRecord; identity: ManifestSeat }

function buildSeat(options: OfflineSeatRecordOptions, row: PsRow, psSavedAt: number, failure: z.infer<typeof exportFailure> | undefined, instanceId: string | undefined): { built?: Built; fields: string[] } {
  const procRoot = options.procRoot ?? "/proc";
  const fields: string[] = [];
  const prove = (field: string, proven: boolean): void => {
    if (!proven && !fields.includes(field)) fields.push(field);
  };
  // A read or parse error names the field being read; its message could quote secret content.
  let reading = "process";
  try {
    const env = seatEnv(procRoot, row.pid);
    const stat = statFields(procRoot, row.pid);
    const startTicks = stat[19]!;
    const bootSeconds = Number(/^btime (\d+)$/m.exec(readFileSync(join(procRoot, "stat"), "utf8"))?.[1]);
    const startedAt = (bootSeconds + Number(startTicks) / 100) * 1000;
    prove("startedAt", Number.isFinite(startedAt));
    prove("psFile", psSavedAt > startedAt);
    prove("status", row.status === "running");
    prove("name", env.COTAL_NAME === row.name);
    prove("lifecycleUid", env.COTAL_LIFECYCLE_UID === row.lifecycleUid);
    prove("space", row.space === options.space && env.COTAL_SPACE === options.space);
    prove("role", env.COTAL_ROLE === row.role);
    const argv = argvOf(procRoot, row.pid);
    const extension = argv[argv.indexOf("--extension") + 1] ?? "";
    prove("connector", row.agent === "omp" && argv.includes("--extension") && extension.includes("/@cotal-ai/omp/"));
    prove("instanceId", instanceId !== undefined && row.instanceId === instanceId && env.COTAL_MANAGER_INSTANCE === instanceId);
    prove("spawner", row.spawner !== undefined);
    reading = "cwd";
    prove("cwd", readlinkSync(join(procRoot, String(row.pid), "cwd")) === row.cwd);
    reading = "runtime";
    const holder = statFields(procRoot, stat[1]!)[1]!;
    prove("runtime", argvOf(procRoot, holder).includes(join(options.holderDir, `${row.name}.sock`)));

    reading = "source";
    const configPath = env.COTAL_AGENT_FILE ?? "";
    const persona = statSync(configPath);
    const acceptedPaths = [
      join(options.root, ".cotal", "agents", `${row.name}.md`),
      ...(options.homeCatalog ? [join(options.homeCatalog, `${row.name}.md`)] : []),
    ];
    const resolvedConfigPath = realpathSync(configPath);
    prove("source", isAbsolute(configPath) && acceptedPaths.some((path) => resolve(path) === resolve(configPath))
      && !isRuntimePersonaPath(options.root, resolvedConfigPath)
      && persona.mtimeMs < startedAt && persona.ctimeMs < startedAt);
    const definition = loadAgentFile(configPath);
    prove("source", definition.name === row.name);
    prove("model", env.COTAL_MODEL === undefined && definition.model === undefined && !argv.includes("--model"));
    prove("variant", definition.variant === undefined);
    prove("forkSource", row.resume === undefined && !argv.includes("--fork"));

    reading = "sessionStatePath";
    const sessionStatePath = join(options.root, ".cotal", "pi-sessions", `${row.name}-${row.lifecycleUid}.json`);
    prove("sessionStatePath", env.COTAL_PI_SESSION_STATE === sessionStatePath);
    reading = "sessionId";
    const state = z.object({ version: z.literal(1), sessionId: z.string().min(1), status: z.literal("running") })
      .parse(JSON.parse(readFileSync(sessionStatePath, "utf8")));

    reading = "credential";
    const credsPath = agentLifecycleSecretFilePaths(options.root, options.space, row.name, row.lifecycleUid).creds;
    const creds = readFileSync(credsPath, "utf8");
    prove("credential", (statSync(credsPath).mode & 0o077) === 0);
    const id = identityFromCreds(creds).id;
    prove("identity", row.id === `${DEV_OWNER}.${id}` || row.id === id);
    const jwt = /BEGIN NATS USER JWT-+\s*([\s\S]*?)\s*-+END NATS USER JWT/.exec(creds)![1]!;
    const granted = credentialClaims.parse(JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8"))).nats;

    reading = "issued";
    const publish = granted.pub?.allow ?? [];
    const accepted = new Set(publish.flatMap((subject) => /\.accepted\.v1\.([a-f0-9]{32})$/.exec(subject)?.[1] ?? []));
    const generations = new Set(publish.filter((subject) => subject.includes(".ep") && !subject.includes(".accepted."))
      .flatMap((subject) => subject.split(".")).filter((part) => /^[a-f0-9]{32}$/.test(part)));
    prove("issued", accepted.size === 1 && generations.size === 1);
    if (accepted.size !== 1 || generations.size !== 1) return { fields };
    const issued = { generation: [...generations][0]!, acceptedToken: [...accepted][0]!, listing: true as const };

    reading = "permissions";
    const list = (value: string | undefined): string[] | undefined => value?.split(",").filter(Boolean);
    const subscribe = list(env.COTAL_SUBSCRIBE);
    const allowSubscribe = list(env.COTAL_ALLOW_SUBSCRIBE);
    const allowPublish = list(env.COTAL_ALLOW_PUBLISH);
    const capabilities = list(env.COTAL_CAPABILITIES);
    prove("subscribe", subscribe !== undefined);
    prove("allowSubscribe", allowSubscribe !== undefined);
    const requested = natsPermissions.parse(permissionsFor("agent", options.space, { owner: DEV_OWNER, actor: id, connId: id, lifecycleUid: row.lifecycleUid },
      { allowSubscribe, allowPublish, role: env.COTAL_ROLE, capabilities, lifecycleUid: row.lifecycleUid, issued }));
    // Equality, not subset: a narrower record would change the ceiling and the renewal would refuse it.
    prove("permissions", isDeepStrictEqual(grantSets(requested), grantSets(granted)));
    prove("events", env.COTAL_EVENTS === "1");

    const supervisePath = seatRecordPath(options.root, options.space, row.name);
    reading = "supervise";
    const current = readSeatRecord(options.root, options.space, row.name);
    // A live manager writes a record for every supervised seat and removes it only with the seat or
    // after a failed refresh, which changes the directory.
    const recordsDir = dirname(supervisePath);
    prove("supervise", current
      ? current.supervise === undefined && current.agent.identity.lifecycleUid === row.lifecycleUid
      : !existsSync(recordsDir) || (statSync(recordsDir).mtimeMs < startedAt && statSync(recordsDir).ctimeMs < startedAt));
    // Imperative options are not stored anywhere. A seat is covered if it was running when the
    // export named every holder of them, or if its argv shows each option the omp connector takes
    // and they match the persona. `reapplyConfig` shows only on a resumed session.
    const exported = failure !== undefined && failure.prepareError.startsWith("preservation incomplete: ");
    const unsaved = exported && failure.prepareError.includes("imperative launch options");
    const declared = definition.launchOptions ?? {};
    const marked = env.COTAL_PI_FRESH_SESSION !== "1"
      && Object.keys(declared).every((key) => key === "config" || key === "reapplyConfig")
      && (argv.includes("--config") ? argv[argv.indexOf("--config") + 1] : undefined) === declared.config
      && argv.includes("--reapply-config") === (String(declared.reapplyConfig) === "true");
    prove("unresolvedLaunchOptionKeys", !unsaved && ((exported && startedAt < Date.parse(failure.loggedAt)) || marked));
    if (fields.length) return { fields };

    reading = "record";
    const record: SeatRecord = {
      version: "cotal-seat-record/v1",
      instanceId: instanceId!,
      crashes: [],
      agent: {
        space: options.space,
        name: row.name,
        ...(row.role ? { role: row.role } : {}),
        identity: { mode: "static", id, lifecycleUid: row.lifecycleUid, credential: { kind: "file", path: credsPath, sha256: sha256(credsPath) }, issued },
        launch: {
          connector: row.agent,
          runtime: "holder",
          cwd: row.cwd,
          source: { kind: "persona", ref: row.name, configPath, configSha256: sha256(configPath) },
          subscribe,
          allowSubscribe: allowSubscribe!,
          ...(allowPublish ? { allowPublish } : {}),
          ...(capabilities ? { capabilities } : {}),
          events: true,
          // Derived, not read from the manager: see NOTE. An absent list would share every declared
          // server on resume, which the omp connector refuses.
          shareTools: [],
          sessionId: state.sessionId,
          sessionStatePath,
        },
        dependencies: [configPath],
        spawner: row.spawner!,
        startedAt: new Date(startedAt).toISOString(),
      },
    };
    return { built: { record, identity: { name: row.name, lifecycleUid: row.lifecycleUid, pid: row.pid, startTicks } }, fields };
  } catch {
    prove(reading, false);
    return { fields };
  }
}

function addFinding(findings: Record<string, string[]>, seat: string, field: string): void {
  const fields = (findings[seat] ??= []);
  if (!fields.includes(field)) fields.push(field);
}

/** Every seat the ps file and the running holders name, built from current sources. */
function buildAll(options: OfflineSeatRecordOptions): { built: Built[]; findings: Record<string, string[]>; psSavedAt: number } {
  const findings: Record<string, string[]> = {};
  const psSavedAt = statSync(options.psFile).mtimeMs;
  const rows = psReply.parse(JSON.parse(readFileSync(options.psFile, "utf8"))).result.items;
  const failureRead = existsSync(options.exportFailureFile)
    ? exportFailure.safeParse(JSON.parse(readFileSync(options.exportFailureFile, "utf8")))
    : undefined;
  const instanceId = loadManagerInstanceIdentity(options.root, options.space)?.instanceId;
  for (const key of ["name", "lifecycleUid", "pid"] as const) {
    for (const row of rows) if (rows.filter((other) => other[key] === row[key]).length > 1) addFinding(findings, row.name, `duplicate ${key}`);
  }
  const holders = liveHolders(options.procRoot ?? "/proc", options.holderDir);
  for (const name of holders) if (!rows.some((row) => row.name === name)) addFinding(findings, name, "missing ps row");
  if (rows.length === 0) addFinding(findings, "<inventory>", "no seats");
  const built: Built[] = [];
  for (const row of rows) {
    const seat = buildSeat(options, row, psSavedAt, failureRead?.data, instanceId);
    for (const field of seat.fields) addFinding(findings, row.name, field);
    if (seat.built) built.push(seat.built);
  }
  return { built, findings, psSavedAt };
}

function assertTarget(options: OfflineSeatRecordOptions): void {
  if (!options.live && resolve(options.out) === resolve(options.root))
    throw new Error("writing into the live workspace root needs the live flag");
}

/** All or nothing: one unproven field on one seat writes no record for any seat. */
export function buildOfflineSeatRecords(options: OfflineSeatRecordOptions): OfflineSeatRecordResult {
  assertTarget(options);
  const { built, findings } = buildAll(options);
  for (const { record } of built) {
    if (existsSync(seatRecordPath(options.out, options.space, record.agent.name))) addFinding(findings, record.agent.name, "record already exists");
  }
  if (Object.keys(findings).length) return { ok: false, seats: [], findings };
  const seats = built.map(({ record }) => record.agent.name);
  if (options.preview) return { ok: true, seats, findings };
  const recordsDir = dirname(seatRecordPath(options.out, options.space, seats[0]!));
  const directoryExisted = existsSync(recordsDir);
  const notePath = join(recordsDir, NOTE_FILE);
  const manifestFile = manifestPath(options.out, options.space);
  const noteExisted = existsSync(notePath);
  const writtenRecords: string[] = [];
  let noteWritten = false;
  try {
    for (const { record } of built) {
      writeSeatRecord(options.out, record);
      writtenRecords.push(seatRecordPath(options.out, options.space, record.agent.name));
    }
    writeSecretFileAtomic(notePath, NOTE);
    noteWritten = true;
    writeSecretFileAtomic(manifestFile, `${JSON.stringify(manifestSchema.parse({
      version: "cotal-offline-seat-records/v1",
      builtAt: (options.now ?? Date.now)(),
      seats: built.map(({ identity }) => identity),
    }))}\n`);
  } catch (error) {
    // Remove only outputs this call completed. A failed cleanup must not mask the write error or
    // prevent the remaining outputs from being removed.
    for (const path of writtenRecords) {
      try { rmSync(path, { force: true }); } catch { /* Preserve the original write error. */ }
    }
    if (noteWritten && !noteExisted) {
      try { rmSync(notePath, { force: true }); } catch { /* Preserve the original write error. */ }
    }
    if (!directoryExisted) {
      try { rmdirSync(recordsDir); } catch { /* Keep foreign entries and the original write error. */ }
    }
    throw error;
  }
  return { ok: true, seats, findings };
}

/** Read-only. Compares every built record with what the current sources give. Needs a ps file
 *  saved after the build. */
export function recheckOfflineSeatRecords(options: OfflineSeatRecordOptions): OfflineSeatRecordResult {
  assertTarget(options);
  const manifest = manifestSchema.parse(JSON.parse(readFileSync(manifestPath(options.out, options.space), "utf8")));
  const { built, findings, psSavedAt } = buildAll(options);
  if (psSavedAt <= manifest.builtAt) addFinding(findings, "<inventory>", "psFile older than the records");
  for (const { identity } of built) if (!manifest.seats.some((seat) => seat.name === identity.name)) addFinding(findings, identity.name, "no record");
  const matched: string[] = [];
  const procRoot = options.procRoot ?? "/proc";
  for (const seat of manifest.seats) {
    try {
      if (statFields(procRoot, seat.pid)[19] !== seat.startTicks) addFinding(findings, seat.name, "process start time");
    } catch {
      addFinding(findings, seat.name, "pid");
    }
    const current = built.find(({ identity }) => identity.name === seat.name);
    if (!current) {
      addFinding(findings, seat.name, "not rebuildable");
      continue;
    }
    if (current.identity.lifecycleUid !== seat.lifecycleUid) addFinding(findings, seat.name, "lifecycleUid");
    if (current.identity.pid !== seat.pid) addFinding(findings, seat.name, "pid");
    let record: SeatRecord | undefined;
    try {
      record = readSeatRecord(options.out, options.space, seat.name);
    } catch {
      record = undefined;
    }
    if (!record) addFinding(findings, seat.name, "record missing or unreadable");
    // Compared through JSON so an absent optional field and an undefined one are the same.
    else if (!isDeepStrictEqual(JSON.parse(JSON.stringify(record.agent)), JSON.parse(JSON.stringify(current.record.agent)))
      || record.instanceId !== current.record.instanceId || record.supervise !== undefined || record.crashes.length) addFinding(findings, seat.name, "record");
    if (!findings[seat.name]) matched.push(seat.name);
  }
  return { ok: Object.keys(findings).length === 0, seats: matched, findings };
}
