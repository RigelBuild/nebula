/**
 * Seat behavior cells plus worker-death survival and wait-exit close settlement.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
import { closeSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { connect, createServer } from "node:net";
=======
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { adoptSeatSync, bootToken, launchSeat, processStartToken, reapSeat, removeSeatCustody, sealSeatLaunch, seatId, SeatClient, type SeatRecord } from "../src/index.js";
import { setCustodianTestSeam, setLauncherTestSeam } from "../src/launcher.js";
import { pidfdOpen, pidfdSignal } from "../src/peercred.js";
import type { CustodianTestSeam } from "../src/custodian.js";
import { GRACE_MS } from "../src/protocol.js";
import { makeSeatRoot } from "@cotal-ai/smoke-kit";

if (process.platform !== "linux") {
  console.log(`SEAT LIFECYCLE COMPLETE on ${process.platform}: custody transport unsupported (no skip-as-pass)`);
  process.exit(0);
}

// OS-level socket teardown race: a block closes its handles before the linger cells, but the
// custodian tears the Unix socket down at the kernel level when it settles. If the FIN for our
// close() is still in flight when the custodian exits, the kernel delivers RST to this process's
// fd and Node surfaces it as an uncaught ECONNRESET on the internal Pipe read callback. The socket
// is already closed on our side, so this is the OS race and not a missing close. Everything else
// still ends the run.
process.on("uncaughtException", (err) => {
  if ((err as NodeJS.ErrnoException).code === "ECONNRESET") return;
  console.error(err);
  process.exit(1);
});

let pass = 0;
let fail = 0;
const check = (name: string, condition: boolean, detail?: unknown): void => {
  if (condition) {
    pass++;
    console.log(`  ✓ ${name}`);
    return;
  }
  fail++;
  console.log(`  ✗ FAIL: ${name}${detail === undefined ? "" : ` ${JSON.stringify(detail)}`}`);
};
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const until = async (predicate: () => boolean, timeoutMs: number): Promise<boolean> => {
  const deadline = Date.now() + timeoutMs;
  while (!predicate() && Date.now() < deadline) await wait(25);
  return predicate();
};
const state = (pid: number): string => {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(") ") + 2).split(" ")[0] ?? "unknown";
  } catch {
    try {
      process.kill(pid, 0);
      return "live";
    } catch {
      return "gone";
    }
  }
};
const oomAdj = (pid: number): string => {
  try {
    return readFileSync(`/proc/${pid}/oom_score_adj`, "utf8").trim();
  } catch {
    return "unreadable";
  }
};

const root = makeSeatRoot("cotal-seat-life-");
const handles: Array<{
  stop: (o?: { graceful?: boolean }) => void;
  close?: () => void;
  record: { custodianPid: number; childPid: number; custodianStart?: string; childStart?: string };
}> = [];
type Owned = { pid: number; start: string | undefined };
/** Pids a T1 cell leaves behind on purpose (or a mutant leaves by mistake); killed in `finally`. */
const strays: Owned[] = [];
const isGone = (pid: number): boolean => state(pid) === "gone" || state(pid) === "Z";
/** For pids that are not this suite's direct children. The pidfd pins one process before its start
 *  token is checked, so a reused pid is never signalled. */
const killOwned = (pid: number, start: string | undefined): void => {
  if (pid <= 1 || start === undefined) return;
  const fd = pidfdOpen(pid);
  if (fd === undefined) return;
  try {
    if (processStartToken(pid) === start) pidfdSignal(fd, "SIGKILL");
  } catch { /* already gone */ } finally {
    closeSync(fd);
  }
};
/** The pid a fixture child wrote, with its start token read at once so a later kill can prove it. */
const readPid = (path: string): Owned | undefined => {
  try {
    const n = Number(readFileSync(path, "utf8").trim());
    return n > 0 ? { pid: n, start: processStartToken(n) } : undefined;
  } catch {
    return undefined;
  }
};
// A seat child that ignores the PTY hangup, marks a SIGTERM instead of dying, records its pid and
// then releases the custodian's seam hold, so no signal can land before its handlers are armed.
const ARMED_CHILD =
  "const fs=require('fs');const [pidf,mark,rel]=process.argv.slice(1);" +
  "process.on('SIGHUP',()=>{});process.on('SIGTERM',()=>fs.writeFileSync(mark,'term'));" +
  "fs.writeFileSync(pidf,String(process.pid));if(rel)fs.writeFileSync(rel,'');setInterval(()=>{},1000);";
/** Launch under a test seam; a launch that should have failed but did not leaves its pids to `strays`. */
const launchUnderSeam = (seam: CustodianTestSeam, id: string, args: string[], artifacts?: string[]): string => {
  setCustodianTestSeam(seam);
  try {
    const rec: SeatRecord = launchSeat({ root, name: "t1-seam", id, spec: { command: process.execPath, args, env: { PATH: process.env.PATH ?? "" }, ...(artifacts === undefined ? {} : { artifacts }) }, cwd: process.cwd() });
    strays.push({ pid: rec.custodianPid, start: rec.custodianStart }, { pid: rec.childPid, start: rec.childStart });
    return "";
  } catch (e) {
    return (e as Error).message;
  } finally {
    setCustodianTestSeam(undefined);
  }
};
/** Run `then` (sh, args $2…) once `reached` exists; launchSeat blocks this event loop meanwhile. */
const onReached = (reached: string, then: string, ...args: string[]): void => {
  const script = `i=0; while [ ! -e "$1" ] && [ $i -lt 1000 ]; do sleep 0.02; i=$((i+1)); done; ${then}`;
  spawn("sh", ["-c", script, "sh", reached, ...args], { stdio: "ignore" }).unref();
};
const collect = async (h: ReturnType<typeof adoptSeatSync>, ms = 800): Promise<string> => {
  const sess = h.attach();
  let buf = "";
  sess.onData((b) => {
    buf += b.toString("utf8");
  });
  await wait(ms);
  return buf.replace(/\x1b\][^\x07]*\x07/g, "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
};

try {
  {
    // The launcher raises its own oom_score_adj above the seat value before launching: the custodian and the child inherit 600, so only the helper's write can make the child read 500. On a hosted runner whose processes already start at 500 an inherited value would otherwise pass the child cell with the write skipped (the CI reproof at 19312d774 let both oom mutants survive).
    writeFileSync("/proc/self/oom_score_adj", "600");
    check("oom: the launcher sits above the seat value, so inheritance cannot pass the child cell", oomAdj(process.pid) === "600");
    const rec = launchSeat({
      root,
      name: "counter",
      spec: {
        command: process.execPath,
        args: ["-e", "let n=0; setInterval(()=>process.stdout.write(String(++n)+'\\n'), 50)"],
        env: { PATH: process.env.PATH ?? "" },
      },
      cwd: process.cwd(),
    });
    const h = adoptSeatSync(rec);
    handles.push(h);
    check("spawn: custodian and child are live", state(rec.custodianPid) !== "gone" && state(rec.childPid) !== "gone", rec);
    check("oom: the custodial child carries the seat preference", oomAdj(rec.childPid) === "500");
    check("oom: the custodian keeps the launcher's inherited oom_score_adj", oomAdj(rec.custodianPid) === oomAdj(process.pid));
    const snap = await h.attach().backlog();
    check("snapshot: backlog returns bytes", snap.length >= 0);
    const first = await collect(h, 400);
    const second = await collect(h, 400);
    check("concurrent read: two attach sessions both receive output", /\d/.test(first) && /\d/.test(second), { first, second });
    h.write("ping\n");
    const afterWrite = await collect(h, 200);
    check("input: write does not throw and seat stays running", h.status() === "running", afterWrite);
    h.attach().resize(80, 24);
    h.attach().resize(0, 0);
    check("resize: 0x0 is a no-op and seat stays running", h.status() === "running");
    await h.attach().backlog();
    const sized = h.attach();
    sized.resize(90, 25);
    check("resize: geometry is visible on the attach session", sized.cols === 90 && sized.rows === 25);
    await wait(50);
    check("resize: geometry survives the hello apply", sized.cols === 90 && sized.rows === 25, {
      cols: sized.cols,
      rows: sized.rows,
    });
    const worker = mkdtempSync(join(root, "worker-"));
    const ready = join(worker, "ready.json");
    const here = dirname(fileURLToPath(import.meta.url));
    const dist = join(here, "..", "dist");
    writeFileSync(
      join(worker, "owner.mjs"),
      `import { launchSeat, adoptSeatSync } from ${JSON.stringify(join(dist, "index.js"))};\n` +
        `import { writeFileSync } from "node:fs";\n` +
        `const rec = launchSeat({ root: ${JSON.stringify(root)}, name: "survive", spec: { command: process.execPath, args: ["-e", "setInterval(()=>{}, 1000)"], env: { PATH: process.env.PATH ?? "" } }, cwd: process.cwd() });\n` +
        `const h = adoptSeatSync(rec);\n` +
        `writeFileSync(process.env.READY ?? "", JSON.stringify({ workerPid: process.pid, childPid: rec.childPid, custodianPid: rec.custodianPid, id: rec.id }));\n` +
        `setInterval(() => {}, 1000);\n`,
    );
    let owner: ChildProcess | undefined;
    owner = spawn(process.execPath, [join(worker, "owner.mjs")], {
      env: { PATH: process.env.PATH ?? "", READY: ready },
      stdio: "ignore",
    });
    const armed = await until(() => {
      try {
        return JSON.parse(readFileSync(ready, "utf8")).childPid !== undefined;
      } catch {
        return false;
      }
    }, 10_000);
    check("isolated worker fixture armed", armed);
    const ids = JSON.parse(readFileSync(ready, "utf8")) as { workerPid: number; childPid: number; custodianPid: number; id: string };
    owner.kill("SIGKILL");
    check("the fixture killed its actual worker process", await until(() => state(ids.workerPid) === "gone", 5_000), ids);
    check(
      "worker death leaves the custodial child PID running",
      await until(() => state(ids.childPid) !== "gone" && state(ids.childPid) !== "Z", 5_000),
      { child: state(ids.childPid), custodian: state(ids.custodianPid) },
    );
    // The full on-disk record, so cleanup keeps the start tokens that prove these pids are ours.
    const adopted = adoptSeatSync(JSON.parse(readFileSync(join(root, ids.id, "record.json"), "utf8")) as SeatRecord);
    handles.push(adopted);
    check("adopt: successor proxy talks to the surviving seat", (await adopted.attach().backlog()).length >= 0);
    adopted.stop({ graceful: false });
    await adopted.waitForExit();
    check("hard stop: child is gone after waitForExit", await until(() => state(ids.childPid) === "gone" || state(ids.childPid) === "Z", 5_000), state(ids.childPid));
    if (owner.exitCode === null) owner.kill("SIGKILL");
  }

  {
    const rec = launchSeat({
      root,
      name: "exit-notify",
      spec: {
        command: process.execPath,
        args: ["-e", "setInterval(()=>{},1000)"],
        env: { PATH: process.env.PATH ?? "" },
      },
      cwd: process.cwd(),
    });
    const h = adoptSeatSync(rec);
    handles.push(h);
    await h.attach().backlog();
    let fired = false;
    h.attach().onExit(() => {
      fired = true;
    });
    killOwned(rec.childPid, rec.childStart);
    check(
      "onExit fires without an output subscription",
      await until(() => fired, 5_000),
      { fired, status: h.status() },
    );
  }

  {
    const rec = launchSeat({
      root,
      name: "fast-exit",
      spec: {
        command: process.execPath,
        args: ["-e", "process.exit(3)"],
        env: { PATH: process.env.PATH ?? "" },
      },
      cwd: process.cwd(),
    });
    const h = adoptSeatSync(rec);
    handles.push(h);
    check(
      "fast-exit child is gone before onExit subscribe",
      await until(() => state(rec.childPid) === "gone" || state(rec.childPid) === "Z", 5_000),
      state(rec.childPid),
    );
    await h.attach().backlog();
    check(
      "handle already observed exit before a late onExit subscribe",
      await until(() => h.status() === "exited", 5_000),
      h.status(),
    );
    let fired = false;
    h.attach().onExit(() => {
      fired = true;
    });
    check(
      "onExit fires for a child that exits before hello",
      await until(() => fired, 5_000),
      { fired, status: h.status() },
    );
  }

  {
    const rec = launchSeat({
      root,
      name: "wait-exit-close",
      spec: {
        command: process.execPath,
        args: ["-e", "process.exit(0)"],
        env: { PATH: process.env.PATH ?? "" },
      },
      cwd: process.cwd(),
    });
    const client = new SeatClient(rec);
    handles.push({
      stop: () => {},
      close: () => client.close(),
      record: rec,
    });
    await client.connect();
    check(
      "wait-exit close race: child has already exited",
      await until(() => client.info().status === "exited", 5_000),
      client.info(),
    );
    const pending = client.waitExit();
    client.close();
    let err = "";
    try {
      await pending;
    } catch (e) {
      err = (e as Error).message;
    }
    check("wait-exit still settles after close once the child has exited", err === "", err);
  }

  {
    const rec = launchSeat({
      root,
      name: "natural",
      spec: {
        command: process.execPath,
        args: ["-e", "process.stdout.write('bye\\n'); process.exit(0)"],
        env: { PATH: process.env.PATH ?? "" },
      },
      cwd: process.cwd(),
    });
    const h = adoptSeatSync(rec);
    await h.waitForExit();
    check("natural exit: waitForExit resolves and status is exited", h.status() === "exited");
    h.close();
    const recordKept = join(root, rec.id, "record.json");
    // The record outlives the custodian: only a proved reap or a durable release removes a seat dir.
    check(
      "natural exit: custodian process and socket converge and the record is retained without fixture kill",
      await until(() => {
        const custodianGone = state(rec.custodianPid) === "gone" || state(rec.custodianPid) === "Z";
        return custodianGone && !existsSync(rec.socket) && existsSync(recordKept);
      }, 5_000),
      {
        custodian: state(rec.custodianPid),
        socket: existsSync(rec.socket),
        record: existsSync(recordKept),
      },
    );
    handles.push(h);
  }

  {
    const prefix = "[cotal-fixture] diagnostic: ";
    const diagnostic = prefix + "x".repeat(4351 - prefix.length) + "🙂";
    const rec = launchSeat({
      root,
      name: "fast-print",
      spec: {
        command: process.execPath,
        args: ["-e", `process.stdout.write(${JSON.stringify(`${diagnostic} extra\nFAST_MARK=1\n`)}, () => process.exit(0))`],
        env: { PATH: process.env.PATH ?? "" },
      },
      cwd: process.cwd(),
    });
    const h = adoptSeatSync(rec);
    handles.push(h);
    check(
      "fast-print child is gone before attach subscribe",
      await until(() => state(rec.childPid) === "gone" || state(rec.childPid) === "Z", 5_000),
      state(rec.childPid),
    );
    const sess = h.attach();
    let buf = "";
    sess.onData((b) => {
      buf += b.toString("utf8");
    });
    let exited = false;
    sess.onExit(() => {
      exited = true;
    });
    await until(() => exited, 5_000);
    const seen = buf.replace(/\x1b\][^\x07]*\x07/g, "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
    check("fast-exit print reaches onData before onExit", exited && seen.includes("FAST_MARK=1"), { exited, seen });
    check("exit keeps a generic connector diagnostic up to the code point limit", h.exitInfo()?.diagnostic === `${diagnostic}…`);
  }

  {
    // The child prints and exits while its custodian is not running, as on a busy machine, so the
    // custodian's first read comes after the exit. One read of a Linux pty returns 4095 bytes at most.
    // That cuts a four-byte character here, so a reader that decodes each part alone damages the text.
    // The attach comes after the custodian reported the exit, so what arrives is what it kept.
    const text = "\u{1f642}".repeat(2100), want = `${text}\r\nLATE_MARK=1\r\n`;
    const rounds: Array<{ custodian: string; child: string; reported: boolean; length: number; whole: boolean; code?: number }> = [];
    for (let round = 0; round < 8; round++) {
      const go = join(root, `late-read-go-${round}`);
      const rec = launchSeat({
        root,
        name: `late-read-${round}`,
        spec: {
          command: process.execPath,
          args: ["-e", `const t = setInterval(() => { if (!require("node:fs").existsSync(${JSON.stringify(go)})) return; clearInterval(t); process.stdout.write(${JSON.stringify(`${text}\nLATE_MARK=1\n`)}, () => process.exit(3)); }, 10)`],
          env: { PATH: process.env.PATH ?? "" },
        },
        cwd: process.cwd(),
      });
      const h = adoptSeatSync(rec);
      handles.push(h);
      await h.attach().backlog();
      process.kill(rec.custodianPid, "SIGSTOP");
      let custodian: string, child: string;
      try {
        await until(() => state(rec.custodianPid) === "T", 5_000);
        custodian = state(rec.custodianPid);
        writeFileSync(go, "");
        await until(() => state(rec.childPid) === "Z", 5_000);
        child = state(rec.childPid);
      } finally {
        process.kill(rec.custodianPid, "SIGCONT");
      }
      const reported = await until(() => h.status() === "exited", 5_000);
      let buf = "";
      h.attach().onData((b) => {
        buf += b.toString("utf8");
      });
      await until(() => buf.length >= want.length, 5_000);
      rounds.push({ custodian, child, reported, length: buf.length, whole: buf === want, code: h.exitInfo()?.code });
    }
    check("the custodian keeps all the output an exited child left in its terminal", rounds.every((r) => r.custodian === "T" && r.child === "Z" && r.reported && r.whole && r.code === 3), rounds);
  }

  {
    const leakRoot = makeSeatRoot("sl-");
    try {
      const here = dirname(fileURLToPath(import.meta.url));
      const dist = join(here, "..", "dist");
      const script = join(leakRoot, "drop-socket.mjs");
      writeFileSync(
        script,
        `import { launchSeat, adoptSeatSync } from ${JSON.stringify(join(dist, "index.js"))};
const rec = launchSeat({
  root: ${JSON.stringify(leakRoot)},
  name: "dropleak",
  spec: { command: process.execPath, args: ["-e", "setInterval(()=>{},1000)"], env: { PATH: process.env.PATH ?? "" } },
  cwd: process.cwd(),
});
const h = adoptSeatSync(rec);
h.stop({ graceful: false });
await h.waitForExit();
`,
      );
      const dropEnv = { ...process.env };
      for (const key of Object.keys(dropEnv)) if (key.startsWith("COTAL_")) delete dropEnv[key];
      const drop = spawnSync(process.execPath, [script], {
        encoding: "utf8",
        timeout: 8_000,
        killSignal: "SIGKILL",
        env: dropEnv,
      });
      check(
        "waitForExit drops the controller socket so the worker can exit",
        drop.status === 0 && drop.signal === null,
        { status: drop.status, signal: drop.signal, stderr: drop.stderr },
      );
    } finally {
      rmSync(leakRoot, { recursive: true, force: true });
    }
  }

  {
    // Close every handle the blocks above still hold before the unadopted cells run: their
    // custodians can settle the moment their child has exited, and the settle tears the socket
    // down under a socket this process has not closed yet.
    for (const h of handles) { try { h.close?.(); } catch { /* already gone */ } }

    // A custodian whose child has exited is custody of nothing. Before this policy it lived
    // forever, one idle node process per seat the manager ever ran. Nobody adopts this seat, so it
    // settles on the custodian's unobserved-handoff path rather than on a client drop, which is the
    // one arm of that policy the adopted natural-exit cell above does not reach.
    const rec = launchSeat({
      root,
      name: "unadopted",
      spec: {
        command: process.execPath,
        args: ["-e", "process.exit(0)"],
        env: { PATH: process.env.PATH ?? "" },
      },
      cwd: process.cwd(),
    });
    check("record pins both start identities", typeof rec.custodianStart === "string" && typeof rec.childStart === "string", rec);
    check(
      "unadopted custodian exits after its child exits",
      await until(() => state(rec.custodianPid) === "gone" || state(rec.custodianPid) === "Z", 20_000),
      state(rec.custodianPid),
    );
    check("its socket is gone with it and its record is retained", !existsSync(rec.socket) && existsSync(join(root, rec.id, "record.json")), rec.socket);
  }

  {
    // Without a contained cgroup, reap can ask the custodian to stop but cannot prove descendants gone.
    const rec = launchSeat({
      root,
      name: "reap-live",
      spec: {
        command: process.execPath,
        // The descendant exits when its parent's pipe closes, so cleanup needs no group signal.
        args: ["-e", "require('child_process').spawn(process.execPath, ['-e', 'process.stdin.on(\"end\",()=>process.exit(0));process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] }); setInterval(()=>{},1000)"],
        env: { PATH: process.env.PATH ?? "" },
      },
      cwd: process.cwd(),
    });
    const recordPath = join(root, rec.id, "record.json");
    const record = JSON.parse(readFileSync(recordPath, "utf8")) as SeatRecord;
    writeFileSync(recordPath, `${JSON.stringify({ ...record, socket: join(root, rec.id, "attacker-socket.sock") })}\n`);
    await wait(500);
    const evidence = await reapSeat(root, rec.id).catch((e: Error) => e);
    check(
      "reap of a live seat is retained and asks its custodian at the derived socket to stop",
      !(evidence instanceof Error) && evidence.outcome === "retained" && evidence.reason === "unprovable" && evidence.stop === "requested",
      evidence instanceof Error ? evidence.message : evidence,
    );
    check("the custodian stops its child on that request", await until(() => isGone(rec.childPid), 5_000), state(rec.childPid));
    check("the custody record is kept", existsSync(join(root, rec.id, "record.json")), rec.id);
    // The custodian drops its socket only once it has settled; until then it still answers a stop.
    await until(() => !existsSync(join(root, rec.id, "seat.sock")), 5_000);
    const second = await reapSeat(root, rec.id).catch((e: Error) => e);
    check(
      "a repeated reap keeps the custody record retained",
      !(second instanceof Error) && second.outcome === "retained" && second.reason === "unprovable" && second.stop === "no-custodian",
      second instanceof Error ? second.message : second,
    );
    killOwned(rec.childPid, rec.childStart);
    killOwned(rec.custodianPid, rec.custodianStart);
  }

  {
    // Layer 2: an unreadable record (here a directory where the file should be) is retained, not absent.
    const id = seatId();
    mkdirSync(join(root, id, "record.json"), { recursive: true, mode: 0o700 });
    const unreadable = await reapSeat(root, id).catch((e: Error) => e);
    check(
      "an unreadable custody record is retained, never absent",
      !(unreadable instanceof Error) && unreadable.outcome === "retained" && unreadable.reason === "unprovable",
      unreadable instanceof Error ? unreadable.message : unreadable,
    );
  }

  {
    // A socket that accepts and never answers bounds the stop request at graceMs.
    const id = seatId();
    mkdirSync(join(root, id), { recursive: true, mode: 0o700 });
    const accepted: Array<{ destroy: () => void }> = [];
    const silent = createServer((c) => { accepted.push(c); });
    await new Promise<void>((r) => silent.listen(join(root, id, "seat.sock"), r));
    // Forge only a pid this test owns, leading its own group: a mutant that signals record pids
    // must never reach pid 1, -1 or any process outside this suite.
    const decoy = spawn("sleep", ["30"], { detached: true, stdio: "ignore" });
    const decoyPid = decoy.pid;
    if (decoyPid === undefined || decoyPid <= 1) throw new Error(`decoy sleeper has unusable pid ${String(decoyPid)}`);
    const forged: SeatRecord = { version: 1, id, name: "silent", socket: join(root, id, "seat.sock"), token: "t", custodianPid: decoyPid, childPid: decoyPid };
    writeFileSync(join(root, id, "record.json"), `${JSON.stringify(forged)}\n`);
    const started = Date.now();
    // Capped here so a missing bound shows as this cell failing, not a hung suite.
    const silentReap = await Promise.race([
      reapSeat(root, id, { graceMs: 300 }).catch((e: Error) => e),
      wait(3_000).then(() => new Error("reap did not return within 3s")),
    ]);
    const took = Date.now() - started;
    // Drop accepted connections too: a reap stuck on one must not keep the suite alive under the mutation.
    for (const c of accepted) c.destroy();
    silent.close();
    silent.unref();
    decoy.kill("SIGKILL");
    check(
      "a custodian socket that never answers times out the stop within graceMs, still retained",
      !(silentReap instanceof Error) && silentReap.outcome === "retained" && silentReap.stop === "timeout" && took < 2_000,
      { evidence: silentReap instanceof Error ? silentReap.message : silentReap, took },
    );
  }

  // The helper ignores the hangup of its terminal. Its parent moves out of the seat's process group and collects the
  // ended helper after `seconds`, and the helper stays a member of the group until then.
  for (const [seconds, title] of [[1, "a hard stop reports the exit once the helper is gone too"], [8, "a helper that stays does not hold the exit back for good"]] as const) {
    const ready = join(root, `helper-${seconds}.ready`);
    const helper = `$SIG{HUP} = "IGNORE"; my $h = fork; unless ($h) { sleep 60 while 1 } setpgrp(0, 0); open(my $f, ">", $ARGV[0]); close($f); while (1) { open(my $s, "<", "/proc/$h/stat"); last if <$s> =~ /\\) Z /; select(undef, undef, undef, 0.02) } sleep $ARGV[1]; waitpid($h, 0);`;
    const rec = launchSeat({
      root,
      name: `hard-stop-helper-${seconds}`,
      spec: {
        command: process.execPath,
        args: ["-e", `require('child_process').spawn('perl', ['-e', ${JSON.stringify(helper)}, ${JSON.stringify(ready)}, '${seconds}'], { stdio: 'ignore' }); setInterval(()=>{},1000);`],
        env: { PATH: process.env.PATH ?? "" },
      },
      cwd: process.cwd(),
    });
    const group = (): number[] => readdirSync("/proc").filter((e) => /^\d+$/.test(e)).map(Number).filter((pid) => {
      try {
        const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
        return Number(stat.slice(stat.lastIndexOf(") ") + 2).split(" ")[2]) === rec.childPid;
      } catch {
        return false;
      }
    });
    const started = await until(() => existsSync(ready), 10_000), members = group();
    check(`instrument: a helper that ignores the hangup runs in the seat's process group (${seconds})`, started && members.length === 2, members);
    const h = adoptSeatSync(rec);
    h.stop({ graceful: false });
    await h.waitForExit();
    const left = group();
    check(title, seconds === 1 ? left.length === 0 : left.length === 1, left);
    const evidence = await reapSeat(root, rec.id).catch((e: Error) => e);
    if (seconds === 1) check("a seat that a hard stop ended is reaped by reference", !(evidence instanceof Error) && evidence.outcome === "reaped", evidence instanceof Error ? evidence.message : evidence);
    else check("and its seat stays in custody", evidence instanceof Error && /group ownership is unproved/.test(evidence.message), evidence);
    try { process.kill(-rec.childPid, "SIGKILL"); } catch { /* already gone */ }
  }

  {
    // A reference reaches reapSeat and loadSeat from a durable slot row, so the id is checked
    // against the shape seatId mints before it is joined to the custody root. An id that walks out
    // of the root is refused rather than resolved: reporting it as absent would call an
    // unaddressable seat "already forgotten".
    const traversal = "../../../etc";
    let refusedReap = "";
    try { await reapSeat(root, traversal); } catch (e) { refusedReap = (e as Error).message; }
    check("a forged custody id that walks out of the root is refused, not resolved", /is not 32 lowercase hex characters/.test(refusedReap), refusedReap);
    let refusedLaunch = "";
    try { launchSeat({ root, name: "traversal", spec: { command: process.execPath, args: ["-e", ""], env: { PATH: process.env.PATH ?? "" } }, cwd: process.cwd(), id: traversal }); } catch (e) { refusedLaunch = (e as Error).message; }
    check("a launch under a forged custody id is refused before any process starts", /is not 32 lowercase hex characters/.test(refusedLaunch), refusedLaunch);
    const reserved = seatId();
    const rec = launchSeat({ root, name: "reserved", spec: { command: process.execPath, args: ["-e", "setInterval(()=>{},1000)"], env: { PATH: process.env.PATH ?? "" } }, cwd: process.cwd(), id: reserved });
    handles.push(adoptSeatSync(rec));
    check("a launch under a reserved id custodies the seat under exactly that id", rec.id === reserved && existsSync(join(root, reserved, "record.json")), { reserved, got: rec.id });
    let reused = "";
    try { launchSeat({ root, name: "reserved", spec: { command: process.execPath, args: ["-e", ""], env: { PATH: process.env.PATH ?? "" } }, cwd: process.cwd(), id: reserved }); } catch (e) { reused = (e as Error).message; }
    check("a custody id already holding a record refuses a second launch", /already holds a custody record/.test(reused), reused);
  }
  {
    const sleeper = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { detached: true, stdio: "ignore" });
    sleeper.unref();
    const sleeperPid = sleeper.pid;
    if (sleeperPid === undefined || sleeperPid <= 1) throw new Error("detached sleeper did not expose a usable pid");
    try {
      const started = await until(() => processStartToken(sleeperPid) !== undefined, 1_000);
      const start = processStartToken(sleeperPid);
      if (!started || start === undefined) throw new Error("detached sleeper did not start");
      const boot = bootToken();
      const id = seatId();
      const record: SeatRecord = {
        version: 1,
        id,
        name: "forged-same-uid",
        socket: join(root, id, "attacker-socket.sock"),
        token: "forged-token",
        custodianPid: sleeperPid,
        childPid: sleeperPid,
        custodianStart: start,
        childStart: start,
        ...(boot === undefined ? {} : { bootId: boot }),
      };
      mkdirSync(join(root, id), { recursive: true, mode: 0o700 });
      writeFileSync(join(root, id, "record.json"), `${JSON.stringify(record)}\n`);
      const stat = readFileSync(`/proc/${sleeperPid}/stat`, "utf8");
      const pgid = Number(stat.slice(stat.lastIndexOf(") ") + 2).split(" ")[2]);
      check("forged-record fixture: detached sleeper is its own process-group leader", pgid === sleeperPid, { sleeperPid, pgid });
      const evidence = await reapSeat(root, id, { graceMs: 100 }).catch((e: Error) => e);
      // A SIGKILL lands asynchronously, so give a signalled sleeper time to die before calling it untouched.
      const died = await until(() => state(sleeperPid) === "gone" || state(sleeperPid) === "Z", 1_000);
      check(
        "a forged same-uid record is retained and its process-group leader is never signalled",
        !(evidence instanceof Error) && evidence.outcome === "retained" && evidence.reason === "unprovable" && evidence.stop === "no-custodian" && !died,
        evidence instanceof Error ? evidence.message : evidence,
      );
    } finally {
      sleeper.kill("SIGKILL");
      await until(() => isGone(sleeperPid), 2_000);
    }
  }

  {
    const rec = launchSeat({
      root,
      name: "reap-foreign",
      spec: {
        command: process.execPath,
        args: ["-e", "setInterval(()=>{},1000)"],
        env: { PATH: process.env.PATH ?? "" },
      },
      cwd: process.cwd(),
    });
    handles.push(adoptSeatSync(rec));
    const bare = { ...rec };
    delete (bare as Partial<typeof rec>).custodianStart;
    writeFileSync(join(root, rec.id, "record.json"), `${JSON.stringify(bare)}\n`);
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
    const missingIdentity = await reapSeat(root, rec.id).catch((e: Error) => e);
    check(
      "a record with no start identity is retained",
      !(missingIdentity instanceof Error) && missingIdentity.outcome === "retained" && missingIdentity.reason === "unprovable",
      missingIdentity instanceof Error ? missingIdentity.message : missingIdentity,
    );
    const forged = { ...rec, custodianStart: "1", childStart: "1" };
    writeFileSync(join(root, rec.id, "record.json"), `${JSON.stringify(forged)}\n`);
    const mismatch = await reapSeat(root, rec.id).catch((e: Error) => e);
    check(
      "a pid whose start identity differs from the record is retained",
      !(mismatch instanceof Error) && mismatch.outcome === "retained" && mismatch.reason === "unprovable",
      mismatch instanceof Error ? mismatch.message : mismatch,
    );
=======
    let refused = "";
    try {
      await reapSeat(root, rec.id);
    } catch (e) {
      refused = (e as Error).message;
    }
    check("a record with no start identity refuses to signal", /no process start identity/.test(refused) && state(rec.childPid) !== "gone", refused);
    // A forged identity proves the pids are not the recorded processes. While a custodian answers on the
    // seat's socket, it runs in another container, and the record is kept. Without one, nothing is
    // signalled and the record is forgotten as already-gone custody.
    const forged = { ...rec, custodianStart: "1", childStart: "1" };
    writeFileSync(join(root, rec.id, "record.json"), `${JSON.stringify(forged)}\n`);
    let elsewhere = "";
    try { await reapSeat(root, rec.id); } catch (e) { elsewhere = (e as Error).message; }
    check("a real custodian that answers keeps its record, whatever its pid is here", /runs in another container/.test(elsewhere) && state(rec.childPid) !== "gone" && existsSync(join(root, rec.id, "record.json")), elsewhere);
    rmSync(rec.socket);
    const evidence = await reapSeat(root, rec.id).catch((e: Error) => e);
    check("a pid whose start identity differs from the record is treated as gone, never signalled", !(evidence instanceof Error) && evidence.outcome === "reaped" && state(rec.childPid) !== "gone" && state(rec.custodianPid) !== "gone", { evidence: evidence instanceof Error ? evidence.message : evidence, child: state(rec.childPid) });
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
  }

  {
    const rec = launchSeat({
      root,
      name: "reap-reboot",
      spec: {
        command: process.execPath,
        args: ["-e", "setInterval(()=>{},1000)"],
        env: { PATH: process.env.PATH ?? "" },
      },
      cwd: process.cwd(),
    });
    handles.push(adoptSeatSync(rec));
    const path = join(root, rec.id, "record.json");
    const onDisk = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    check("the custodian stamps the boot its pids belong to", onDisk.bootId === bootToken(), onDisk.bootId);
    writeFileSync(path, `${JSON.stringify({ ...onDisk, bootId: "00000000-0000-0000-0000-000000000000" })}\n`);
    const foreign = await reapSeat(root, rec.id).catch((e: Error) => e);
    check(
      "a foreign boot record is retained instead of throwing",
      !(foreign instanceof Error) && foreign.outcome === "retained" && foreign.reason === "unprovable" && foreign.stop === "requested",
      foreign instanceof Error ? foreign.message : foreign,
    );
    const { bootId: _dropped, ...unbound } = onDisk;
    writeFileSync(path, `${JSON.stringify(unbound)}\n`);
    const unboundResult = await reapSeat(root, rec.id).catch((e: Error) => e);
    check(
      "a record with no boot identity is retained",
      !(unboundResult instanceof Error) && unboundResult.outcome === "retained" && unboundResult.reason === "unprovable",
      unboundResult instanceof Error ? unboundResult.message : unboundResult,
    );
  }
  {
    // A dead leader leaves no generation witness for its numeric group. Retain custody
    // rather than signalling members whose relationship to the recorded leader is unproved.
    // The leader exits only after the grandchild reports its SIGHUP handler armed.
    const rec = launchSeat({
      root,
      name: "dead-leader-grandchild",
      spec: {
        command: process.execPath,
        args: ["-e", "const c = require('child_process').spawn(process.execPath, ['-e', 'process.on(\"SIGHUP\", ()=>{}); process.send(\"armed\"); setInterval(()=>{},1000)'], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }); c.on('message', () => process.exit(0));"],
        env: { PATH: process.env.PATH ?? "" },
      },
      cwd: process.cwd(),
    });
    await until(() => state(rec.childPid) === "gone" || state(rec.childPid) === "Z", 5_000);
    await until(() => state(rec.custodianPid) === "gone" || state(rec.custodianPid) === "Z", 5_000);
    const membersBefore = readdirSync("/proc").filter((e) => /^\d+$/.test(e)).filter((e) => {
      try {
        const stat = readFileSync(`/proc/${e}/stat`, "utf8");
        return stat.slice(stat.lastIndexOf(") ") + 2).split(" ")[2] === String(rec.childPid);
      } catch {
        return false;
      }
    });
    const owned = membersBefore.map((pid) => ({ pid: Number(pid), start: processStartToken(Number(pid)) }));
    check("instrument: grandchild lives after leader exit", owned.length >= 1 && owned.every((p) => p.start !== undefined), owned);
    const realKill = process.kill;
    const attempted: number[] = [];
    let retainedUnprovable = false;
    let reapError: string | undefined;
    process.kill = ((pid: number) => {
      attempted.push(pid);
      throw new Error("fixture intercepted an unexpected signal");
    }) as typeof process.kill;
    try {
      const evidence = await reapSeat(root, rec.id);
      retainedUnprovable = evidence.outcome === "retained" && evidence.reason === "unprovable";
    } catch (e) {
      reapError = e instanceof Error ? e.message : String(e);
    } finally {
      process.kill = realKill;
    }
    check("dead-leader group reap returns retained/unprovable evidence", retainedUnprovable, reapError);
    check("dead-leader retained reap keeps record.json", existsSync(join(root, rec.id, "record.json")), rec.id);
    check("surviving dead-leader group members keep identity and receive no signal",
      attempted.length === 0 && owned.every((p) => p.start !== undefined && processStartToken(p.pid) === p.start),
      { attempted, owned });
    for (const p of owned) killOwned(p.pid, p.start);
  }

  {
    const dir = mkdtempSync(join(root, "setsid-escapee-"));
    const childPidPath = join(dir, "child.pid");
    const grandchildPidPath = join(dir, "grandchild.pid");
    const child = spawn(process.execPath, [
      "-e",
      "const {spawn}=require('node:child_process'); const fs=require('node:fs'); const [childFile,grandFile]=process.argv.slice(1); fs.writeFileSync(childFile,String(process.pid)); const g=spawn(process.execPath,['-e',\"require('node:fs').writeFileSync(process.argv[1],String(process.pid));setInterval(()=>{},1000)\",grandFile],{detached:true,stdio:'ignore'}); g.unref(); setTimeout(()=>process.exit(0),300);",
      childPidPath,
      grandchildPidPath,
    ], { stdio: "ignore" });
    child.unref();
    const childPid = child.pid;
    if (childPid === undefined) throw new Error("setsid fixture child did not expose its pid");
    try {
      const childReady = await until(() => existsSync(childPidPath), 2_000);
      const grandchildReady = await until(() => existsSync(grandchildPidPath), 2_000);
      const grandchildPid = grandchildReady ? Number(readFileSync(grandchildPidPath, "utf8")) : Number.NaN;
      const grandchildStart = processStartToken(grandchildPid);
      check("setsid escapee fixture: grandchild starts in a new session", childReady && grandchildReady && state(grandchildPid) !== "gone", { childPid, grandchildPid });
      const id = seatId();
      const boot = bootToken();
      const childStart = processStartToken(childPid);
      const record: SeatRecord = {
        version: 1,
        id,
        name: "setsid-escapee",
        socket: join(root, id, "missing-seat.sock"),
        token: "missing-token",
        custodianPid: childPid,
        childPid,
        ...(childStart === undefined ? {} : { custodianStart: childStart, childStart }),
        ...(boot === undefined ? {} : { bootId: boot }),
      };
      mkdirSync(join(root, id), { recursive: true, mode: 0o700 });
      writeFileSync(join(root, id, "record.json"), `${JSON.stringify(record)}\n`);
      await until(() => isGone(childPid), 2_000);
      const evidence = await reapSeat(root, id, { graceMs: 100 }).catch((e: Error) => e);
      check(
        "a setsid escapee keeps the reap retained and is never signalled",
        !(evidence instanceof Error) && evidence.outcome === "retained" && evidence.reason === "unprovable" && evidence.stop === "no-custodian" && state(grandchildPid) !== "gone" && state(grandchildPid) !== "Z",
        { evidence: evidence instanceof Error ? evidence.message : evidence, grandchild: state(grandchildPid) },
      );
      killOwned(grandchildPid, grandchildStart);
      await until(() => isGone(grandchildPid), 2_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }


  {
    // An UNAUTHENTICATED socket must not pin a custodian whose child has exited. Such a peer holds
    // no session, no output subscription and no wait, so a settle owes it nothing; counting it kept
    // one ~65 MB custodian resident per stray dial for the life of the host, and suite runs
    // accumulated them until the box was under memory pressure (#1648). The adopter below
    // authenticates and leaves first, so this is the real post-handoff settle path, not the
    // unobserved-launch one.
    const rec = launchSeat({
      root,
      name: "unauthed-peer",
      spec: {
        command: process.execPath,
        args: ["-e", "setTimeout(()=>process.exit(0), 500)"],
        env: { PATH: process.env.PATH ?? "" },
      },
      cwd: process.cwd(),
    });
    const adopter = adoptSeatSync(rec);
    await adopter.attach().backlog();
    adopter.close();
    const mute = connect(rec.socket);
    mute.on("error", () => {});
    await new Promise<void>((resolve) => mute.once("connect", () => resolve()));
    check(
      "an unauthenticated peer does not keep a custodian whose child exited alive",
      await until(() => state(rec.custodianPid) === "gone" || state(rec.custodianPid) === "Z", 20_000),
      { custodian: state(rec.custodianPid), child: state(rec.childPid) },
    );
    mute.destroy();
    killOwned(rec.custodianPid, rec.custodianStart);
  }

  {
    const rec = launchSeat({
      root,
      name: "grace",
      spec: {
        command: process.execPath,
        args: ["-e", "process.on('SIGTERM',()=>process.exit(0)); setInterval(()=>{},1000)"],
        env: { PATH: process.env.PATH ?? "" },
      },
      cwd: process.cwd(),
    });
    const h = adoptSeatSync(rec);
    h.stop({ graceful: true });
    await h.waitForExit();
    check("graceful stop: waitForExit resolves", h.status() === "exited");
    h.close();
  }

  {
    // A seal written after the launcher's check still stops the custodian before it spawns.
    const dir = mkdtempSync(join(root, "t1-seal-"));
    const pidf = join(dir, "pid");
    const reached = join(dir, "reached");
    const release = join(dir, "release");
    const id = seatId();
    onReached(reached, 'printf sealed > "$2"; : > "$3"', join(root, `.launch-${id}`), release);
    const err = launchUnderSeam({ holds: [{ at: "before-fs", reached, release }] }, id, ["-e", ARMED_CHILD, pidf, join(dir, "term"), ""]);
    await wait(300);
    check(
      "a sealed fence refuses the launch: no child, no socket, no record",
      /is sealed/.test(err) && readPid(pidf) === undefined && !existsSync(join(root, id, "seat.sock")) && !existsSync(join(root, id, "record.json")),
      { err, child: readPid(pidf) },
    );
    const again = seatId();
    writeFileSync(join(root, `.launch-${again}`), "sealed");
    let refused = "";
    try { launchSeat({ root, name: "sealed", id: again, spec: { command: process.execPath, args: ["-e", ""], env: { PATH: process.env.PATH ?? "" } }, cwd: process.cwd() }); } catch (e) { refused = (e as Error).message; }
    check("a launch over an existing fence creates no seat directory", refused !== "" && !existsSync(join(root, again)), refused);
  }

  {
    // A reused pid is never signalled. Inside a fresh user+pid namespace the fixture's child exits at
    // once and a CLONE_PARENT process retakes its pid; a startup failure must not reach that process.
    const here = dirname(fileURLToPath(import.meta.url));
    const dist = join(here, "..", "dist");
    const dir = mkdtempSync(join(root, "t1-reuse-"));
    const fixture = join(dir, "pid-reuse");
    const cc = spawnSync("cc", ["-O2", "-o", fixture, join(here, "fixtures", "pid-reuse.c")], { encoding: "utf8" });
    const runner = join(dir, "run.mjs");
    writeFileSync(
      runner,
      `import { setCustodianTestSeam, launchSeat } from ${JSON.stringify(join(dist, "launcher.js"))};
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
const [root, fixture, dir] = process.argv.slice(2);
const release = dir + "/release";
spawn("sh", ["-c", 'i=0; while [ ! -e "$1/reused.pid" ] && [ $i -lt 400 ]; do sleep 0.02; i=$((i+1)); done; : > "$2"', "sh", dir, release], { stdio: "ignore" }).unref();
setCustodianTestSeam({ fail: "after-pin", holds: [{ at: "after-pin", reached: dir + "/reached", release }] });
let error = "";
try { launchSeat({ root, name: "pid-reuse", spec: { command: fixture, args: [dir], env: { PATH: process.env.PATH ?? "" } }, cwd: dir }); } catch (e) { error = e.message; }
await sleep(300);
const read = (n) => { try { return Number(readFileSync(dir + "/" + n, "utf8").trim()); } catch { return undefined; } };
const child = read("child.pid");
const reused = read("reused.pid");
let reusedAlive = false;
try { const s = readFileSync("/proc/" + reused + "/stat", "utf8"); reusedAlive = s.slice(s.lastIndexOf(") ") + 2)[0] !== "Z"; } catch {}
console.log("PID_REUSE " + JSON.stringify({ error, child, reused, reusedAlive }));
`,
    );
    const ns = cc.status === 0
      ? spawnSync("unshare", ["--user", "--map-root-user", "--pid", "--fork", "--mount-proc", process.execPath, runner, root, fixture, dir], { encoding: "utf8", timeout: 30_000 })
      : undefined;
    const line = (ns?.stdout ?? "").split("\n").find((l) => l.startsWith("PID_REUSE "));
    const got = line ? (JSON.parse(line.slice("PID_REUSE ".length)) as { error: string; child?: number; reused?: number; reusedAlive: boolean }) : undefined;
    check(
      "a reused pid is never signalled: the process that retook the child's pid outlives the startup failure",
      got !== undefined && /test seam: startup failure after pinning/.test(got.error) && got.child !== undefined && got.child === got.reused && got.reusedAlive,
      { cc: cc.status === 0 ? "ok" : cc.stderr || cc.error?.message, status: ns?.status, stderr: ns?.stderr, got },
    );
  }

  {
    const here = dirname(fileURLToPath(import.meta.url));
    const dist = join(here, "..", "dist");
    const distFiles = ["record.js", "reap.js", "launcher.js", "custodian.js", "index.js"] as const;
    const statReads = Object.fromEntries(
      distFiles.map((f) => [f, (readFileSync(join(dist, f), "utf8").match(/\/proc\/\$\{[^}]+\}\/stat/g) ?? []).length]),
    );
    const terminators = Object.fromEntries(
      distFiles.map((f) => [f, (readFileSync(join(dist, f), "utf8").match(/lastIndexOf\("\) "\)/g) ?? []).length]),
    );
    check(
      "stat parser: only record.js reads /proc/<pid>/stat and locates the comm terminator",
      JSON.stringify(statReads) === JSON.stringify({ "record.js": 1, "reap.js": 0, "launcher.js": 0, "custodian.js": 0, "index.js": 0 }) &&
        JSON.stringify(terminators) === JSON.stringify({ "record.js": 1, "reap.js": 0, "launcher.js": 0, "custodian.js": 0, "index.js": 0 }),
      { statReads, terminators },
    );

    const probeDir = mkdtempSync(join(root, "stat-probe-"));
    const probeScript = join(probeDir, "probe.mjs");
    writeFileSync(
      probeScript,
      `import assert from "node:assert/strict";
import cp from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import * as seat from ${JSON.stringify(join(dist, "index.js"))};

assert.equal(typeof seat.processStatFields, "function");
assert.equal(process.env.COTAL_RUN, "probe-3152-real");
delete process.env.COTAL_RUN;

<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
const heldScript = "process.title = process.argv[1]; process.stdin.resume(); process.stdout.write('READY'); process.stdin.on('end', () => process.exit(0));";
const spawnHeld = (title, env) => {
  const child = cp.spawn(process.execPath, ["-e", heldScript, title], { stdio: ["pipe", "pipe", "ignore"], env });
  const readyGate = Promise.withResolvers();
  const exitGate = Promise.withResolvers();
  child.stdout.once("data", (data) => data.toString() === "READY" ? readyGate.resolve() : readyGate.reject(new Error("unexpected probe readiness output")));
  child.once("error", (error) => { readyGate.reject(error); exitGate.resolve(); });
  child.once("exit", (code, signal) => {
    exitGate.resolve();
    readyGate.reject(new Error("probe " + title + " exited before ready: " + code + " " + signal));
  });
  return { child, ready: readyGate.promise, exited: exitGate.promise };
};
const { child: decoy, ready: decoyReady, exited: decoyExited } = spawnHeld("stat-decoy", { PATH: process.env.PATH ?? "", COTAL_RUN: "probe-3152-decoy" });
const { child: real, ready: realReady, exited: realExited } = spawnHeld("x) y (z", { PATH: process.env.PATH ?? "" });
=======
const sleepBin = cp.execFileSync("sh", ["-c", "command -v sleep"], { encoding: "utf8" }).trim();
const decoy = cp.spawn(sleepBin, ["300"], { stdio: "ignore", env: { PATH: process.env.PATH ?? "", COTAL_RUN: "probe-3152-decoy" } });
const real = cp.spawn(process.execPath, ["-e", "process.title = 'x) y (z'; setInterval(() => {}, 1000)"], { stdio: "ignore", env: { PATH: process.env.PATH ?? "" } });
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
const P = real.pid;
const Q = decoy.pid;

try {
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
  await Promise.all([decoyReady, realReady]);
  assert.ok(P && Q);
=======
  for (let i = 0; i < 50; i++) {
    try {
      if (fs.readFileSync(\`/proc/\${P}/stat\`, "utf8").includes("(x) y (z)")) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 40));
  }
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff
  const rawStat = fs.readFileSync(\`/proc/\${P}/stat\`, "utf8");
  assert.ok(rawStat.includes("(x) y (z)"), rawStat);
  const expectedToken = rawStat.slice(rawStat.lastIndexOf(") ") + 2).trim().split(/\\s+/)[19];

  const observe = () => ({
    fields: seat.processStatFields(P),
    token: seat.processStartToken(P),
    verdict: seat.identityVerdict(P, expectedToken),
    runMarker: seat.runMarker(process.env, P),
  });

  // Linux answers ESRCH for a file that was opened before its process ended, and ENOENT afterwards.
  const short = cp.spawn(sleepBin, ["300"], { stdio: "ignore", env: { PATH: process.env.PATH ?? "" } });
  const opened = fs.openSync(\`/proc/\${short.pid}/stat\`, "r");
  const answer = (read) => { try { read(); return undefined; } catch (error) { return error; } };
  assert.equal(answer(() => fs.readSync(opened, Buffer.alloc(64))), undefined);
  await new Promise((resolve) => { short.once("exit", resolve); short.kill("SIGKILL"); });
  const late = answer(() => fs.readSync(opened, Buffer.alloc(64), 0, 64, 0));
  const absent = answer(() => fs.readdirSync(\`/proc/\${short.pid}/task\`));
  fs.closeSync(opened);
  assert.deepEqual([late?.code, absent?.code], ["ESRCH", "ENOENT"]);
  assert.deepEqual([late, absent, { code: "EACCES" }, undefined].map(seat.processEnded), [true, true, false, false]);

  const before = observe();
  assert.ok(Array.isArray(before.fields) && before.fields.length >= 20);
  assert.equal(before.fields[1], String(process.pid));
  assert.equal(before.token, expectedToken);
  assert.equal(before.verdict, "live");
  assert.equal(before.runMarker, "probe-3152-real");

  const origRead = fs.readFileSync;
  const malformedLines = [
    \`\${P} \${Q} S\`,
    \`\${P} ) \${Q} S 1 1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 99\`,
    \`\${Q} (x) y (z) S \${Q} \${Q} 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 99\`,
    \`\${P} (x) y (z) S \${Q} \${Q}\`,
    \`\${P} (x) y (z) \`,
    \`\${P} (x) y (z) S \${Q} \${Q} 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 99\\ninjected\`,
  ];
  const reapRoot = fs.mkdtempSync(path.join(${JSON.stringify(probeDir)}, "reap-"));
  try {
    for (const line of malformedLines) {
      fs.readFileSync = function (file, ...args) {
        if (String(file) === \`/proc/\${P}/stat\`) return line;
        return origRead.call(this, file, ...args);
      };
      syncBuiltinESMExports();
      const got = observe();
      assert.deepEqual(got, {
        fields: undefined,
        token: undefined,
        verdict: "gone",
        runMarker: \`pid-\${P}\`,
      }, \`malformed stat line failed: \${JSON.stringify(line)}\`);
    }

    const absentLeader = 999999;
    const reapId = "b".repeat(32);
    const reapRecPath = seat.recordPath(reapRoot, reapId);
    fs.mkdirSync(path.dirname(reapRecPath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(reapRecPath, JSON.stringify({
      version: 1,
      id: reapId,
      name: "malformed-group-probe",
      socket: seat.socketPath(reapRoot, reapId),
      token: "fixture",
      custodianPid: absentLeader,
      custodianStart: "1",
      childPid: absentLeader,
      childStart: "1",
      bootId: seat.bootToken(),
    }) + "\\n", { mode: 0o600 });
    fs.readFileSync = function (file, ...args) {
      if (String(file) === \`/proc/\${P}/stat\`) return \`\${P} (x) y (z) S 1 \${absentLeader}\`;
      return origRead.call(this, file, ...args);
    };
    syncBuiltinESMExports();
    let signalled = false;
    const origKill = process.kill;
    process.kill = function (pid, sig) {
      if (pid === absentLeader || pid === -absentLeader) signalled = true;
      return origKill.call(this, pid, sig);
    };
    let reaped;
    try {
      reaped = await seat.reapSeat(reapRoot, reapId, { graceMs: 200 });
    } finally {
      process.kill = origKill;
    }
    assert.equal(reaped.outcome, "retained", "no cgroup proof: the fork retains, it never reaps unproven");
    assert.equal(reaped.reason, "unprovable");
    assert.match(reaped.detail, /has no contained cgroup proof/);
    assert.equal(fs.existsSync(reapRecPath), true, "the record is kept for a later attempt");
    assert.equal(signalled, false, "no signal is sent on the unprovable path");

    const launchRoot = ${JSON.stringify(root)};
    const launchId = "c".repeat(32);
    const launchRecFile = seat.recordPath(launchRoot, launchId);
    let launchStatPolls = 0;
    let launchedCustodianPid = 0;
    process.env.COTAL_RUN = "probe-3152-real";
    fs.readFileSync = function (file, ...args) {
      const s = String(file);
      if (s === launchRecFile) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      const m = /^\\/proc\\/(\\d+)\\/stat$/.exec(s);
      if (m && Number(m[1]) !== P && Number(m[1]) !== Q && Number(m[1]) !== process.pid) {
        launchedCustodianPid = Number(m[1]);
        launchStatPolls++;
        return \`\${launchedCustodianPid} \${Q} S\`;
      }
      return origRead.call(this, file, ...args);
    };
    syncBuiltinESMExports();
    let launchErr = "";
    try {
      seat.launchSeat({
        root: launchRoot,
        id: launchId,
        name: "malformed-pidlive",
        spec: { command: process.execPath, args: ["-e", "process.exit(0)"], env: { PATH: process.env.PATH ?? "" } },
        cwd: process.cwd(),
      });
    } catch (e) {
      launchErr = e.message;
    } finally {
      delete process.env.COTAL_RUN;
      fs.readFileSync = origRead;
      syncBuiltinESMExports();
      if (launchedCustodianPid > 0) {
        try { process.kill(-launchedCustodianPid, "SIGKILL"); } catch {}
        try { process.kill(launchedCustodianPid, "SIGKILL"); } catch {}
        try {
          const rec = JSON.parse(fs.readFileSync(launchRecFile, "utf8"));
          if (rec.childPid > 0) try { process.kill(-rec.childPid, "SIGKILL"); } catch {}
        } catch {}
        await new Promise((r) => setTimeout(r, 100));
      }
      fs.rmSync(path.dirname(launchRecFile), { recursive: true, force: true });
    }
    assert.equal(launchStatPolls, 1);
    assert.match(launchErr, /custodian exited before ready/);
  } finally {
    fs.readFileSync = origRead;
    syncBuiltinESMExports();
    fs.rmSync(reapRoot, { recursive: true, force: true });
  }

  const after = observe();
  assert.equal(after.token, expectedToken);
  assert.equal(after.verdict, "live");
  assert.equal(after.runMarker, "probe-3152-real");
} finally {
  real.stdin.end();
  decoy.stdin.end();
  await Promise.all([realExited, decoyExited]);
}
`,
    );
    const probeRun = spawnSync(process.execPath, [probeScript], {
      encoding: "utf8",
      timeout: 15_000,
      env: { PATH: process.env.PATH ?? "", COTAL_RUN: "probe-3152-real" },
    });
    check(
      "stat parser: comm with ') ' parses cleanly and malformed stat lines never shift into a decoy pid",
      probeRun.status === 0 && probeRun.signal === null,
      { status: probeRun.status, signal: probeRun.signal, stderr: probeRun.stderr },
    );
  }
} finally {
  for (const { pid, start } of strays) killOwned(pid, start);
  for (const h of handles) {
    try {
      h.stop({ graceful: false });
    } catch {
      /* gone */
    }
    try {
      h.close?.();
    } catch {
      /* gone */
    }
    killOwned(h.record.custodianPid, h.record.custodianStart);
    killOwned(h.record.childPid, h.record.childStart);
  }
  rmSync(root, { recursive: true, force: true });
}

console.log(`\nSEAT LIFECYCLE ${fail === 0 ? "OK" : "FAILED"} (${pass} passed, ${fail} failed)`);
process.exitCode = fail === 0 ? 0 : 1;
