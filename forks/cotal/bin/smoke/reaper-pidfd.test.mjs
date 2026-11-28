import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import { captureSpawnedIdentity, checkPidfdSupport, readProcessIdentity, resolvePython3Path, signalByPidfd } from "./reaper-pidfd.mjs";

const supported = { supported: true };
const scannedIdentity = { command: "nats-server", startTime: "100" };
const successfulSignal = { status: 0, stdout: "signaled", stderr: "", error: undefined };
const python3Path = resolvePython3Path();
const pidfdAvailable = process.platform === "linux" && python3Path !== undefined && checkPidfdSupport({ pythonPath: python3Path }).supported;



test("pidfd signaling refuses a PID whose start identity changed after the scan", () => {
  let currentIdentity = scannedIdentity;
  let signalAttempted = false;
  const result = signalByPidfd(2345, scannedIdentity, ["cotal-smoke-broker-"], {
    beforeSignal() {
      // Model the scanned process exiting and a replacement receiving the same PID.
      currentIdentity = { command: "nats-server", startTime: "101" };
    },
    readIdentity() { return currentIdentity; },
    checkSupport() { return supported; },
    runSignal() {
      signalAttempted = true;
      return { status: 0, stdout: "signaled", stderr: "", error: undefined };
    },
  });
  assert.equal(result.status, "failed");
  assert.match(result.error ?? "", /identity changed since scan/);
  assert.equal(signalAttempted, false);
});

test("pidfd signaling reports an exited process as gone", async () => {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  const identity = await captureSpawnedIdentity(child, "gone-check");
  child.kill("SIGKILL");
  await once(child, "close");
  let signalAttempted = false;
  const result = signalByPidfd(identity.pid, identity, ["gone-check"], {
    runSignal() { signalAttempted = true; return successfulSignal; },
  });
  assert.deepEqual(result, { status: "gone" });
  assert.equal(signalAttempted, false);
});

test("pidfd helper rechecks identity after opening pidfd before signaling", () => {
  let signalAttempted = false;
  const result = signalByPidfd(2345, scannedIdentity, ["--cotal-run", "run-1"], {
    pythonPath: "/usr/bin/python3",
    readIdentity() { return scannedIdentity; },
    checkSupport() { return supported; },
    runSignal(file, args) {
      signalAttempted = true;
      assert.equal(file, "/usr/bin/python3");
      assert.equal(args[0], "-c");
      assert.match(args[1], /open_pidfd\(pid\)/);
      assert.match(args[1], /process identity changed since scan; refusing to signal/);
      assert.match(args[1], /not all\(marker in argv for marker in markers\)/);
      return successfulSignal;
    },
  });
  assert.equal(result.status, "signaled");
  assert.equal(signalAttempted, true);
});

test("pidfd SIGNAL re-checks command and start identity after pidfd_open", { skip: !pidfdAvailable }, async () => {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", "--", "--cotal-run", "pidfd-signal-check"], { stdio: "ignore" });
  try {
    const identity = await captureSpawnedIdentity(child, "pidfd-signal-check");
    const result = signalByPidfd(identity.pid, { command: "different-command", startTime: identity.startTime }, ["--cotal-run", "pidfd-signal-check"], { pythonPath: python3Path, readIdentity: () => ({ command: "different-command", startTime: identity.startTime }) });
    assert.equal(result.status, "failed");
    assert.match(result.error ?? "", /identity changed since scan/);
    assert.equal(readProcessIdentity(identity.pid)?.startTime, identity.startTime);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    if (child.exitCode === null && child.signalCode === null) await once(child, "close");
  }
});

test("a process that exits between scan and pidfd open reports gone", { skip: !pidfdAvailable }, async () => {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  const identity = await captureSpawnedIdentity(child, "pidfd-gone-check");
  child.kill("SIGKILL");
  await once(child, "close");
  const result = signalByPidfd(identity.pid, { command: identity.command, startTime: identity.startTime }, ["pidfd-gone-check"], { pythonPath: python3Path });
  assert.equal(result.status, "gone");
});

test("pidfd helper rejects marker substrings in live argv", { skip: !pidfdAvailable }, async () => {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", "--", "--cotal-run", "smoke-shard-1-4-123"], { stdio: "ignore" });
  try {
    const identity = await captureSpawnedIdentity(child, "smoke-shard-1-4-123");
    const result = signalByPidfd(identity.pid, identity, ["--cotal-run", "smoke-shard-1-4-12"], { pythonPath: python3Path });
    assert.equal(result.status, "failed");
    assert.match(result.error ?? "", /identity changed since scan/);
    assert.equal(readProcessIdentity(identity.pid)?.startTime, identity.startTime);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    if (child.exitCode === null && child.signalCode === null) await once(child, "close");
  }
});

test("Python helper path resolution returns an absolute PATH candidate", () => {
  const path = resolvePython3Path(process.env.PATH);
  if (path !== undefined) assert.equal(path.startsWith("/"), true);
  assert.equal(resolvePython3Path("/nonexistent-cotal-python-directory"), undefined);
});

test("pidfd signaling refuses missing start identity without invoking the signal helper", () => {
  let signalAttempted = false;
  const result = signalByPidfd(2345, undefined, ["--cotal-run", "run-1"], {
    readIdentity() { return { command: "node", startTime: "100" }; },
    runSignal() {
      signalAttempted = true;
      return { status: 0, stdout: "signaled", stderr: "", error: undefined };
    },
  });
  assert.equal(result.status, "failed");
  assert.match(result.error ?? "", /missing process identity/);
  assert.equal(signalAttempted, false);
});
test("spawn identity capture kills and waits for its owned child when start identity is missing", async () => {
  const { captureSpawnedIdentity } = await import("./reaper-pidfd.mjs");
  let exitListener;
  let killCount = 0;
  const child = {
    pid: 2345,
    exitCode: null,
    signalCode: null,
    kill() {
      killCount++;
      queueMicrotask(() => exitListener?.());
      return true;
    },
    once(event, listener) {
      assert.equal(event, "exit");
      exitListener = listener;
      return this;
    },
  };
  await assert.rejects(captureSpawnedIdentity(child, "run-1", { readIdentity: () => undefined }), /start identity unavailable/);
  assert.equal(killCount, 1);
});

test("pidfd signaling reports unsupported without invoking the signal helper", () => {
  let signalAttempted = false;
  const result = signalByPidfd(2345, scannedIdentity, ["cotal-smoke-broker-"], {
    readIdentity() { return scannedIdentity; },
    checkSupport() { return { supported: false, error: "pidfd probe unavailable" }; },
    runSignal() {
      signalAttempted = true;
      return { status: 0, stdout: "signaled", stderr: "", error: undefined };
    },
  });
  assert.equal(result.status, "failed");
  assert.equal(result.error, "pidfd probe unavailable");
  assert.equal(signalAttempted, false);
});

test("process identity reader preserves stat command names containing closing parens", () => {
  const fields = ["S", "1", "0", "-1", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "9876"];
  const identity = readProcessIdentity(123, { readStat: () => `123 (custodian ) with parens) ${fields.join(" ")}\n` });
  assert.deepEqual(identity, { command: "custodian ) with parens", startTime: "9876" });
});
