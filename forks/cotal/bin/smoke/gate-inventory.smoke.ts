/**
 * Every `smoke:*` script must be RUN by something, or be listed here with a reason.
 *
 * This exists because the same defect kept arriving by different routes: a suite that proves
 * something real, is never executed by any automated path, and therefore proves nothing until
 * somebody runs it by hand. `smoke:manager-coexist` was the case that finally got it named — it
 * existed, passed 4/0, and had never been in `smoke:ci`. It was found by accident.
 *
 * A one-off diff someone remembers to run has exactly the failure mode it is checking for, so the
 * inventory is a gated suite: anything ungated and not on {@link UNGATED} fails here, immediately,
 * in the same run that added it.
 *
 * WHAT THIS DOES NOT CATCH, so nobody mistakes it for full coverage: a suite can be gated and still
 * prove nothing. `smoke:sibling-mint-fence` and `smoke:secret-store-seam` sat inside `smoke:ci`
 * while dying in their own setup on a stale `serverConfig` signature — present, named after the
 * thing they claimed to prove, and vacuous. This checks that a suite is REACHED, never that it
 * asserts anything once reached. The two halves need different instruments.
 *
 * Run: pnpm smoke:gate-inventory
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { parse as parseYaml } from "yaml";
import { readCiSuites, ciChainBody } from "./ci-suites.mjs";
import { LIVE_QUARANTINED, QUARANTINED } from "./ci-quarantine.mjs";
import { duplicateObjectKeys } from "./json-duplicate-keys.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * Suites deliberately not run by any automated path, each with the reason it is excluded.
 *
 * BE HONEST ABOUT WHAT THIS LIST IS. The entries below were the state of the repo when this check
 * was introduced; they are GRANDFATHERED DEBT, not forty-two individually justified decisions. The
 * reasons are grouped by inspection and several deserve a closer look than they have had. Recording
 * them as inventory is the point: the set stops growing silently, and shrinking it is ordinary work
 * against a written list rather than an archaeology exercise.
 *
 * ADDING A LINE HERE IS A DECISION, NOT A FIX. If a suite proves shipped behaviour, gate it.
 *
 * TWO KINDS OF EXCLUSION LIVE HERE AND THEY ARE NOT THE SAME KIND OF THING.
 *
 *   A STANDING DECISION - "no CI runner has this tooling", "this needs a real broker and an
 *   install tree". Nothing is expected to change. The entry is permanent and correct.
 *
 *   DEBT WITH A FUSE - "this suite is red" or "this suite is flaky". Something IS wrong, someone
 *   is expected to fix it, and the entry is supposed to disappear.
 *
 * Until now both were written the same way: a key and a sentence. So a red suite parked here was
 * indistinguishable from one that legitimately does not belong in CI, and the list could not tell
 * you how much debt it was carrying. That is how `smoke:auth` sat here for six weeks with its
 * cause correctly diagnosed in its own reason string - the note was accurate, and nothing counted
 * it or expected it to end.
 *
 * So the second kind carries a {@link BROKEN} prefix and is counted separately, the way UNTRIAGED
 * already is. The count is not a failure and is not enforced: it is a number that is supposed to
 * go down, printed where the person adding the next entry will see it.
 */

/** Reason prefix for the debt-with-a-fuse class: the suite is red, flaky, or otherwise not
 *  working, and the entry is expected to be removed once it is fixed. Distinct from a standing
 *  decision, which needs no fuse and is written as a plain reason. */
const BROKEN = "BROKEN:";

<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
type UngatedExemption =
  | { reason: string; recheckBy: string; permanent?: never }
  | { reason: string; permanent: true; recheckBy?: never };
// 26 → 25: `smoke:delivery-broker-coupling` left the untriaged set by being gated, not by being
// re-explained. It had been exempt as debt while silently grading nothing, the daemon it spawned
// refused at startup, and the refusal satisfied its own "exits when the broker is gone" assertion.
// 25 → 15: the whole remaining untriaged set went the same way on 2026-10-01, ten suites run and
// then gated. At that point, standing decisions plus the usermode backup exemption remained.
// 15 → 16 on 2026-10-19: the Claude plugin refresh suite drives a real claude CLI, as the user-mode
// manifest suite does.
// 16 → 17 on 2026-11-01: the auth-oracle-order suite takes an installed npm prefix and an evidence
// directory as arguments, which no CI job supplies.
// The personal Codex native suite also needs an installed Codex CLI; its model is local and scripted.
// The personal Codex local-mesh suite needs the same Codex CLI.
// 17 → 21 on 2026-11-07: five upstream-red suites remain ungated per fork policy; backup-perms:live
// left UNGATED when it was gated by a chain fragment.
// 23 → 26: three new upstream suites remain ungated on main@upstream, per fork policy.
// 26 → 29: three upstream suites are not gated on main@upstream; keep them out of the fork gate.
// 29 → 31 on 2026-12-08: the two quarantined suites left the CI chain and moved here with no recheckBy.
// 31 → 28 on 2026-12-22: restore, conservation and faults joined smoke:ci with passing evidence
// from 0f727928; usermode remained exempt at that point.
// 28 → 27 on 2026-12-22: backup usermode joined smoke:ci with passing evidence from 40040d31.
const EXPECTED_EXEMPTIONS = 27;
const standing = (reason: string): UngatedExemption => ({ reason, recheckBy: "2026-11-30" });
const UNGATED: Record<string, UngatedExemption> = {
  // Need external tooling no CI runner has.
  "smoke:orca:live": { reason: "drives the public orca CLI", recheckBy: "2026-12-31" },
  "smoke:orca-e2e:live": { reason: "drives the public orca CLI", recheckBy: "2026-12-31" }, "smoke:pi": { reason: "pi-sdk.smoke.ts starts a JetStream broker via resolveNatsServer(): a nats-server on PATH or the bundled @eplightning/nats-server, unless PI_EVENTS_TEST_SERVER names an existing broker", recheckBy: "2026-12-31" }, "smoke:codex-live": { reason: "needs a logged-in codex CLI", recheckBy: "2026-12-31" },
  "smoke:codex-tui-live": { reason: "needs a codex TUI session", recheckBy: "2026-12-31" },
  "smoke:personal-codex-native:live": { reason: "needs an installed codex CLI with native plugins and thread queue APIs; uses an isolated home and a local scripted model", recheckBy: "2026-12-31" },
  "smoke:personal-codex-local:live": { reason: "needs an installed codex CLI with native plugins and thread queue APIs; uses an isolated home, local meshes and a local scripted model", recheckBy: "2026-12-31" },
  "smoke:jcode-live": { reason: "needs an installed, authenticated jcode CLI (COTAL_E2E_JCODE=1)", recheckBy: "2026-12-31" },
  "smoke:down-manifest-usermode:live": { reason: "needs a claude CLI on PATH to boot a real connector child", recheckBy: "2026-12-31" },
  "smoke:claude-plugin-refresh:live": { reason: "drives the real claude CLI on PATH against a scratch Claude config", recheckBy: "2026-12-31" },
  "smoke:auth-oracle-order:live": { reason: "takes an installed npm prefix and a new evidence directory as arguments", recheckBy: "2026-12-31" },
  // These upstream-red suites remain disabled on the fork until upstream fixes them.
  "smoke:auth-login-name": { reason: "BROKEN: upstream: ungated on pristine main e1a7998e; quarantined on sync per Matt", recheckBy: "2026-12-31" },
  "smoke:chat-compose": { reason: "BROKEN: upstream: ungated on pristine main e1a7998e; quarantined on sync per Matt", recheckBy: "2026-12-31" },
  "smoke:chat-name": { reason: "BROKEN: upstream: ungated on pristine main e1a7998e; quarantined on sync per Matt", recheckBy: "2026-12-31" },
  "smoke:chat-open:live": { reason: "BROKEN: upstream: ungated on pristine main e1a7998e; quarantined on sync per Matt", recheckBy: "2026-12-31" },
  "smoke:standing-authenticator": { reason: "BROKEN: upstream: ungated on pristine main e1a7998e; quarantined on sync per Matt", recheckBy: "2026-12-31" },
  // Upstream does not gate these suites; their test status has not been established.
  "smoke:codex-setup-refresh": { reason: "upstream: ungated on main@upstream; disabled on sync per fork policy", recheckBy: "2026-12-31" },
  "smoke:delivery-standby": { reason: "upstream: ungated on main@upstream; disabled on sync per fork policy", recheckBy: "2026-12-31" },
  "smoke:space-export": { reason: "upstream: ungated on main@upstream; disabled on sync per fork policy", recheckBy: "2026-12-31" },
  "smoke:registry-host": { reason: "upstream: ungated on main@upstream; disabled on sync per fork policy", recheckBy: "2026-12-31" },
  "smoke:registry-host-cli": { reason: "upstream: ungated on main@upstream; disabled on sync per fork policy", recheckBy: "2026-12-31" },
  "smoke:runtime-migration-orphan-pause": { reason: "upstream: ungated on main@upstream; disabled on sync per fork policy", recheckBy: "2026-12-31" },
=======
type UngatedExemption = { reason: string; recheckBy: string };
// Reviewed 2026-12-01, when every date below fell due and reddened this gate. The entries written with
// `standing` each name a tool, a login or an argument that no CI job supplies: the workflows install
// no codex, pi, orca, jcode, opencode or hermes CLI and hold no model login, and none passes an
// installed prefix or packed closures to a suite. Those facts are unchanged, so they are re-dated.
const standing = (reason: string): UngatedExemption => ({ reason, recheckBy: "2027-01-15" });

const UNGATED: Record<string, UngatedExemption> = {
  // Need external tooling no CI runner has.
  "smoke:orca:live": standing("drives the public orca CLI"),
  "smoke:orca-e2e:live": standing("drives the public orca CLI"), "smoke:pi": standing("needs a pi install"), "smoke:codex-live": standing("needs a logged-in codex CLI"),
  "smoke:codex-tui-live": standing("needs a codex TUI session"),
  "smoke:personal-codex-native:live": standing("needs an installed codex CLI with native plugins and thread queue APIs; uses an isolated home and a local scripted model"),
  "smoke:personal-codex-local:live": standing("needs an installed codex CLI with native plugins and thread queue APIs; uses an isolated home, local meshes and a local scripted model"),
  "smoke:jcode-live": standing("needs an installed, authenticated jcode CLI (COTAL_E2E_JCODE=1)"),
  "smoke:opencode2-idle:live": standing("needs a qualified OpenCode CLI; uses a private mesh and loopback model"),
  "smoke:opencode2-saved-sessions": standing("needs a qualified OpenCode CLI (COTAL_OPENCODE_BIN) and its background service; uses a private home and a local mock model"),
  "smoke:legacy-opencode-live-243:live": standing("needs a pinned OpenCode 2.4.3 binary on the machine (COTAL_OPENCODE_LIVE_BIN or /var/tmp/core-oc243/bin/opencode); Linux-only live probe"),
  "smoke:claude-live-fork-host": standing("drives two real claude CLIs (COTAL_CLAUDE_FORK_BIN) in terminals on a local broker with a mock Messages endpoint; the fixture arm is gated as smoke:claude-live-fork"),
  "smoke:codex-live-fork": standing("drives the installed codex app-server (COTAL_CODEX_FORK_BIN) against a mock Responses endpoint; the saved-session arm is gated as smoke:codex-saved-sessions"),
  "smoke:codex-live-fork-host": standing("drives two real codex hosts (COTAL_CODEX_FORK_BIN) on a local broker against a mock Responses endpoint"),
  "smoke:hermes-live-fork-host": standing("drives two real Hermes gateways through an installed uv (COTAL_HERMES_FORK_UV) on a local broker; the fixture arm is gated as smoke:hermes-live-fork"),
  "smoke:jcode-live-fork-host": standing("drives two real jcode seats (COTAL_JCODE_FORK_BIN) on a local broker with a mock provider; the fixture arm is gated as smoke:jcode-live-fork"),
  "smoke:jcode-saved-sessions-live": standing("drives an installed jcode (COTAL_JCODE_FORK_BIN) against a mock model; the fixture arm is gated as smoke:jcode-saved-sessions"),
  "smoke:pi-live-fork-host": standing("drives two real pi seats (COTAL_PI_FORK_BIN) in terminals on a local broker with a mock provider; the fixture arm is gated as smoke:pi-live-fork"),
  "smoke:held-display-reads": standing("reads the held-agents answer of a stopped service in its own process: off Linux with no read, and two real inputs that could make the reader throw; no daemon, no service manager and no signal"),
  "smoke:held-reader-measure": standing("a measurement of the held-seat reader at 120 records on a test machine under load; it prints figures against the reader bounds for the access reviewer and is not a gate"),
  "smoke:auth-stock-rotation-continuity:live": { reason: "measurement of today's restart window, not an assertion of a bound", recheckBy: "2027-01-06" },
  "smoke:down-manifest-usermode:live": { reason: BROKEN + " run on 2026-12-08 with Claude Code 2.1.332 on PATH, not signed in: `spawn --detach` is refused because the fixture declares no cotal server in Claude's configuration, and the steps after it fail with it (#12657); run again on 2026-12-23 and still fails at `spawn --detach`; it boots a real claude connector child, so a claude CLI must be on PATH, which the CI live job supplies for its smoke:claude-presence:live step only", recheckBy: "2027-01-06" },
  "smoke:daemon-agent-app-status-win": { reason: BROKEN + " a new Windows-only suite, not yet run: it skips itself off Windows and its three cases (a batch file standing in for codex, the shell's own failure, a program run directly) have not been read on a Windows runner; it is gated through a `ci-suites.d` fragment once it has read there", recheckBy: "2026-12-29" },
  "smoke:claude-plugin-refresh:live": standing("drives the real claude CLI on PATH against a scratch Claude config"),
  "smoke:pi-model-read-no-write": standing("needs a pi install named by its input: COTAL_PI_BIN for the second pi it grades, and the extension's own pi dependency for the first; it exits 1 when a cell is not reached, so a runner without both pis cannot gate it"),
  "smoke:claude-registration-home:live": standing("drives the real claude CLI against isolated profiles and Cotal homes"),
  "smoke:manager-hosted-custody-scope:live": standing("starts real systemd user scopes, so it runs only under a real user service manager on a disposable hosted runner, which no CI job provides"),
  "smoke:manager-hosted-custody-stop-held-retire:live": standing("starts real systemd user scopes and needs a machine to itself, so it runs only under a real user service manager on a test machine, which no CI job provides"),
  "smoke:manager-hosted-custody-long-home": standing("reads this login's user service manager to show a hosted Manager starts a seat whose socket path would be 109 bytes in its own process, which no CI job provides"),
  "smoke:error-turn-publishes": standing("drives a real Claude Code seat through a real Manager and needs a claude program and a nats-server on PATH; where either is missing it prints a skip and exits 0 without running a cell, so it cannot be a gated fragment"),
  "smoke:manager-hosted-custody-handover:live": standing("starts real systemd user scopes, so it runs only under a real user service manager on a disposable hosted runner, which no CI job provides"),
  "smoke:claude-command-mod": { reason: "run on 2026-12-23 with a Claude Code CLI on PATH: 123 of 123 cells pass; it stays ungated because it needs the CLI for `claude plugin test`, which no CI job installs for it", recheckBy: "2027-01-06" },
  "smoke:first-command:live": standing("drives the real claude, opencode, pi and codex CLIs on PATH with the operator's own logins; the broker-free arms are gated as smoke:first-command and smoke:command-catalogs"),
  "smoke:live-conformance:live": standing("drives every installed harness CLI (codex, opencode, pi, hermes, claude, jcode) through real seats; run by packages/workspace/smoke/live-conformance/run.sh on a machine that has them"),
  "smoke:live-conformance:harness": standing("installs the pinned harness CLIs into a private prefix, then runs smoke:live-conformance:live for the harnesses named in its arguments; needs network access and a machine that may install them"),
  "smoke:claude-permission-prompts:live": standing("drives a real claude CLI under a PTY with the operator's Claude login and a model; the offline arm is gated as smoke:claude-permission-prompts"),
  "smoke:claude-effort:live": standing("needs a real claude CLI with the operator's Claude login to read its model catalog; the fixture arms are gated as smoke:claude-models and smoke:claude-launch-model"),
  "smoke:auth-oracle-order:live": standing("takes an installed npm prefix and a new evidence directory as arguments"),
  "smoke:seed-child:live": standing("takes a source pack, a target pack and a new private root as arguments"),
  "smoke:retained-reads:live": standing("takes three normal packed closures and a new private root as arguments"),
  "smoke:manager-unit-supervisor:live": standing("starts a throwaway systemd user service and real transient hosted Manager units, and needs a systemd user manager on cgroup v2 and python3, which no CI job provides"),
  "smoke:daemon-move-keeps-agents": standing("uses two packaged installations and the default daemon unit in a disposable systemd user session, which no CI job provides"),
  "smoke:auto-update-linux-timeout": standing("starts real transient systemd user units and needs --real-systemd in a disposable account with a systemd user manager"),
  "smoke:auto-update-refusal-supervisors": standing("starts a real transient systemd user unit on Linux and a real launchd job in the gui domain on macOS, and skips the arm of the other platform"),
  "smoke:service-legacy-unit-start": standing("packs three releases, installs and updates them from loopback registries, seeds real connector sets from the npm registry and needs a machine to itself; ran 1205 s alone, beyond any CI shard's room; its store arm is gated as smoke:service-private-store"),
  "smoke:deleted-manager-entry": standing("needs an installed cotal-ai directory and an approved nats-server (COTAL_DELETED_MANAGER_INSTALL, COTAL_DELETED_MANAGER_BROKER)"),
  "smoke:backup-restore:live": { reason: "passes every assertion it reaches but ran 3600 s alone in a private home without finishing, still in a scenario that starts a mesh in open mode; the CI smoke shards already carry 42 to 44 of their 60 minutes by their recorded costs", recheckBy: "2027-01-15" },
  "smoke:backup-faults:live": { reason: "passes, in 1289 s alone in a private home; the CI smoke shards already carry 42 to 44 of their 60 minutes by their recorded costs, so it does not fit one", recheckBy: "2027-01-15" },
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
  // A STANDING DECISION, and only for the REAL-SESSION arm. The same suite is GATED as
  // `smoke:agui-map`, pointed at a fixture DERIVED from a real session by
  // `scripts/redact-claude-session.mjs` (whitelist by construction, identifiers pseudonymised
  // stably, free text collapsed), so every cell runs in CI. This arm names an operator's actual
  // session file, which cannot be committed, and it buys two things the fixture cannot: it sees
  // TODAY's harness rather than a snapshot, so a new `origin.kind` shows up here as a throw before
  // it shows up in production; and it shares no assumption with the redactor, which itself encodes
  // a belief about which fields matter and could be wrong in the same direction as the mapper.
<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
  "smoke:agui-map:real": { reason: "names an operator's own uncommittable session JSONL (COTAL_AGUI_SESSION); the fixture arm is gated as smoke:agui-map", recheckBy: "2026-12-31" },
  // Full-stack live suites: boot a real broker + install tree, too slow/stateful for the PR gate.
  "smoke:manager-singleton:live": { reason: "full live stack: needs a real broker and two real supervise processes racing for one space", recheckBy: "2026-12-31" }, "smoke:seed-tarball:live": { reason: "packs a tarball: needs npm, pnpm and network for third-party deps", recheckBy: "2026-12-31" },
=======
  "smoke:agui-compaction-released:live": standing("runs `npm install` of the published 0.198.0 connector-core, core, owner-session, workspace, acp and web from the npm registry into a scratch folder (or reads COTAL_RELEASED_READER_DIR); no CI suite installs from the registry"),
  "smoke:agui-map:real": standing("names an operator's own uncommittable session JSONL (COTAL_AGUI_SESSION); the fixture arm is gated as smoke:agui-map"),
  "smoke:seed-tarball:live": standing("packs and upgrades real npm installs with no other Manager visible; passed in 1139 s on a test machine, more than the remaining budget on its 60-minute CI shard"),
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
  // `smoke:user-spawn:live` left this list when it was gated: it had thrown at section B1e on a
  // missing explicit `tls` and stopped after 14 of its 66 cells, and being ungated is why nobody
  // heard about it. "Too slow for the gate" was 105 seconds.
  // Untriaged debt. These are the ones that should shrink, and on 2026-10-01 they shrank to none.
  // All ten entries whose reason read only "UNTRIAGED" hit their recheckBy date and reddened this
  // gate. Each was run: attention 14 checks, attention:auth 14, delivery-boot-retry:auth 4/0,
  // delivery-old-manager 5/0, feedback 12 checks, lifecycle-files OK, manager-console OK,
  // plane3-activation:auth 6/0, plane3-gate:auth 3/0, self-serve-join-coverage:auth 17/0. All ten
  // passed, so all ten were GATED through `bin/smoke/ci-suites.d/` fragments rather than
  // re-explained, which is the exit this gate asks for and the one that takes the count down instead
  // of resetting its clock.
  // Quarantined suites removed from the CI chain. Permanent, not a renewal: Cotal is unmaintained and off per Matt (RIG-17973).
  "smoke:delivery-renewal": { reason: "standing: Cotal is unmaintained and off per Matt (RIG-17973); was flaky, reloadCreds no responders on CI run 38171167895", permanent: true },
  "smoke:turn-relay-auth": { reason: "standing: Cotal is unmaintained and off per Matt (RIG-17973); was flaky, JetStream heartbeats missed on CI run 38171320196", permanent: true },
};

/**
 * Suites the working plan record cites BY PASS COUNT as proof of shipped behaviour, which nothing
 * runs. This is the worst cell of the table: an ungated suite is merely unverified, but a CITED
 * ungated suite is actively misleading, because a reader of the plan sees "37/37" next to a claim
 * and reasonably concludes something checks it. Nothing does.
 *
 * HAND-MAINTAINED ON PURPOSE. The citations live in the private `.internal` submodule, and a suite
 * in the public gate must not depend on a private one — it would fail for anyone without it, which
 * is a worse defect than the one this catches. So the list is copied here rather than computed, and
 * that is a real limitation: it goes stale silently if the plan adds a citation. Derived
 * 2026-08-09 by intersecting `smoke:*` mentions in the plan record with the unreached set.
 */
const CITED_IN_PLAN = new Set([
  "smoke:auth", "smoke:channel-attention", "smoke:channel-attention:auth", "smoke:channels",
  "smoke:doctor-auth", "smoke:install", "smoke:ledger",
  "smoke:manifest-launch", "smoke:members", "smoke:membership-feed:auth", "smoke:presence-scrub",
  "smoke:start-model", "smoke:static-lifecycle",
  "smoke:user-spawn:live",
]);

const packagePath = join(ROOT, "package.json");
const packageText = readFileSync(packagePath, "utf8");
const packageSource = ts.parseJsonText(packagePath, packageText);

const rootExpression = (packageSource.statements[0] as ts.ExpressionStatement | undefined)?.expression;
const duplicatePackageKeys = rootExpression ? duplicateObjectKeys(rootExpression, packageSource) : [];
const pkg = JSON.parse(packageText) as { scripts: Record<string, string> };
// THE AUDITED SET INCLUDES THE BARE `smoke` SCRIPT. An earlier version filtered on `smoke:` and so
// could not see `"smoke": "tsx packages/core/smoke.ts"` — a real suite that nothing runs, invisible
// to the audit BY CONSTRUCTION. Found by a second, independent derivation, not by this file.
// `smoke:ci` is the gate, not a suite, and `smoke:ci:offline` is the same gate run without its
// live-shaped suites (`bin/smoke/shard.mjs --offline`). Neither is a suite the gate could run, so
// neither is audited; the offline script is named here rather than exempted in UNGATED because an
// exemption is a suite the gate leaves out, and this is the gate leaving suites out.
const GATE_SCRIPTS = new Set(["smoke:ci", "smoke:ci:offline"]);
const all = new Set(Object.keys(pkg.scripts).filter((k) => (k === "smoke" || k.startsWith("smoke:")) && !GATE_SCRIPTS.has(k)));

type SmokeInvocation = { script: string; selector?: string };
const invocationCache = new Map<string, SmokeInvocation[]>();

/** One interpretation for direct and package-filtered pnpm smoke invocations. */
function smokeInvocations(body: string): SmokeInvocation[] {
  const cached = invocationCache.get(body);
  if (cached) return cached;
  const pattern = /\bpnpm\s+(?:(?:-F|--filter)(?:=|\s+)(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))\s+)?(?:run\s+)?(smoke(?::[A-Za-z0-9:_-]+)?)(?![A-Za-z0-9:_/.-])/g;
  const invocations = [...body.matchAll(pattern)].map((match) => {
    const selector = match[1] ?? match[2] ?? match[3];
    return { script: match[4]!, ...(selector === undefined ? {} : { selector }) };
  });
  invocationCache.set(body, invocations);
  return invocations;
}

/** Package-local invocations do not make same-named root scripts reachable. */
function suitesIn(body: string): string[] {
  return smokeInvocations(body).filter((call) => call.selector === undefined).map((call) => call.script);
}

/** The body to GRADE for a script. `smoke:ci` runs a list file rather than naming its suites inline
 *  (`node bin/smoke/shard.mjs 0 1`), so its literal body names nothing and both directions below
 *  would go quiet on 228 suites at once — the reachability walk would call every one of them
 *  ungated, and the resolver would stop checking that any of them exists. Grading the synthesized
 *  chain keeps both directions pointed at the same suites they were pointed at when the chain was a
 *  string; the file is the source. This is the projection of it that the existing checks can read. */
const bodyOf = (name: string): string => (name === "smoke:ci" ? ciChainBody() : pkg.scripts[name] ?? "");

// REACHED MEANS REACHABLE FROM A ROOT THAT ACTUALLY RUNS, transitively — not "mentioned somewhere".
// The two relations agree on today's graph, which is why the weaker one survived: an allowlisted
// UNREACHABLE parent naming a child marks the child reached under "mentioned by", though nothing
// runs either. Roots are what CI actually invokes. `check` is a developer convenience
// chain; no workflow runs it, so it is not a root.
const ROOTS = ["smoke:ci", "test"];
const wfDir = join(ROOT, ".github", "workflows");
const roots = new Set<string>(ROOTS.filter((r) => r in pkg.scripts));
// A workflow can also run a list file through the shard runner (`COTAL_CI_SUITES: <file>` beside
// `node bin/smoke/shard.mjs`), as the platforms job does. Every suite such a list names is a root.
const listFiles = new Set<string>();
for (const f of readdirSync(wfDir).filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"))) {
  const text = readFileSync(join(wfDir, f), "utf8");
  for (const s of suitesIn(text)) if (s in pkg.scripts) roots.add(s);
  for (const m of text.matchAll(/\bCOTAL_CI_SUITES\s*[:=]\s*["']?([^\s"']+)/g)) listFiles.add(m[1]);
}
const workflowLists = [...listFiles].sort().map((file) => ({ file, suites: readCiSuites(join(ROOT, file)) as string[] }));
for (const { suites } of workflowLists) for (const s of suites) if (s in pkg.scripts) roots.add(s);

const reached = new Set<string>();
const frontier = [...roots];
while (frontier.length) {
  const cur = frontier.pop() as string;
  if (reached.has(cur)) continue;
  reached.add(cur);
  for (const s of suitesIn(bodyOf(cur))) if (s !== cur && s in pkg.scripts) frontier.push(s);
}

const ungated = [...all].filter((s) => !reached.has(s)).sort();
// A REASON IS TESTED FOR CONTENT, NOT PRESENCE. `s in UNGATED` passed on `""`, so this file could
// print "every ungated suite is listed with a reason" while an entry carried nothing at all. An
// exclusion with a stated reason is a decision; one without is the bug, and a key test cannot tell
// them apart. `UNTRIAGED` is a legitimate value — it is honest debt — but it is counted separately
// below rather than being allowed to read as a justification.
const MIN_REASON = 8;
const explained = (entry: UngatedExemption | undefined): boolean => (entry?.reason ?? "").trim().length >= MIN_REASON;
const unexplained = ungated.filter((s) => !(s in UNGATED) || !explained(UNGATED[s]));
const staleAllowlist = Object.keys(UNGATED).filter((s) => !all.has(s) || reached.has(s)).sort();

const reviewDate = (value: string): string | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value ? null : value;
};
const reviewExemptions = (
  entries: Record<string, UngatedExemption>,
  today: string,
): { examined: number; invalid: string[]; expired: string[] } => {
  const invalid: string[] = [];
  const expired: string[] = [];
  for (const [name, entry] of Object.entries(entries)) {
    if (entry.permanent) continue;
    const date = reviewDate(entry.recheckBy);
    if (date === null) invalid.push(name);
    else if (date < today) expired.push(name);
  }
  return { examined: Object.keys(entries).length, invalid, expired };
};
const today = new Date().toISOString().slice(0, 10);
const exemptionReviews = reviewExemptions(UNGATED, today);
const expiryControl = reviewExemptions({ control: { reason: "control", recheckBy: "2000-01-01" } }, "2026-08-30");

// THE PERMANENT MARKER, controlled the same way as the dated one above. A permanent row carries
// no date and is never expired; it still needs a reason. Both properties are checked below.
const permanentControl = reviewExemptions({ control: { reason: "control: permanent marker", permanent: true } }, "2026-08-30");
const reasonlessPermanentControl = explained({ reason: "", permanent: true });
const explainedPermanentControl = explained({ reason: "control: permanent marker", permanent: true });

let fail = 0;
console.log(`gate inventory: ${all.size} smoke scripts, ${all.size - ungated.length} reached, ${ungated.length} not run by anything\n`);

if (duplicatePackageKeys.length) {
  fail++;
  console.log(`  ✗ FAIL: root package JSON has ${duplicatePackageKeys.length} duplicate object key(s):`);
  for (const key of duplicatePackageKeys) console.log(`      ${key}`);
  console.log(`    JSON.parse keeps only the last value, so every downstream inventory sees a false unique map.`);
} else {
  console.log(`  ✓ root package JSON has no duplicate object keys`);
}

if (unexplained.length) {
  fail++;
  console.log(`  ✗ FAIL: ${unexplained.length} suite(s) exist but nothing runs them, and they are not in UNGATED:`);
  for (const s of unexplained) console.log(`      ${s}`);
  console.log(`    Gate it in smoke:ci, or add it to UNGATED with the reason it is excluded.`);
} else {
  console.log(`  ✓ every ungated suite is listed with a reason`);
}

// The walk must have looked at every entry of the table. The table's own length is the expected number, so adding or removing an entry
// edits no other line. An empty table would read 0 of 0 here and not go red; the table is never empty, and the expiry control below
// has its own one-entry table.
const exemptionCount = Object.keys(UNGATED).length;
console.log(`  exemption freshness examined: ${exemptionReviews.examined} of ${exemptionCount}`);
if (exemptionReviews.examined !== exemptionCount) {
  fail++;
  console.log(`  ✗ FAIL: exemption freshness did not examine every UNGATED entry`);
} else if (expiryControl.examined !== 1 || expiryControl.expired.length !== 1) {
  fail++;
  console.log(`  ✗ FAIL: exemption expiry control did not expire its one past-due entry`);
} else if (exemptionReviews.invalid.length || exemptionReviews.expired.length) {
  fail++;
  if (exemptionReviews.invalid.length) {
    console.log(`  ✗ FAIL: ${exemptionReviews.invalid.length} UNGATED exemption(s) have an invalid recheckBy date:`);
    for (const s of exemptionReviews.invalid) console.log(`      ${s}`);
  }
  if (exemptionReviews.expired.length) {
    console.log(`  ✗ FAIL: ${exemptionReviews.expired.length} UNGATED exemption(s) are past their recheckBy date ${today}:`);
    for (const s of exemptionReviews.expired) console.log(`      ${s}`);
    console.log(`    Re-verify the premise, gate the suite, or set a new review date with the decision.`);
  }
} else {
  console.log(`  ✓ all ${exemptionReviews.examined} UNGATED exemptions have a current recheckBy date`);
}

const permanentControlOk =
  permanentControl.examined === 1 && permanentControl.invalid.length === 0 && permanentControl.expired.length === 0 &&
  explainedPermanentControl && !reasonlessPermanentControl;
if (!permanentControlOk) {
  fail++;
  console.log(`  ✗ FAIL: permanent exemption control misread: ${JSON.stringify({ permanentControl, reasonlessPermanentControl })}`);
} else {
  console.log(`  ✓ permanent exemptions skip expiry and still need a reason`);
}

const quarantine = reviewExemptions({ ...QUARANTINED, ...LIVE_QUARANTINED }, today);
const ciSuites = new Set(readCiSuites());
const quarantineStale = Object.keys(QUARANTINED).filter((s) => !ciSuites.has(s));
// A ci.yml job or step that may fail without failing ci-ok must carry a dated LIVE_QUARANTINED entry
// for every smoke it runs; a soft scope that runs no recognised smoke is itself a finding.
type Step = { name?: string; run?: string; "continue-on-error"?: unknown };
type Job = { "continue-on-error"?: unknown; steps?: Step[] };
const softSmokes = (workflow: string): { suites: string[]; unnamed: string[] } => {
  const suites: string[] = [];
  const unnamed: string[] = [];
  const jobs = (parseYaml(workflow) as { jobs?: Record<string, Job> }).jobs ?? {};
  for (const [id, job] of Object.entries(jobs)) {
    const jobSoft = job["continue-on-error"] !== undefined && job["continue-on-error"] !== false;
    const scopes = jobSoft ? [{ label: `job ${id}`, run: (job.steps ?? []).map((s) => s.run ?? "").join("\n") }] : [];
    for (const step of job.steps ?? [])
      if (!jobSoft && step["continue-on-error"] !== undefined && step["continue-on-error"] !== false)
        scopes.push({ label: `${id} / ${step.name ?? "unnamed step"}`, run: step.run ?? "" });
    for (const { label, run } of scopes) {
      const found = suitesIn(run);
      if (found.length === 0) unnamed.push(`${label}: continue-on-error runs no recognised smoke`);
      suites.push(...found);
    }
  }
  return { suites, unnamed };
};
const softControl = softSmokes(
  "jobs:\n  a:\n    steps:\n      - run: pnpm smoke:x && pnpm smoke:y\n        continue-on-error: true\n      - name: s\n        continue-on-error: true\n        run: |\n          - list text\n          pnpm smoke:z\n  b:\n    continue-on-error: true\n    steps:\n      - run: echo hi\n",
);
const softControlOk =
  JSON.stringify(softControl.suites) === JSON.stringify(["smoke:x", "smoke:y", "smoke:z"]) &&
  JSON.stringify(softControl.unnamed) === JSON.stringify(["job b: continue-on-error runs no recognised smoke"]);
const soft = [softSmokes(readFileSync(join(wfDir, "ci.yml"), "utf8"))];
const softSteps = soft.flatMap((s) => s.suites);
const liveDrift = [
  ...(softControlOk ? [] : [`soft-step control misread its fixture: ${JSON.stringify(softControl)}`]),
  ...softSteps.filter((s) => !(s in LIVE_QUARANTINED)).map((s) => `${s}: continue-on-error in a workflow without a LIVE_QUARANTINED entry`),
  ...Object.keys(LIVE_QUARANTINED).filter((s) => !softSteps.includes(s)).map((s) => `${s}: in LIVE_QUARANTINED but no continue-on-error scope runs it`),
  ...soft.flatMap((s) => s.unnamed),
];
if (quarantine.invalid.length || quarantine.expired.length || quarantineStale.length || liveDrift.length) {
  fail++;
  console.log(`  ✗ FAIL: CI quarantine needs review (bin/smoke/ci-quarantine.mjs):`);
  for (const s of quarantine.invalid) console.log(`      ${s}: invalid recheckBy`);
  for (const s of quarantine.expired) console.log(`      ${s}: past recheckBy ${today}; fix it or re-date with the decision`);
  for (const s of quarantineStale) console.log(`      ${s}: not a CI smoke suite`);
  for (const s of liveDrift) console.log(`      ${s}`);
} else {
  console.log(`  ✓ ${quarantine.examined} quarantined CI suite(s) have a current recheckBy date`);
}

// THE REVERSE DIRECTION, and the gate needs both. Everything above asks "is this script reached?".
// This asks "does this chain entry resolve?" — a composite naming a script that does not exist.
// pnpm fails loudly on it, so it is not silent like the others, but it is the same family and it
// costs nothing to pin: a rename that updates the definition and not the chain, or updates the
// chain and not the definition, breaks the gate at the point of the rename rather than later. It
// came out of a real three-way merge where one side's chain named two scripts the other side had
// renamed away.
// A segment carrying `-F`/`--filter <pkg>` resolves its script in THAT PACKAGE's manifest, so
// `smoke:backup-perms:live` delegating to `smoke:backup:live` is correct even though no root script
// has that name. An earlier version flagged it (a phantom), and the repair SKIPPED every delegating
// segment — which silenced the branch instead of teaching it where to look, so
// `pnpm -F @cotal-ai/core smoke:not-real` produced no finding and passed. A check that cannot
// resolve a target must say so, not say nothing: SKIPPING IS "I COULD NOT CHECK THIS AND KEPT QUIET".
// It now reads the named package's manifest and resolves there; an unreadable or unknown package is
// itself reported rather than exempted.
const workspaceManifest = (pkgName: string): Record<string, string> | null => {
  for (const dir of ["packages", "implementations", "extensions", "bin", "tools"]) {
    const base = join(ROOT, dir);
    if (!existsSync(base)) continue;
    for (const entry of readdirSync(base)) {
      const pj = join(base, entry, "package.json");
      if (!existsSync(pj)) continue;
      try {
        const d = JSON.parse(readFileSync(pj, "utf8")) as { name?: string; scripts?: Record<string, string> };
        if (d.name === pkgName) return d.scripts ?? {};
      } catch { /* unparseable manifest is reported by the caller, not swallowed here */ }
    }
  }
  return null;
};
const dangling: Array<[string, string]> = [];
for (const name of Object.keys(pkg.scripts))
  for (const { script: target, selector } of smokeInvocations(bodyOf(name))) {
    if (selector !== undefined) {
      const pkgName = selector.replace(/\.\.\.$/, "");
      const scripts = workspaceManifest(pkgName);
      if (scripts === null) dangling.push([name, `${target} (in unresolvable package ${pkgName})`]);
      else if (!(target in scripts)) dangling.push([name, `${target} (absent from ${pkgName})`]);
    } else if (target !== name && !(target in pkg.scripts)) dangling.push([name, target]);
  }
if (dangling.length) {
  fail++;
  console.log(`  ✗ FAIL: ${dangling.length} composite entr(ies) name a script that does not exist:`);
  for (const [host, missing] of dangling) console.log(`      ${host} -> ${missing}`);
} else {
  console.log(`  ✓ every composite entry resolves to a defined script`);
}

// THE CHAIN FILE'S OWN TWO PROPERTIES, neither of which the checks above can see. Resolution is
// covered — `bodyOf` feeds the chain into both directions — but those checks are satisfied by a
// chain of one entry and by a chain that names the same suite twice, and both of those are the
// gate quietly running less than it says. An empty chain is the sharp one: `smoke:ci` would exit 0
// in seconds and every branch would read green.
const chain = readCiSuites() as string[];
const missingChainEntries = chain.filter((suite) => !(suite in pkg.scripts));
const dupes = [...new Set(chain.filter((s, i) => chain.indexOf(s) !== i))].sort();
if (missingChainEntries.length) {
  fail++;
  console.log(`  ✗ FAIL: bin/smoke/ci-suites.txt names ${missingChainEntries.length} missing script(s): ${missingChainEntries.join(", ")}`);
} else if (chain.length < 2) {
  fail++;
  console.log(`  ✗ FAIL: bin/smoke/ci-suites.txt holds ${chain.length} suite(s) — a chain that runs nothing exits 0`);
} else if (dupes.length) {
  fail++;
  console.log(`  ✗ FAIL: bin/smoke/ci-suites.txt names ${dupes.length} suite(s) twice: ${dupes.join(", ")}`);
  console.log(`    A duplicate costs a full run of that suite and hides which copy a merge added.`);
} else {
  console.log(`  ✓ the smoke:ci chain file holds ${chain.length} suites, no duplicates`);
}

// A list a workflow runs is a chain too, so a name it holds must be a defined script.
for (const { file, suites } of workflowLists) {
  const missing = suites.filter((suite) => !(suite in pkg.scripts));
  if (missing.length) {
    fail++;
    console.log(`  ✗ FAIL: ${file}, which a workflow runs, names ${missing.length} missing script(s): ${missing.join(", ")}`);
  } else {
    console.log(`  ✓ ${file}, which a workflow runs, names ${suites.length} defined script(s)`);
  }
}

// An allowlist that outlives its entries rots into a place where gating a suite goes unnoticed.
if (staleAllowlist.length) {
  fail++;
  console.log(`  ✗ FAIL: UNGATED lists ${staleAllowlist.length} suite(s) that no longer need listing (gated now, or gone):`);
  for (const s of staleAllowlist) console.log(`      ${s}`);
  console.log(`    Remove them, so the list keeps meaning what it says.`);
} else {
  console.log(`  ✓ no stale UNGATED entries`);
}

const untriaged = ungated.filter((s) => UNGATED[s]?.reason === "UNTRIAGED");
console.log(`\n  ${untriaged.length} of the ungated set are UNTRIAGED debt (not a failure; the number should go down).`);

// This classification is pinned so a renamed reason cannot silently turn a broken suite into a
// standing exemption. The remaining suites stay excluded until their own assertions pass.
const broken = ungated.filter((s) => (UNGATED[s]?.reason ?? "").startsWith(BROKEN)).sort();
// `smoke:lifecycle-files` left this set when upstream gated it (passed on 2026-10-01).
// Six → five on 2026-12-22: backup usermode passed and left the BROKEN set.
const expectedBroken = [
  "smoke:auth-login-name", "smoke:chat-compose", "smoke:chat-name",
  "smoke:chat-open:live", "smoke:standing-authenticator",
];
if (broken.join() !== expectedBroken.join()) {
  fail++;
  console.log(`  ✗ FAIL: BROKEN exemptions changed: expected ${expectedBroken.join(", ")}, found ${broken.join(", ")}`);
}
console.log(`  ${broken.length} are BROKEN — red or flaky, and expected to be fixed and removed, not kept:`);
for (const s of broken) console.log(`      ${s} — ${(UNGATED[s]?.reason ?? "").slice(BROKEN.length).trim()}`);

// Reported, not enforced: every entry here is already an accepted exclusion, so failing on them
// would just block the gate on debt that was consciously taken. The number is the point.
const citedUnrun = ungated.filter((s) => CITED_IN_PLAN.has(s)).sort();
console.log(`  ${citedUnrun.length} are CITED IN THE PLAN RECORD BY PASS COUNT and run by nothing —`);
console.log(`    a reader of the plan sees a number and concludes something checks it. Nothing does:`);
for (const s of citedUnrun) console.log(`      ${s}`);
// A citation for a suite that IS reached needs no listing; a stale one here hides a real gap.
const staleCited = [...CITED_IN_PLAN].filter((s) => !all.has(s)).sort();
if (staleCited.length) console.log(`    (CITED_IN_PLAN names ${staleCited.length} script(s) that no longer exist: ${staleCited.join(", ")})`);

console.log(`\nGATE INVENTORY ${fail === 0 ? "OK ✅" : "FAILED ❌"}`);
process.exit(fail === 0 ? 0 : 1);
