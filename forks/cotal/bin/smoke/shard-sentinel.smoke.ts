/**
 * Issue #1297: shard.mjs used to mark a suite passed on `r.status !== 0` alone. A suite that
 * exits 0 having run zero cells was indistinguishable from a full pass, and the banner reported it
 * as covered. This suite drives the shipped runner over a synthetic list (never the repo
 * registry): a no-op must red naming the suite and the reason, and a sentinel-emitting suite must
 * green with the cell count.
 *
 * Run: pnpm smoke:shard-sentinel
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { delegationFallback, isDelegatedShard, suiteInvocation } from "./shard-delegation.mjs";
import { createSuite, runFiles, formatSentinel as kitFormat, parseSentinel as kitParse } from "@cotal-ai/smoke-kit";
import { liveShapedCommandReason } from "../../scripts/mutation-command-safety.mjs";
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
import { formatSentinel, parseSentinel } from "./sentinel.mjs";
const isFixtureProcesses = (value: unknown): value is { brokerPid: number; custodianPid: number; brokerDir: string } =>
  typeof value === "object" && value !== null
  && "brokerPid" in value && typeof value.brokerPid === "number" && Number.isInteger(value.brokerPid) && value.brokerPid > 0
  && "custodianPid" in value && typeof value.custodianPid === "number" && Number.isInteger(value.custodianPid) && value.custodianPid > 0
  && "brokerDir" in value && typeof value.brokerDir === "string";
=======
import { formatSentinel, hasPostTallyAssertions, parseSentinel } from "./sentinel.mjs";
import { runPool } from "./shard-pool.mjs";
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff

const SENTINEL = formatSentinel({ passed: 3, failed: 0 });

const SHARD = fileURLToPath(new URL("./shard.mjs", import.meta.url));
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { packageManager } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
if (typeof packageManager !== "string") throw new Error("repository package-manager pin is missing");

// Suite bodies the classifier reads as FILES (never executed under --offline: that is the point).
// The stack body is assembled from parts (verb via JSON.stringify) so this suite's OWN source has
// no line in the stack-starting shape it tests: the suite must not classify itself out of the
// offline gate or refuse its own mutation fixture as live-shaped. The throw proves a live suite
// that DID run cannot hide. Bodies are written into the run dir so liveShapedCommandReason
// resolves them under the run's cwd exactly as it resolves real suites under the repo.
const UP_VERB = JSON.stringify("up");
const fixtureFiles: Record<string, string> = {
  "stack.mjs": `cotal([${UP_VERB}, "--detach"]);\n`,
  "live.mjs": `throw new Error("OFFLINE CONTROL RAN THE LIVE FIXTURE");\n`,
  "green.mjs": `console.log(${JSON.stringify(SENTINEL)});\n`,
  // Writes the user folder the shard watches, with HOME unchanged: the fixture's stand-in for a suite
  // that signs in under COTAL_HOME alone.
  "user-folder.mjs": `import { mkdirSync, writeFileSync } from "node:fs";\nimport { dirname } from "node:path";\n` +
    `mkdirSync(dirname(process.env.FIXTURE_USER_FILE), { recursive: true });\n` +
    `writeFileSync(process.env.FIXTURE_USER_FILE, process.env.FIXTURE_USER_TEXT);\nconsole.log(${JSON.stringify(SENTINEL)});\n`,
};
const processAlive = (pid: number | undefined): boolean => {
  if (pid === undefined) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
};

<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
function runShippedShard(scripts: Record<string, string>, extraArgs: string[] = [], extraEnv: NodeJS.ProcessEnv = {}, shardArgs = ["0", "1"]) {
=======
function runShippedShard(scripts: Record<string, string>, extraArgs: string[] = [], extraEnv: NodeJS.ProcessEnv = {}) {
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
  const dir = mkdtempSync(join(tmpdir(), "cotal-shard-sentinel-"));
  try {
    const names = Object.keys(scripts);
    const pnpmShim = join(dir, "pnpm");
    writeFileSync(pnpmShim, "#!/bin/sh\nif [ \"$1\" = \"--silent\" ]; then shift; fi\nSCRIPT=$(node -e 'process.stdout.write(JSON.parse(require(\"node:fs\").readFileSync(\"package.json\",\"utf8\")).scripts[process.argv[1]])' \"$1\")\nexec sh -c \"$SCRIPT\"\n", { mode: 0o755 });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ private: true, packageManager, scripts }));
    for (const [name, body] of Object.entries(fixtureFiles)) writeFileSync(join(dir, name), body);
    const listPath = join(dir, "ci-suites.txt");
    writeFileSync(listPath, `${names.join("\n")}\n`);
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const key of Object.keys(env)) if (key.startsWith("COTAL_")) delete env[key];
    const r = spawnSync(process.execPath, [SHARD, ...shardArgs, ...extraArgs], {
      cwd: dir,
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
      env: { ...env, PATH: `${dir}:${process.env.PATH ?? ""}`, ...extraEnv, COTAL_CI_SUITES: listPath },
      encoding: "utf8", timeout: 60_000, maxBuffer: 2 * 1024 * 1024,
=======
      env: { ...env, ...extraEnv, COTAL_CI_SUITES: listPath },
      encoding: "utf8",
      timeout: 60_000,
      maxBuffer: 2 * 1024 * 1024,
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    });
    const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    return {
      status: r.status,
      timedOut: (r.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT" || r.signal === "SIGTERM",
      out,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

type FixtureProcesses = { brokerPid?: number; custodianPid?: number; brokerDir?: string; runMarker?: string; brokerScope?: string; delegated?: string };

function runDelegatedFixture(): { status: number | null; timedOut: boolean; out: string; fixture: FixtureProcesses | undefined } {
  const dir = mkdtempSync(join(tmpdir(), "cotal-delegated-shard-"));
  const fixtureReportPath = join(dir, "fixture-processes.json");
  let fixtureProcesses: FixtureProcesses = {};
  const runMarker = `delegated-run-${process.pid}`;
  const brokerScope = `delegated-scope-${process.pid}-${randomUUID()}`;
  try {
    writeFileSync(join(dir, "package.json"), JSON.stringify({ private: true, packageManager, scripts: { "smoke:manager-stop-reap": "node delegated-leak.mjs" } }));
    const leakPath = fileURLToPath(new URL("./fixtures/delegated-reaper-leak.mjs", import.meta.url));
    const listPath = join(dir, "ci-suites.txt");
    writeFileSync(listPath, "smoke:manager-stop-reap\n");
    const body = readFileSync(leakPath, "utf8").replace("const fixtureReportPath = process.env.COTAL_FIXTURE_REPORT;", `const fixtureReportPath = ${JSON.stringify(fixtureReportPath)};`);
    writeFileSync(join(dir, "delegated-leak.mjs"), body);
    const tsxShimPath = join(dir, "node_modules", ".bin", "tsx");
    mkdirSync(dirname(tsxShimPath), { recursive: true });
    writeFileSync(
      tsxShimPath,
      `#!/bin/sh
if [ "$#" -ne 1 ]; then
  exit 2
fi
if [ "$1" = "bin/smoke/manager-stop-reaps-agents.smoke.ts" ]; then
  exec ${JSON.stringify(process.execPath)} ${JSON.stringify(join(dir, "delegated-leak.mjs"))}
fi
exit 2
`,
      { mode: 0o755 },
    );
    const sudoShim = join(dir, "sudo");
    writeFileSync(sudoShim, "#!/bin/sh\nif [ \"$1\" = \"systemd-run\" ]; then\n  printf '%s\\n' '[test-sudo] systemd-run --scope -p Delegate=yes'\n  shift\n  [ \"$1\" = \"--scope\" ] && shift\n  while [ \"$1\" = \"-p\" ]; do shift 2; done\n  [ \"$1\" = \"--quiet\" ] && shift\n  [ \"$1\" = \"--\" ] && shift\n  exec \"$@\"\nfi\nif [ \"$1\" = \"env\" ]; then\n  printf '%s\\n' '[test-sudo] env'\n  shift\n  exec env \"$@\"\nfi\nexit 2\n", { mode: 0o755 });
    const pnpmShim = join(dir, "pnpm");
    writeFileSync(pnpmShim, "#!/bin/sh\nif [ \"$1\" = \"--silent\" ]; then shift; fi\nSCRIPT=$(node -e 'process.stdout.write(JSON.parse(require(\"node:fs\").readFileSync(\"package.json\",\"utf8\")).scripts[process.argv[1]])' \"$1\")\nexec sh -c \"$SCRIPT\"\n", { mode: 0o755 });
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const key of Object.keys(env)) if (key.startsWith("COTAL_")) delete env[key];
    const testPath = `${dir}:${process.env.PATH ?? ""}`;
    const result = spawnSync(process.execPath, [SHARD, "1", "4"], {
      cwd: dir,
      env: { ...env, GITHUB_ACTIONS: "true", PATH: testPath, SMOKE_CI_JOBS: "1", COTAL_CI_SUITES: listPath, COTAL_RUN: runMarker, SMOKE_BROKER_SCOPE: brokerScope, COTAL_FIXTURE_REPORT: fixtureReportPath },
      encoding: "utf8", timeout: 60_000, maxBuffer: 2 * 1024 * 1024,
    });
    const out = `${result.stdout ?? ""}${result.stderr ?? ""}`;
    const fixtureLine = out.split("\n").find((line) => line.startsWith("__DELEGATED_FIXTURE__"));
    if (fixtureLine) {
      const fixtureValue: unknown = JSON.parse(fixtureLine.slice("__DELEGATED_FIXTURE__".length));
      if (isFixtureProcesses(fixtureValue)) fixtureProcesses = fixtureValue;
    } else if (existsSync(fixtureReportPath)) {
      const fixtureValue: unknown = JSON.parse(readFileSync(fixtureReportPath, "utf8"));
      if (isFixtureProcesses(fixtureValue)) fixtureProcesses = fixtureValue;
    }
    return { status: result.status, timedOut: (result.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT" || result.signal === "SIGTERM", out, fixture: fixtureLine ? fixtureProcesses : undefined };
  } finally {
    const cleanupErrors: string[] = [];
    if (fixtureProcesses.brokerPid === undefined || fixtureProcesses.custodianPid === undefined || fixtureProcesses.brokerDir === undefined) {
      try {
        if (existsSync(fixtureReportPath)) {
          const fixtureValue: unknown = JSON.parse(readFileSync(fixtureReportPath, "utf8"));
          if (isFixtureProcesses(fixtureValue)) fixtureProcesses = fixtureValue;
        }
      } catch (error) {
        cleanupErrors.push(`could not read fixture process manifest: ${(error as Error).message}`);
      }
    }
    for (const pid of [fixtureProcesses.brokerPid, fixtureProcesses.custodianPid]) {
      if (pid === undefined) continue;
      let cmdline: string;
      try { cmdline = readFileSync(`/proc/${pid}/cmdline`, "utf8"); }
      catch (error) {
        if (processAlive(pid)) cleanupErrors.push(`could not verify fixture pid ${pid}: ${(error as Error).message}`);
        continue;
      }
      if (pid === fixtureProcesses.brokerPid && fixtureProcesses.brokerDir !== undefined && !cmdline.includes(fixtureProcesses.brokerDir)) continue;
      if (pid === fixtureProcesses.custodianPid && !cmdline.includes(runMarker)) continue;
      try { process.kill(pid, "SIGKILL"); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") cleanupErrors.push(`could not kill fixture pid ${pid}: ${(error as Error).message}`); }
    }
    if (fixtureProcesses.brokerDir !== undefined) {
      try { rmSync(fixtureProcesses.brokerDir, { recursive: true, force: true }); }
      catch (error) { cleanupErrors.push(`could not remove fixture broker dir: ${(error as Error).message}`); }
    }
    try { rmSync(dir, { recursive: true, force: true }); }
    catch (error) { cleanupErrors.push(`could not remove delegated fixture dir: ${(error as Error).message}`); }
    if (cleanupErrors.length > 0) throw new Error(cleanupErrors.join(" | "));
  }
}


const { check, finish, passed, failed } = createSuite();
const route = { suite: "smoke:manager-stop-reap", shard: 1, count: 4, pinnedShard: 1, pinnedCount: 4, platform: "linux", githubActions: "true" };
check("the intended Linux GitHub Actions shard is delegated", isDelegatedShard(route));
check("GITHUB_ACTIONS=false selects the visible non-delegated fallback", !isDelegatedShard({ ...route, githubActions: "false" }) && delegationFallback({ suite: route.suite, delegated: false })?.includes("without its pinned GitHub Actions Linux delegated route") === true);
const delegatedArgs = suiteInvocation({ delegated: true, bin: "pnpm", args: [route.suite], path: "/usr/bin", runMarker: "run-1", brokerScope: "scope-1" });
check("delegated shard suite keeps its delegated systemd scope", delegatedArgs.bin === "sudo" && delegatedArgs.args.includes("Delegate=yes"));

console.log("shard-sentinel: a suite that exits 0 with no cells is not a covered pass");

const parsed = parseSentinel(`noise\n${SENTINEL}\n`);
check("the helper parses the canonical sentinel it prints", parsed?.kind === "canonical" && parsed.cells === 3 && parsed.passed === 3 && parsed.failed === 0, parsed);
check("the smoke-kit helper prints the same canonical line the shard parses", kitFormat({ passed: 3, failed: 0 }) === SENTINEL && kitParse(SENTINEL)?.cells === 3);
check("a missing sentinel is not invented", parseSentinel("SMOKE OK\n") === null);
check("a zero-cell canonical sentinel is still a sentinel (the shard, not the parser, refuses it)", parseSentinel(formatSentinel({ passed: 0, failed: 0 }))?.cells === 0);

// The runner, not only the parser. `smoke:seat-hold` was green on every assertion and recorded as
// having no sentinel, because its banner carries a third count the parser did not admit. These two
// cells pin both sides through the shipped shard: a stated zero is the green it is, and a stated
// non-zero still fails, by its own name rather than as an unreadable banner.
const reachedAll = runShippedShard({
  "smoke:reached-all": 'node -e "console.log(\'seat hold: 7 passed, 0 failed, 0 not reached\')"',
});
check(
  "a suite whose banner states zero cells not reached passes the shard",
  !reachedAll.timedOut && reachedAll.status === 0 && /7 cells/.test(reachedAll.out),
  reachedAll.out.slice(-500),
);
const someUnreachedRun = runShippedShard({
  "smoke:left-cells": 'node -e "console.log(\'seat hold: 5 passed, 0 failed, 2 not reached\')"',
});
check(
  "a suite that left cells unreached still fails, and the shard says so instead of blaming the banner",
  !someUnreachedRun.timedOut && someUnreachedRun.status !== 0
    && /FAILED at: pnpm smoke:left-cells \(2 not reached\)/.test(someUnreachedRun.out)
    && !/no sentinel/.test(someUnreachedRun.out),
  someUnreachedRun.out.slice(-500),
);

const noop = runShippedShard({
  "smoke:zero-assert": 'node -e "process.exit(0)"',
});
check("the no-op fixture planned exactly one suite and did not time out", !noop.timedOut && /shard 0\/1 — 1 of 1 smokes/.test(noop.out), noop.out.slice(0, 400));
check(
  "a no-op suite that exits 0 is named FAILED with no sentinel",
  !noop.timedOut && noop.status !== 0 && /FAILED at: pnpm smoke:zero-assert \(no sentinel\)/.test(noop.out),
  noop.out.slice(-500),
);
check("a no-op suite does not print a green shard banner", !noop.timedOut && !/passed \(1 smokes/.test(noop.out), noop.out.slice(-300));

const zeroCells = runShippedShard({
  "smoke:zero-cells": `node -e ${JSON.stringify(`console.log(${JSON.stringify(formatSentinel({ passed: 0, failed: 0 }))})`)}`,
});
check(
  "a suite that prints a sentinel with zero cells is named FAILED with zero cells",
  !zeroCells.timedOut && zeroCells.status !== 0 && /FAILED at: pnpm smoke:zero-cells \(zero cells\)/.test(zeroCells.out),
  zeroCells.out.slice(-500),
);

const green = runShippedShard({
  "smoke:with-cells": `node -e ${JSON.stringify(`console.log(${JSON.stringify(SENTINEL)})`)}`,
});
check("the sentinel fixture planned exactly one suite and did not time out", !green.timedOut && /shard 0\/1 — 1 of 1 smokes/.test(green.out), green.out.slice(0, 400));
check(
  "a sentinel-emitting suite greens the shard with the cell count",
  !green.timedOut && green.status === 0 && /passed \(1 smokes, 3 cells\)/.test(green.out),
  green.out.slice(-400),
);
check("the green banner names cells, not only suites", /3 cells/.test(green.out), green.out.slice(-300));

// The user-folder guard, through the shipped runner. A suite that writes the OS user's Cotal folder
// fails by name; the control leaves an existing entry as it found it and passes. The runner watches
// a temp home here, so the fixture never writes the real folder of the machine running it.
const guardHome = mkdtempSync(join(tmpdir(), "cotal-shard-user-folder-"));
try {
  const userFile = join(guardHome, ...(process.platform === "win32" ? ["AppData", "Local", "Cotal"] : [".cotal"]), "telemetry.json");
  const guardEnv = { SMOKE_USER_FOLDER_GUARD_HOME: guardHome, FIXTURE_USER_FILE: userFile, FIXTURE_USER_TEXT: "{}" };
  const added = runShippedShard({ "smoke:user-folder-write": "node user-folder.mjs" }, [], guardEnv);
  check(
    "a suite that adds an entry to the user folder fails by name, naming the entry",
    !added.timedOut && added.status !== 0
      && added.out.includes(`FAILED at: pnpm smoke:user-folder-write (wrote the real user folder: new ${userFile})`),
    added.out.slice(-500),
  );
  const kept = runShippedShard({ "smoke:user-folder-same": "node user-folder.mjs" }, [], guardEnv);
  check(
    "a suite that leaves an existing user-folder entry as it found it passes",
    !kept.timedOut && kept.status === 0 && /passed \(1 smokes, 3 cells\)/.test(kept.out),
    kept.out.slice(-500),
  );
  const changed = runShippedShard({ "smoke:user-folder-change": "node user-folder.mjs" }, [], { ...guardEnv, FIXTURE_USER_TEXT: "{\"changed\":true}" });
  check(
    "a suite that changes an existing user-folder entry fails by name",
    !changed.timedOut && changed.status !== 0
      && changed.out.includes(`FAILED at: pnpm smoke:user-folder-change (wrote the real user folder: changed ${userFile})`),
    changed.out.slice(-500),
  );
} finally {
  rmSync(guardHome, { recursive: true, force: true });
}

// #1410: --offline excludes the live-shaped suites by behaviour, names each exclusion, and can
// never be mistaken for the gate. The live fixture throws if executed, so absence of its text is
// the proof it did not run; the same list WITHOUT the flag is the control that the flag is what
// excludes; and an offline run that excludes nothing is refused rather than reported as clean.
const offlinePair = runShippedShard(
  {
    "smoke:with-cells": "node green.mjs",
    "smoke:fixture:live": "node live.mjs",
  },
  ["--offline"],
);
check(
  "an offline run excludes the live-named suite, names the reason, and greens the rest",
  !offlinePair.timedOut
    && offlinePair.status === 0
    && /OFFLINE shard 0\/1 — excluding 1 live-shaped suite\(s\):/.test(offlinePair.out)
    && /pnpm smoke:fixture:live \(smoke:fixture:live is live-named\)/.test(offlinePair.out)
    && /OFFLINE shard 0\/1 — 1 of 2 smokes/.test(offlinePair.out)
    && /✓ smoke:ci OFFLINE shard 0\/1 passed \(1 of 2 smokes, 3 cells; 1 live-shaped suite\(s\) excluded\)/.test(offlinePair.out),
  offlinePair.out.slice(-600),
);
check(
  "an offline run never executed the live suite",
  !offlinePair.timedOut && !offlinePair.out.includes("OFFLINE CONTROL RAN THE LIVE FIXTURE"),
  offlinePair.out.slice(-300),
);
check(
  "a stack-starting fixture is excluded by what its file calls, not by name",
  (() => {
    const r = runShippedShard({ "smoke:with-cells": "node green.mjs", "smoke:stack-starter": "node stack.mjs" }, ["--offline"]);
    return !r.timedOut
      && r.status === 0
      && /pnpm smoke:stack-starter \(stack\.mjs invokes cotal up\)/.test(r.out)
      && /1 of 2 smokes/.test(r.out)
      && !/ReferenceError/.test(r.out);
  })(),
  "the stack-starter run did not report the expected exclusion",
);
const offlineControl = runShippedShard({
  "smoke:with-cells": "node green.mjs",
  "smoke:fixture:live": "node live.mjs",
});
check(
  "the same list without --offline runs the live suite and fails at it",
  !offlineControl.timedOut && offlineControl.status !== 0 && /FAILED at: pnpm smoke:fixture:live/.test(offlineControl.out),
  offlineControl.out.slice(-400),
);
const offlineEmpty = runShippedShard({ "smoke:with-cells": "node green.mjs" }, ["--offline"]);
check(
  "an offline run that excludes nothing is refused, not reported as a clean gate",
  !offlineEmpty.timedOut && offlineEmpty.status === 2 && offlineEmpty.out.includes("--offline refused"),
  offlineEmpty.out.slice(-300),
);
check(
  "the suite does not classify itself out of the offline gate",
  liveShapedCommandReason("pnpm smoke:shard-sentinel", { cwd: ROOT }) === null,
  "the sentinel suite itself is live-shaped: the stack fixture body must stay assembled from parts, never spelled out",
);

const extraTally = parseSentinel("FROZEN-EXPORTS SMOKE OK ✅  (12 passed, 0 failed; 3 arrays + 4 plain-objects scanned)\n");
check("a parenthetical tally still counts when extra text follows failed", extraTally?.kind === "legacy" && extraTally.cells === 12 && extraTally.passed === 12);
const prefixed = parseSentinel("artifact-contract: 5 passed, 0 failed\n");
check("a prefixed N passed, M failed line is a tally", prefixed?.kind === "legacy" && prefixed.cells === 5 && prefixed.passed === 5);
const annotated = parseSentinel("agui-map smoke: 51 passed, 0 failed  [session: session-shape.jsonl, 2200 records]\n");
check(
  "a prefixed tally still counts when a double-space annotation follows failed",
  annotated?.kind === "legacy" && annotated.cells === 51 && annotated.passed === 51 && annotated.failed === 0,
  annotated,
);
check(
  "a single-space clause after failed is not a tally",
  parseSentinel("note: 1 passed, 0 failed files remaining\n") === null,
);
// `, N not reached` is a third count. Measured on `smoke:seat-hold`, which was green on every
// assertion and recorded by the runner as having no sentinel, because the comma then single space
// matched nothing and the line minted no tally.
const zeroUnreached = parseSentinel("seat hold: 7 passed, 0 failed, 0 not reached\n");
check(
  "a banner stating zero not reached is the green tally it is",
  zeroUnreached?.kind === "legacy" && zeroUnreached.cells === 7 && zeroUnreached.passed === 7
    && zeroUnreached.failed === 0 && zeroUnreached.notReached === 0,
  zeroUnreached,
);
const someUnreached = parseSentinel("seat hold: 5 passed, 0 failed, 2 not reached\n");
check(
  "a banner stating cells not reached carries the count, and does not launder them into passes",
  someUnreached?.kind === "legacy" && someUnreached.passed === 5 && someUnreached.failed === 0
    && someUnreached.notReached === 2 && someUnreached.cells === 7,
  someUnreached,
);
check(
  "a banner with no such clause states no count, which is not the same as stating zero",
  parseSentinel("plain: 4 passed, 0 failed\n")?.notReached === undefined,
);
// The clause is admitted by NAME, so widening it did not open the line to prose.
check(
  "prose after failed is still not a tally, with the clause in place",
  parseSentinel("note: 1 passed, 0 failed, 3 more suites to go\n") === null,
);
const cellsPassed = parseSentinel("transform.smoke: 40 cells passed\n");
check("an N cells passed banner is a tally", cellsPassed?.kind === "legacy" && cellsPassed.cells === 40 && cellsPassed.passed === 40);
check(
  "prose that mentions N cells passed is not a tally",
  parseSentinel("the suite has 52 cells passed historically, but we skipped it\n") === null,
);
check(
  "prose wrapping a parenthetical passed/failed pair is not a tally",
  parseSentinel("note: an earlier run had (12 passed, 3 failed) before we skipped it\n") === null,
);
check(
  "prose wrapping (N tests) is not a tally",
  parseSentinel("we skipped the suite (40 tests) entirely this round\n") === null,
);
check(
  "prose that mentions source files scanned is not a tally",
  parseSentinel("a previous sweep had 40 source files scanned, none today\n") === null,
);
check(
  "prose that mentions names across imports is not a tally",
  parseSentinel("the inventory lists 40 names across 12 imports, unverified\n") === null,
);
const tapOk = parseSentinel("  ok the transform emits\n  ok and reaches no seam member\n");
check("indented TAP ok lines are per-cell tallies", tapOk?.kind === "legacy" && tapOk.cells === 2 && tapOk.passed === 2);
const cellsDash = parseSentinel("spawn-env-config smoke: 6 cells - layering, replace-not-union\n");
check("an N cells - banner is a tally", cellsDash?.kind === "legacy" && cellsDash.cells === 6 && cellsDash.passed === 6);
check(
  "prose that mentions N cells - is not a tally",
  parseSentinel("we still have 6 cells - historically unused\n") === null,
);
const okFailed = parseSentinel("run-command: 12 ok, 0 failed\n");
check("an N ok, M failed banner is a tally", okFailed?.kind === "legacy" && okFailed.cells === 12 && okFailed.passed === 12 && okFailed.failed === 0);
check(
  "prose that mentions N ok, M failed is not a tally",
  parseSentinel("docs said 12 ok, 0 failed yesterday\n") === null,
);

// Structured terminal records outrank legacy banners; the latest structured record wins.
const five = formatSentinel({ passed: 5, failed: 0 });
const failedFive = formatSentinel({ passed: 4, failed: 1 });
const empty = formatSentinel({ passed: 0, failed: 0 });
const skip = "COTAL_SMOKE_SENTINEL skipped=fixture platform";
const fiveResult = { cells: 5, passed: 5, failed: 0, kind: "canonical" };
const failedResult = { cells: 5, passed: 4, failed: 1, kind: "canonical" };
const emptyResult = { cells: 0, passed: 0, failed: 0, kind: "canonical" };
const skipResult = { cells: 0, passed: 0, failed: 0, kind: "skipped", reason: "fixture platform" };
const precedence = [
  ["canonical alone", five, fiveResult],
  ["canonical after legacy", `(1 passed, 0 failed)\n${five}`, fiveResult],
  ["canonical before legacy", `${five}\n(1 passed, 0 failed)`, fiveResult],
  ["canonical before empty legacy", `${five}\n(0 passed, 0 failed)`, fiveResult],
  ["failed canonical before passing legacy", `${failedFive}\n(1 passed, 0 failed)`, failedResult],
  ["empty canonical before passing legacy", `${empty}\n(5 passed, 0 failed)`, emptyResult],
  ["latest canonical", `${failedFive}\n${five}`, fiveResult],
  ["latest legacy without structured records", "(5 passed, 0 failed)\n(2 passed, 1 failed)", { cells: 3, passed: 2, failed: 1, kind: "legacy" }],
  ["skip before legacy", `${skip}\n(5 passed, 0 failed)`, skipResult],
  ["skip after canonical", `${five}\n${skip}`, skipResult],
  ["canonical after skip", `${skip}\n${five}`, fiveResult],
  ["canonical after skip then legacy", `${skip}\n${five}\n(0 passed, 0 failed)`, fiveResult],
  ["skip after failed canonical then legacy", `${failedFive}\n${skip}\n(5 passed, 0 failed)`, skipResult],
] as const;
for (const [name, input, expected] of precedence) {
  for (const [copy, parse] of [["node", parseSentinel], ["smoke-kit", kitParse]] as const) {
    const actual = parse(input);
    check(`${copy}: ${name}`, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });
  }
}

const shardPrecedence = [
  ["canonical count survives legacy", `${five}\n(1 passed, 0 failed)`, 0, /passed \(1 smokes, 5 cells\)/],
  ["canonical count survives empty legacy", `${five}\n(0 passed, 0 failed)`, 0, /passed \(1 smokes, 5 cells\)/],
  ["empty canonical is not rescued by legacy", `${empty}\n(5 passed, 0 failed)`, 1, /FAILED at: pnpm smoke:precedence \(zero cells\)/],
  ["structured skip survives legacy", `${skip}\n(5 passed, 0 failed)`, 0, /passed \(1 smokes, 0 cells, 1 skipped\)/],
] as const;
for (const [name, output, status, pattern] of shardPrecedence) {
  const result = runShippedShard({ "smoke:precedence": `node -e ${JSON.stringify(`console.log(${JSON.stringify(output)})`)}` });
  check(`native shard: ${name}`, !result.timedOut && result.status === status && pattern.test(result.out), result.out.slice(-600));
}

// runFiles launches actual child files; none of these fixture files exits nonzero.
const filesDir = mkdtempSync(join(ROOT, ".sentinel-precedence-"));
try {
  const outputs = {
    "count.smoke.ts": `${five}\n(1 passed, 0 failed)`,
    "zero-tail.smoke.ts": `${five}\n(0 passed, 0 failed)`,
    "failed.smoke.ts": `${failedFive}\n(1 passed, 0 failed)`,
  };
  for (const [file, output] of Object.entries(outputs)) writeFileSync(join(filesDir, file), `console.log(${JSON.stringify(output)});\n`);
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith("COTAL_")) delete env[key];
  const result = await runFiles({
    cwd: ROOT, dir: relative(ROOT, filesDir), files: Object.keys(outputs), excluded: {},
    env: { ...env, COTAL_TEST_JOBS: "1" },
  });
  check("native runFiles: count survives legacy", result.results[0]?.ok === true && result.results[0].cells === 5, result.results[0]);
  check("native runFiles: empty legacy does not erase canonical cells", result.results[1]?.ok === true && result.results[1].cells === 5, result.results[1]);
  check("native runFiles: passing legacy does not hide failed canonical cells", result.results[2]?.ok === false && result.results[2].cells === 5 && result.results[2].failed === 1, result.results[2]);
  check("native runFiles: the failed canonical makes the complete run fail", !result.ok && result.results.length === 3, result.results);
} finally {
  rmSync(filesDir, { recursive: true, force: true });
}
const fallbackRun = runShippedShard({ "smoke:manager-stop-reap": "node green.mjs" }, [], { GITHUB_ACTIONS: "false" }, ["1", "4"]);
check("shipped shard logs its GITHUB_ACTIONS=false fallback", fallbackRun.status === 0 && fallbackRun.out.includes("without its pinned GitHub Actions Linux delegated route"), fallbackRun.out.slice(-400));


for (const path of ["./sentinel.mjs", "../../packages/smoke-kit/src/sentinel.ts"]) {
  const module = new URL(path, import.meta.url).href;
  const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e",
    `import { skipSuite } from ${JSON.stringify(module)}; skipSuite(${JSON.stringify("fixture platform\n(5 passed, 0 failed)")});`,
  ], { cwd: ROOT, env: process.env, encoding: "utf8", timeout: 10_000 });
  check(`${path}: skipSuite still refuses a multiline reason`, result.status !== 0 && result.stderr.includes("skipSuite reason must read back"), result.stderr.slice(-500));
}

<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
const delegatedRun = runDelegatedFixture();
const delegatedFixture = delegatedRun.fixture;
const delegatedReapLine = delegatedRun.out.split("\n").find((line) => line.startsWith("__DELEGATED_REAP__"));
const delegatedReap = delegatedReapLine ? JSON.parse(delegatedReapLine.slice("__DELEGATED_REAP__".length)) as { brokers: { reaped: number[] }; custodians: { reaped: number[] } } : undefined;
check("shipped shard reaches the delegated runner with its run and scope markers", delegatedFixture?.delegated === "1" && delegatedFixture.runMarker === "delegated-run-" + process.pid && typeof delegatedFixture.brokerScope === "string" && delegatedFixture.brokerScope.length > 0, delegatedFixture);
check("shipped shard invokes systemd delegation and preserves the delegated cgroup marker", delegatedRun.out.includes("[test-sudo] systemd-run --scope -p Delegate=yes") && delegatedFixture?.delegated === "1", delegatedRun.out.slice(-1000));
check("shipped shard detects and fails on leaked broker and custodian processes", delegatedRun.status !== 0 && /leaked privileged process pid \d+/.test(delegatedRun.out) && delegatedRun.out.includes("killed broker pid(s)") && delegatedRun.out.includes("custodian pid(s)"), delegatedRun.out.slice(-1200));
check("the privileged sweep reaps both fixture pids", delegatedReap?.brokers.reaped.includes(delegatedFixture?.brokerPid ?? -1) === true && delegatedReap?.custodians.reaped.includes(delegatedFixture?.custodianPid ?? -1) === true, delegatedReap);
check("the delegated shard leaves neither fixture process alive", isFixtureProcesses(delegatedFixture) && !processAlive(delegatedFixture.brokerPid) && !processAlive(delegatedFixture.custodianPid), delegatedFixture);
const EXPECTED = 77;
=======
// The same fixture bytes reproduced against the unchanged shipped shard for #3907.
const finalityDir = mkdtempSync(join(tmpdir(), "cotal-tally-finality-"));
const previousCwd = process.cwd();
const finality: unknown[] = [];
const finalityCases = [
  [`${five}\n✓ background operation finished`, false],
  ["  ✓ a report contains (2 passed, 0 failed)\n  ✓ another assertion", false],
  [`${five}\n  ✓ teardown assertion`, true],
  [`${five}\n  ✓ teardown assertion\n${formatSentinel({ passed: 6, failed: 0 })}`, false],
] as const;
let finalityHeld = finalityCases.every(([output, expected]) => hasPostTallyAssertions(output) === expected);
try {
  for (const name of ["deferred", "awaited"]) {
    const fixture = fileURLToPath(new URL(`./fixtures/tally-finality/${name}.mjs`, import.meta.url));
    const direct = spawnSync(process.execPath, [fixture], { encoding: "utf8", timeout: 10_000 });
    const script = `node ${JSON.stringify(fixture)}`;
    const serial = runShippedShard({ "smoke:finality": script });
    writeFileSync(join(finalityDir, "package.json"), JSON.stringify({ private: true, packageManager, scripts: { "smoke:finality": script } }));
    process.chdir(finalityDir);
    const pooled = await runPool(["pnpm smoke:finality"], { jobs: 1, runMarker: `finality-${name}-${process.pid}`,
      indices: new Map([["pnpm smoke:finality", 0]]), onStart: () => {} });
    process.chdir(previousCwd);
    const deferred = name === "deferred";
    const row = pooled.results[0];
    const directCounts = parseSentinel(direct.stdout ?? "");
    const expectedCells = deferred ? 2 : 3;
    const held = direct.status === 0 && directCounts?.cells === expectedCells && direct.stdout.includes("OBSERVED_FINAL_ASSERTIONS=3")
      && !serial.timedOut && serial.status === (deferred ? 1 : 0)
      && (deferred ? serial.out.includes("assertion results after final tally") : serial.out.includes("passed (1 smokes, 3 cells)"))
      && row?.status === 0 && row.out.includes("OBSERVED_FINAL_ASSERTIONS=3")
      && (deferred ? pooled.failure?.reason === "assertion results after final tally" : !pooled.failure && row.cells === 3);
    finalityHeld &&= held;
    finality.push({ name, held, direct: direct.status, serial: serial.status, poolFailure: pooled.failure, poolCells: row?.cells });
  }
} finally {
  process.chdir(previousCwd);
  rmSync(finalityDir, { recursive: true, force: true });
}
check("serial and pooled runners refuse a deferred post-tally assertion and certify its awaited control", finalityHeld, finality);

const EXPECTED = 78;
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
  check(
    `every cell ran - ${EXPECTED} before this sentinel cell, so a cell that stops existing is not mistaken for one that passed`,
    passed() + failed() === EXPECTED,
    `${passed() + failed()} cells reported`,
  );

finish();
