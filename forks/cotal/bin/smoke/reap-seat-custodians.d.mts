// Generated from reap-seat-custodians.mjs by gen-ci-suites-dts.mts. Do not edit: run `pnpm gen:ci-suites-dts`.
// The .mjs module is the only source of truth; `pnpm smoke:ci-declarations` fails if this drifts.

/**
 * One live custodian. The scanner attaches a start identity internally; public reports omit it.
 * @typedef {{ pid: number, run: string | undefined, identity?: ReturnType<typeof readProcessIdentity> }} CustodianRow
 */
/**
 * A custodian the reaper could not signal.
 * @typedef {{ pid: number, run: string, error: string }} CustodianFailure
 */
/**
 * What one pass did. `supported` is false where `/proc` or pidfd cannot be used, so a caller can tell
 * "nothing leaked" from "nothing was looked at".
 * @typedef {{ inspected: number, reaped: CustodianRow[], failed: CustodianFailure[], unattributed: number, otherRuns: number, supported: boolean, unsupportedReason?: string }} CustodianReapReport
 */
/**
 * Every live seat custodian, as `{ pid, run }`. Linux only: the custody transport is.
 * @returns {CustodianRow[] | undefined}
 */
export function listCustodians(): CustodianRow[] | undefined;
/**
 * Kill every custodian carrying `run`, and report what was left alone.
 * @param {string} run
 * @returns {CustodianReapReport}
 */
export function reapRunCustodians(run: string): CustodianReapReport;
/**
 * Print what a pass found, naming what it could not claim so silence is never read as cleanliness.
 * @param {string} cmd
 * @param {CustodianReapReport} report
 */
export function reportCustodians(cmd: string, report: CustodianReapReport): void;
/** The flag `@cotal-ai/seat` puts on every custodian's argv. Duplicated as a literal on purpose:
 *  this file runs from the CI runner before any workspace build, so it must not import a built
 *  package. `seat-run-marker.smoke.ts` asserts the two are equal, so the duplication cannot drift. */
export const RUN_MARKER_FLAG: "--cotal-run";
/**
 * One live custodian. The scanner attaches a start identity internally; public reports omit it.
 */
export type CustodianRow = {
    pid: number;
    run: string | undefined;
    identity?: ReturnType<typeof readProcessIdentity>;
};
/**
 * A custodian the reaper could not signal.
 */
export type CustodianFailure = {
    pid: number;
    run: string;
    error: string;
};
/**
 * What one pass did. `supported` is false where `/proc` or pidfd cannot be used, so a caller can tell
 * "nothing leaked" from "nothing was looked at".
 */
export type CustodianReapReport = {
    inspected: number;
    reaped: CustodianRow[];
    failed: CustodianFailure[];
    unattributed: number;
    otherRuns: number;
    supported: boolean;
    unsupportedReason?: string;
};
import { readProcessIdentity } from "./reaper-pidfd.mjs";
