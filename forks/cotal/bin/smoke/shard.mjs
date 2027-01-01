/**
 * Run a round-robin SHARD of the `smoke:ci` chain, so CI can fan the (serial) protocol/security
 * suite across N parallel runners without dropping or duplicating a single smoke.
 *
 *   node bin/smoke/shard.mjs <shardIndex> <shardCount> [--offline] [--keep-going]
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
=======
 *
 * `--keep-going` does not stop at the first red suite. Every planned suite starts, in the same
 * order and with the same concurrency, and one closing block lists each failed suite with its
 * reason and the totals. The banner names itself KEEP-GOING, and the exit status is 20 when any
 * suite failed (0 when none did). No suite in the inventory exits 20, and this mode never passes a
 * suite's own code through, so 20 means "keep-going ran and something was red". It combines with
 * `--offline`. Every refusal below still applies.
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
 *
 * `--offline` runs the SAME shard minus its live-shaped suites, classified by behaviour through the
 * shared predicate in scripts/mutation-command-safety.mjs: a live-named script, a live-named source
 * file, an infrastructure marker, or a resolved source that invokes `cotal up` (#1410). Every
 * exclusion is printed with its reason and the completion banner names itself OFFLINE, so the
 * partial artifact can never be read as the gate. An offline run that excludes nothing is refused:
 * the mode exists because the inventory holds live suites, and an empty exclusion set means the
 * classifier stopped working, not that the tree is clean.
 *
 * The frozen legacy list is read from `bin/smoke/ci-suites.txt`; new suites are one-file fragments
 * under `bin/smoke/ci-suites.d/`. A suite pinned in `bin/smoke/ci-suite-costs.json` runs on its
 * measured shard. Other legacy entries keep round-robin `index % count`, and other fragment entries
 * use a stable hash of their suite name, so an independently-merged fragment cannot move another.
 * Each smoke runs in its own `pnpm` subprocess. On Linux, a measured cohort of suites runs
 * concurrently with private state before the remaining serial suites. SMOKE_CI_JOBS=1 retains
 * the original serial order; no suites move between shards.
 *
 * Exit status is not enough. A suite that returns 0 having run zero cells is the same false green
 * as an empty chain; the runner parses a cell-count sentinel from the suite's own output and refuses
 * a missing sentinel or a zero-cell run, naming the suite and the reason. A suite that declares a
 * platform skip is listed as skipped and adds no cell to the total.
 *
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
 * `--keep-going` runs every planned suite despite failures, then lists them and exits 20.
 * Each suite is stopped at SMOKE_CI_SUITE_TIMEOUT_SECONDS (default 1200; the slowest takes about 730).
=======
 * A suite that writes the real OS user's Cotal folder fails by name, whatever its own result. This
 * runtime guard is the acceptance and `smoke:user-home-census` the early warning; see
 * user-folder-guard.mjs.
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
 */
import { spawn } from "node:child_process";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { parseCiSuites, readCiSuiteFragments, readShardCosts, suitesForShard, CI_SUITES_PATH } from "./ci-suites.mjs";
import { readFileSync } from "node:fs";
import { liveShapedCommandReason } from "../../scripts/mutation-command-safety.mjs";
import { reapSmokeBrokers, reportReaped } from "./reap-smoke-brokers.mjs";
import { reapRunCustodians, reportCustodians } from "./reap-seat-custodians.mjs";
import { neverRanBlock } from "./shard-never-ran.mjs";
import { hasPostTallyAssertions, parseSentinel } from "./sentinel.mjs";
import { poolSelection, runPool } from "./shard-pool.mjs";
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
import { QUARANTINED } from "./ci-quarantine.mjs";
import { DELEGATED_SUITE, delegationFallback, isDelegatedShard, reaperInvocation, suiteInvocation } from "./shard-delegation.mjs";
import { fileURLToPath } from "node:url";
import { resolvePython3Path } from "./reaper-pidfd.mjs";
const DELEGATED_REAPER = fileURLToPath(new URL("./reap-delegated-suite.mjs", import.meta.url));
=======
import { realUserCotalDir, snapshotUserFolder, userFolderChanges } from "./user-folder-guard.mjs";
import { smokeTelemetryEnv } from "../../packages/smoke-kit/src/telemetry-env.mjs";
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff

const REPO = process.cwd();
const offline = process.argv.includes("--offline");
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
const SHARD_COSTS = readShardCosts();
const keepGoing = process.argv.includes("--keep-going");
const positional = process.argv.slice(2).filter((arg) => arg !== "--offline" && arg !== "--keep-going");
const timeoutSeconds = Number(process.env.SMOKE_CI_SUITE_TIMEOUT_SECONDS ?? 1200);
if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) throw new Error("SMOKE_CI_SUITE_TIMEOUT_SECONDS must be positive");
=======
const keepGoing = process.argv.includes("--keep-going");
const KEEP_GOING_EXIT = 20;
const positional = process.argv.slice(2).filter((arg) => arg !== "--offline" && arg !== "--keep-going");
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
const shard = Number(positional[0]);
const count = Number(positional[1]);
if (!Number.isInteger(shard) || !Number.isInteger(count) || count < 1 || shard < 0 || shard >= count) {
  console.error(
    `usage: node bin/smoke/shard.mjs <shardIndex 0..N-1> <shardCount N> [--offline] [--keep-going]  (got: ${positional.join(" ")})`,
  );
  process.exit(2);
}

// An EMPTY chain is an error, not a fast green: a runner that finds no suites and exits 0 reports
// the same thing as a runner that passed all of them.
const listPath = process.env.COTAL_CI_SUITES || CI_SUITES_PATH;
const legacy = parseCiSuites(readFileSync(listPath, "utf8"), listPath);
const fragments = listPath === CI_SUITES_PATH ? readCiSuiteFragments() : [];
const all = [...legacy, ...fragments].map((s) => `pnpm ${s}`);
if (all.length === 0) { console.error(`no suites in ${listPath}`); process.exit(2); }
// A run of another list ends in the same words as one of the gate, so it says which list it ran and how it counts.
const listNote = listPath === CI_SUITES_PATH ? ""
  : `\n  the suites of ${listPath}, not the whole gate; counts use the last structured result of a suite when it prints one, not the sum across its files`;
const mine = suitesForShard(legacy, fragments, shard, count).map((s) => `pnpm ${s}`);
// Keep inventory and shard assignments stable while honoring the repository's no-mutation policy.
// These infrastructure suites can invoke mutation-proof transitively, even without its workflow.
const mutationExcluded = mine.filter((cmd) => /^pnpm smoke:mutation(?:-|$)/.test(cmd));

// The offline exclusion set, derived from BEHAVIOUR through the shared predicate under the runner's
// cwd: the repo root in production (`pnpm smoke:ci:offline`), and the fixture dir when the sentinel
// suite drives this file over a synthetic list, so the temp package.json and suite bodies are the
// ones classified. Classify only this shard's entries, so a shard's exclusion block names exactly
// what it did not run.
const excluded = offline
  ? mine
      .map((cmd) => ({ cmd, reason: liveShapedCommandReason(cmd, { cwd: REPO }) }))
      .filter(({ reason }) => reason !== null)
  : [];
if (offline && excluded.length === 0) {
  console.error(
    "--offline refused: the inventory yielded no live-shaped suite to exclude. This mode exists " +
      "because the gate holds live suites; an empty exclusion set means the classifier is broken, " +
      "not that the tree is clean.",
  );
  process.exit(2);
}
const held = (cmd) => QUARANTINED[cmd.split(/\s+/)[1]];
// Quarantine before pooling, so a held suite runs in neither the pool nor the serial phase.
const quarantined = mine.filter((cmd) => held(cmd));
const planned = mine.filter((cmd) => !mutationExcluded.includes(cmd) && !excluded.some((e) => e.cmd === cmd) && !held(cmd));
const pool = poolSelection(planned);
const started = new Set();

// NAME THIS RUN, and hand the name to every suite. `@cotal-ai/seat` stamps it onto each custodian's
// argv, so the sweep after a suite can kill the custodians THIS run started and leave every other
// lane's alone (#1648). Set before the first suite starts, because a suite that launches a seat
// before the marker exists would leave one nothing here can claim.
const RUN_MARKER = process.env.COTAL_RUN ?? `smoke-shard-${shard}-${count}-${process.pid}`;
process.env.COTAL_RUN = RUN_MARKER;

// A suite's CLI runs in a fresh home, where usage telemetry would arm at its default level and
// count the run as a new install. DO_NOT_TRACK is not a COTAL_ variable, so it also reaches the
// children of suites that drop every COTAL_ variable.
process.env.DO_NOT_TRACK = "1";

// The real OS user's Cotal folder, read once before any suite can move HOME. Each suite is hashed
// against it before and after, and fails by name if it wrote there (user-folder-guard.mjs).
const userFolder = realUserCotalDir();

if (mutationExcluded.length > 0) {
  console.log(`Mutation execution disabled: ${mutationExcluded.length} infrastructure suite(s) skipped by policy:`);
  for (const cmd of mutationExcluded) console.log(`  skipped ${cmd} (mutation execution disabled)`);
}
if (offline) {
  console.log(`smoke:ci OFFLINE ${keepGoing ? "KEEP-GOING " : ""}shard ${shard}/${count} — excluding ${excluded.length} live-shaped suite(s):`);
  for (const { cmd, reason } of excluded) console.log(`  ${cmd} (${reason})`);
  console.log("");
}
for (const cmd of quarantined) {
  const { reason, recheckBy } = held(cmd);
  console.log(`===== ${cmd} ===== QUARANTINED, not run: ${reason} (recheck by ${recheckBy})`);
}
console.log(
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  `smoke:ci ${offline ? "OFFLINE " : ""}${keepGoing ? "KEEP-GOING " : ""}shard ${shard}/${count} — ${planned.length} of ${all.length} smokes:\n  ${planned.join("\n  ")}\n`,
=======
  `smoke:ci ${offline ? "OFFLINE " : ""}${keepGoing ? "KEEP-GOING " : ""}shard ${shard}/${count} — ${planned.length} of ${all.length} smokes:${listNote}\n  ${planned.join("\n  ")}\n`,
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
);
console.log(`[seat-reaper] this run is named ${RUN_MARKER}; custodians it leaves behind are reaped by that marker\n`);

// Clear the field BEFORE attributing anything. A developer box accumulates these, and a broker that
// predates this run is not evidence against the suite that happens to run first: reaped, counted,
// and explicitly not blamed on anyone.
const pre = reapSmokeBrokers();
if (pre.supported && pre.reaped.length > 0) {
  console.log(`[reaper] ${pre.reaped.length} leaked smoke broker(s) already running before this shard started; reaped, NOT attributed to any suite here:`);
  for (const { pid, args } of pre.reaped) console.log(`[reaper]   killed pid ${pid}: ${args.slice(0, 120)}`);
}

const isWin = process.platform === "win32";

/** Capture stdout+stderr while still writing them, so the sentinel can be parsed from the suite. */
function runSuite(bin, args, { delegated = false, limit = timeoutSeconds, interruptible = true } = {}) {
  return new Promise((resolve) => {
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    const start = Date.now();
    const child = spawn(bin, args, { stdio: ["inherit", "pipe", "pipe"], shell: isWin, detached: !isWin && !delegated });
=======
    const child = spawn(bin, args, {
      stdio: ["inherit", "pipe", "pipe"], shell: isWin, env: smokeTelemetryEnv(),
    });
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    let out = "";
    let reason;
    let grace;
    let backstop;
    let done = false;
    const signalGroup = (signal) => {
      try { if (child.pid) isWin ? child.kill(signal) : process.kill(-child.pid, signal); }
      catch (error) { if (error.code !== "ESRCH") console.error(`[suite] signal failed: ${error.message}`); }
    };
    const finish = (status) => {
      if (done) return;
      done = true;
      clearTimeout(deadline); clearTimeout(grace); clearTimeout(backstop);
      for (const [signal, handler] of signals) process.off(signal, handler);
      // Closed pipes do not prove the group exited. Sweep only stopped suites, so a normal exit still
      // leaves its leaked brokers for the reaper to name.
      if (!delegated && reason) signalGroup("SIGKILL");
      if (delegated && status !== 0 && Date.now() - start >= limit * 1000) reason ??= `timed out after ${limit} seconds`;
      resolve({ status: status ?? 1, out, reason });
    };
    const closePipes = () => { child.stdout?.destroy(); child.stderr?.destroy(); finish(1); };
    const stop = (why) => {
      reason ??= why;
      if (delegated) { console.error(`[suite] delegated scope stops at its own limit`); return; }
      signalGroup("SIGTERM");
      grace ??= setTimeout(() => { signalGroup("SIGKILL"); backstop = setTimeout(closePipes, 5000); }, 3000);
    };
    const signals = interruptible ? ["SIGHUP", "SIGINT", "SIGTERM"].map((signal) => {
      const handler = () => { interruption ??= signal; stop(`interrupted by ${signal}`); };
      process.on(signal, handler); return [signal, handler];
    }) : [];
    const deadline = setTimeout(() => {
      if (delegated) { reason ??= `timed out after ${limit} seconds`; closePipes(); }
      else stop(`timed out after ${limit} seconds`);
    }, (limit + (delegated ? 30 : 0)) * 1000);
    const take = (buf, write) => { const s = buf.toString(); out += s; write(s); };
    child.stdout?.on("data", (buf) => take(buf, (s) => process.stdout.write(s)));
    child.stderr?.on("data", (buf) => take(buf, (s) => process.stderr.write(s)));
    child.on("error", (error) => { out += `${error}\n`; if (!child.pid) finish(1); });
    child.on("close", (status) => finish(status));
  });
}

const leaked = [];
const leakedSeats = [];
const skipped = [];
let failure;
let totalCells = 0;
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
const failures = new Map();
let interruption;
=======
const failures = [];
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff

/** One emit site for ordinary failures, pooled failures and interruption. */
function reportNeverRan(i) {
  const never = neverRanBlock(planned, i, started);
  if (never) console.error(never);
}

/** A red suite: stop the shard, or in keep-going mode record it and let the next suite start. */
function failAt(cmd, i, reason, status) {
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  if (!failures.has(cmd)) failures.set(cmd, { cmd, reason, status });
  if (keepGoing && !interruption) {
    console.error(`\n✗ ${cmd} FAILED (${reason}); keep-going continues`);
    return;
  }
  haltAt(cmd, i, reason, status);
}

=======
  if (!keepGoing) return haltAt(cmd, i, reason, status);
  failures.push({ cmd, reason, status });
  console.error(`\n✗ ${cmd} FAILED (${reason}); keep-going continues`);
}

/** A failure that ends the shard in either mode: a pool fault, an interruption, or a default-mode red. */
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
function haltAt(cmd, i, reason, status) {
  console.error(`\n✗ shard ${shard}/${count} FAILED at: ${cmd} (${reason})`);
  reportNeverRan(i);
  // A step that continues on error reports its job green, and then the plan printed above is the
  // only place a suite that never started is named. State the coverage, and under GitHub Actions
  // annotate the job with it, so a non-blocking lane still says how much of its plan it ran.
  const coverage = `started ${started.size} of ${planned.length} planned smoke(s)`;
  console.error(`  shard ${shard}/${count} ${coverage}`);
  if (process.env.GITHUB_ACTIONS === "true") {
    const message = `${cmd} (${reason}); ${coverage}`.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
    console.log(`::error title=smoke shard ${shard}/${count} failed::${message}`);
  }
  failure = status;
}

async function runPoolPhase() {
  if (pool.commands.length > 0) {
    console.log(`[pool] ${pool.commands.length} suites, ${pool.jobs} concurrent; remaining suites run serially`);
    const result = await runPool(pool.commands, {
      jobs: pool.jobs, runMarker: RUN_MARKER,
      indices: new Map(planned.map((cmd, i) => [cmd, i])),
      onStart: (cmd) => started.add(cmd),
      keepGoing,
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
      timeoutSeconds,
=======
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    });
    const red = new Set(result.failures.map((f) => f.cmd));
    for (const r of result.results) {
      if (r.brokers.reaped.length > 0) leaked.push({ cmd: r.cmd, count: r.brokers.reaped.length });
      if (r.seats.reaped.length > 0) leakedSeats.push({ cmd: r.cmd, count: r.seats.reaped.length });
      if (r.status === 0 && !r.stopped && !red.has(r.cmd)) totalCells += r.cells;
      if (r.skipped !== undefined && !red.has(r.cmd)) skipped.push({ cmd: r.cmd, reason: r.skipped });
    }
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    for (const f of result.failures) if (!failures.has(f.cmd)) failures.set(f.cmd, f);
=======
    failures.push(...result.failures);
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    if (result.interrupted) {
      failure = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 }[result.interrupted];
      console.error(`[pool] interrupted by ${result.interrupted}`);
      reportNeverRan(-1);
    } else if (result.failure) {
      const { cmd, reason, status } = result.failure;
      failAt(cmd, planned.indexOf(cmd), reason, status);
    }
  }
}

/**
 * The keep-going ending: one block naming every failed suite with the reason the runner has for it,
 * then the totals. A leak on a suite that did not fail otherwise is a failure of that suite here,
 * as it is for the gate, and its line says LEAK so it is not read as the suite's own exit. A suite
 * that failed and also leaked keeps its own reason with the leak appended. An interruption or pool
 * fault still ends the shard with its own status.
 * Returns the exit status: 0, the halt status, or KEEP_GOING_EXIT.
 */
function finishKeepGoing() {
  const leaks = new Map();
  for (const [list, what] of [[leakedSeats, "seat custodian"], [leaked, "broker"]]) {
    for (const { cmd, count: n } of list) leaks.set(cmd, [...(leaks.get(cmd) ?? []), `${n} ${what}(s)`]);
  }
  for (const [cmd, parts] of leaks) {
    const own = failures.find((f) => f.cmd === cmd);
    if (own) own.reason += `; also LEAKED ${parts.join(" and ")}`;
    else failures.push({ cmd, reason: `LEAK, the suite's own result was green: it leaked ${parts.join(" and ")}`, status: 1 });
  }
  const named = new Set(failures.map((f) => f.cmd));
  const mode = `smoke:ci ${offline ? "OFFLINE " : ""}KEEP-GOING shard ${shard}/${count}`;
  const order = (cmd) => planned.indexOf(cmd);
  failures.sort((a, b) => order(a.cmd) - order(b.cmd));
  const ran = failures.filter((f) => started.has(f.cmd)).length;
  const skips = skipped.filter((s) => !named.has(s.cmd)).length;
  const green = started.size - ran - skips;
  const totals = `${planned.length} planned, ${started.size} started, ${green} passed, ${failures.length} failed, ${skips} skipped, ${totalCells} cells`;
  if (failures.length === 0 && failure !== undefined) return failure;
  if (failures.length === 0) {
    const excl = offline ? `; ${excluded.length} live-shaped suite(s) excluded` : "";
    console.log(`\n✓ ${mode} passed (${totals}${excl})${listNote}`);
    for (const { cmd, reason } of skipped) console.log(`  skipped ${cmd} (${reason})`);
    return 0;
  }
  console.error(`\n✗ ${mode}: ${failures.length} suite(s) FAILED (every started suite ran to its end):`);
  for (const { cmd, reason } of failures) console.error(`  ${cmd} (${reason})`);
  console.error(`  totals: ${totals}${listNote}`);
  if (process.env.GITHUB_ACTIONS === "true") {
    const message = `${failures.length} suite(s) failed; ${totals}`.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
    console.log(`::error title=smoke shard ${shard}/${count} keep-going failed::${message}`);
  }
  return failure ?? KEEP_GOING_EXIT;
}

async function main() {
  try { await runPoolPhase(); }
  catch (error) { haltAt("pool", -1, error.message, 1); }
  for (let i = 0; failure === undefined && i < planned.length; i++) {
    const cmd = planned[i];
    if (started.has(cmd)) continue;
    started.add(cmd);
    console.log(`\n===== ${cmd} =====`);
    const scope = randomUUID();
    const suite = cmd.slice("pnpm ".length);
    const delegated = !offline && isDelegatedShard({
      suite,
      shard,
      count,
      pinnedShard: SHARD_COSTS.suites.get(DELEGATED_SUITE)?.shard,
      pinnedCount: SHARD_COSTS.count,
      platform: process.platform,
      githubActions: process.env.GITHUB_ACTIONS,
    });
    const fallback = delegationFallback({ suite, delegated });
    if (fallback) console.error(fallback);
    const invocation = suiteInvocation({
      delegated,
      bin: delegated ? join(REPO, "node_modules/.bin/tsx") : "pnpm",
      args: delegated ? ["bin/smoke/manager-stop-reaps-agents.smoke.ts"] : [suite],
      path: process.env.PATH ?? "",
      runMarker: RUN_MARKER,
      brokerScope: scope,
      timeoutSeconds,
    });
    process.env.SMOKE_BROKER_SCOPE = scope;
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    const r = await runSuite(invocation.bin, invocation.args, { delegated });
    let delegatedLeaks;
    if (delegated) {
      const reaper = reaperInvocation({ delegated, bin: process.execPath, args: [DELEGATED_REAPER, RUN_MARKER, scope], path: process.env.PATH ?? "", pythonPath: resolvePython3Path() });
      const reap = await runSuite(reaper.bin, reaper.args, { interruptible: false });
      const marker = reap.out.split("\n").find((line) => line.startsWith("__DELEGATED_REAP__"));
      if (marker) {
        try {
          const report = JSON.parse(marker.slice("__DELEGATED_REAP__".length));
          delegatedLeaks = { ...report, output: reap.out, status: reap.status };
        } catch (error) {
          delegatedLeaks = { output: reap.out, status: 1, error: error instanceof Error ? error.message : String(error) };
        }
      } else {
        delegatedLeaks = { output: reap.out, status: reap.status || 1, error: "privileged reaper returned no report" };
      }
      if (delegatedLeaks.status !== 0 || delegatedLeaks.error || delegatedLeaks.brokers?.failed?.length || delegatedLeaks.custodians?.failed?.length) {
        console.error(`[delegated-reaper] ${DELEGATED_SUITE} failed to account for privileged leftovers: ${JSON.stringify(delegatedLeaks)}`);
        r.reason ??= `privileged reaper failed: ${delegatedLeaks.error ?? `exit ${delegatedLeaks.status}`}`;
      } else if (delegatedLeaks.brokers?.reaped?.length || delegatedLeaks.custodians?.reaped?.length) {
        const brokerPids = delegatedLeaks.brokers?.reaped ?? [];
        const custodianPids = delegatedLeaks.custodians?.reaped ?? [];
        r.delegatedLeak = brokerPids[0] ?? custodianPids[0];
        console.error(`[delegated-reaper] ${DELEGATED_SUITE} leaked privileged process(es); killed broker pid(s) ${brokerPids.join(",") || "none"}; custodian pid(s) ${custodianPids.join(",") || "none"}`);
      }
    }
=======
    const userFolderBefore = snapshotUserFolder(userFolder);
    // Suppress pnpm's own progress rows, which the legacy sentinel reader could count as cells.
    const r = await runSuite(bin, ["--silent", ...args]);
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    // Reap before deciding the exit status, but claim only this suite's brokers. Another run's owner
    // can exit while this suite is active, so arrival after the pre-sweep does not establish ownership.
    const after = reapSmokeBrokers({ scope });
    reportReaped(cmd, after);
    if (after.reaped.length > 0) leaked.push({ cmd, count: after.reaped.length });
    if (after.failed.length > 0) {
      for (const { pid, error } of after.failed) console.error(`[reaper] ${cmd}: could not kill broker pid ${pid}: ${error}`);
      r.reason ??= `could not kill leaked broker pid ${after.failed[0].pid}`;
    }
    // Same rule for seat custodians: anything still carrying this run's marker outlived the suite
    // that launched it, so it is that suite's leak and it is killed here rather than left to the
    // custodian's own (much longer) unattended timer.
    const seats = reapRunCustodians(RUN_MARKER);
    reportCustodians(cmd, seats);
    if (seats.reaped.length > 0) leakedSeats.push({ cmd, count: seats.reaped.length });
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    if (seats.failed.length > 0) {
      for (const { pid, run, error } of seats.failed) console.error(`[seat-reaper] ${cmd}: could not kill pid ${pid} (run ${run}): ${error}`);
      r.reason ??= `could not kill leaked custodian pid ${seats.failed[0].pid}`;
    }
    if (r.reason) {
      failAt(cmd, i, r.reason, 1);
      if (interruption) failure = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 }[interruption];
=======
    // Checked first, so a suite that also failed cannot hide a write behind its exit status.
    const wrote = userFolderChanges(userFolderBefore, snapshotUserFolder(userFolder));
    if (wrote.length > 0) {
      failAt(cmd, i, `wrote the real user folder: ${wrote.join(", ")}${r.status !== 0 ? `; exit ${r.status}` : ""}`, r.status || 1);
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
      continue;
    }
    if (r.status !== 0) {
      failAt(cmd, i, `exit ${r.status}`, r.status || 1);
      continue;
    }
    const sentinel = parseSentinel(r.out);
    if (!sentinel) {
      failAt(cmd, i, "no sentinel", 1);
      continue;
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
=======
    }
    // An unreached cell is not a pass, so a suite that reports one still fails. It fails by its own
    // name: "no sentinel" said the banner was unreadable, which was a different and wrong claim.
    if ((sentinel.notReached ?? 0) > 0) {
      failAt(cmd, i, `${sentinel.notReached} not reached`, 1);
      continue;
    }
    if (hasPostTallyAssertions(r.out)) {
      failAt(cmd, i, "assertion results after final tally", 1);
      continue;
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    }
    if (sentinel.kind === "skipped") {
      skipped.push({ cmd, reason: sentinel.reason });
      continue;
    }
    if (sentinel.cells === 0) {
      failAt(cmd, i, "zero cells", 1);
      continue;
    }
    if (r.delegatedLeak) { failAt(cmd, i, `leaked privileged process pid ${r.delegatedLeak}`, 1); continue; }
    totalCells += sentinel.cells;
  }

  // A suite that passes its assertions and leaves a broker running is a FALSE GREEN, so it fails the
  // shard. It is reported at the end rather than at the first offender because one full run naming
  // every leaking suite is worth more than a run that stops at the first and hides the rest. A failing
  // suite is reported by its own status first: it already has a reason, and a leak on the way out is a
  // consequence of it, not an independent finding.
  // The pool may have just queued a complete suite log. Let piped output drain before exiting.
  if (keepGoing) {
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    for (const { cmd, count } of leaked) if (!failures.has(cmd)) failures.set(cmd, { cmd, reason: `leaked ${count} broker(s)`, status: 1 });
    for (const { cmd, count } of leakedSeats) if (!failures.has(cmd)) failures.set(cmd, { cmd, reason: `leaked ${count} custodian(s)`, status: 1 });
    const mode = `smoke:ci ${offline ? "OFFLINE " : ""}KEEP-GOING shard ${shard}/${count}`;
    const skips = skipped.filter(({ cmd }) => !failures.has(cmd)).length;
    const totals = `${planned.length} planned, ${started.size} started, ${started.size - failures.size - skips} passed, ${failures.size} failed, ${skips} skipped, ${totalCells} cells`;
    if (failures.size) {
      console.error(`\n✗ ${mode}: ${failures.size} suite(s) FAILED:`);
      for (const cmd of planned) if (failures.has(cmd)) console.error(`  ${cmd} (${failures.get(cmd).reason})`);
      console.error(`  totals: ${totals}`);
      if (process.env.GITHUB_ACTIONS === "true") console.log(`::error title=smoke shard ${shard}/${count} keep-going failed::${failures.size} suite(s) failed; ${totals}`);
    } else if (failure === undefined && started.size === planned.length) {
      console.log(`\n✓ ${mode} passed (${totals}${offline ? `; ${excluded.length} live-shaped suite(s) excluded` : ""})`);
      for (const { cmd, reason } of skipped) console.log(`  skipped ${cmd} (${reason})`);
    }
    if (!interruption && failure === undefined) reportNeverRan(-1);
    process.exitCode = failure ?? (failures.size || started.size < planned.length ? 20 : 0);
=======
    process.exitCode = finishKeepGoing();
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
    return;
  }
  if (failure !== undefined) {
    process.exitCode = failure;
    return;
  }
  if (leakedSeats.length > 0) {
    console.error(`\n✗ shard ${shard}/${count}: ${leakedSeats.length} suite(s) passed but LEAKED a seat custodian:`);
    for (const { cmd, count: n } of leakedSeats) console.error(`    ${cmd} (${n})`);
    console.error(`  A custodian that outlives the suite that launched it holds ~65 MB with no manager left to`);
    console.error(`  answer, and they accumulate across runs. Each was killed; the suite must reap its own.`);
    process.exitCode = 1;
    return;
  }
  if (leaked.length > 0) {
    console.error(`\n✗ shard ${shard}/${count}: ${leaked.length} suite(s) passed but LEAKED a broker they owned:`);
    for (const { cmd, count: n } of leaked) console.error(`    ${cmd} (${n})`);
    console.error(`  A green suite that leaves a broker running is a false green. Each of these tore down on`);
    console.error(`  its normal path in review, so this is a real regression in one of them, not reaper noise.`);
    process.exitCode = 1;
    return;
  }
  const skips = skipped.length > 0 ? `, ${skipped.length} skipped` : "";
  if (offline) {
    console.log(
      `\n✓ smoke:ci OFFLINE shard ${shard}/${count} passed (${planned.length} of ${all.length} smokes, ${totalCells} cells${skips}; ` +
        `${excluded.length} live-shaped suite(s) excluded)${listNote}`,
    );
  } else {
    const policySkips = mutationExcluded.length ? `; ${mutationExcluded.length} mutation suite(s) excluded by policy` : "";
    console.log(`\n✓ smoke:ci shard ${shard}/${count} passed (${planned.length} smokes, ${totalCells} cells${skips}${policySkips})${listNote}`);
  }
  for (const { cmd, reason } of skipped) console.log(`  skipped ${cmd} (${reason})`);
}

await main();
