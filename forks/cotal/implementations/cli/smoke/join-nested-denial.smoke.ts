import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as joinPath } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { CotalEndpoint, isReachable } from "@cotal-ai/core";
import { CommandFailure } from "@cotal-ai/workspace";
import { PermissionViolationError } from "@nats-io/transport-node";
import { freePort, killAndAwaitExit, teardownOnSignal } from "@cotal-ai/smoke-kit";
import { join } from "../src/commands/join.js";

const home = mkdtempSync(joinPath(tmpdir(), "cotal-join-nested-"));
process.env.COTAL_HOME = home;
process.env.XDG_CONFIG_HOME = joinPath(home, "xdg");
process.env.COTAL_NO_PROMPT = "1";
const port = await freePort();
const broker = spawn("nats-server", ["-p", String(port), "-a", "join-test-token"], { stdio: "ignore" });
const release = teardownOnSignal(broker, home);
const originalStart = CotalEndpoint.prototype.start;
try {
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) {
    ready = await isReachable(`nats://127.0.0.1:${port}`);
    if (!ready) await delay(50);
  }
  assert.ok(ready, "fixture broker started");
  const args = { values: { space: "nested-denial", server: `nats://127.0.0.1:${port}`, token: "join-test-token", name: "probe" }, positionals: [], raw: [] };
  const detail = "Permissions Violation for Publish to grant.subject";
  const denied = new PermissionViolationError(detail, "publish", "grant.subject");
  let injected: Error = new Error("outer failure", { cause: new Error("read refused", { cause: denied }) });
  CotalEndpoint.prototype.start = async function () { throw injected; };
  await assert.rejects(join(args), (error: unknown) => {
    assert.ok(error instanceof CommandFailure);
    assert.equal(error.code, "PERMISSION_DENIED");
    assert.ok(error.remedy?.includes(detail));
    assert.ok(error.remedy.indexOf("credentials are wrong or missing") < error.remedy.indexOf("DELIVERY DAEMON"));
    return true;
  });

  const inner = new Error("permission-like ordinary error");
  injected = new Error("outer failure", { cause: inner });
  Object.defineProperty(inner, "cause", { value: injected });
  await assert.rejects(join(args), (error: unknown) => {
    assert.equal(error, injected);
    return true;
  });
  console.log("join nested denial smoke passed");
} finally {
  CotalEndpoint.prototype.start = originalStart;
  await killAndAwaitExit(broker);
  rmSync(home, { recursive: true, force: true });
  release();
}
