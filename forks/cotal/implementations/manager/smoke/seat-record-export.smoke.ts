import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { agentLifecycleSecretFilePaths } from "@cotal-ai/workspace";
import type { SeatRecord } from "../src/resume.js";
import { readSeatRecord, writeSeatRecord } from "../src/resume.js";
import { exportSeatRecords } from "../src/seat-record-export.js";

const root = mkdtempSync(join(tmpdir(), "cotal-seat-record-export-"));
const space = "export-smoke";
const instanceId = "manager-smoke";
const uid = "a".repeat(26);
const agent = (name: string, lifecycleUid: string): SeatRecord["agent"] => ({
  space,
  name,
  identity: { mode: "static", id: `actor_${name}`, lifecycleUid, credential: { kind: "file", path: agentLifecycleSecretFilePaths(root, space, name, lifecycleUid).creds, sha256: "b".repeat(64) } },
  launch: { connector: "codex", runtime: "pty", cwd: "/tmp", source: { kind: "persona", ref: name, configPath: `/tmp/${name}.yaml`, configSha256: "c".repeat(64) }, allowSubscribe: [], events: false },
  dependencies: [],
  spawner: "manager-smoke",
  startedAt: "2026-12-24T00:00:00.000Z",
});
const inventory = { space, agents: [agent("fresh", uid), agent("same", uid), agent("replacement", "d".repeat(26))] };
const check = (name: string, condition: boolean): void => {
  if (!condition) throw new Error(`FAIL ${name}`);
  console.log(`PASS ${name}`);
};

try {
  const preexisting = { version: "cotal-seat-record/v1", instanceId: "original-manager", crashes: [], agent: agent("same", uid) } satisfies SeatRecord;
  writeSeatRecord(root, { version: "cotal-seat-record/v1", instanceId, crashes: [], agent: agent("replacement", uid) });
  writeSeatRecord(root, preexisting);
  let prepares = 0, aborts = 0;
  const result = await exportSeatRecords({ root, space, instanceId, attemptId: "attempt-smoke", prepare: async () => { prepares++; return { ok: true, inventory }; }, abort: async () => { aborts++; return { ok: true }; } });
  check("writes missing and replacement lifecycle records", result.written.includes("fresh") && result.written.includes("replacement"));
  check("skips an existing matching lifecycle", result.skipped.some((entry) => entry.startsWith("same:")));
  check("same lifecycle record remains unchanged", isDeepStrictEqual(readSeatRecord(root, space, "same"), preexisting));
  check("different lifecycle record is replaced", readSeatRecord(root, space, "replacement")?.agent.identity.lifecycleUid === "d".repeat(26));
  check("prepare and abort each run once", prepares === 1 && aborts === 1);

  const unadoptable = agent("unadoptable", uid);
  unadoptable.launch.runtime = "cmux";
  const wrongPath = agent("wrong-path", uid);
  if (wrongPath.identity.mode !== "static") throw new Error("expected static identity");
  wrongPath.identity.credential.path = "/tmp/wrong.creds";
  const filteredLogs: string[] = [];
  const filtered = await exportSeatRecords({ root, space, instanceId, attemptId: "attempt-filter", prepare: async () => ({ ok: true, inventory: { space, agents: [unadoptable, wrongPath] } }), abort: async () => ({ ok: true }), log: (message) => filteredLogs.push(message) });
  check("unadoptable runtime and wrong path are skipped with reasons", filtered.written.length === 0 && filtered.skipped.some((entry) => entry.includes("unadoptable: runtime")) && filtered.skipped.some((entry) => entry.includes("wrong-path: credential")) && filteredLogs.length === 2 && !readSeatRecord(root, space, "unadoptable") && !readSeatRecord(root, space, "wrong-path"));

  const refusedRoot = join(root, "refused");
  let refusedWrites = 0, refusedAborts = 0;
  const refused = await exportSeatRecords({ root: refusedRoot, space, instanceId, attemptId: "attempt-refused", prepare: async () => ({ ok: false, error: "seat failed" }), abort: async () => { refusedAborts++; return { ok: true }; }, log: () => { refusedWrites++; } });
  check("refused prepare records manager error and writes nothing", refused.prepareError === "seat failed" && refused.written.length === 0 && refusedWrites === 0 && inventory.agents.every((entry) => readSeatRecord(refusedRoot, space, entry.name) === undefined));
  check("refused prepare still aborts", refusedAborts === 1);

  const thrownRoot = join(root, "thrown");
  let thrownAborts = 0;
  const thrown = await exportSeatRecords({ root: thrownRoot, space, instanceId, attemptId: "attempt-thrown", prepare: async () => { throw new Error("prepare failed"); }, abort: async () => { thrownAborts++; return { ok: true }; } });
  check("thrown prepare reports error and writes nothing", thrown.prepareError === "prepare failed" && thrown.written.length === 0 && inventory.agents.every((entry) => readSeatRecord(thrownRoot, space, entry.name) === undefined));
  check("thrown prepare still aborts", thrownAborts === 1);

  let retryTime = 0, retryAborts = 0, retryLogs = 0;
  const retry = await exportSeatRecords({ root: thrownRoot, space, instanceId, attemptId: "attempt-retry", prepare: async () => { throw new Error("prepare timed out"); }, abort: async () => { retryAborts++; return retryAborts < 3 ? { ok: false, error: "still preparing or draining" } : { ok: true }; }, abortRetryNow: () => retryTime, abortRetryWait: async (ms) => { retryTime += ms; }, log: () => { retryLogs++; } });
  check("preparation refusal retries until abort succeeds", retry.prepareError === "prepare timed out" && retryAborts === 3 && retryLogs === 2 && retry.abortError === undefined);

  let limitTime = 0, limitAborts = 0;
  const limit = await exportSeatRecords({ root, space, instanceId, attemptId: "attempt-limit", prepare: async () => ({ ok: false }), abort: async () => { limitAborts++; return { ok: false, error: "still preparing or draining" }; }, abortRetryLimitMs: 5_000, abortRetryNow: () => limitTime, abortRetryWait: async (ms) => { limitTime += ms; } });
  check("abort retry limit reports last error", limitAborts === 3 && limit.abortError === "still preparing or draining");

  let lostAborts = 0;
  const lost = await exportSeatRecords({ root, space, instanceId, attemptId: "attempt-lost", prepare: async () => ({ ok: false }), abort: async () => { lostAborts++; if (lostAborts === 1) throw new Error("lost reply"); return { ok: false, error: "is not the active manager attempt" }; }, abortRetryWait: async () => {} });
  check("lost abort reply followed by inactive attempt succeeds", lostAborts === 2 && lost.abortError === undefined);

  let otherAborts = 0;
  const other = await exportSeatRecords({ root, space, instanceId, attemptId: "attempt-other", prepare: async () => ({ ok: true, inventory: { space, agents: [] } }), abort: async () => { otherAborts++; return { ok: false, error: "is not the active manager attempt" }; }, abortRetryWait: async () => {} });
  check("inactive abort after successful prepare is reported", otherAborts === 1 && other.abortError === "is not the active manager attempt");
  const inactive = await exportSeatRecords({ root, space, instanceId, attemptId: "attempt-inactive", prepare: async () => ({ ok: false, error: "prepare refused" }), abort: async () => ({ ok: false, error: "is not the active manager attempt" }) });
  check("inactive abort after failed prepare is not a fence failure", inactive.prepareError === "prepare refused" && inactive.abortError === undefined);

  const failureLogs: string[] = [];
  const abortFailure = await exportSeatRecords({ root, space, instanceId, attemptId: "attempt-abort-failure", prepare: async () => ({ ok: true, inventory: { space, agents: [] } }), abort: async () => ({ ok: false, error: "fenced" }), log: (message) => failureLogs.push(message) });
  check("abort failure is reported", abortFailure.abortError === "fenced" && failureLogs.some((message) => message.includes("A fenced manager stops renewing seat credentials") && message.includes(`cotal invoke ep:manager abort-preservation --admin --on '${instanceId}' --space '${space}' --args '{"attemptId":"attempt-abort-failure"}'`)));
} finally {
  rmSync(root, { recursive: true, force: true });
}
