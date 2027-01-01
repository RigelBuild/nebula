/**
 * EVERY CONTRACT DOCUMENT THIS REPO DECLARES STILL COMPILES UNDER THE PROFILE.
 *
 * The profile refuses any keyword outside its admitted vocabulary (SPEC §13.7) rather than ignoring
 * it as JSON Schema would. That inversion is right — counting only recognised keywords is what let
 * `contentSchema` and `dependencies` through uncounted — but it is the one change in this area that
 * REFUSES MORE, so it can break a document that registered before. This asserts that none of ours
 * is such a document.
 *
 * WHY A SUITE AND NOT A ONE-OFF CHECK. The proof is only worth having if it runs again. Any future
 * schema edit, or any narrowing of the vocabulary, can turn one of these into a `contract-invalid`
 * at import — and the manager compiles its whole contract set AT IMPORT, so the failure mode is a
 * process that will not start. That is a red worth catching in the gate rather than at a customer's
 * boot.
 *
 * WHAT IT COVERS, and the scope was chosen by enumeration rather than by assumption. `compileContract`
 * call sites across every tree: `packages/` and `implementations/` only — `extensions/`, `examples/`,
 * `bin/`, `deploy/` and `scripts/` have ZERO. The `schema:` fields in `extensions/connector-core`
 * look like a counterexample and are not: they are Zod raw shapes handed to the MCP SDK
 * (`z.string().optional().describe(…)`), never JSON Schema, and never reach the profile. Checked by
 * reading the literals, because the type comment saying so is not evidence.
 *
 * WHAT IT DOES NOT COVER, said plainly: schemas registered by a CALLER at runtime. `endpoint-traits`
 * and `endpoint-invoke` compile documents read from the contract store, which are user-supplied by
 * construction. Those are exactly the population the vocabulary refusal can break, and no suite in
 * this repo can enumerate them — which is why the change ships with a changeset that says so.
 *
 * Run: pnpm smoke:contract-vocabulary
 */
import { spawn } from "node:child_process";
import { join } from "node:path";
import {
  compileContract, VOID_SCHEMA, SPAWN_INPUT_SCHEMA, SPAWN_OUTPUT_SCHEMA,
  GRACEFUL_INPUT_SCHEMA, STOP_OUTPUT_SCHEMA, INSPECT_INPUT_SCHEMA, AGENT_ROW_SCHEMA,
  CANCEL_INPUT_SCHEMA, TURN_YIELD_OUTPUT_SCHEMA, MANAGER_GRANT_POLICIES,
} from "@cotal-ai/core";
<<<<<<< 06759718a1562939e2a506af0dbf2e11794d05c8
import { managerClusterDocument, managerContractArtifactValues } from "../src/manager-service-contract.js";
const TSX = join(import.meta.dirname, "..", "..", "..", "node_modules", ".bin", "tsx");
=======
import { managerClusterDocument, managerCommandDefs, managerContractArtifactValues } from "../src/manager-service-contract.js";
>>>>>>> 69523c378f20847c172e7d8f611e78fe2b74d0ff

let checked = 0;
let refused = 0;

/** Reports EVERY document by name, pass or fail. A count alone would let an empty input set read as
 *  success — the vacuous-instrument shape this campaign kept finding. The total is asserted below
 *  against a floor for the same reason. */
function check(label: string, root: unknown): void {
  checked++;
  try {
    compileContract({ root: root as Record<string, unknown> });
    console.log(`  ok    ${label}`);
  } catch (e) {
    refused++;
    console.log(`  FAIL  ${label}: ${(e as Error).message.slice(0, 140)}`);
  }
}

console.log("contract documents this repo declares, compiled under the live profile\n");

// Core's canonical payload-free artifact.
//
// `DESCRIBE_ANSWER_SCHEMA` is the other document core declares, and it is NOT checked here because
// it is module-private in `endpoint-serve.ts`. Stated rather than quietly omitted: it is covered
// only indirectly, by any suite that stands up a serving endpoint, since `serveEndpoint` compiles
// it on the describe rail. Exporting it to widen this file's reach would add public surface to the
// wire package for a test's convenience, which is the wrong trade.
check("core VOID_SCHEMA", VOID_SCHEMA);

// The manager's service contract: 23 schemas, compiled at IMPORT. Reaching this line already proves
// they compile — the import above would have thrown otherwise — so the loop's value is naming which
// document failed if one ever does, rather than leaving a stack trace at module load.
const artifacts = managerContractArtifactValues();
artifacts.forEach((a, i) => {
  // The closure manifests (`{v, root, members}`) are published beside each root but are not schemas.
  if (a && typeof a === "object" && "members" in (a as object) && "root" in (a as object)) return;
  check(`manager contract artifact #${i}`, a);
});

// A FLOOR, so a future refactor that stops producing artifacts cannot pass this file by checking
// nothing. 23 schemas plus core's void schema; the floor is deliberately below that rather than
// equal to it, because this asserts "the set is not empty or gutted", not "the set never grows".
const FLOOR = 20;
const enough = checked >= FLOOR;
if (!enough) console.log(`  FAIL  only ${checked} documents reached the check (floor ${FLOOR}) - the input set collapsed`);

const grantDefs = managerCommandDefs({} as Parameters<typeof managerCommandDefs>[0]);
const grantNames = new Set(grantDefs.map(def => def.command));
const declared = managerClusterDocument().commands;
const existingPolicies = {
  "agent-app-account": "ManagerAgentApps checks current host authority for the computer's owner before every request, before a change and before the reply.",
  "agent-app-manage": "ManagerAgentApps checks current host authority for the computer's owner before every request, before a change and before the reply.",
  "skill-packages": "ManagerSkills checks current host skills authority before listing packages.",
  "add-skill-package": "ManagerSkills checks current host skills authority before adding a package.",
  "agent-skills": "ManagerSkills checks current host skills authority before reading a seat's selection.",
  "change-agent-skills": "ManagerSkills checks current host skills authority before changing a seat's selection.",
  "chat-receive": "The host checks the person's current grant before it gives out the name a new transfer needs. Later calls reach only the caller's own transfer, so it can always be ended.",
  "chat-send": "The host checks the person's current grant before it gives out the name a new transfer needs. Later calls reach only the caller's own transfer, so it can always be ended. Measuring reads only the size of a session the caller listed.",
  slots: "Only static Managers have durable slot rows.",
  "turn-participate": "The baseline command serves the caller's own seat and pending turn.",
  "turn-pending": "The baseline command reads only the caller's own pending turn.",
  "turn-yield": "The baseline command yields only the turn addressed to the caller's lifecycle.",
  "turn-unconfirmed": "The baseline command reports delivery for the caller's own pending turn.",
  cancel: "Cancels only the caller's accepted turn through its authenticated goal reference.",
  stop: "The baseline command stops only the caller's own seat.",
  "goal-result": "The outcome lookup uses the authenticated caller's own goal reference.",
  "chat-session-open": "The handler refuses outside static-auth spaces.",
  "chat-session-retire": "The handler refuses outside static-auth spaces.",
  purge: "adminGated checks current admin before purge.",
  "set-limits": "authorizeManagerLimitChange requires a static issued owner instrument or a fresh hosted owner-admin check.",
  "resume-preserved": "adminGated checks current admin before resume.",
  "commit-resume": "adminGated checks current admin before committing resume.",
  "finalize-resume": "adminGated checks current admin before finalizing resume.",
  "prepare-preservation": "adminGated checks current admin before preparing preservation.",
  "commit-preservation": "adminGated checks current admin before committing preservation.",
  "abort-preservation": "adminGated checks current admin before aborting preservation.",
  "transcript-receive": "adminGated checks current admin before receiving the transcript.",
};
const existingNames = new Set(grantDefs.filter(def => def.grantPolicy === "existing").map(def => def.command));
const grantCensus = grantNames.size === grantDefs.length && grantNames.size === declared.length &&
  declared.every(row => grantNames.has(row.name)) && grantDefs.every(def => MANAGER_GRANT_POLICIES.includes(def.grantPolicy)) &&
  existingNames.size === Object.keys(existingPolicies).length && Object.keys(existingPolicies).every(name => existingNames.has(name));
checked++;
if (!grantCensus) refused++;
console.log(`  ${grantCensus ? "ok  " : "FAIL"}  command policy census (${grantDefs.length} Manager commands)`);

// THE IMPORT-COST CELL (#1323): importing the contract module must not compile the schemas. The
// probe wraps the Ajv constructor used by the core package, imports the dependency floor, then
// counts actual compile calls while loading the manager contract module and reading one digest.
// This measures compiler work directly, without a runner-speed threshold or process-wide CPU sample.
const PROBE = join(import.meta.dirname, "_probe-1323-contract-import.ts");
const probeCompileCalls = (): Promise<{ importCalls: number; controlCalls: number }> =>
  new Promise((resolve, reject) => {
    const child = spawn(TSX, [PROBE], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (b) => (out += b.toString()));
    child.stderr.on("data", (b) => (err += b.toString()));
    child.on("error", reject);
    child.on("exit", (rc) => {
      const m = /PROBE (\d+) (\d+)/.exec(out);
      if (rc !== 0 || !m) return reject(new Error(`compile probe exited ${rc}: ${out.trim().slice(0, 200)} ${err.trim().slice(-300)}`));
      resolve({ importCalls: Number(m[1]), controlCalls: Number(m[2]) });
    });
  });
let lazyOk = false;
let lazyDetail = "";
try {
  const { importCalls, controlCalls } = await probeCompileCalls();
  lazyOk = importCalls === 0 && controlCalls > 0;
  lazyDetail = `module import invoked Ajv.compile ${importCalls} times (expected 0); positive control invoked it ${controlCalls} times (expected >0)`;
} catch (e) {
  lazyDetail = `probe failed: ${(e as Error).message}`;
}
console.log(`  ${lazyOk ? "ok  " : "FAIL"}  importing the contract module compiles nothing (describe-only readers pay no Ajv): ${lazyDetail}`);

// THE DIGEST-IDENTITY CELL: the cluster document's source-derived digests must be the SAME VALUES
// compileContract returns as closureDigest — that equality is what lets the document pin digests
// without compiling while a compiled pair still registers under the document's pins. One command
// proves it end to end (the document's first row), against the SAME compiled validator the serve
// table would carry.
let digestOk = false;
{
  const doc = managerClusterDocument();
  const first = doc.commands[0]!;
  // A real compiled pair, through the same lazy export a caller hand-imports: its closure digests
  // must equal the document's source-derived pins for the SAME command.
  const { MANAGER_CONTRACTS } = await import("../src/manager-service-contract.js");
  const pair = MANAGER_CONTRACTS[first.name];
  digestOk = pair.input.closureDigest === first.inputDigest && pair.output.closureDigest === first.outputDigest;
  if (digestOk) {
    checked++;
    console.log(`  ok    cluster document digest == compiled closure digest (${first.name})`);
  } else {
    refused++;
    console.log(`  FAIL  cluster document digest != compiled closure digest (${first.name}): ${first.inputDigest} vs ${pair.input.closureDigest}`);
  }
}

// Runtime stand-ins and the manager must compile the same immutable command shapes.
const shared = [
  ["spawn", "input", SPAWN_INPUT_SCHEMA], ["spawn", "output", SPAWN_OUTPUT_SCHEMA],
  ["despawn", "input", GRACEFUL_INPUT_SCHEMA], ["despawn", "output", STOP_OUTPUT_SCHEMA],
  ["inspect", "input", INSPECT_INPUT_SCHEMA], ["inspect", "output", AGENT_ROW_SCHEMA],
  ["cancel", "input", CANCEL_INPUT_SCHEMA], ["cancel", "output", TURN_YIELD_OUTPUT_SCHEMA],
] as const;
const deeplyFrozen = (value: unknown): boolean => value === null || typeof value !== "object" ||
  (Object.isFrozen(value) && Object.values(value).every(deeplyFrozen));
const { MANAGER_CONTRACTS } = await import("../src/manager-service-contract.js");
let sharedChecked = 0;
for (const [command, direction, root] of shared) {
  const actual = compileContract({ root }).closureDigest;
  const valid = actual === MANAGER_CONTRACTS[command][direction].closureDigest && deeplyFrozen(root);
  sharedChecked++;
  checked++;
  if (!valid) refused++;
  console.log(`  ${valid ? "ok  " : "FAIL"}  shared ${command} ${direction} is frozen and matches the manager`);
}
if (sharedChecked !== 8) {
  refused++;
  console.log(`  FAIL  checked ${sharedChecked} shared command schemas, expected 8`);
}

const pass = refused === 0 && enough && lazyOk;
console.log(`\ncontract vocabulary (${checked} checks)  ${refused} refused by the admitted vocabulary`);
console.log(`\nCONTRACT VOCABULARY ${pass ? "OK ✅" : "FAILED ❌"}`);
process.exit(pass ? 0 : 1);
