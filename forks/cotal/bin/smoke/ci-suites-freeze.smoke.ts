<<<<<<< 2d1d86f220edb7e2fd983fc3a30d663cbe1e68bb
/** Checks frozen-list scanning and Git-root-relative committed-list lookup.
 * Fixtures cover standalone and nested `forks/cotal` layouts, including an in-fixture symlink.
 * Run: `pnpm smoke:ci-suites-freeze`
=======
/**
 * The freeze on `bin/smoke/ci-suites.txt` is a sentence in a comment. Since it landed, main has
 * appended to that list anyway. A tail append looks correct, is shard-stable, and passes every
 * existing gate. The cost is a CONFLICTING PR for someone else, which GitHub will not build, so
 * that branch also gets zero CI.
 *
 * This suite grades the scan in `ci-suites.mjs`, not a copy of the rule. The positive control
 * appends a suite line onto the real file and asserts the SET of names the scan returns.
 *
 * The committed-list cell always runs. BASE and HEAD select the two revisions. When they are
 * absent the cell is red by name; it is not omitted, and the inventory count does not shrink to
 * match the omission.
 *
 * Run: pnpm smoke:ci-suites-freeze
>>>>>>> 5cd66188eeb2871ef177dfd2cdafd7173bf81a9f
 */
import { execFileSync } from "node:child_process";
<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import {
  addedLegacySuites,
  fragmentFileName,
  parseCiSuites,
  CI_SUITES_PATH,
} from "./ci-suites.mjs";
=======
import { readFileSync } from "node:fs";
import { addedLegacySuites, fragmentFileName, parseCiSuites, CI_SUITES_PATH } from "./ci-suites.mjs";
import { createSuite } from "@cotal-ai/smoke-kit";
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de

const { check, finish, passed, failed } = createSuite();

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

console.log("ci-suites-freeze: added names on the frozen list");

const real = readFileSync(CI_SUITES_PATH, "utf8");
const control = "smoke:ci-suites-freeze-control";
if (real.split("\n").some((line) => line.trim() === control)) {
  throw new Error(`${CI_SUITES_PATH} already names ${control}; pick another control suite`);
}
const withNewline = real.endsWith("\n") ? real : `${real}\n`;

check(
  "identical frozen files add no suite names",
  same(addedLegacySuites(real, real), []),
  addedLegacySuites(real, real),
);

check(
  "a comment-only edit of the frozen file adds no suite names",
  same(addedLegacySuites(real, `${withNewline}# freeze note only\n`), []),
  addedLegacySuites(real, `${withNewline}# freeze note only\n`),
);

const legacy = parseCiSuites(real) as string[];
if (legacy.length < 2) throw new Error(`${CI_SUITES_PATH} parsed to fewer than two suites`);
const last = legacy[legacy.length - 1];
const deleted = withNewline
  .split("\n")
  .filter((line) => line.trim() !== last)
  .join("\n");
check(
  "deleting a frozen suite adds no suite names",
  same(addedLegacySuites(real, deleted), []),
  addedLegacySuites(real, deleted),
);

const appended = `${withNewline}${control}\n`;
check(
  "an appended suite is named as the set of offenders",
  same(addedLegacySuites(real, appended), [control]),
  addedLegacySuites(real, appended),
);

const firstSuite = legacy[0];
const inserted = withNewline.replace(`${firstSuite}\n`, `${firstSuite}\n${control}\n`);
check(
  "a mid-file insert is named as the set of offenders",
  same(addedLegacySuites(real, inserted), [control]),
  addedLegacySuites(real, inserted),
);

const second = "smoke:ci-suites-freeze-control-b";
check(
  "two appended suites are both named",
  same(addedLegacySuites(real, `${appended}${second}\n`), [control, second]),
  addedLegacySuites(real, `${appended}${second}\n`),
);

const expectedFragment = fragmentFileName(control);
check(
  "the named fragment for an added suite is a 64-hex digest of the public script name",
  /^[0-9a-f]{64}\.txt$/.test(expectedFragment),
  expectedFragment,
);
check(
  "two different suite names cannot share a fragment path",
  fragmentFileName("smoke:other") !== expectedFragment,
);

const isolatedGitEnv: NodeJS.ProcessEnv = { ...process.env };
for (const key of Object.keys(isolatedGitEnv)) {
  if (key.startsWith("GIT_")) delete isolatedGitEnv[key];
}
isolatedGitEnv.GIT_CONFIG_GLOBAL = "/dev/null";
isolatedGitEnv.GIT_CONFIG_NOSYSTEM = "1";

const committedSuites = (listPath: string, baseSha: string, headSha: string): string[] => {
  const cwd = dirname(listPath);
  const root = realpathSync(
    execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      encoding: "utf8",
      env: isolatedGitEnv,
    }).trim(),
  );
  const path = relative(root, realpathSync(listPath)).split(sep).join("/");
  const show = (sha: string): string =>
    execFileSync("git", ["--no-replace-objects", "show", `${sha}:${path}`], {
      cwd: root,
      encoding: "utf8",
      env: isolatedGitEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
  return addedLegacySuites(
    show(baseSha),
    show(headSha),
    `ci-suites.txt@${baseSha}`,
    `ci-suites.txt@${headSha}`,
  );
};

const checkCommittedSuites = (
  name: string,
  listPath: string,
  baseSha: string,
  headSha: string,
  expected: readonly string[],
) => {
  try {
    const suites = committedSuites(listPath, baseSha, headSha);
    check(name, same(suites, expected), suites);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    check(name, false, `committed-list lookup failed: ${message}`);
  }
};

for (const layout of ["", "forks/cotal"]) {
  const root = mkdtempSync(join(tmpdir(), "ci-suites-freeze-"));
  const repo = join(root, "repo");
  const label = layout || "standalone";
  const unchangedCell = `${label}: unchanged committed list adds no suite names`;
  const addedCell = `${label}: added committed suite is named`;
  const symlinkCell = "forks/cotal: added committed suite is named through an in-fixture symlink";
  try {
    mkdirSync(repo, { recursive: true });
    if (layout) symlinkSync(repo, join(root, "repo-link"), "dir");
    const listPath = join(repo, layout, "bin/smoke/ci-suites.txt");
    mkdirSync(dirname(listPath), { recursive: true });
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        [
          "-c",
          "core.hooksPath=/dev/null",
          "-c",
          "commit.gpgSign=false",
          ...args,
        ],
        {
          cwd: repo,
          encoding: "utf8",
          env: isolatedGitEnv,
          stdio: ["ignore", "pipe", "pipe"],
        },
      ).trim();
    git("init");
    git("config", "user.name", "Freeze smoke");
    git("config", "user.email", "freeze-smoke@example.invalid");
    writeFileSync(listPath, "smoke:existing\n");
    git("add", ".");
    git("commit", "-m", "base");
    const fixtureBase = git("rev-parse", "HEAD");
    git("commit", "--allow-empty", "-m", "unchanged");
    const unchanged = git("rev-parse", "HEAD");
    writeFileSync(listPath, "smoke:existing\nsmoke:added\n");
    git("add", ".");
    git("commit", "-m", "added suite");
    const added = git("rev-parse", "HEAD");

    checkCommittedSuites(unchangedCell, listPath, fixtureBase, unchanged, []);
    checkCommittedSuites(addedCell, listPath, fixtureBase, added, ["smoke:added"]);
    if (layout) {
      const addedListPath = join(root, "repo-link", layout, "bin/smoke/ci-suites.txt");
      checkCommittedSuites(symlinkCell, addedListPath, fixtureBase, added, ["smoke:added"]);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    check(unchangedCell, false, `fixture failed: ${message}`);
    check(addedCell, false, `fixture failed: ${message}`);
    if (layout) check(symlinkCell, false, `fixture failed: ${message}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const COMMITTED_LIST_CELL = "the committed frozen list added no suite names versus base";
const zero = "0000000000000000000000000000000000000000";
const git = (...args: string[]): string => execFileSync("git", ["--no-replace-objects", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const head = process.env.HEAD;
let base = process.env.BASE;
if (head && (base === "" || base === zero)) {
  // The CI workflow names no commit for a pull request, and a push that creates the branch has none, so the list is
  // compared with the first parent. A commit that is named and missing from this checkout is not replaced: the cell
  // below is red and names it.
  try { base = git("rev-parse", "--verify", `${head}^1`).trim(); console.log(`  .. BASE names no commit, so the list is compared with the first parent ${base}`); }
  catch { /* no first parent either, so the cell below is red */ }
}
if (!base || !head || base === zero || head === zero) {
  check(
    COMMITTED_LIST_CELL,
    false,
    "BASE or HEAD names no commit, so the committed frozen list was not compared",
  );
} else {
<<<<<<< 2d1d86f220edb7e2fd983fc3a30d663cbe1e68bb
=======
  const show = (sha: string): string => git("show", `${sha}:bin/smoke/ci-suites.txt`);
>>>>>>> 5cd66188eeb2871ef177dfd2cdafd7173bf81a9f
  let live: string[] | string;
  try {
    live = committedSuites(CI_SUITES_PATH, base, head);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    live = `THREW: ${message}`;
  }
  const offenders = Array.isArray(live) ? live : [];
  check(
    COMMITTED_LIST_CELL,
    Array.isArray(live) && offenders.length === 0,
    Array.isArray(live)
      ? offenders.map((suite) => `${suite} -> bin/smoke/ci-suites.d/${fragmentFileName(suite)}`).join(", ")
      : live,
  );
}

const EXPECTED = 14;
check(
  `every cell ran - ${EXPECTED} expected, so a cell that stops existing is not mistaken for one that passed`,
  passed() + failed() === EXPECTED,
  `${passed() + failed()} cells reported`,
);

console.log(`CI SUITES FREEZE SMOKE ${failed() === 0 ? "OK" : "FAILED"} (${passed()} passed, ${failed()} failed)`);
finish();
