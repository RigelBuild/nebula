/**
 * The shipped Manager status contract must tell a browser whether each connector publishes the event
 * plane. This checks that connector rows retain the event-plane fact alongside the current fork's manager surface.
 *
 * Run: pnpm exec tsx implementations/manager/smoke/status-connector-event-plane.smoke.ts
 */
import { managerShippedSurface, MANAGER_STATUS_CONTRACT } from "../src/manager-service-contract.js";

let passed = 0;
let failed = 0;
function check(name: string, condition: unknown, detail?: unknown): void {
  if (condition) {
    passed++;
    console.log(`PASS ${name}`);
  } else {
    failed++;
    console.log(`FAIL ${name}${detail === undefined ? "" : ` :: ${JSON.stringify(detail)}`}`);
  }
}

const shipped = managerShippedSurface();
const base = {
  instanceId: "a".repeat(26),
  execution: "runtime",
  runtime: "pty",
  custody: "legacy",
  runHosting: false,
  terminalSessions: true,
  agentCount: 0,
  uptimeMs: 1,
  classSpawn: true,
  staticReconciliation: { state: "idle", failures: [], retainedCustody: 0, deferredSeats: 0 },
};

const status = (eventPlane: boolean) => ({
  ...base,
  connectors: [{ agent: "probe", state: "available", binaries: {}, eventPlane, prompts: false, askPermissions: false, reasoningEvents: false }],
});

<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
check("revision 54 retains connector event-plane facts", shipped.revision === 54 && shipped.names.includes("status"), shipped);
=======
check("the Manager contract retains connector event-plane facts at revision 67", shipped.revision === 67, shipped);
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
check("status accepts eventPlane true on a connector row", MANAGER_STATUS_CONTRACT.output.validate(status(true)) === true);
check("status accepts eventPlane false on a connector row", MANAGER_STATUS_CONTRACT.output.validate(status(false)) === true);
check("status requires an explicit eventPlane fact and never defaults it to true",
  MANAGER_STATUS_CONTRACT.output.validate({ ...base, connectors: [{ agent: "probe", state: "available", binaries: {}, prompts: false, askPermissions: false, reasoningEvents: false }] }) === false);
check("status keeps connector eventPlane typed as a boolean",
  MANAGER_STATUS_CONTRACT.output.validate({ ...base, connectors: [{ agent: "probe", state: "available", binaries: {}, eventPlane: "yes", prompts: false, askPermissions: false, reasoningEvents: false }] }) === false);

console.log(`\n${passed} passed, ${failed} failed`);
const EXPECTED = 5;
if (passed + failed !== EXPECTED) {
  console.log(`FAIL expected ${EXPECTED} cells, ran ${passed + failed}`);
  failed++;
}
if (failed) process.exitCode = 1;
