/**
 * `shard.mjs` breaks at its first red, and the plan it prints at startup does not say which of
 * itself never got a banner. `neverRanBlock` is the computation shard.mjs calls at the break
 * point to say so explicitly - see bin/smoke/shard-never-ran.mjs for why that has to be the
 * shard's own statement rather than something reconstructed later from its two other statements.
 *
 * The helper cells below prove the census text. The shipped-runner cells spawn `bin/smoke/shard.mjs`
 * itself: a mutation that no-ops the emission line must redden those, not only the helper.
 *
 * Run: pnpm smoke:shard-never-ran
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error - plain .mjs helper, imported by bin/smoke/shard.mjs.
import { neverRanBlock } from "./shard-never-ran.mjs";

const SHARD = fileURLToPath(new URL("./shard.mjs", import.meta.url));
const { packageManager } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
if (typeof packageManager !== "string") throw new Error("repository package-manager pin is missing");

/** Drive the shipped shard runner over a four-suite fixture. Never the repo registry. */
function runShippedShard(scripts: Record<string, string>, args = ["0", "1"], timeoutSeconds?: number, directPnpm = false) {
  const dir = mkdtempSync(join(tmpdir(), "cotal-shard-never-ran-"));
  try {
    const names = Object.keys(scripts);
    const entries: Record<string, string> = {
      "smoke:attach-stdin": "implementations/manager/smoke/attach-stdin.smoke.ts",
      "smoke:opencode": "extensions/connector-opencode/smoke/turn-wedge.smoke.ts",
    };
    for (const name of names) {
      const entry = entries[name];
      if (!entry) continue;
      const body: string = JSON.parse(scripts[name]!.slice("node -e ".length));
      mkdirSync(dirname(join(dir, entry)), { recursive: true });
      writeFileSync(join(dir, entry), body);
      scripts[name] = `tsx ${entry}`;
    }
    writeFileSync(join(dir, "package.json"), JSON.stringify({ private: true, packageManager, scripts }));
    const listPath = join(dir, "ci-suites.txt");
    writeFileSync(listPath, `${names.join("\n")}\n`);
    // The shipped shard runner reads exactly one COTAL_ name, COTAL_CI_SUITES, which is set on top
    // of the copy below. Everything else the ambient environment carries under that prefix is
    // connection material this fixture has no use for.
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const key of Object.keys(env)) if (key.startsWith("COTAL_")) delete env[key];
    if (directPnpm) {
      // Exits with its script, so the suite's pipes close before the runner's grace period ends.
      writeFileSync(join(dir, "pnpm"), "#!/bin/sh\nif [ \"$1\" = \"--silent\" ]; then shift; fi\nexec sh -c \"$(node -p 'require(\"./package.json\").scripts[process.argv[1]]' \"$1\")\"\n", { mode: 0o755 });
      env.PATH = `${dir}:${env.PATH ?? ""}`;
    }
    const r = spawnSync(process.execPath, [SHARD, ...args], {
      cwd: dir,
      env: { ...env, COTAL_CI_SUITES: listPath, SMOKE_CI_JOBS: process.platform === "linux" ? "2" : "1", ...(timeoutSeconds ? { SMOKE_CI_SUITE_TIMEOUT_SECONDS: String(timeoutSeconds) } : {}) },
      encoding: "utf8",
      timeout: 60_000,
      maxBuffer: 2 * 1024 * 1024,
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
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    if (process.platform === "linux") return !/^\d+ \(.*\) Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH" && (error as NodeJS.ErrnoException).code !== "ENOENT";
  }
}

function timeoutFixture(pooled: boolean, closedPipes = false) {
  const dir = mkdtempSync(join(tmpdir(), "cotal-shard-child-"));
  const pidFile = join(dir, "child.pid");
  let pid: number | undefined;
  try {
    const childCode = `process.on('SIGTERM',()=>{});require('node:fs').writeFileSync(${JSON.stringify(pidFile)},String(process.pid));setInterval(()=>{},1000)`;
    const body = `require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(childCode)}],{stdio:${JSON.stringify(closedPipes ? "ignore" : "inherit")}});setInterval(()=>{},1000)`;
    const hang = `node -e ${JSON.stringify(body)}`;
    const scripts: Record<string, string> = pooled ? { "smoke:attach-stdin": hang, "smoke:opencode": OK, "smoke:c": OK } : { "smoke:a": hang, "smoke:b": OK };
    // Long enough for the child to install its SIGTERM handler on a loaded host.
    const result = runShippedShard(scripts, keep, 10, closedPipes);
    try { pid = Number(readFileSync(pidFile, "utf8")); } catch { /* No child started. */ }
    return { ...result, childGone: Number.isSafeInteger(pid) && pid !== undefined && pid > 0 && !running(pid) };
  } finally {
    if (pid === undefined) { try { pid = Number(readFileSync(pidFile, "utf8")); } catch { /* No child started. */ } }
    if (pid !== undefined && Number.isSafeInteger(pid) && pid > 0 && running(pid)) {
      try { process.kill(pid, "SIGKILL"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

async function interruptedFixture() {
  const dir = mkdtempSync(join(tmpdir(), "cotal-shard-interrupt-"));
  const pidFile = join(dir, "suite.pid");
  let suitePid: number | undefined;
  let runnerPid: number | undefined;
  try {
    const body = `require('node:fs').writeFileSync(${JSON.stringify(pidFile)},String(process.pid));console.log('INTERRUPT_FIXTURE_READY');setInterval(()=>{},1000)`;
    writeFileSync(join(dir, "package.json"), JSON.stringify({ private: true, packageManager, scripts: { "smoke:a": `node -e ${JSON.stringify(body)}`, "smoke:b": OK } }));
    const list = join(dir, "ci-suites.txt");
    writeFileSync(list, "smoke:a\nsmoke:b\n");
    const env: NodeJS.ProcessEnv = { ...process.env, SMOKE_CI_JOBS: "1" };
    for (const key of Object.keys(env)) if (key.startsWith("COTAL_")) delete env[key];
    env.COTAL_CI_SUITES = list;
    const child = spawn(process.execPath, [SHARD, ...keep], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
    runnerPid = child.pid;
    let out = "";
    let sent = false;
    const take = (chunk: Buffer) => {
      out += chunk.toString();
      if (!sent && out.includes("INTERRUPT_FIXTURE_READY")) { sent = true; child.kill("SIGTERM"); }
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
    const { promise, resolve, reject } = Promise.withResolvers<number | null>();
    child.on("error", reject);
    child.on("close", resolve);
    const status = await promise.finally(() => clearTimeout(timer));
    runnerPid = undefined;
    return { status, out, sent };
  } finally {
    try { suitePid = Number(readFileSync(pidFile, "utf8")); } catch { /* No suite started. */ }
    for (const pid of [suitePid, runnerPid]) {
      if (pid !== undefined && Number.isSafeInteger(pid) && pid > 0 && running(pid)) {
        try { process.kill(pid, "SIGKILL"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
      }
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

let pass = 0;
let fail = 0;
const check = (name: string, cond: boolean, extra?: unknown) => {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ FAIL: ${name}`, extra ?? "");
  }
};

console.log("shard-never-ran: the never-ran census a shard prints at its break point");

const mine = ["pnpm smoke:a", "pnpm smoke:b", "pnpm smoke:c", "pnpm smoke:d", "pnpm smoke:e"];

// ---- Failure mid-partition: everything after it is named, nothing before it is ------------------
const midBlock = neverRanBlock(mine, 1);
check("a mid-partition failure reports a non-empty block", midBlock !== "");
check("the block names the exact count that never ran", /\b3 of 5\b/.test(midBlock), midBlock);
check("every suite after the failure is named", ["smoke:c", "smoke:d", "smoke:e"].every((s) => midBlock.includes(s)), midBlock);
check("the failed suite itself is not named as never-ran", !midBlock.includes("smoke:b"), midBlock);
check("a suite before the failure is not named as never-ran", !midBlock.includes("smoke:a"), midBlock);
check(
  "the never-ran suites stay in their original execution order",
  midBlock.indexOf("smoke:c") < midBlock.indexOf("smoke:d") && midBlock.indexOf("smoke:d") < midBlock.indexOf("smoke:e"),
  midBlock,
);

// ---- Failure on the partition's LAST entry: nothing was left, so there is nothing to say --------
const lastBlock = neverRanBlock(mine, mine.length - 1);
check("a failure on the last entry of the partition reports nothing (there is nothing behind it)", lastBlock === "", lastBlock);

// ---- Failure on the FIRST entry: everything else in the partition never ran ----------------------
const firstBlock = neverRanBlock(mine, 0);
check(
  "a failure on the first entry reports every other suite in the partition as never-ran",
  /\b4 of 5\b/.test(firstBlock) && ["smoke:b", "smoke:c", "smoke:d", "smoke:e"].every((s) => firstBlock.includes(s)),
  firstBlock,
);

// ---- A partition of one: a failure there has nothing after it, same as the last-entry case -------
check("a single-suite partition's only failure reports nothing", neverRanBlock(["pnpm smoke:solo"], 0) === "");

// Predicted kill set for no-oping `if (never) console.error(never);` in shard.mjs:
//   red: "a mid-partition break through shard.mjs reports NEVER RAN — 2 of 4"
//   red: "the shipped never-ran block names only the two suites that never started"
//   still green: helper isolation cells, and "a fully green shard reports nothing as never-ran"
const green = runShippedShard({
  "smoke:a": "node -e \"console.log('COTAL_SMOKE_SENTINEL cells=1 passed=1 failed=0')\"",
  "smoke:b": "node -e \"console.log('COTAL_SMOKE_SENTINEL cells=1 passed=1 failed=0')\"",
  "smoke:c": "node -e \"console.log('COTAL_SMOKE_SENTINEL cells=1 passed=1 failed=0')\"",
  "smoke:d": "node -e \"console.log('COTAL_SMOKE_SENTINEL cells=1 passed=1 failed=0')\"",
});
check("the green fixture planned exactly 4 suites and did not time out", !green.timedOut && /shard 0\/1 — 4 of 4 smokes/.test(green.out), green.out.slice(0, 400));
check(
  "a fully green shard reports nothing as never-ran",
  !green.timedOut && green.status === 0 && !/NEVER RAN/.test(green.out),
  green.out.slice(-400),
);
check(
  "a fully green shard started every planned suite",
  !green.timedOut && ["smoke:a", "smoke:b", "smoke:c", "smoke:d"].every((s) => green.out.includes(`===== pnpm ${s} =====`)),
  green.out,
);

const broken = runShippedShard({
  "smoke:attach-stdin": "node -e \"console.log('COTAL_SMOKE_SENTINEL cells=1 passed=1 failed=0')\"",
  "smoke:opencode": "node -e \"process.exit(7)\"",
  "smoke:c": "node -e \"process.exit(0)\"",
  "smoke:d": "node -e \"process.exit(0)\"",
});
const banners = (broken.out.match(/^===== pnpm smoke:/gm) ?? []).length;
check("the broken fixture planned exactly 4 suites and did not time out", !broken.timedOut && /shard 0\/1 — 4 of 4 smokes/.test(broken.out), broken.out.slice(0, 400));
check("a mid-partition break through shard.mjs exits 7", !broken.timedOut && broken.status === 7, { status: broken.status, timedOut: broken.timedOut });
check("a mid-partition break through shard.mjs started exactly 2 suites", banners === 2, banners);
check(
  "a mid-partition break through shard.mjs reports NEVER RAN — 2 of 4",
  /NEVER RAN — 2 of 4/.test(broken.out),
  broken.out.slice(-500),
);
check(
  "the shipped never-ran block names only the two suites that never started",
  /NEVER RAN — 2 of 4/.test(broken.out) &&
    broken.out.includes("pnpm smoke:c") &&
    broken.out.includes("pnpm smoke:d") &&
    !/NEVER RAN[\s\S]*pnpm smoke:attach-stdin/.test(broken.out) &&
    !/NEVER RAN[\s\S]*pnpm smoke:opencode/.test(broken.out),
  broken.out.slice(-500),
);

const OK = `node -e ${JSON.stringify("console.log('COTAL_SMOKE_SENTINEL cells=1 passed=1 failed=0')")}`;
const red = (n: number) => `node -e ${JSON.stringify(`process.exit(${n})`)}`;
const keep = ["0", "1", "--keep-going"];
const one = runShippedShard({ "smoke:a": red(7), "smoke:b": OK }, keep);
check("keep-going starts a later suite and reports the failure", one.status === 20 && one.out.includes("pnpm smoke:a (exit 7)") && one.out.includes("===== pnpm smoke:b ====="), one.out);
const two = runShippedShard({ "smoke:a": red(3), "smoke:b": red(7), "smoke:c": OK }, keep);
check("keep-going names both failures", two.status === 20 && two.out.includes("pnpm smoke:a (exit 3)") && two.out.includes("pnpm smoke:b (exit 7)") && two.out.includes("===== pnpm smoke:c ====="), two.out);
const greenKeep = runShippedShard({ "smoke:a": OK, "smoke:b": OK }, keep);
check("green keep-going prints totals", greenKeep.status === 0 && /KEEP-GOING shard 0\/1 passed \(2 planned, 2 started, 2 passed, 0 failed, 0 skipped, 2 cells\)/.test(greenKeep.out), greenKeep.out);
const serialHang = timeoutFixture(false);
check("serial timeout stops its child and continues", serialHang.status === 20 && serialHang.childGone && serialHang.out.includes("timed out after 10 seconds") && serialHang.out.includes("===== pnpm smoke:b ====="), serialHang.out);
const pooledHang = timeoutFixture(true);
check("pool timeout stops its child and continues", pooledHang.status === 20 && pooledHang.childGone && pooledHang.out.includes("timed out after 10 seconds") && pooledHang.out.includes("===== pnpm smoke:c ====="), pooledHang.out);
const closedPipes = timeoutFixture(false, true);
check("serial timeout kills a child that ignores SIGTERM and closes pipes", closedPipes.status === 20 && closedPipes.childGone && closedPipes.out.includes("timed out after 10 seconds"), closedPipes.out);
const stopped = runShippedShard({ "smoke:a": red(3), "smoke:b": red(7) });
check("flag off stops at first failure and names the second as never run", stopped.status === 3 && !stopped.out.includes("===== pnpm smoke:b =====") && /NEVER RAN[\s\S]*pnpm smoke:b/.test(stopped.out), stopped.out);
const interrupted = await interruptedFixture();
check("interruption names the stopped suite and never-run suites", interrupted.sent && interrupted.status === 143 && /pnpm smoke:a \(interrupted by SIGTERM\)/.test(interrupted.out) && /NEVER RAN[\s\S]*pnpm smoke:b/.test(interrupted.out) && (interrupted.out.match(/NEVER RAN/g) ?? []).length === 1 && !interrupted.out.includes("keep-going continues"), interrupted.out);

const EXPECTED = 25;
check(
  `every cell ran - ${EXPECTED} expected, so a cell that stops existing is not mistaken for one that passed`,
  pass + fail === EXPECTED,
  `${pass + fail} cells reported`,
);

console.log(`SUITE COMPLETE: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
