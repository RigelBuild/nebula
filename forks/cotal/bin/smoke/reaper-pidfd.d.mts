// Generated from reaper-pidfd.mjs by gen-ci-suites-dts.mts. Do not edit: run `pnpm gen:ci-suites-dts`.
// The .mjs module is the only source of truth; `pnpm smoke:ci-declarations` fails if this drifts.

/** @param {string | undefined} [searchPath] @returns {string | undefined} */
export function resolvePython3Path(searchPath?: string | undefined): string | undefined;
/** @typedef {{ supported: boolean, error?: string }} PidfdSupport */
/** @typedef {{ status: "signaled" | "gone" | "failed", error?: string }} PidfdSignalResult */
/** @typedef {{ command: string, startTime: string }} ProcessIdentity */
/** @returns {PidfdSupport} */
export function checkPidfdSupport({ pythonPath }?: {
    pythonPath?: string | undefined;
}): PidfdSupport;
/**
 * Read Linux process command and start time from one /proc stat record.
 * @param {number} pid
 * @param {{ readStat?: (pid: number) => string }} [options]
 * @returns {ProcessIdentity | undefined}
 */
export function readProcessIdentity(pid: number, { readStat }?: {
    readStat?: (pid: number) => string;
}): ProcessIdentity | undefined;
/**
 * Record a child identity immediately after spawn. If it cannot be read, stop and reap that exact
 * ChildProcess handle before refusing to continue.
 * @param {Parameters<typeof killOwnedChildAndWait>[0]} child
 * @param {string} marker
 * @param {{ readIdentity?: typeof readProcessIdentity }} [options]
 */
export function captureSpawnedIdentity(child: Parameters<typeof killOwnedChildAndWait>[0], marker: string, { readIdentity }?: {
    readIdentity?: typeof readProcessIdentity;
}): Promise<{
    pid: number;
    marker: string;
    command: string;
    startTime: string;
}>;
/**
 * Recheck a scanned process through pidfd and signal only the pinned identity.
 * `beforeSignal`, `readIdentity`, `runSignal`, and `checkSupport` are injectable regression seams.
 * @param {number} pid
 * @param {ProcessIdentity | undefined} identity
 * @param {string[]} markers
 * @param {{ beforeSignal?: (pid: number) => void, readIdentity?: (pid: number) => ProcessIdentity | undefined, runSignal?: typeof spawnSync, checkSupport?: typeof checkPidfdSupport, pythonPath?: string }} [options]
 * @returns {PidfdSignalResult}
 */
export function signalByPidfd(pid: number, identity: ProcessIdentity | undefined, markers: string[], { beforeSignal, readIdentity, runSignal, checkSupport, pythonPath }?: {
    beforeSignal?: (pid: number) => void;
    readIdentity?: (pid: number) => ProcessIdentity | undefined;
    runSignal?: typeof spawnSync;
    checkSupport?: typeof checkPidfdSupport;
    pythonPath?: string;
}): PidfdSignalResult;
export type PidfdSupport = {
    supported: boolean;
    error?: string;
};
export type PidfdSignalResult = {
    status: "signaled" | "gone" | "failed";
    error?: string;
};
export type ProcessIdentity = {
    command: string;
    startTime: string;
};
/** @param {import("node:child_process").ChildProcess} child @returns {Promise<void>} */
declare function killOwnedChildAndWait(child: import("node:child_process").ChildProcess): Promise<void>;
import { spawnSync } from "node:child_process";
export {};
