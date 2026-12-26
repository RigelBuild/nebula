// Generated from shard-delegation.mjs by gen-ci-suites-dts.mts. Do not edit: run `pnpm gen:ci-suites-dts`.
// The .mjs module is the only source of truth; `pnpm smoke:ci-declarations` fails if this drifts.

/** @typedef {{ suite: string, shard: number, count: number, pinnedShard: number | undefined, pinnedCount: number, platform: string, githubActions: string | undefined }} DelegationRoute */
/** @param {DelegationRoute} route @returns {boolean} */
export function isDelegatedShard(route: DelegationRoute): boolean;
/** @typedef {{ delegated: boolean, bin: string, args: string[], path: string, runMarker: string, brokerScope: string, timeoutSeconds?: number }} SuiteInvocationInput */
/** @param {SuiteInvocationInput} input @returns {{ bin: string, args: string[] }} */
export function suiteInvocation(input: SuiteInvocationInput): {
    bin: string;
    args: string[];
};
/** Run the requested command with the delegated suite's privilege, outside its cgroup scope. */
/** @param {{ delegated: boolean, bin: string, args: string[], path: string, pythonPath?: string }} input @returns {{ bin: string, args: string[] }} */
export function reaperInvocation(input: {
    delegated: boolean;
    bin: string;
    args: string[];
    path: string;
    pythonPath?: string;
}): {
    bin: string;
    args: string[];
};
/** The visible fallback is an operational warning, not an implicit claim that delegation worked. */
/** @param {{ suite: string, delegated: boolean }} input @returns {string | undefined} */
export function delegationFallback(input: {
    suite: string;
    delegated: boolean;
}): string | undefined;
/** Keep only the explicit cgroup delegation declaration across a suite's COTAL_ scrub. */
/** @param {Record<string, string | undefined>} environment @returns {Record<string, string>} */
export function preserveSeatCgroupDelegation(environment: Record<string, string | undefined>): Record<string, string>;
/** The only smoke suite whose runner requires a system-delegated cgroup. */
export const DELEGATED_SUITE: "smoke:manager-stop-reap";
export type DelegationRoute = {
    suite: string;
    shard: number;
    count: number;
    pinnedShard: number | undefined;
    pinnedCount: number;
    platform: string;
    githubActions: string | undefined;
};
export type SuiteInvocationInput = {
    delegated: boolean;
    bin: string;
    args: string[];
    path: string;
    runMarker: string;
    brokerScope: string;
    timeoutSeconds?: number;
};
