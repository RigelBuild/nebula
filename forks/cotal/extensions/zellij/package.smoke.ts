import { strict as assert } from "node:assert";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { LaunchSpec } from "@cotal-ai/core";
import { buildNewPaneArgs, buildNewTabArgs } from "./src/driver.js";
import { parseZellijPlacement } from "./src/placement.js";
import { launcherState, privateLauncher, seatState, waitForLauncherExit, waitForSeatExit, ZellijRuntime, zellijRuntimeProvider, type ZellijAgentHandle } from "./src/runtime.js";
import * as zellij from "./src/driver.js";

let checks = 0;
const failures: string[] = [];
function check(name: string, condition: boolean, detail?: string): void {
  checks++;
  if (condition) console.log(`  ✓ ${name}`);
  else {
    failures.push(name);
    console.log(`  ✗ FAIL: ${name}${detail === undefined ? "" : ` — ${detail}`}`);
  }
}

function rejects(name: string, raw: string): void {
  assert.throws(() => parseZellijPlacement(raw), undefined, name);
  checks++;
  console.log(`  ✓ ${name}`);
}

function readCalls(logPath: string): string[][] {
  return readFileSync(logPath, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as string[]);
}

// Waits until the fake's call log satisfies `done`. Throws on timeout: a wait that never sees its
// event must fail visibly, not return and let the assertions read a state the wait never reached.
// Each read is a real zellij spawn, so the call log is the only ordering the test can observe.
async function waitForCalls(logPath: string, done: (calls: string[][]) => boolean, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (done(readCalls(logPath))) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`waitForCalls: condition not met within ${timeoutMs} ms`);
}

async function withFakeZellij(
  mode: "missing-session" | "partial-tab" | "confirm" | "no-server" | "probe-error" | "bad-tabs" | "dropped-pane" | "unavailable" | "slow-probe" | "no-client" | "slow-client" | "clients-error" | "clients-flaky" | "handoff" | "exited" | "spawn-count" | "exits-mid-read" | "dead-session" | "session-not-found" | "vanishes-in-dump" | "probe-fails-then-exited",
  run: (logPath: string, session: string) => void | Promise<void>,
): Promise<void> {
  // The fake is a shebang script Windows cannot exec, and zellij ships no Windows build.
  if (process.platform === "win32") {
    console.log(`  ✓ win32: skipped fake-zellij scenario "${mode}" (zellij is POSIX-only)`);
    return;
  }
  const bin = mkdtempSync(join(tmpdir(), "cotal-zellij-fake-"));
  const executable = join(bin, "zellij");
  const logPath = join(bin, "calls.jsonl");
  const session = `ztest-fake-${process.pid}`;
  const saved = {
    PATH: process.env.PATH,
    mode: process.env.COTAL_ZELLIJ_TEST_MODE,
    session: process.env.COTAL_ZELLIJ_TEST_SESSION,
    log: process.env.COTAL_ZELLIJ_TEST_LOG,
    screen: process.env.COTAL_ZELLIJ_TEST_SCREEN,
    screenCount: process.env.COTAL_ZELLIJ_TEST_SCREEN_COUNT,
  };
  writeFileSync(executable, `#!/usr/bin/env node
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(process.env.COTAL_ZELLIJ_TEST_LOG, JSON.stringify(args) + "\\n");
if (process.env.COTAL_ZELLIJ_TEST_MODE === "unavailable") process.exit(1);
if (process.env.COTAL_ZELLIJ_TEST_MODE === "slow-probe") Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600);
if (process.env.COTAL_ZELLIJ_TEST_MODE === "hung-probe") Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);
if (process.env.COTAL_ZELLIJ_TEST_MODE === "session-not-found" && args[0] === "--session") { console.error("Session '" + args[1] + "' not found. The following sessions are active:"); process.exit(1); }
if (process.env.COTAL_ZELLIJ_TEST_MODE === "probe-fails-then-exited" && (args[0] === "list-sessions" || args[3] === "list-panes")) {
  // The first 100 probes fail; then the pane reads exited, so only the failed probes can keep a wait going.
  const countPath = process.env.COTAL_ZELLIJ_TEST_LOG + ".probes";
  let seen = 0;
  try { seen = Number(readFileSync(countPath, "utf8")) || 0; } catch {}
  writeFileSync(countPath, String(seen + 1));
  if (seen < 100) { console.error("Error occurred: timed out"); process.exit(1); }
  if (args[3] === "list-panes") { console.log(JSON.stringify([{ id: 99, tab_id: 77, title: "probe-agent", is_plugin: false, exited: true, exit_status: 0 }])); process.exit(0); }
}
if (args[0] === "list-sessions") {
  const mode = process.env.COTAL_ZELLIJ_TEST_MODE;
  if (mode === "no-server") { console.error("No active zellij sessions found."); process.exit(1); }
  if (mode === "probe-error") { console.error("Error occurred: timed out"); process.exit(1); }
  console.log(mode === "missing-session" ? "other-session [Created 1s ago] " : process.env.COTAL_ZELLIJ_TEST_SESSION + " [Created 1s ago] ");
  process.exit(0);
}
const action = args[3];
if (action === "list-clients") {
  const mode = process.env.COTAL_ZELLIJ_TEST_MODE;
  if (mode === "slow-client") Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600);
  if (mode === "clients-error") { console.error("Error occurred: timed out"); process.exit(1); }
  if (mode === "clients-flaky") {
    const flag = process.env.COTAL_ZELLIJ_TEST_LOG + ".flaked";
    try { readFileSync(flag); } catch { writeFileSync(flag, "1"); console.error("Error occurred: timed out"); process.exit(1); }
  }
  if (mode === "handoff") {
    // Live headless clients count as zellij clients; the test file sets how many real clients exist.
    const command = "exec zellij attach " + process.env.COTAL_ZELLIJ_TEST_SESSION;
    // PIDs in ".unattached" model a headless client that has not connected yet.
    let unattached = [];
    try { unattached = readFileSync(process.env.COTAL_ZELLIJ_TEST_LOG + ".unattached", "utf8").split("\\n"); } catch {}
    const ours = readdirSync("/proc").filter((entry) => {
      try { return /^\\d+$/.test(entry) && !unattached.includes(entry) && readFileSync("/proc/" + entry + "/cmdline", "utf8").includes(command); } catch { return false; }
    }).length;
    const realPath = process.env.COTAL_ZELLIJ_TEST_LOG + ".clients";
    let real = 0;
    try { real = Number(readFileSync(realPath, "utf8")); } catch {}
    // "leave" models a real client that is gone by the next listing.
    try { readFileSync(realPath + ".leave"); writeFileSync(realPath, "0"); } catch {}
    console.log("CLIENT_ID ZELLIJ_PANE_ID RUNNING_COMMAND");
    for (let id = 1; id <= ours + real; id++) console.log(id + " terminal_1 node");
    process.exit(0);
  }
  console.log(mode === "missing-session" || mode === "no-client" || mode === "slow-client" ? "not found" : "1");
  process.exit(0);
}
if (action === "new-tab") { console.log("77"); process.exit(0); }
// Placed panes get an ID zellij never adds; the unplaced retry lands as terminal_78.
if (action === "new-pane") { console.log(args.includes("--stacked") ? "terminal_99" : "terminal_78"); process.exit(0); }
if (action === "list-tabs") {
  if (process.env.COTAL_ZELLIJ_TEST_MODE === "bad-tabs") { console.log("not json"); process.exit(0); }
  console.log(JSON.stringify([{ tab_id: 77, name: "confirm-agent", active: true }]));
  process.exit(0);
}
if (action === "dump-screen" && process.env.COTAL_ZELLIJ_TEST_MODE === "vanishes-in-dump") { console.error("Pane not found"); process.exit(1); }
if (action === "dump-screen") {
  // Real zellij 0.45.1 prints an exited, held pane's last screen with rc 0, so the fake does the same.
  if (process.env.COTAL_ZELLIJ_TEST_MODE === "exited") { console.log("prompt"); process.exit(0); }
  const countPath = process.env.COTAL_ZELLIJ_TEST_SCREEN_COUNT;
  const reads = Number(readFileSync(countPath, "utf8") || "0") + 1;
  writeFileSync(countPath, String(reads));
  console.log(process.env.COTAL_ZELLIJ_TEST_SCREEN ?? (reads >= 3 ? "Continue?" : "booting"));
  process.exit(0);
}
if (action === "list-panes" && process.env.COTAL_ZELLIJ_TEST_MODE === "dead-session") {
  // The spawn's own pane lookup (the first call) succeeds; the watch's later read finds no session.
  const lookups = process.env.COTAL_ZELLIJ_TEST_LOG + ".lookups";
  let seen = 0;
  try { seen = Number(readFileSync(lookups, "utf8")) || 0; } catch {}
  writeFileSync(lookups, String(seen + 1));
  if (seen >= 1) { console.error("No active zellij sessions found."); process.exit(1); }
}
if (action === "list-panes" && process.env.COTAL_ZELLIJ_TEST_MODE === "vanishes-in-dump") {
  // The first pane listing sees the pane live; every later listing finds it gone.
  const seenPath = process.env.COTAL_ZELLIJ_TEST_LOG + ".panes";
  let seen = 0;
  try { seen = Number(readFileSync(seenPath, "utf8")) || 0; } catch {}
  writeFileSync(seenPath, String(seen + 1));
  console.log(JSON.stringify(seen >= 1 ? [] : [{ id: 77, tab_id: 77, title: "confirm-agent", is_plugin: false, exited: false, exit_status: null }]));
  process.exit(0);
}
if (action === "list-panes" && process.env.COTAL_ZELLIJ_TEST_MODE === "exits-mid-read") {
  // The first pane listing sees the pane live; the listing after the dump sees it exited.
  const seenPath = process.env.COTAL_ZELLIJ_TEST_LOG + ".panes";
  let seen = 0;
  try { seen = Number(readFileSync(seenPath, "utf8")) || 0; } catch {}
  writeFileSync(seenPath, String(seen + 1));
  const exited = seen >= 1;
  console.log(JSON.stringify([{ id: 77, tab_id: 77, title: "confirm-agent", is_plugin: false, exited, exit_status: exited ? 0 : null }]));
  process.exit(0);
}
if (action === "list-panes") {
  const mode = process.env.COTAL_ZELLIJ_TEST_MODE;
  console.log(JSON.stringify(mode === "exited" ? [{ id: 99, tab_id: 77, title: "confirm-agent", is_plugin: false, exited: true, exit_status: 0 }] : mode === "partial-tab" ? [] : [{
    id: 77, tab_id: 77, title: "confirm-agent", is_plugin: false, exited: false, exit_status: null
  }, ...(mode === "dropped-pane" ? [{ id: 78, tab_id: 77, title: "", is_plugin: false, exited: false, exit_status: null }] : [])]));
  process.exit(0);
}
`);
  chmodSync(executable, 0o755);
  process.env.PATH = `${bin}:${saved.PATH ?? "/usr/bin:/bin"}`;
  process.env.COTAL_ZELLIJ_TEST_MODE = mode;
  process.env.COTAL_ZELLIJ_TEST_SESSION = session;
  process.env.COTAL_ZELLIJ_TEST_LOG = logPath;
  process.env.COTAL_ZELLIJ_TEST_SCREEN_COUNT = `${logPath}.screen-count`;
  writeFileSync(`${logPath}.screen-count`, "0");
  try {
    await run(logPath, session);
  } finally {
    if (saved.PATH === undefined) delete process.env.PATH;
    else process.env.PATH = saved.PATH;
    if (saved.mode === undefined) delete process.env.COTAL_ZELLIJ_TEST_MODE;
    else process.env.COTAL_ZELLIJ_TEST_MODE = saved.mode;
    if (saved.session === undefined) delete process.env.COTAL_ZELLIJ_TEST_SESSION;
    else process.env.COTAL_ZELLIJ_TEST_SESSION = saved.session;
    if (saved.log === undefined) delete process.env.COTAL_ZELLIJ_TEST_LOG;
    else process.env.COTAL_ZELLIJ_TEST_LOG = saved.log;
    if (saved.screen === undefined) delete process.env.COTAL_ZELLIJ_TEST_SCREEN;
    else process.env.COTAL_ZELLIJ_TEST_SCREEN = saved.screen;
    if (saved.screenCount === undefined) delete process.env.COTAL_ZELLIJ_TEST_SCREEN_COUNT;
    else process.env.COTAL_ZELLIJ_TEST_SCREEN_COUNT = saved.screenCount;
    rmSync(bin, { recursive: true, force: true });
  }
}

check("no frontmatter has no placement", parseZellijPlacement("# agent\n") === undefined);
check(
  "tab with no shape defaults to stacked",
  JSON.stringify(parseZellijPlacement("---\nzellij:\n  tab: platform\n---\n")) ===
    JSON.stringify({ tab: "platform", stacked: true }),
);
check(
  "tab and explicit shape are parsed",
  JSON.stringify(parseZellijPlacement("---\nzellij:\n  tab: lane\n  direction: right\n---\n")) ===
    JSON.stringify({ tab: "lane", direction: "right" }),
);
check(
  "floating placement is parsed",
  JSON.stringify(parseZellijPlacement("---\nzellij:\n  floating: true\n---\n")) ===
    JSON.stringify({ floating: true }),
);
rejects("empty zellij block is refused", "---\nzellij:\n---\n");
rejects("unknown placement keys are refused", "---\nzellij:\n  tab: lane\n  colour: red\n---\n");
rejects("two shape keys are refused", "---\nzellij:\n  tab: lane\n  stacked: true\n  floating: true\n---\n");
rejects("empty tab names are refused", "---\nzellij:\n  tab: '  '\n---\n");
rejects("tab names starting with dash are refused", "---\nzellij:\n  tab: -lane\n---\n");
rejects("invalid direction is refused", "---\nzellij:\n  direction: left\n---\n");
check("explicit false stacked shape is preserved", JSON.stringify(parseZellijPlacement("---\nzellij:\n  stacked: false\n---\n")) === JSON.stringify({ stacked: false }));

assert.deepEqual(
  buildNewPaneArgs("42", "/work", { stacked: true }),
  ["new-pane", "--tab-id", "42", "--no-focus", "--stacked", "--cwd", "/work"],
);
assert.deepEqual(
  buildNewPaneArgs("42", "/work", { floating: true }),
  ["new-pane", "--tab-id", "42", "--no-focus", "--floating", "--cwd", "/work"],
);
assert.deepEqual(
  buildNewPaneArgs("42", "/work", { direction: "down" }),
  ["new-pane", "--tab-id", "42", "--no-focus", "--direction", "down", "--cwd", "/work"],
);
assert.deepEqual(
  buildNewTabArgs("agent", "/work", ["node", "/tmp/launch.mjs"]),
  ["new-tab", "--name", "agent", "--no-focus", "--cwd", "/work", "--", "node", "/tmp/launch.mjs"],
);
checks += 4;
console.log("  ✓ pane and tab argv use focus-free CLI forms");

const temp = mkdtempSync(join(tmpdir(), "cotal-zellij-unit-"));
try {
  const secret = "unit-only-secret";
  const spec: LaunchSpec = {
    command: process.execPath,
    args: ["-e", 'process.exit(process.env.PRIVATE_VALUE ? 0 : 1)'],
    env: { PRIVATE_VALUE: secret },
  };
  const launcher = privateLauncher(spec, temp, "launcher-smoke-agent");
  if (process.platform !== "win32") check("launcher payload is owner-only", (statSync(launcher.payload).mode & 0o777) === 0o600);
  const script = join(launcher.dir, "launcher-smoke-agent.cjs");
  check("launcher script is named after the agent so zellij's fallback pane title shows it", launcher.cwd === launcher.dir && launcher.argv.at(-1)?.endsWith("launcher-smoke-agent.cjs") === true);
  check("launcher script contains no connector env values", !readFileSync(script, "utf8").includes(secret));
  const runLauncher = (preload: string[] = []) => spawnSync(process.execPath, [...preload, script], { cwd: launcher.cwd, encoding: "utf8" });
  const firstRun = runLauncher();
  check("launcher sets the agent pane title before starting the child", firstRun.stdout.startsWith("\x1b]0;launcher-smoke-agent\x07"));
  check("launcher starts child with its private env and removes the payload", firstRun.status === 0 && !existsSync(launcher.payload));
  const rerun = runLauncher();
  const rerunOutput = `${rerun.stdout}${rerun.stderr}`;
  check(
    "rerunning a consumed launcher prints the clear message and exits non-zero",
    rerun.status !== 0 && rerunOutput.includes("[cotal-zellij-launch] this pane's launch has already run; respawn the agent through cotal") && !rerunOutput.includes("MODULE_NOT_FOUND"),
  );
  {
    const live = privateLauncher({ command: process.execPath, args: ["-e", "setTimeout(() => process.exit(3), 1500)"] }, temp, "exit-watch");
    check("a launcher not yet started reads as running", launcherState(live.dir) === "running");
    const child = spawn(process.execPath, [join(live.dir, "exit-watch.cjs")], { cwd: live.cwd, stdio: "ignore" });
    const started = Date.now();
    while (!existsSync(join(live.dir, "pid")) && Date.now() - started < 5_000) await new Promise((r) => setTimeout(r, 20));
    check("a running launcher reads as running, with no zellij call", launcherState(live.dir) === "running");
    await waitForLauncherExit(live.dir, 50);
    check("a seat exit is detected from the launcher's exit file", readFileSync(join(live.dir, "exit"), "utf8") === "3" && launcherState(live.dir) === "exited");
    child.kill();
    const killed = privateLauncher({ command: process.execPath, args: ["-e", "setTimeout(() => {}, 60_000)"] }, temp, "exit-kill");
    const victim = spawn(process.execPath, [join(killed.dir, "exit-kill.cjs")], { cwd: killed.cwd, stdio: "ignore" });
    const t0 = Date.now();
    while (!existsSync(join(killed.dir, "pid")) && Date.now() - t0 < 5_000) await new Promise((r) => setTimeout(r, 20));
    victim.kill("SIGKILL");
    await new Promise((r) => victim.once("exit", r));
    check("a SIGKILLed launcher reads as exited from its dead pid", launcherState(killed.dir) === "exited");
    rmSync(killed.dir, { recursive: true, force: true });
    check("a removed launcher dir reads as exited", launcherState(killed.dir) === "exited");
  }
  const escaped = privateLauncher(spec, temp, "evil\x9d0;owned\x9c\x1b[2Jname");
  const escapedRun = spawnSync(process.execPath, [join(escaped.dir, "evil_0_owned___2Jname.cjs")], { encoding: "utf8" });
  check("launcher strips C0 and C1 controls from the pane title", escapedRun.stdout.startsWith("\x1b]0;evil0;owned[2Jname\x07"));
  if (process.platform !== "win32") {
    chmodSync(launcher.dir, 0o755);
    const marker = join(temp, "planted-command-ran");
    writeFileSync(launcher.payload, JSON.stringify({
      cwd: temp,
      command: process.execPath,
      args: ["-e", `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "spawned")`],
      env: process.env,
    }), { mode: 0o600 });
    const plantedRerun = runLauncher();
    const plantedOutput = `${plantedRerun.stdout}${plantedRerun.stderr}`;
    check(
      "rerunning against a recreated public directory refuses its planted payload",
      plantedRerun.status !== 0 && plantedOutput.includes("[cotal-zellij-launch] this pane's launch has already run; respawn the agent through cotal") && !existsSync(marker),
    );
    chmodSync(launcher.dir, 0o700);
    const wrongOwnerMarker = join(temp, "wrong-owner-command-ran");
    writeFileSync(launcher.payload, JSON.stringify({
      cwd: temp,
      command: process.execPath,
      args: ["-e", `require("node:fs").writeFileSync(${JSON.stringify(wrongOwnerMarker)}, "spawned")`],
      env: process.env,
    }), { mode: 0o600 });
    writeFileSync(join(temp, "wrong-owner.cjs"), `Object.defineProperty(process, "getuid", { value: () => ${process.getuid() + 1} });\n`);
    const wrongOwner = runLauncher(["-r", join(temp, "wrong-owner.cjs")]);
    const wrongOwnerOutput = `${wrongOwner.stdout}${wrongOwner.stderr}`;
    check(
      `rerunning against a recreated owner-only directory with the wrong owner refuses its payload: ${JSON.stringify(wrongOwnerOutput)}; status ${wrongOwner.status}; marker ${existsSync(wrongOwnerMarker)}`,
      wrongOwner.status !== 0 && wrongOwnerOutput.includes("[cotal-zellij-launch] this pane's launch has already run; respawn the agent through cotal") && !existsSync(wrongOwnerMarker),
    );
    rmSync(launcher.dir, { recursive: true, force: true });
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}

// Node takes a script's module type from the nearest package.json unless its extension fixes it.
// A parent of "type": "module" must not stop the launcher or its seat.
{
  const esmRoot = mkdtempSync(join(tmpdir(), "cotal-zellij-esm-"));
  const savedTmp = process.env.TMPDIR;
  try {
    writeFileSync(join(esmRoot, "package.json"), JSON.stringify({ type: "module" }));
    process.env.TMPDIR = esmRoot;
    const esm = privateLauncher(
      { command: process.execPath, args: ["-e", "process.exit(process.env.PRIVATE_VALUE ? 0 : 1)"], env: { PRIVATE_VALUE: "1" } },
      esmRoot,
      "esm-agent",
    );
    const run = spawnSync(esm.argv[0] ?? "", esm.argv.slice(1), { cwd: esm.cwd, encoding: "utf8" });
    check(
      `a launcher under a "type": "module" parent starts its seat: ${JSON.stringify(run.stderr)}`,
      run.status === 0 && run.stdout.startsWith("\x1b]0;esm-agent\x07") && readFileSync(join(esm.dir, "exit"), "utf8") === "0",
    );
    rmSync(esm.dir, { recursive: true, force: true });
  } finally {
    if (savedTmp === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = savedTmp;
    rmSync(esmRoot, { recursive: true, force: true });
  }
}

// A seat whose launcher cannot load has no pid and no exit file. Its pane is the only signal, so the
// seat must settle exited from the dead pane, not read "running" from its files. No timeout is used.
await withFakeZellij("exited", (_logPath, session) => {
  const handle = new ZellijRuntime(session).spawn(
    "unloadable-agent",
    { command: process.execPath, args: ["-e", "process.exit(0)"] },
    process.cwd(),
  );
  check("a seat whose launcher never loads reads as exited from its dead pane", handle.status() === "exited");
});

await withFakeZellij("missing-session", (logPath, session) => {
  let state = "error";
  try {
    state = zellij.paneState(session, "terminal_99");
  } catch {
    // Assert the absent-session contract below.
  }
  let closeSucceeded = true;
  try {
    zellij.closePane(session, "terminal_99");
  } catch {
    closeSucceeded = false;
  }
  const calls = readCalls(logPath);
  check(
    "missing session reads as dead-session and close is a no-op without attaching a client",
    state === "dead-session" && closeSucceeded && calls.every((args) => args[3] !== "list-clients"),
  );
});

await withFakeZellij("missing-session", (logPath, session) => {
  let refused = false;
  try {
    new ZellijRuntime(session, false).spawn("worker", { command: "sleep", args: ["600"] }, process.cwd());
  } catch (error) {
    refused = error instanceof Error && error.name === "SpawnRefused" && error.message.includes("COTAL_ZELLIJ_NO_CREATE_SESSION");
  }
  const calls = readCalls(logPath);
  check(
    "no-create runtime refuses a missing session without attaching, creating a tab, or creating a pane",
    refused && !calls.some((args) => args.includes("--create-background") || args[3] === "new-tab" || args[3] === "new-pane"),
  );
});

await withFakeZellij("missing-session", (logPath, session) => {
  const saved = process.env.COTAL_ZELLIJ_NO_CREATE_SESSION;
  process.env.COTAL_ZELLIJ_NO_CREATE_SESSION = "true";
  process.env.COTAL_ZELLIJ_SESSION = session;
  try {
    const runtime = zellijRuntimeProvider.create({ session: "unused-default" });
    let refused = false;
    try {
      runtime.spawn("worker", { command: "sleep", args: ["600"] }, process.cwd());
    } catch (error) {
      refused = error instanceof Error && error.name === "SpawnRefused";
    }
    check(
      "provider create honours COTAL_ZELLIJ_NO_CREATE_SESSION=true: no attach --create-background and spawn refuses",
      refused && !readCalls(logPath).some((args) => args.includes("--create-background")),
    );
  } finally {
    if (saved === undefined) delete process.env.COTAL_ZELLIJ_NO_CREATE_SESSION;
    else process.env.COTAL_ZELLIJ_NO_CREATE_SESSION = saved;
    delete process.env.COTAL_ZELLIJ_SESSION;
  }
});

await withFakeZellij("confirm", (logPath, session) => {
  const handle = new ZellijRuntime(session, false).spawn("worker", { command: "sleep", args: ["600"] }, process.cwd());
  handle.stop({ graceful: false });
  const calls = readCalls(logPath);
  check(
    "no-create runtime spawns into an existing session without creating it",
    calls.some((args) => args[3] === "new-tab" || args[3] === "new-pane") && !calls.some((args) => args.includes("--create-background")),
  );
});

await withFakeZellij("no-server", (_logPath, session) => {
  check("zellij's no-sessions answer reads as dead-session", zellij.paneState(session, "terminal_99") === "dead-session");
});

await withFakeZellij("probe-error", (_logPath, session) => {
  let threw = false;
  try {
    zellij.paneState(session, "terminal_99");
  } catch {
    threw = true;
  }
  const handleStatus = (() => {
    try {
      return zellij.paneState(session, "terminal_99");
    } catch {
      return "running";
    }
  })();
  check("a failed session probe throws instead of reading as exited", threw && handleStatus === "running");
});

check(
  "an EXITED (resurrectable) session is not live",
  !zellij.hasLiveSession("lane [Created 5s ago] (EXITED - attach to resurrect)\n", "lane") &&
    zellij.hasLiveSession("lane [Created 5s ago] \n", "lane"),
);

await withFakeZellij("bad-tabs", (_logPath, session) => {
  const tmp = mkdtempSync(join(tmpdir(), "cotal-zellij-tmp-"));
  const savedTmp = process.env.TMPDIR;
  process.env.TMPDIR = tmp;
  let spawnFailed = false;
  try {
    new ZellijRuntime(session).spawn("leak-agent", { command: "sleep", args: ["600"], env: { COTAL_CREDS: "secret" } }, process.cwd());
  } catch {
    spawnFailed = true;
  } finally {
    if (savedTmp === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = savedTmp;
  }
  const leaked = readdirSync(tmp).filter((entry) => entry.startsWith("cotal-zellij-launch-"));
  rmSync(tmp, { recursive: true, force: true });
  check("a failed tab probe leaves no private launcher payload", spawnFailed && leaked.length === 0);
});

await withFakeZellij("partial-tab", (logPath, session) => {
  let spawnFailed = false;
  try {
    new ZellijRuntime(session).spawn("partial-agent", { command: "sleep", args: ["600"] }, process.cwd());
  } catch {
    spawnFailed = true;
  }
  const calls = readCalls(logPath);
  check(
    "failed first-pane lookup closes the created tab",
    spawnFailed && calls.some((args) => args[3] === "close-tab" && args.includes("77")),
  );
});

await withFakeZellij("confirm", async (logPath, session) => {
  process.env.COTAL_ZELLIJ_TEST_SCREEN = "Continue?";
  const handle = new ZellijRuntime(session).spawn(
    "confirm-agent",
    { command: "sleep", args: ["600"], confirm: "Continue?" },
    process.cwd(),
  );
  const started = Date.now();
  // The end event: the watch reports `settled` once it has sent its final Enter. Correct code reaches
  // it right after the first Enter and makes no later poll. A duplicate Enter from a poll that runs
  // before `settled` is in the log by the time the wait ends, so the count below sees it.
  await waitForCalls(logPath, () => handle.confirmOutcome?.() !== undefined, 10_000);
  const calls = readCalls(logPath);
  const enters = calls.filter((args) => args[3] === "write" && args.includes("13")).length;
  handle.stop({ graceful: false });
  console.log(`  · confirm one-Enter cell waited ${Date.now() - started} ms for the settled event`);
  check(
    "confirm sends one Enter only after the pane displays the prompt",
    enters === 1 && calls.some((args) => args[3] === "dump-screen") && handle.confirmOutcome?.() === "confirmed",
    `enter writes=${enters} (want 1), dump-screen seen=${calls.some((args) => args[3] === "dump-screen")}, outcome=${String(handle.confirmOutcome?.())} (want confirmed), reason=${String(handle.confirmFailure?.())}`,
  );
});
await withFakeZellij("confirm", async (logPath, session) => {
  process.env.COTAL_ZELLIJ_TEST_SCREEN = "Choose config?";
  const handle = new ZellijRuntime(session).spawn(
    "confirm-agent",
    {
      command: "sleep",
      args: ["600"],
      confirm: "Continue?",
      confirmBefore: [{ prompt: "Choose config?", key: "Down" }],
    },
    process.cwd(),
  );
  await waitForCalls(logPath, (calls) => calls.some((args) => args[3] === "write" && args.includes("27") && args.includes("91") && args.includes("66")), 10_000);
  process.env.COTAL_ZELLIJ_TEST_SCREEN = "Continue?";
  await waitForCalls(logPath, (calls) => calls.some((args) => args[3] === "write" && args.includes("13")), 10_000);
  const calls = readCalls(logPath);
  handle.stop({ graceful: false });
  check(
    "confirm answers ordered choice with Down and then final prompt with Enter",
    calls.some((args) => args[3] === "write" && args.includes("27") && args.includes("91") && args.includes("66")) &&
      calls.some((args) => args[3] === "write" && args.includes("13")),
  );
});

await withFakeZellij("confirm", (logPath, session) => {
  let refused = false;
  try {
    new ZellijRuntime(session).spawn("confirm-agent", {
      command: "sleep", args: ["600"], confirmBefore: [{ prompt: "Choose config?", key: "Enter" }],
    }, process.cwd());
  } catch (error) {
    refused = error instanceof Error && error.name === "SpawnRefused";
  }
  check("startup choices without final confirm are refused before creating a tab", refused &&
    !readCalls(logPath).some((args) => args[3] === "new-tab"));
});
await withFakeZellij("slow-probe", (logPath, session) => {
  const started = Date.now();
  let failed = false;
  try {
    zellij.dumpScreen(session, "terminal_77", Date.now() + 1_000);
  } catch {
    failed = true;
  }
  const elapsed = Date.now() - started;
  check("a confirm screen read shares one deadline across its zellij calls", failed && elapsed < 1_500, { elapsed });
  check("a confirm screen read past its deadline starts no headless client",
    !readCalls(logPath).some((args) => args[0] === "attach"));
});
await withFakeZellij("spawn-count", (logPath, session) => {
  // A live read is one pane listing, one dump, and one pane listing after the dump: three zellij spawns. The
  // second listing drops a screen whose pane exited during the dump, since zellij would print its last screen.
  process.env.COTAL_ZELLIJ_TEST_SCREEN = "Continue?";
  zellij.dumpScreen(session, "terminal_77", Date.now() + 1_000);
  const calls = readCalls(logPath).map((args) => args[3]);
  check("a live confirm screen read spends three zellij spawns", calls.length === 3, `spawns=${calls.length} (want 3)`);
});
await withFakeZellij("exited", (logPath, session) => {
  // Real zellij prints a held, exited pane's last screen with rc 0. The read must see the exit first and dump nothing.
  const screen = zellij.dumpScreen(session, "terminal_99", Date.now() + 1_000);
  const dumps = readCalls(logPath).filter((args) => args[3] === "dump-screen").length;
  check("a stale screen of an exited pane is never read", screen === undefined && dumps === 0, `screen=${JSON.stringify(screen)} dumps=${dumps}`);
});
await withFakeZellij("exits-mid-read", (logPath, session) => {
  // The pane can exit between the pre-read listing and the dump; the dump must then be dropped.
  process.env.COTAL_ZELLIJ_TEST_SCREEN = "Continue?";
  const screen = zellij.dumpScreen(session, "terminal_77", Date.now() + 1_000);
  const calls = readCalls(logPath).map((args) => args[3]);
  check("a screen read is dropped when its pane exits during the dump", screen === undefined, `screen=${JSON.stringify(screen)} calls=${calls.join(",")}`);
});
await withFakeZellij("confirm", (logPath, session) => {
  // A hung zellij must not hold status() past its budget; a probe that times out reads running.
  const handle = new ZellijRuntime(session).spawn("hung-agent", { command: "sleep", args: ["600"] }, process.cwd());
  process.env.COTAL_ZELLIJ_TEST_MODE = "hung-probe";
  const before = readCalls(logPath).length;
  const started = Date.now();
  let status = "threw";
  try {
    status = handle.status();
  } catch {
    // The check below names a throw.
  }
  const elapsed = Date.now() - started;
  const probed = readCalls(logPath).slice(before).some((args) => args[0] === "list-sessions" || args[3] === "list-panes");
  process.env.COTAL_ZELLIJ_TEST_MODE = "confirm";
  handle.stop({ graceful: false });
  check("a hung zellij probe does not hold status past its budget", elapsed < 3_000 && status === "running", `elapsed=${elapsed} status=${status}`);
  check("a hung seat status reaches zellij before it reads running", probed);
});
await withFakeZellij("confirm", (logPath, session) => {
  // A live seat whose launcher wrote no pid or exit file reads running from its live pane, and never throws.
  const handle = new ZellijRuntime(session).spawn("live-agent", { command: "sleep", args: ["600"] }, process.cwd());
  const before = readCalls(logPath).length;
  let status = "threw";
  try {
    status = handle.status();
  } catch {
    // The check below names a throw.
  }
  const probed = readCalls(logPath).slice(before).some((args) => args[0] === "list-sessions" || args[3] === "list-panes");
  handle.stop({ graceful: false });
  check("a live seat with no pid or exit file reads running", status === "running", `status=${status}`);
  check("a live seat with no pid or exit file reads its pane during status", probed);
});
await withFakeZellij("dead-session", async (logPath, session) => {
  // A dead session makes the watch's read throw; the watch must settle failed with a reason, not throw out of confirm.
  process.env.COTAL_ZELLIJ_TEST_SCREEN = "Continue?";
  let spawnThrew = false;
  let handle: ZellijAgentHandle | undefined;
  try {
    handle = new ZellijRuntime(session).spawn("dead-agent", { command: "sleep", args: ["600"], confirm: "Continue?" }, process.cwd());
  } catch {
    spawnThrew = true;
  }
  let waitError = "";
  try {
    await waitForCalls(logPath, () => handle?.confirmOutcome?.() !== undefined, 10_000);
  } catch (error) {
    waitError = String(error);
  }
  const outcome = handle?.confirmOutcome?.();
  const reason = handle?.confirmFailure?.() ?? "";
  handle?.stop({ graceful: false });
  check("a dead session makes the watch settle failed, not throw out of confirm",
    !spawnThrew && waitError === "" && outcome === "failed" && reason.includes("dead-session"),
    `spawnThrew=${spawnThrew} waitError=${JSON.stringify(waitError)} outcome=${String(outcome)} reason=${JSON.stringify(reason)}`);
});

await withFakeZellij("session-not-found", (_logPath, session) => {
  // A session that dies between its listing and a pane read answers with zellij's own not-found text.
  let message = "";
  try {
    zellij.dumpScreen(session, "terminal_77", Date.now() + 1_000);
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  check("a session that vanishes mid-read throws dead-session, not zellij's raw error", message.includes("dead-session"), `message=${JSON.stringify(message)}`);
});

await withFakeZellij("vanishes-in-dump", (_logPath, session) => {
  // The pane is live before the dump and gone when zellij fails the dump: that is no screen, not an error.
  let screen: string | undefined = "unset";
  let thrown = "";
  try {
    screen = zellij.dumpScreen(session, "terminal_77", Date.now() + 1_000);
  } catch (error) {
    thrown = error instanceof Error ? error.message : String(error);
  }
  check("a pane that vanishes during its dump reads as no screen, not an error", thrown === "" && screen === undefined, `screen=${JSON.stringify(screen)} thrown=${JSON.stringify(thrown)}`);
});

await withFakeZellij("probe-fails-then-exited", (_logPath, session) => {
  // A failed probe names its pane on stderr and the seat still reads running.
  const launcher = privateLauncher({ command: process.execPath, args: ["-e", "0"] }, process.cwd(), "probe-agent");
  const lines: string[] = [];
  const savedError = console.error;
  console.error = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  let state = "threw";
  try {
    state = seatState(launcher.dir, session, "terminal_99");
  } catch {
    // The check below names a throw.
  } finally {
    console.error = savedError;
    rmSync(launcher.dir, { recursive: true, force: true });
  }
  check(
    "a failed seat probe reads running and writes a stderr line naming its pane",
    state === "running" && lines.some((line) => line.includes("could not read pane terminal_99")),
    `state=${state} lines=${JSON.stringify(lines)}`,
  );
});

await withFakeZellij("probe-fails-then-exited", async (_logPath, session) => {
  // Every probe fails for a long stretch. The wait must reject on its probe bound rather than poll on.
  const launcher = privateLauncher({ command: process.execPath, args: ["-e", "0"] }, process.cwd(), "probe-agent");
  const started = Date.now();
  let outcome = "resolved";
  let reason = "";
  try {
    await waitForSeatExit(launcher.dir, session, "terminal_99", 0, 3);
  } catch (error) {
    outcome = "rejected";
    reason = error instanceof Error ? error.message : String(error);
  } finally {
    rmSync(launcher.dir, { recursive: true, force: true });
  }
  const elapsed = Date.now() - started;
  check(
    "a seat wait whose probes keep failing rejects with a probe error within its bound",
    outcome === "rejected" && elapsed < 3_000 && reason.includes("probe"),
    `outcome=${outcome} elapsed=${elapsed} reason=${JSON.stringify(reason)}`,
  );
});
// script(1) runs its command through the login shell, so a stand-in client keeps the fake on PATH.
const fakeScript = (bin: string): string => {
  const path = join(bin, "script");
  writeFileSync(path, `#!/bin/sh\necho $$ >> "$COTAL_ZELLIJ_TEST_LOG.script-pids"\necho script >> "$COTAL_ZELLIJ_TEST_LOG"\nsleep 10\n`);
  chmodSync(path, 0o755);
  return path;
};
// The driver reads its deadline from Date.now, so a test clock ties expiry to a logged event, not to runner speed.
// Returns the message `run` threw, or undefined when it did not throw.
const realNow = Date.now;
const thrownWithClock = (now: () => number, run: () => void): string | undefined => {
  Date.now = now;
  try {
    run();
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  } finally {
    Date.now = realNow;
  }
};
await withFakeZellij("slow-client", (logPath, session) => {
  process.env.COTAL_ZELLIJ_SCRIPT = fakeScript(dirname(logPath));
  const start = realNow();
  const deadline = start + 30_000;
  let probing: number | undefined;
  // The session probe gets the whole budget; the 600 ms client probe then gets only the last 300 ms.
  const clock = (): number => {
    if (probing === undefined && existsSync(logPath) && readFileSync(logPath, "utf8").includes("list-sessions")) probing = realNow();
    return probing === undefined ? start : deadline - 300 + (realNow() - probing);
  };
  const refusal = thrownWithClock(clock, () => zellij.ensureClient(session, deadline)) ?? "";
  delete process.env.COTAL_ZELLIJ_SCRIPT;
  check("a deadline that expires during the client probe starts no headless client",
    refusal.includes("deadline passed before a client could start") && !readFileSync(logPath, "utf8").includes("script"), refusal);
});
await withFakeZellij("no-client", (logPath, session) => {
  const stand = fakeGroupScript(dirname(logPath));
  process.env.COTAL_ZELLIJ_SCRIPT = stand;
  // Track the direct child and its child so cleanup works without procfs.
  const scriptPids = (): { pids: number[]; reason?: string } => {
    let raw: string;
    try {
      raw = readFileSync(`${logPath}.script-pids`, "utf8").trim();
    } catch (error) {
      return { pids: [], reason: `cannot read script PID file: ${error instanceof Error ? error.message : String(error)}` };
    }
    const values = raw.split("\n").filter(Boolean);
    const pids = values.map(Number);
    if (values.length !== 1 || pids.some((pid) => !Number.isSafeInteger(pid) || pid < 1))
      return { pids: pids.filter((pid) => Number.isSafeInteger(pid) && pid > 0), reason: "script PID file has no single valid PID" };
    return { pids: alive(pids[0] ?? 0) ? pids : [] };
  };
  const started = (): boolean => existsSync(logPath) && readFileSync(logPath, "utf8").split("\n").includes("script");
  const start = realNow();
  const bound = start + 30_000;
  // Time stands still until the stand-in has logged; the real-time cap fails the check if it never does.
  const clock = (): number => started() || realNow() >= bound ? bound : start;
  const failed = thrownWithClock(clock, () => zellij.ensureClient(session, bound)) !== undefined;
  const deadline = Date.now() + 2_000;
  let current = scriptPids();
  let childState = readChildren(logPath, true);
  while ((current.pids.some(alive) || childState.pids.some(alive)) && Date.now() < deadline) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    current = scriptPids();
    childState = readChildren(logPath, true);
  }
  delete process.env.COTAL_ZELLIJ_SCRIPT;
  const leftover = scriptPids();
  const leftoverChildren = readChildren(logPath, true);
  const reason = leftover.reason ?? leftoverChildren.reason;
  const survivors = [...leftover.pids, ...leftoverChildren.pids.filter(alive)];
  if (reason !== undefined || survivors.length > 0) {
    for (const pid of new Set(survivors)) {
      try { process.kill(pid, "SIGKILL"); } catch {}
    }
  }
  check("a bounded attach that never sees a client kills the script client it started",
    failed && started() && survivors.length === 0 && reason === undefined,
    `failed=${failed} script=${started()} pids=${JSON.stringify(survivors)}${reason === undefined ? "" : ` reason=${reason}`}`);
});
await withFakeZellij("clients-error", (logPath, session) => {
  process.env.COTAL_ZELLIJ_SCRIPT = fakeScript(dirname(logPath));
  let failed = false;
  try {
    zellij.ensureClient(session, Date.now() + 400);
  } catch {
    failed = true;
  }
  delete process.env.COTAL_ZELLIJ_SCRIPT;
  check("a failed client listing starts no headless client",
    failed && !readFileSync(logPath, "utf8").includes("script"));
});
await withFakeZellij("clients-flaky", (logPath, session) => {
  let ok = true;
  try {
    zellij.ensureClient(session);
  } catch {
    ok = false;
  }
  check("an unbounded caller recovers from one failed client listing",
    ok && readCalls(logPath).filter((args) => args[3] === "list-clients").length >= 2);
});
// The stand-in forks a descendant like script(1) forks zellij, so group cleanup is observable.
function fakeGroupScript(bin: string): string {
  const path = join(bin, "script");
  writeFileSync(path, `#!/bin/sh\necho $$ >> "$COTAL_ZELLIJ_TEST_LOG.script-pids"\nsleep 30 &\necho $! >> "$COTAL_ZELLIJ_TEST_LOG.children"\necho script >> "$COTAL_ZELLIJ_TEST_LOG"\nwait\n`);
  chmodSync(path, 0o755);
  return path;
}
function alive(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid < 1) return true;
  try {
    process.kill(pid, 0);
  } catch (error) {
    return !(error instanceof Error && "code" in error && error.code === "ESRCH");
  }
  const state = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" });
  const status = state.stdout.trim();
  if (state.error !== undefined || state.status !== 0 || status === "") {
    try {
      process.kill(pid, 0);
    } catch (error) {
      return !(error instanceof Error && "code" in error && error.code === "ESRCH");
    }
    return true;
  }
  return !status.startsWith("Z");
}
function readChildren(logPath: string, required = false): { pids: number[]; reason?: string } {
  let raw: string;
  try {
    raw = readFileSync(`${logPath}.children`, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT" && !required) return { pids: [] };
    return { pids: [], reason: `cannot read child PID file: ${error instanceof Error ? error.message : String(error)}` };
  }
  const values = raw.split("\n").filter(Boolean);
  const pids = values.map(Number);
  if ((required && values.length !== 1) || pids.some((pid) => !Number.isSafeInteger(pid) || pid < 1)) {
    return {
      pids: pids.filter((pid) => Number.isSafeInteger(pid) && pid > 0),
      reason: values.length === 0 ? "child PID file has no PID" : "child PID file has an invalid PID",
    };
  }
  return { pids };
}
function children(logPath: string): number[] { return readChildren(logPath).pids; }
function waitGone(pids: number[]): number[] {
  const until = Date.now() + 2_000;
  while (pids.some(alive) && Date.now() < until) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  return pids.filter(alive);
}
const headlessCount = (logPath: string): number => readFileSync(logPath, "utf8").split("\n").filter((line) => line === "script").length;
// These cells model clients through /proc; on a host without it the driver falls back to its own groups.
const procfs = existsSync("/proc/self/cmdline");
if (!procfs) console.log("  ✓ skipped /proc headless-client scenarios (no /proc on this platform)");
if (procfs) await withFakeZellij("handoff", (logPath, session) => {
  process.env.COTAL_ZELLIJ_SCRIPT = fakeGroupScript(dirname(logPath));
  zellij.ensureClient(session, Date.now() + 2_000);
  const first = children(logPath);
  writeFileSync(`${logPath}.clients`, "1");
  zellij.ensureClient(session, Date.now() + 2_000);
  const left = waitGone(first);
  delete process.env.COTAL_ZELLIJ_SCRIPT;
  for (const pid of left) process.kill(pid, "SIGKILL");
  check("the headless client and its descendants exit once a real client attaches",
    first.length === 1 && left.length === 0 && headlessCount(logPath) === 1, { first, left });
});
if (procfs) await withFakeZellij("handoff", (logPath, session) => {
  process.env.COTAL_ZELLIJ_SCRIPT = fakeGroupScript(dirname(logPath));
  zellij.ensureClient(session, Date.now() + 2_000);
  const first = children(logPath);
  // The real client leaves between the listing that saw it and the re-check after handoff.
  writeFileSync(`${logPath}.clients`, "1");
  writeFileSync(`${logPath}.clients.leave`, "");
  let ok = true;
  try {
    zellij.ensureClient(session, Date.now() + 2_000);
  } catch {
    ok = false;
  }
  const all = children(logPath);
  waitGone(first);
  const live = all.filter(alive);
  delete process.env.COTAL_ZELLIJ_SCRIPT;
  for (const pid of live) process.kill(pid, "SIGKILL");
  check("a real client leaving during handoff leaves the session with a headless client",
    ok && headlessCount(logPath) === 2 && live.length === 1, { all, live });
});
if (procfs) await withFakeZellij("handoff", (logPath, session) => {
  const stand = fakeGroupScript(dirname(logPath));
  // Two survivors of earlier manager processes, unknown to this one.
  const survivors = [0, 1].map(() => {
    const child = spawn(stand, zellij.scriptAttachArgs(session), { detached: true, stdio: "ignore", env: process.env });
    child.unref();
    return child.pid as number;
  });
  const until = Date.now() + 2_000;
  while (children(logPath).length < 2 && Date.now() < until) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  process.env.COTAL_ZELLIJ_SCRIPT = stand;
  zellij.ensureClient(session, Date.now() + 2_000);
  const all = [...survivors, ...children(logPath)];
  // One survivor group (wrapper plus its descendant) stays; the other is stopped.
  const kept = waitGone(all);
  writeFileSync(`${logPath}.clients`, "1");
  zellij.ensureClient(session, Date.now() + 2_000);
  const left = waitGone(all);
  delete process.env.COTAL_ZELLIJ_SCRIPT;
  for (const pid of left) process.kill(pid, "SIGKILL");
  check("extra headless clients from earlier managers are stopped, and the last one leaves after a real client attaches",
    kept.length === 2 && left.length === 0 && headlessCount(logPath) === 2, { kept, left });
});
if (procfs) await withFakeZellij("handoff", (logPath, session) => {
  const stand = fakeGroupScript(dirname(logPath));
  // A headless client from an earlier manager that never connected: replace it, never add a second.
  const stale = spawn(stand, zellij.scriptAttachArgs(session), { detached: true, stdio: "ignore", env: process.env });
  stale.unref();
  writeFileSync(`${logPath}.unattached`, String(stale.pid));
  const until = Date.now() + 2_000;
  while (children(logPath).length < 1 && Date.now() < until) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  process.env.COTAL_ZELLIJ_SCRIPT = stand;
  zellij.ensureClient(session, Date.now() + 2_000);
  const staleGroup = [stale.pid as number, ...children(logPath).slice(0, 1)];
  const staleLeft = waitGone(staleGroup);
  const live = children(logPath).filter(alive);
  delete process.env.COTAL_ZELLIJ_SCRIPT;
  for (const pid of [...staleLeft, ...live]) process.kill(pid, "SIGKILL");
  check("an unattached headless client is replaced, not joined by a second one",
    staleLeft.length === 0 && live.length === 1 && headlessCount(logPath) === 2, { staleLeft, live });
});
if (procfs) await withFakeZellij("handoff", (logPath, session) => {
  const stand = fakeGroupScript(dirname(logPath));
  // One real client plus a survivor that has not connected: the listing cannot tell which client
  // is which, so it stays until it attaches, and the next call then stops it.
  const stale = spawn(stand, zellij.scriptAttachArgs(session), { detached: true, stdio: "ignore", env: process.env });
  stale.unref();
  writeFileSync(`${logPath}.unattached`, String(stale.pid));
  writeFileSync(`${logPath}.clients`, "1");
  const until = Date.now() + 2_000;
  while (children(logPath).length < 1 && Date.now() < until) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  process.env.COTAL_ZELLIJ_SCRIPT = stand;
  const group = [stale.pid as number, ...children(logPath)];
  zellij.ensureClient(session, Date.now() + 2_000);
  const keptWhileUnattached = group.filter(alive).length;
  writeFileSync(`${logPath}.unattached`, "");
  zellij.ensureClient(session, Date.now() + 2_000);
  const left = waitGone(group);
  delete process.env.COTAL_ZELLIJ_SCRIPT;
  for (const pid of left) process.kill(pid, "SIGKILL");
  check("a survivor beside a real client is stopped once it attaches, and none is started",
    keptWhileUnattached === 2 && left.length === 0 && headlessCount(logPath) === 1, { keptWhileUnattached, left });
});
await withFakeZellij("confirm", (logPath, session) => {
  let refused = false;
  try {
    new ZellijRuntime(session).spawn("confirm-agent", { command: "sleep", args: ["600"], confirm: "" }, process.cwd());
  } catch (error) {
    refused = error instanceof Error && error.name === "SpawnRefused";
  }
  check("a blank final confirm is refused before creating a tab", refused &&
    !readCalls(logPath).some((args) => args[3] === "new-tab"));
});
await withFakeZellij("unavailable", (logPath, session) => {
  let refused = false;
  try {
    new ZellijRuntime(session).spawn("worker", { command: "sleep", args: ["600"] }, process.cwd());
  } catch (error) {
    refused = error instanceof Error && error.name === "SpawnRefused";
  }
  check("unavailable Zellij fails with SpawnRefused", refused && readCalls(logPath).length === 1);
});


await withFakeZellij("dropped-pane", (logPath, session) => {
  const id = zellij.createPane(session, "77", "/work", "exec agent", { stacked: true });
  const typed = readCalls(logPath).filter((args) => args[3] === "write-chars");
  check(
    "a placed pane zellij never adds is replaced by an unplaced pane that gets the launch line",
    id === "terminal_78" && typed.length === 1 && typed[0].includes("terminal_78"),
  );
});

console.log(`ZELLIJ PACKAGE TESTS: ${checks} tests executed`);
if (failures.length > 0) throw new Error(`${failures.length} regression checks failed: ${failures.join(", ")}`);
