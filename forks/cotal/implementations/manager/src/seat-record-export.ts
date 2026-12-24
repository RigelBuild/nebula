import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
import { agentLifecycleSecretFilePaths } from "@cotal-ai/workspace";
import type { SeatRecord } from "./resume.js";
import { readSeatRecord, writeSeatRecord } from "./resume.js";

export interface SeatRecordExportInventory {
  space: string;
  agents: SeatRecord["agent"][];
}

export interface SeatRecordExportReply {
  ok: boolean;
  inventory?: SeatRecordExportInventory;
  error?: string;
}

export interface SeatRecordExportResult {
  written: string[];
  skipped: string[];
  failed: string[];
  prepareError?: string;
  abortError?: string;
}

export async function exportSeatRecords(options: {
  root: string;
  space: string;
  instanceId: string;
  attemptId: string;
  prepare: (attemptId: string) => Promise<SeatRecordExportReply>;
  abort: (attemptId: string) => Promise<{ ok: boolean; error?: string }>;
  abortRetryLimitMs?: number;
  abortRetryWait?: (ms: number) => Promise<void>;
  abortRetryNow?: () => number;
  log?: (message: string) => void;
}): Promise<SeatRecordExportResult> {
  const result: SeatRecordExportResult = { written: [], skipped: [], failed: [] };
  const log = options.log ?? (() => {});
  let prepareSucceeded = false;
  try {
    let prepared: SeatRecordExportReply;
    try {
      prepared = await options.prepare(options.attemptId);
    } catch (error) {
      result.prepareError = error instanceof Error ? error.message : String(error);
      return result;
    }
    if (!prepared.ok) {
      result.prepareError = prepared.error ?? "manager refused preservation prepare";
      return result;
    }
    prepareSucceeded = true;
    if (!prepared.inventory) {
      result.prepareError = prepared.error ?? "manager prepare returned no inventory";
      return result;
    }
    if (prepared.inventory.space !== options.space) {
      result.prepareError = `manager inventory is for space ${prepared.inventory.space}, not ${options.space}`;
      return result;
    }
    for (const agent of prepared.inventory.agents) {
      const reason = agent.identity.mode !== "static" ? "identity is not static"
        : !["pty", "holder", "tmux"].includes(agent.launch.runtime) ? `runtime ${agent.launch.runtime} cannot adopt a seat`
        : resolve(agent.identity.credential.path) !== resolve(agentLifecycleSecretFilePaths(options.root, options.space, agent.name, agent.identity.lifecycleUid).creds) ? "credential is not at this lifecycle's manager-owned path"
        : undefined;
      if (reason) {
        result.skipped.push(`${agent.name}: ${reason}`);
        log(`skipped ${agent.name}: ${reason}`);
        continue;
      }
      try {
        const existing = readSeatRecord(options.root, agent.space, agent.name);
        if (existing?.agent.identity.lifecycleUid === agent.identity.lifecycleUid) {
          result.skipped.push(`${agent.name}: its lifecycle record already exists`);
          log(`skipped ${agent.name}: its lifecycle record already exists`);
          continue;
        }
        writeSeatRecord(options.root, {
          version: "cotal-seat-record/v1",
          instanceId: options.instanceId,
          crashes: [],
          agent,
        });
        result.written.push(agent.name);
        log(`wrote ${agent.name}`);
      } catch (error) {
        result.failed.push(agent.name);
        log(`failed ${agent.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  } finally {
    const now = options.abortRetryNow ?? Date.now;
    const wait = options.abortRetryWait ?? delay;
    const deadline = now() + (options.abortRetryLimitMs ?? 300_000);
    let earlierThrow = false;
    while (true) {
      let error: string;
      let threw = false;
      try {
        const aborted = await options.abort(options.attemptId);
        if (aborted.ok) break;
        error = aborted.error ?? "manager refused preservation abort";
      } catch (caught) {
        threw = true;
        error = caught instanceof Error ? caught.message : String(caught);
      }
      if ((earlierThrow || !prepareSucceeded) && error.includes("is not the active manager attempt")) break;
      if (threw) earlierThrow = true;
      const remaining = deadline - now();
      if ((!threw && !error.includes("still preparing or draining")) || remaining <= 2_000) {
        result.abortError = error;
        break;
      }
      log(`retrying preservation abort for attempt ${options.attemptId}: ${error}`);
      await wait(2_000);
      if (now() >= deadline) {
        result.abortError = error;
        break;
      }
    }
    if (result.abortError !== undefined) {
      const args = JSON.stringify({ attemptId: options.attemptId }).replaceAll("'", "'\\''");
      const shellWord = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
      log(`Preservation abort failed: ${result.abortError}. A fenced manager stops renewing seat credentials. Do not stop or restart it while fenced. Recover with: cotal invoke ep:manager abort-preservation --admin --on ${shellWord(options.instanceId)} --space ${shellWord(options.space)} --args '${args}'`);
    }
  }
  return result;
}
