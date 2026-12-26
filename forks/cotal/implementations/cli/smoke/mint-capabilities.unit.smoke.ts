import { strict as nodeAssert } from "node:assert";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeUser, fmtCreds } from "@nats-io/jwt";
import { fromPublic, fromSeed } from "@nats-io/nkeys";
import { createSpaceAuth, credsClaims, DEV_OWNER, epRequestGrantRows, identityFromCreds, jwtFromCreds, mintCreds, mintLifecycleUid, newIdentity, registry, spawnCallerCapabilities, type EpCaller, type SpaceAuth } from "@cotal-ai/core";
import { authDir, recordMesh, saveSpaceAuth } from "@cotal-ai/workspace";
import { countedAssert, emitSentinel } from "@cotal-ai/smoke-kit";
import "../src/index.js";
import "@cotal-ai/auth";
import { runCli } from "../src/command.js";

const counted = countedAssert(nodeAssert);
const assert: typeof nodeAssert = counted.assert;
const cells = counted.cells;

if (process.argv[2] === "cotal-child") {
  await runCli(registry, process.argv.slice(3));
  process.exit(process.exitCode ?? 0);
}

async function runMint(argv: string[]): Promise<{ output: string; code: number }> {
  const child = spawn(process.execPath, [...process.execArgv, process.argv[1]!, "cotal-child", "auth", "mint", ...argv], { stdio: ["ignore", "pipe", "pipe"] });
  const chunks: Buffer[] = [];
  child.stdout.on("data", (chunk: Buffer) => void chunks.push(chunk));
  child.stderr.on("data", (chunk: Buffer) => void chunks.push(chunk));
  const code = await new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (status) => resolve(status ?? -1));
  });
  return { output: Buffer.concat(chunks).toString("utf8"), code };
}

/** `creds` with only its publish allow rows changed, signed again by the space's account signing key,
 *  so it still verifies as the same agent credential. */
async function resignWithPublishRows(auth: SpaceAuth, creds: string, change: (rows: string[]) => string[]): Promise<string> {
  const claims = credsClaims(creds), identity = identityFromCreds(creds);
  const rows = claims.nats?.pub?.allow;
  if (!claims.name || claims.exp === undefined || !rows) throw new Error("fixture creds have no name, expiry or publish allow-list");
  const nats = claims.nats as NonNullable<Parameters<typeof encodeUser>[3]>;
  const jwt = await encodeUser(claims.name, fromPublic(identity.id), fromPublic(auth.account.pub),
    { ...nats, pub: { ...nats.pub, allow: change(rows) } },
    { signer: fromSeed(new TextEncoder().encode(auth.account.signingSeed)), exp: claims.exp });
  return new TextDecoder().decode(fmtCreds(jwt, fromSeed(new TextEncoder().encode(identity.seed))));
}

const root = mkdtempSync(join(tmpdir(), "cotal-mint-caps-unit-"));
const home = mkdtempSync(join(tmpdir(), "cotal-mint-caps-unit-home-"));
const previousHome = process.env.COTAL_HOME;
const previousNoPrompt = process.env.COTAL_NO_PROMPT;
const cwd = process.cwd();
process.env.COTAL_HOME = home;
process.env.COTAL_NO_PROMPT = "1";
const agents = join(root, ".cotal", "agents");
mkdirSync(agents, { recursive: true });
writeFileSync(join(agents, "spawn_caller.md"), "---\nname: spawn_caller\ncapabilities: [spawn]\n---\n");
const auth = await createSpaceAuth("main");
saveSpaceAuth(authDir(root), auth);
recordMesh({ space: "main", server: "nats://127.0.0.1:1", root, mode: "auth", ts: new Date().toISOString(), origin: "manual" });

try {
  process.chdir(root);
  const firstPath = join(root, "first.creds");
  const firstResult = await runMint(["spawn_caller", "--out", firstPath]);
  assert.equal(firstResult.code, 0, firstResult.output);
  assert.match(firstResult.output, /^\s*Profile:\s+agent$/m);
  assert.match(firstResult.output, /^\s*May read:\s+no channel$/m);
  assert.match(firstResult.output, /^\s*May post:\s+no channel$/m);
  assert.match(firstResult.output, /^\s*Role:\s+none$/m);
  const firstCreds = readFileSync(firstPath, "utf8");
  const firstJwt = jwtFromCreds(firstCreds);
  assert.ok(firstJwt);
  const firstClaims = JSON.parse(Buffer.from(firstJwt.split(".")[1]!, "base64url").toString("utf8")) as {
    sub?: string;
    nats?: { tags?: string[]; pub?: { allow?: string[] } };
  };
  assert.ok(firstClaims.sub);
  const firstRows = firstClaims.nats?.pub?.allow ?? [];
  const firstUid = firstRows.find((subject) => /\.dm_/.test(subject))?.match(/\.dm_[A-Za-z0-9_]+-[A-Za-z0-9_]+-([a-z0-9]{26,32})$/)?.[1];
  assert.ok(firstUid);
  const caller: EpCaller = { owner: DEV_OWNER, actor: firstClaims.sub, uid: firstUid };
  const expected = spawnCallerCapabilities(DEV_OWNER).flatMap((capability) => epRequestGrantRows("main", capability, caller));
  assert.ok(expected.every((row) => firstRows.includes(row)));

  const remintedPath = join(root, "reminted.creds");
  const remintResult = await runMint(["spawn_caller", "--identity", firstPath, "--out", remintedPath]);
  assert.equal(remintResult.code, 0, remintResult.output);
  const remintedJwt = jwtFromCreds(readFileSync(remintedPath, "utf8"));
  assert.ok(remintedJwt);
  const remintedClaims = JSON.parse(Buffer.from(remintedJwt.split(".")[1]!, "base64url").toString("utf8")) as { sub?: string; nats?: { pub?: { allow?: string[] } } };
  assert.equal(remintedClaims.sub, firstClaims.sub);
  const remintedUid = remintedClaims.nats?.pub?.allow?.find((subject) => /\.dm_/.test(subject))?.match(/\.dm_[A-Za-z0-9_]+-[A-Za-z0-9_]+-([a-z0-9]{26,32})$/)?.[1];
  assert.equal(remintedUid, firstUid);

  const nextPath = join(root, "next.creds");
  const nextResult = await runMint(["spawn_caller", "--identity", firstPath, "--new-incarnation", "--out", nextPath]);
  assert.equal(nextResult.code, 0, nextResult.output);
  const nextJwt = jwtFromCreds(readFileSync(nextPath, "utf8"));
  assert.ok(nextJwt);
  const nextClaims = JSON.parse(Buffer.from(nextJwt.split(".")[1]!, "base64url").toString("utf8")) as { sub?: string; nats?: { pub?: { allow?: string[] } } };
  assert.equal(nextClaims.sub, firstClaims.sub);
  const nextUid = nextClaims.nats?.pub?.allow?.find((subject) => /\.dm_/.test(subject))?.match(/\.dm_[A-Za-z0-9_]+-[A-Za-z0-9_]+-([a-z0-9]{26,32})$/)?.[1];
  assert.ok(nextUid);
  assert.notEqual(nextUid, firstUid);
  const ttlPath = join(root, "bounded.creds");
  const before = Math.floor(Date.now() / 1000);
  const ttlResult = await runMint(["bounded_agent", "--expires-in", "3600", "--out", ttlPath]);
  const after = Math.floor(Date.now() / 1000);
  assert.equal(ttlResult.code, 0, ttlResult.output);
  const ttlJwt = jwtFromCreds(readFileSync(ttlPath, "utf8"));
  assert.ok(ttlJwt);
  const ttlClaims = JSON.parse(Buffer.from(ttlJwt.split(".")[1]!, "base64url").toString("utf8")) as { iat?: number; exp?: number };
  assert.equal(
    typeof ttlClaims.iat === "number" && typeof ttlClaims.exp === "number"
      && ttlClaims.exp - ttlClaims.iat <= 3600 && ttlClaims.exp - ttlClaims.iat >= 3599
      && ttlClaims.exp >= before + 3600 && ttlClaims.exp <= after + 3600,
    true,
    `the JWT's exp is iat + the flag, computed within the command's own second: ${JSON.stringify({ exp: ttlClaims.exp, iat: ttlClaims.iat, before, after })}`,
  );


  for (const [name, capability] of [["admin_caller", "admin"], ["unknown_caller", "unknown"]] as const) {
    writeFileSync(join(agents, `${name}.md`), `---\nname: ${name}\ncapabilities: [${capability}]\n---\n`);
    const out = join(root, `${name}.creds`);
    const result = await runMint([name, "--out", out]);
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /unknown capability/);
    assert.equal(existsSync(out), false, `${capability} must be refused before writing creds`);
  }

  const missingNameOut = join(root, "missing-name.creds");
  const missingName = await runMint(["--out", missingNameOut]);
  assert.equal(missingName.code, 1, missingName.output);
  assert.match(missingName.output, /auth mint needs one credential label/);
  assert.equal(existsSync(missingNameOut), false);

  const observerPath = join(root, "observer.creds");
  writeFileSync(observerPath, await mintCreds(auth, newIdentity(), "observer"), { mode: 0o600 });

  for (const profile of ["observer", "admin"]) {
    const out = join(root, `new-incarnation-${profile}.creds`);
    const result = await runMint(["some_agent", "--profile", profile, "--identity", observerPath, "--new-incarnation", "--out", out]);
    assert.equal(result.code, 1, result.output);
    assert.match(result.output, /--new-incarnation applies to the agent profile only/);
    assert.equal(existsSync(out), false);
  }

  // The rows that carry the lifecycle UID end with it, as the mint's own reader matches them.
  const carriesFirstUid = (row: string): boolean => row.endsWith(`-${firstUid}`);
  const zeroUidPath = join(root, "no-lifecycle-uid.creds");
  writeFileSync(zeroUidPath, await resignWithPublishRows(auth, firstCreds, (rows) => rows.filter((row) => !carriesFirstUid(row))), { mode: 0o600 });
  const zeroUidOut = join(root, "zero-lifecycle-uid.creds");
  const zeroUid = await runMint(["spawn_caller", "--profile", "agent", "--identity", zeroUidPath, "--out", zeroUidOut]);
  assert.equal(zeroUid.code, 1, zeroUid.output);
  assert.match(zeroUid.output, /no single agent lifecycle UID/);
  assert.equal(existsSync(zeroUidOut), false);

  const secondUid = mintLifecycleUid();
  assert.notEqual(secondUid, firstUid);
  const multipleUidPath = join(root, "multiple-lifecycle-uids.creds");
  writeFileSync(multipleUidPath, await resignWithPublishRows(auth, firstCreds, (rows) =>
    [...rows, ...rows.filter(carriesFirstUid).map((row) => `${row.slice(0, -firstUid.length)}${secondUid}`)]), { mode: 0o600 });
  const multipleUidOut = join(root, "multiple-lifecycle-uids-remint.creds");
  const multipleUids = await runMint(["spawn_caller", "--profile", "agent", "--identity", multipleUidPath, "--out", multipleUidOut]);
  assert.equal(multipleUids.code, 1, multipleUids.output);
  assert.match(multipleUids.output, /no single agent lifecycle UID/);
  assert.equal(existsSync(multipleUidOut), false);
} finally {
  process.chdir(cwd);
  if (previousHome === undefined) delete process.env.COTAL_HOME;
  else process.env.COTAL_HOME = previousHome;
  if (previousNoPrompt === undefined) delete process.env.COTAL_NO_PROMPT;
  else process.env.COTAL_NO_PROMPT = previousNoPrompt;
  rmSync(root, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
}
// Success-only: a thrown assertion skips both, so the runner and the mutation marker see the failure.
console.log(`MINT CAPABILITIES UNIT SMOKE COMPLETE`);
emitSentinel({ passed: cells(), failed: 0 });
