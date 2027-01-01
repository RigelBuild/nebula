#!/usr/bin/env bun
/**
 * Release script for pi-mono
 *
 * Usage:
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
 *   bun scripts/release.ts <version|major|minor|patch|canary>   Full release
 *   bun scripts/release.ts X.Y.Z-rigel.N                       Prepare tracking bump for a rigel-release PR
 *   bun scripts/release.ts watch                               Watch CI for current commit
 *   bun scripts/release.ts deps                                Refresh third-party dependencies
=======
 *   bun scripts/release.ts <version|major|minor|patch|canary> [--signing best-effort|required|skip]
 *                                                        Full release (preflight, version, changelog, commit,
 *                                                        push, watch); --signing writes a `Signing:` line into
 *                                                        the release commit, which CI's release_metadata reads:
 *                                                        required (its default) fails the release when signing
 *                                                        fails, best-effort ships the file unsigned instead,
 *                                                        skip signs nothing; the update manifest is signed always
 *   bun scripts/release.ts watch [--announced <job ids>] Watch CI for current commit; on a release commit, then
 *                                                        confirm that nix-release and npm serve the version.
 *                                                        --announced: approvals not to report again
 *   bun scripts/release.ts deps                          Full third-party dependency refresh (bun.lock + Cargo.lock);
 *                                                        land it via PR/main CI before the next release
 *
 * Watching reports jobs that wait for the `release` environment's approval. Run by a model, it then exits with
 * code 75 and instructions: a background job that ends wakes the model, a printed line does not.
 *
 * Example: bun scripts/release.ts minor
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
 */
import { parseArgs } from "node:util";
import { $, Glob } from "bun";
import { compareVersions } from "../packages/utils/src/version.ts";
import { STENCIL_RELEASE_KEYS, verifyBuildManifest } from "../packages/coding-agent/src/cli/build-manifest.ts";
import { waitUntilServed } from "./ci-release-publish";
import { runChangelogFixer } from "./fix-changelogs";
import { generateNixBunDeps, resolveNixBunDepsGenerator } from "./gen-nix-bun";
import { expectedNextVersion, parseTrackingVersion } from "./release-tag";
import { applyCargoWorkspaceVersion, applyPackageVersion, applyCatalogVersion } from "./release-version";

/**
 * Whether build.stencil.so serves omp `version`'s manifest with a signature that verifies
 * under a pinned release key and names that stable version: what the install scripts
 * require before they accept a release, so only such a release may become their floor.
 */
async function servesSignedManifest(version: string): Promise<boolean> {
	const base = `https://build.stencil.so/web/omp/${version}/omp-build-manifest.txt`;
	const [manifest, signature] = await Promise.all([fetch(base), fetch(`${base}.sig`)]);
	if (!manifest.ok || !signature.ok) return false;
	try {
		const verified = verifyBuildManifest(
			new Uint8Array(await manifest.arrayBuffer()),
			new Uint8Array(await signature.arrayBuffer()),
			STENCIL_RELEASE_KEYS,
		);
		return verified.product === "omp" && verified.version === version && verified.channel === "stable";
	} catch {
		return false;
	}
}

const changelogGlob = new Glob("packages/*/CHANGELOG.md");
const packageJsonGlob = new Glob("packages/*/package.json");
const cargoTomlGlob = new Glob("crates/*/Cargo.toml");
/** Accepts stable or rigel tracking versions, with an optional leading `v`. */
export function validateExplicitVersion(version: string): string | null {
	const normalized = version.startsWith("v") ? version.slice(1) : version;
	if (parseTrackingVersion(normalized)) return normalized;
	return /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(normalized) ? normalized : null;
}

export interface ReleasePlan {
	tracking: boolean;
	tagAndPush: boolean;
	writeRigelVersion: boolean;
	requireMain: boolean;
}

export function releasePlan(version: string): ReleasePlan {
	const tracking = parseTrackingVersion(version) !== null;
	return {
		tracking,
		tagAndPush: !tracking,
		writeRigelVersion: tracking,
		requireMain: !tracking,
	};
}

export interface ReleaseOperations {
	writeRigelVersion(contents: string): Promise<void>;
	commit(message: string): Promise<void>;
	tagAndPush(tag: string): Promise<void>;
	watch(): Promise<boolean>;
}

export async function finishRelease(
	version: string,
	plan: ReleasePlan,
	ops: ReleaseOperations,
): Promise<boolean | null> {
	if (plan.writeRigelVersion) await ops.writeRigelVersion(`${version}\n`);
	await ops.commit(`chore: bump version to ${version}`);
	if (!plan.tagAndPush) return null;
	await ops.tagAndPush(`v${version}`);
	return await ops.watch();
}

export function checkExpectedTrackingVersion(
	version: string,
	tags: readonly string[],
): { expected: string; matches: boolean } {
	const parsed = parseTrackingVersion(version);
	if (!parsed) throw new Error(`Invalid tracking version: ${version}`);
	const expected = expectedNextVersion(parsed.base, tags);
	return { expected, matches: version === expected };
}

function git(args: readonly string[]) {
	return $`git -c core.fsmonitor=false -c core.untrackedCache=false -c fetch.pruneTags=false ${args}`;
}

/** A failed describe is tagless only when the repository has no version tags. */
export async function latestReachableVersionTag(cwd?: string): Promise<string> {
	const describe = await git(["describe", "--tags", "--abbrev=0", "--match", "v*"])
		.cwd(cwd ?? ".")
		.quiet()
		.nothrow();
	if (describe.exitCode === 0) return describe.text().trim();
	const tags = await git(["tag", "-l", "v*"])
		.cwd(cwd ?? ".")
		.quiet();
	if (tags.text().trim()) throw new Error("Version tags exist but none is reachable from HEAD");
	return "";
}
export function isTransientGhError(message: string): boolean {
	return /\bHTTP 50[234]\b|server error|connection reset|econnreset|timed out|i\/o timeout|\btimeout\b|deadline exceeded|etimedout/i.test(
		message,
	);
}

function errorText(error: unknown): string {
	if (typeof error !== "object" || error === null) return String(error);
	const parts: unknown[] = [];
	if ("message" in error) parts.push(error.message);
	if ("stderr" in error) parts.push(error.stderr);
	if ("stdout" in error) parts.push(error.stdout);
	return parts
		.filter(value => value != null)
		.map(value => {
			if (typeof value === "string") return value;
			if (value instanceof Uint8Array) return new TextDecoder().decode(value);
			return String(value);
		})
		.join("\n");
}

export async function runWithTransientRetry<T>(
	attempt: () => Promise<T>,
	options?: { maxRetries?: number; sleep?: (ms: number) => Promise<void> },
): Promise<T> {
	const maxRetries = options?.maxRetries ?? 5;
	const sleep = options?.sleep ?? Bun.sleep;
	for (let retry = 0; ; retry++) {
		try {
			return await attempt();
		} catch (error) {
			if (retry >= maxRetries || !isTransientGhError(errorText(error))) throw error;
			await sleep(Math.min(1000 * 2 ** retry, 30_000));
		}
	}
}

/** Exits unless HEAD contains origin/main, so the release push can fast-forward. */
async function checkUpToDate(): Promise<void> {
	await git(["fetch", "origin", "main"]).quiet();
	const head = (await git(["rev-parse", "HEAD"]).text()).trim();
	// Local-only commits are fine: the release push sends them along with the
	// release commit. Behind or diverged is not: that push would be rejected.
	const behind = await git(["merge-base", "--is-ancestor", "origin/main", "HEAD"]).quiet().nothrow();
	if (behind.exitCode !== 0) {
		const remote = (await git(["rev-parse", "origin/main"]).text()).trim();
		console.error(
			`Error: HEAD (${head.slice(0, 8)}) is behind or diverged from origin/main (${remote.slice(0, 8)}). Pull first.`,
		);
		process.exit(1);
	}
	const ahead = Number((await git(["rev-list", "--count", "origin/main..HEAD"]).text()).trim());
	console.log(
		ahead > 0
			? `  HEAD is ${ahead} unpushed commit(s) ahead of origin/main (pushed with the release)`
			: "  HEAD matches origin/main",
	);
}

// =============================================================================
// Shared functions
// =============================================================================

/** Exit code for "a person must approve", when a model runs this script (EX_TEMPFAIL). */
const EXIT_APPROVAL_NEEDED = 75;
/** Set by omp and Claude Code for the commands a model runs. */
const runByModel = Boolean(Bun.env.OMPCODE || Bun.env.CLAUDECODE);

/** Reports `jobs` of a run as waiting for approval. `gatedJobs`: every job now at the gate, in any run. */
function reportApprovalGate(url: string, jobs: readonly string[], gatedJobs: ReadonlySet<number>): void {
	const names = jobs.join(", ");
	console.log(`\n>>> APPROVAL NEEDED: ${names}`);
	console.log(`>>> Review deployments: ${url}\n`);
	if (runByModel) {
		console.log(`The release is NOT finished: it waits for a person's approval, and CI keeps running meanwhile.
1. Tell the user now that the release waits for their approval, with the jobs and the link above.
   NEVER approve it yourself unless the user told you to for this release.
2. Resume watching right away, in the background; it ends again only for new approvals or the final result:
   bun scripts/release.ts watch --announced ${[...gatedJobs].join(",")}`);
		process.exit(EXIT_APPROVAL_NEEDED);
	}
	// OSC 9 is a desktop notification where the terminal supports it; the last BEL rings everywhere else.
	if (process.stdout.isTTY) process.stdout.write(`\x1b]9;Release approval needed: ${names}\x07\x07`);
}

/** Watches CI of HEAD. `announced`: jobs already reported as waiting for approval. */
async function watchCI(announced: ReadonlySet<number> = new Set()): Promise<boolean> {
	const commitSha = (await git(["rev-parse", "HEAD"]).text()).trim();
	console.log(`  Commit: ${commitSha.slice(0, 8)}`);

	while (true) {
<<<<<<< fba11c12cfef0014eb93c6fadcc7a96697abf4a2
		const runsOutput = await runWithTransientRetry(() =>
			$`gh run list --commit ${commitSha} --json databaseId,status,conclusion,name`.text(),
		);
		const runs: Array<{ databaseId: number; status: string; conclusion: string | null; name: string }> =
			JSON.parse(runsOutput);
=======
		const runsOutput = await $`gh run list --commit ${commitSha} --json databaseId,status,conclusion,name,url`.text();
		const runs: Array<{
			databaseId: number;
			status: string;
			conclusion: string | null;
			name: string;
			url: string;
		}> = JSON.parse(runsOutput);
>>>>>>> 2c85a77f556e418c4f15e5448372ef806f4f9a65

		if (runs.length === 0) {
			console.log("  Waiting for CI to start...");
			await Bun.sleep(3000);
			continue;
		}

		// Check job-level status of unfinished runs (fail fast on first job failure). A run is "waiting", not
		// "in_progress", while any of its jobs waits for an environment approval, even if others still run.
		const failedJobs: Array<{ workflow: string; job: string; jobId: number; conclusion: string }> = [];
		const pending = runs.filter(r => r.status !== "completed");
		const gatedJobs = new Set<number>();
		const newGates: Array<{ url: string; jobs: string[] }> = [];

		for (const run of pending) {
			const jobsOutput = await $`gh run view ${run.databaseId} --json jobs`.quiet().nothrow().text();
			try {
				const { jobs } = JSON.parse(jobsOutput) as {
					jobs: Array<{ name: string; databaseId: number; status: string; conclusion: string | null }>;
				};
				for (const job of jobs) {
					if (job.status === "completed" && job.conclusion !== "success" && job.conclusion !== "skipped") {
						failedJobs.push({
							workflow: run.name,
							job: job.name,
							jobId: job.databaseId,
							conclusion: job.conclusion ?? "unknown",
						});
					}
				}
				const gated = jobs.filter(job => job.status === "waiting");
				for (const job of gated) gatedJobs.add(job.databaseId);
				if (gated.some(job => !announced.has(job.databaseId))) {
					newGates.push({ url: run.url, jobs: gated.map(job => job.name) });
				}
			} catch {
				// Ignore parse errors
			}
		}

		if (failedJobs.length > 0) {
			console.error("\nCI job failed:");
			for (const f of failedJobs) {
				console.error(`  - ${f.workflow} / ${f.job} (job ${f.jobId}): ${f.conclusion}`);
				// Tail the failed job's log
				const log = await $`gh run view --job ${f.jobId} --log-failed`.quiet().nothrow().text();
				if (log.trim()) {
					const lines = log.trimEnd().split("\n");
					const tail = lines.slice(-20).join("\n");
					console.error(`\n--- Last 20 lines of ${f.job} ---\n${tail}\n`);
				}
			}
			return false;
		}

		// Check workflow-level status
		const failed = runs.filter(r => r.status === "completed" && r.conclusion !== "success");
		const passed = runs.filter(r => r.status === "completed" && r.conclusion === "success");

		const approvals = gatedJobs.size > 0 ? ` (${gatedJobs.size} job(s) waiting for approval)` : "";
		console.log(`  ${passed.length} passed, ${pending.length} pending${approvals}, ${failed.length} failed`);

		if (failed.length > 0) {
			console.error("\nCI failed:");
			for (const r of failed) {
				console.error(`  - ${r.name}: ${r.conclusion}`);
				// Fetch failed jobs and tail their logs
				const jobsOutput = await $`gh run view ${r.databaseId} --json jobs`.quiet().nothrow().text();
				try {
					const { jobs } = JSON.parse(jobsOutput) as {
						jobs: Array<{ name: string; databaseId: number; status: string; conclusion: string | null }>;
					};
					for (const job of jobs) {
						if (job.conclusion !== "success" && job.conclusion !== "skipped") {
							const log = await $`gh run view --job ${job.databaseId} --log-failed`.quiet().nothrow().text();
							if (log.trim()) {
								const lines = log.trimEnd().split("\n");
								const tail = lines.slice(-20).join("\n");
								console.error(`\n--- Last 20 lines of ${job.name} (job ${job.databaseId}) ---\n${tail}\n`);
							}
						}
					}
				} catch {
					// Ignore parse errors
				}
			}
			return false;
		}

		if (pending.length === 0) {
			console.log("  All CI checks passed!\n");
			return true;
		}

		for (const gate of newGates) reportApprovalGate(gate.url, gate.jobs, gatedJobs);
		// A job leaves once approved, so a re-run of it is reported again.
		announced = gatedJobs;

		await Bun.sleep(5000);
	}
}

/**
 * Confirms that users can get `version` once its CI passed. CI is not proof: the Nix job pushes to another
 * branch, whose tip no run checks, and npm can list a version, then serve its tarball, long after accepting it.
 */
async function confirmReleased(version: string): Promise<boolean> {
	// Canaries never reach nix-release.
	if (!version.includes("-")) {
		console.log("Checking the nix-release branch...");
		await git(["fetch", "origin", "nix-release"]).quiet();
		const { tag } = JSON.parse(await git(["show", "FETCH_HEAD:nix/release.json"]).text()) as { tag: string };
		if (compareVersions(tag.replace(/^v/, ""), version) < 0) {
			console.error(`\nError: nix-release still serves ${tag}. Re-run CI's "Update prebuilt Nix flake" job.`);
			return false;
		}
		console.log(`  nix-release serves ${tag}`);
	}

	console.log("Checking npm...");
	const packages: Array<{ name: string; private?: boolean }> = await Promise.all(
		(await Array.fromAsync(packageJsonGlob.scan("."))).map(path => Bun.file(path).json()),
	);
	const specs = packages.filter(pkg => !pkg.private).map(pkg => ({ name: pkg.name, version }));
	try {
		await waitUntilServed(specs, line => console.log(`  ${line}`));
	} catch (error) {
		console.error(`\nError: ${error instanceof Error ? error.message : error}. Check again with:`);
		console.error("  bun scripts/release.ts watch");
		return false;
	}
	console.log(`  npm serves all ${specs.length} packages\n`);
	return true;
}

function hasUnreleasedContent(content: string): boolean {
	const unreleasedMatch = content.match(/## \[Unreleased\]\s*\n([\s\S]*?)(?=## \[\d|$)/);
	if (!unreleasedMatch) return false;
	const sectionContent = unreleasedMatch[1].trim();
	return sectionContent.length > 0;
}

function removeEmptyVersionEntries(content: string): string {
	// Remove version entries that have no content (just whitespace until next ## [ or EOF)
	return content.replace(/## \[\d+\.\d+\.\d+\] - \d{4}-\d{2}-\d{2}\s*\n(?=## \[|\s*$)/g, "");
}

async function updateChangelogsForRelease(version: string): Promise<void> {
	const date = new Date().toISOString().split("T")[0];

	for await (const changelog of changelogGlob.scan(".")) {
		let content = await Bun.file(changelog).text();

		if (!content.includes("## [Unreleased]")) {
			console.log(`  Skipping ${changelog}: no [Unreleased] section`);
			continue;
		}

		// Only create version entry if [Unreleased] has content
		if (hasUnreleasedContent(content)) {
			content = content.replace("## [Unreleased]", `## [${version}] - ${date}`);
			content = content.replace(/^(# Changelog\n\n)/, `$1## [Unreleased]\n\n`);
		}

		// Clean up any existing empty version entries
		content = removeEmptyVersionEntries(content);

		await Bun.write(changelog, content);
		console.log(`  Updated ${changelog}`);
	}
}

// =============================================================================
// Subcommands
// =============================================================================

async function cmdWatch(announced: ReadonlySet<number>): Promise<void> {
	console.log("\n=== Watching CI ===\n");
	if (!(await watchCI(announced))) process.exit(1);
	const subject = (await git(["log", "-1", "--format=%s"]).text()).trim();
	const version = /^chore: bump version to (\S+)$/.exec(subject)?.[1];
	if (!version) return;
	if (!(await confirmReleased(version))) process.exit(1);
	console.log(`=== Released v${version} ===`);
}

export function parseVersion(v: string): [number, number, number] {
	const match = v.replace(/^v/, "").match(/^(\d+)\.(\d+)\.(\d+)(?:-canary\.\d+)?$/);
	if (!match) throw new Error(`Invalid version: ${v}`);
	return [parseInt(match[1], 10), parseInt(match[2], 10), parseInt(match[3], 10)];
}

export function bumpVersion(current: string, bump: "major" | "minor" | "patch"): string {
	const [major, minor, patch] = parseVersion(current);
	if (bump === "patch" && /-canary\.\d+$/.test(current)) {
		return `${major}.${minor}.${patch}`;
	}
	switch (bump) {
		case "major":
			return `${major + 1}.0.0`;
		case "minor":
			return `${major}.${minor + 1}.0`;
		case "patch":
			return `${major}.${minor}.${patch + 1}`;
	}
}

export function bumpCanaryVersion(current: string): string {
	const [major, minor, patch] = parseVersion(current);
	const canaryMatch = current.match(/-canary\.(\d+)$/);
	if (canaryMatch) {
		return `${major}.${minor}.${patch}-canary.${parseInt(canaryMatch[1], 10) + 1}`;
	}
	return `${major}.${minor}.${patch + 1}-canary.1`;
}
export function resolveReleaseVersion(versionOrBump: string, latestTag: string): { version: string; note: string } {
	if (versionOrBump === "major" || versionOrBump === "minor" || versionOrBump === "patch") {
		if (!latestTag)
			throw new Error(`cannot ${versionOrBump}-bump with no prior v* tag; pass an explicit version first.`);
		const version = bumpVersion(latestTag, versionOrBump);
		return { version, note: `Bumping ${versionOrBump} version from ${latestTag} -> ${version}` };
	}
	if (versionOrBump === "canary") {
		if (!latestTag)
			throw new Error("cannot cut a canary with no prior v* tag; release an explicit base version first.");
		const version = bumpCanaryVersion(latestTag);
		return { version, note: `Bumping canary version from ${latestTag} -> ${version}` };
	}
	if (latestTag && compareVersions(versionOrBump, latestTag) <= 0)
		throw new Error(`Version ${versionOrBump} must be greater than latest tag ${latestTag}`);
	return {
		version: versionOrBump,
		note: latestTag
			? `Version ${versionOrBump} > ${latestTag}`
			: `First release: no prior v* tag; releasing ${versionOrBump}`,
	};
}

async function cmdDeps(): Promise<void> {
	console.log("\n=== Full dependency refresh ===\n");
	await $`rm -f bun.lock`;
	await $`bun install`;
	await $`cargo generate-lockfile`;
	await generateNixBunDeps(resolveNixBunDepsGenerator());
	await $`bun scripts/gen-clippy-bazelrc.ts`;
	// Cargo.lock changed, so the crate_universe entry in MODULE.bazel.lock is
	// stale; without a refresh every fresh CI bazel server re-splices (~4 min).
	await $`bun scripts/gen-bazel-lock.ts`;
	console.log("\nDependencies refreshed. Land these lockfile changes through a PR (or push to main) and");
	console.log("let CI go green BEFORE the next release; `release` no longer refreshes third-party deps.");
}

/** How a release's CI treats signing; see the usage above. */
const SIGNING_MODES = ["best-effort", "required", "skip"] as const;
type SigningMode = (typeof SIGNING_MODES)[number];

async function cmdRelease(versionOrBump: string, signing: SigningMode | undefined): Promise<void> {
	console.log("\n=== Release Script ===\n");
	// Validate before any compare: compareVersions never throws, so garbage would reach every manifest.
	if (
		versionOrBump !== "major" &&
		versionOrBump !== "minor" &&
		versionOrBump !== "patch" &&
		versionOrBump !== "canary"
	) {
		const normalized = validateExplicitVersion(versionOrBump);
		if (normalized === null) {
			console.error(
				`Error: Invalid version "${versionOrBump}". Expected a stable version like 17.2.8, a tracking version like 17.2.8-rigel.1, or a bump keyword (major/minor/patch/canary).`,
			);
			process.exit(1);
		}
		versionOrBump = normalized;
	}
	const plan = releasePlan(versionOrBump);
	const trackingVersion = parseTrackingVersion(versionOrBump);

	// 1. Pre-flight checks
	console.log("Pre-flight checks...");

	if (plan.requireMain) {
		const branch = await git(["branch", "--show-current"]).text();
		if (branch.trim() !== "main") {
			console.error(`Error: Must be on main branch (currently on '${branch.trim()}')`);
			process.exit(1);
		}
		console.log("  On main branch");
	}

	const status = await git(["status", "--porcelain"]).text();
	if (status.trim()) {
		console.error("Error: Uncommitted changes detected. Commit or stash first.");
		console.error(status);
		process.exit(1);
	}
	console.log("  Working directory clean");

	if (plan.tracking) {
		await git(["fetch", "origin", "rigel-release", "--tags"]).quiet();
		const basedOnTrackingBranch = await git(["merge-base", "--is-ancestor", "origin/rigel-release", "HEAD"])
			.quiet()
			.nothrow();
		if (basedOnTrackingBranch.exitCode !== 0) {
			console.error(
				"Error: HEAD must include the latest origin/rigel-release commit before preparing a tracking release.",
			);
			process.exit(1);
		}
		console.log("  Based on origin/rigel-release");
	} else {
		await checkUpToDate();
	}

	const nixBunDepsGenerator = resolveNixBunDepsGenerator();
	console.log(`  Nix dependency generator: ${nixBunDepsGenerator.kind}`);

	// Step 4 refreshes MODULE.bazel.lock through bazel; fail before touching
	// any file rather than half-way through the version rewrite.
	const bazel = Bun.which("bazelisk") ?? Bun.which("bazel");
	if (!bazel) {
		console.error("Error: bazelisk (or bazel) not on PATH; needed to refresh MODULE.bazel.lock.");
		process.exit(1);
	}
	console.log(`  Bazel: ${bazel}`);

	let version: string;
	if (trackingVersion) {
		const tags = (await git(["tag", "--list", `v${trackingVersion.base}-rigel.*`]).text())
			.split("\n")
			.filter(Boolean);
		const { expected, matches } = checkExpectedTrackingVersion(versionOrBump, tags);
		if (!matches) {
			console.error(`Error: Expected next tracking version ${expected}, got ${versionOrBump}`);
			process.exit(1);
		}
		version = versionOrBump;
		console.log(`  Tracking version ${version} is next\n`);
	} else {
		const latestTag = await latestReachableVersionTag();
		try {
			const resolved = resolveReleaseVersion(versionOrBump, latestTag);
			version = resolved.version;
			console.log(`  ${resolved.note}\n`);
		} catch (error) {
			console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
			process.exit(1);
		}
	}

	// 2. Update package versions
	console.log(`Updating package versions to ${version}…`);
	const pkgJsonPaths = await Array.fromAsync(packageJsonGlob.scan("."));

	// Filter out private packages
	const publicPkgPaths: string[] = [];
	for (const pkgPath of pkgJsonPaths) {
		const pkgJson = await Bun.file(pkgPath).json();
		if (pkgJson.private) {
			console.log(`  Skipping ${pkgJson.name} (private)`);
			continue;
		}
		publicPkgPaths.push(pkgPath);
	}

	for (const pkgPath of publicPkgPaths) {
		await Bun.write(pkgPath, applyPackageVersion(await Bun.file(pkgPath).text(), version));
	}

	// Verify
	console.log("  Verifying versions:");
	for (const pkgPath of publicPkgPaths) {
		const pkgJson = await Bun.file(pkgPath).json();
		console.log(`    ${pkgJson.name}: ${pkgJson.version}`);
	}
	console.log();

	console.log("Updating root catalog versions...");
	const rootPkgRaw = applyCatalogVersion(await Bun.file("package.json").text(), version);
	await Bun.write("package.json", rootPkgRaw);
	console.log("  Updated root catalog @oh-my-pi/* entries");
	// 3. Update Rust workspace version
	console.log(`Updating Rust workspace version to ${version}…`);
	await Bun.write("Cargo.toml", applyCargoWorkspaceVersion(await Bun.file("Cargo.toml").text(), version));

	// Verify
	const cargoToml = await Bun.file("Cargo.toml").text();
	const versionMatch = cargoToml.match(/^\[workspace\.package\][\s\S]*?^version = "([^"]+)"/m);
	if (versionMatch) {
		console.log(`  workspace: ${versionMatch[1]}`);
	}

	// List crates using workspace version
	for await (const cargoPath of cargoTomlGlob.scan(".")) {
		const content = await Bun.file(cargoPath).text();
		if (content.includes("version.workspace = true")) {
			const nameMatch = content.match(/^name = "([^"]+)"/m);
			if (nameMatch) {
				console.log(`  ${nameMatch[1]}: ${version} (workspace)`);
			}
		}
	}
	console.log();

	// omp-natives addons carry no per-release Rust edit: every install stamps
	// `packages/natives/package.json#version` into the addon post-link
	// (scripts/stamp-native-version.ts via scripts/bazel-natives.ts), so the
	// version bump above is the only native-facing change.

	// 4. Regenerate lockfiles and generated configs
	// Only workspace member versions change here; third-party deps are refreshed
	// separately via `bun scripts/release.ts deps` so they get CI before release.
	await $`bun install`;
	await $`cargo update --workspace`;
	await generateNixBunDeps(nixBunDepsGenerator);
	// bazel/clippy.bazelrc and bazel/lints/BUILD.bazel mirror [workspace.lints]
	// in Cargo.toml; regenerate them here (like the lockfiles) so the bazel
	// clippy policy can never drift. The release_gate CI job runs the matching `--check`.
	await $`bun scripts/gen-clippy-bazelrc.ts`;
	// MODULE.bazel.lock caches the crate_universe extension result keyed by
	// Cargo.toml/Cargo.lock hashes, which the bump just rewrote. Unrefreshed,
	// every bazel job of the release run re-splices the cargo workspace
	// (~4 min each). One local evaluation (~1-4 min) fixes all of them. The
	// bazel_lock CI job runs the matching `--check`.
	await $`bun scripts/gen-bazel-lock.ts`;
	console.log();

	// 5. Update changelogs
	if (versionOrBump === "canary") {
		console.log("Skipping CHANGELOGs for canary release.\n");
	} else {
		console.log("Updating CHANGELOGs...");
		// Omit `since` so the fixer resolves its own baseline: the `clog` tag (last
		// authoritative rewrite) when newer than `latestTag`, else `latestTag`. This
		// keeps a release run from re-promoting bullets a prior `--recover` restored.
		const fixResult = await runChangelogFixer({});
		for (const fixed of fixResult.changedFiles) {
			console.log(
				`  Fixed ${fixed.path}: ${fixed.promotedItems} promoted, ` +
					`${fixed.mergedDuplicateHeadings} duplicate heading(s) merged, ` +
					`${fixed.removedEmptyHeadings} empty heading(s) removed`,
			);
		}
		await updateChangelogsForRelease(version);
		console.log();

		// The install scripts refuse a latest install older than their floor: the newest
		// stable release of an earlier minor line. Trailing a whole minor keeps installs
		// working while this release publishes and after pulling a bad patch release.
		// Never lowered: the floor starts at the first release with a signed manifest.
		// Only a release whose signed manifest is actually served counts: a tag whose
		// publish failed would refuse every install of what the service still answers.
		const current = /^OMP_VERSION_FLOOR="([^"]+)"$/m.exec(await Bun.file("scripts/install.sh").text())?.[1];
		if (!current) throw new Error("scripts/install.sh has no OMP_VERSION_FLOOR");
		const [major, minor] = version.split(".").map(Number) as [number, number];
		let floor: string | undefined;
		for (const tag of (await git(["tag", "--list", "v*", "--sort=-v:refname"]).text()).split("\n")) {
			const match = /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim());
			if (!match || Number(match[1]) > major || (Number(match[1]) === major && Number(match[2]) >= minor)) continue;
			const candidate = match[0].slice(1);
			if (compareVersions(candidate, current) <= 0) break;
			if (await servesSignedManifest(candidate)) {
				floor = candidate;
				break;
			}
			console.log(`  ${candidate} has no published signed manifest; not a floor`);
		}
		if (floor) {
			console.log(`Raising the install scripts' version floor from ${current} to ${floor}\n`);
			await $`sd '^OMP_VERSION_FLOOR="[^"]+"' ${`OMP_VERSION_FLOOR="${floor}"`} scripts/install.sh`;
			await $`sd '^\$OmpVersionFloor = "[^"]+"' ${`$$OmpVersionFloor = "${floor}"`} scripts/install.ps1`;
		}
	}

	// 6. Run checks
	console.log("Running checks...");
	await $`bun run check`;
	// The check compares setting defaults with the last stable release; from here on, that is this one.
	if (versionOrBump !== "canary") await $`bun packages/coding-agent/scripts/setting-defaults.ts --release`;
	console.log();

	// 7. Commit
	console.log("Committing...");
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	const success = await finishRelease(version, plan, {
		writeRigelVersion: async contents => {
			await Bun.write(".github/rigel-version", contents);
		},
		commit: async message => {
			await git(["add", "."]);
			await git(["commit", "-m", message]);
		},
		tagAndPush: async tagRef => {
			// 8. Tag, then push branch + tag atomically — pushing the tag by object id.
			//
			// This repo is in the global `[maintenance] repo = …` list, so a scheduled
			// `git maintenance run` fetches origin with `fetch.pruneTags=true` (set
			// globally) and deletes any local tag not yet on the remote — i.e. the
			// brand-new release tag. The `-c fetch.pruneTags=false` on our git wrapper
			// only governs our own git calls, not the concurrent maintenance process, so
			// a local tag ref may vanish before or while the push resolves it.
			//
			// A bare push refspec (`refs/tags/v…` with no `:dst`) re-resolves the tag on
			// disk during refspec matching (git's remote.c:match_explicit); if the prune
			// lands in that window git dies with
			// "refs/tags/v… cannot be resolved to branch", and if it lands before the
			// push it dies with "src refspec … does not match any". We sidestep both by
			// pushing the HEAD commit object id straight into the remote tag ref
			// (`<sha>:refs/tags/v…`): the push has no dependency on a local tag, and the
			// commit is reachable from main so maintenance cannot prune it. The local
			// tag we still create is only for `git describe`; losing it is harmless. The
			// default Git LFS pre-push hook uploads the branch's LFS objects as part of
			// this same atomic push — no separate `git lfs push` is needed.
			console.log("Tagging and pushing to remote...");
			const sha = (await git(["rev-parse", "HEAD"]).text()).trim();
			await git(["tag", "-f", tagRef]);
			await git(["push", "--atomic", "origin", "refs/heads/main:refs/heads/main", `${sha}:refs/tags/${tagRef}`]);
			console.log();
		},
		watch: async () => {
			console.log("Watching CI...");
			return await watchCI();
		},
	});
	console.log();

	if (success === null) {
		console.log(`Tracking release prepared in commit chore: bump version to ${version}.`);
		console.log(`Open a PR to rigel-release; merging it mints v${version}.`);
		return;
	}
=======
	await git(["add", "."]);
	// -S: CI's artifacts are signed only for a commit a maintainer GPG-signed (scripts/codesign.ts), so a missing key
	// fails here instead of mid-release.
	await git([
		"commit",
		"-S",
		"-m",
		`chore: bump version to ${version}`,
		...(signing ? ["-m", `Signing: ${signing}`] : []),
	]);
	console.log();

	// 8. Tag, then push branch + tag atomically — pushing the tag by object id.
	//
	// This repo is in the global `[maintenance] repo = …` list, so a scheduled
	// `git maintenance run` fetches origin with `fetch.pruneTags=true` (set
	// globally) and deletes any local tag not yet on the remote — i.e. the
	// brand-new release tag. The `-c fetch.pruneTags=false` on our git wrapper
	// only governs our own git calls, not the concurrent maintenance process, so
	// a local tag ref may vanish before or while the push resolves it.
	//
	// A bare push refspec (`refs/tags/v…` with no `:dst`) re-resolves the tag on
	// disk during refspec matching (git's remote.c:match_explicit); if the prune
	// lands in that window git dies with
	// "refs/tags/v… cannot be resolved to branch", and if it lands before the
	// push it dies with "src refspec … does not match any". We sidestep both by
	// pushing the HEAD commit object id straight into the remote tag ref
	// (`<sha>:refs/tags/v…`): the push has no dependency on a local tag, and the
	// commit is reachable from main so maintenance cannot prune it. The local
	// tag we still create is only for `git describe`; losing it is harmless.
	console.log("Tagging and pushing to remote...");
	const tagRef = `v${version}`;
	const sha = (await git(["rev-parse", "HEAD"]).text()).trim();
	await git(["tag", "-f", tagRef]);
	await git(["push", "--atomic", "origin", "refs/heads/main:refs/heads/main", `${sha}:refs/tags/${tagRef}`]);
	console.log();

	// 9. Watch CI
	console.log("Watching CI...");
	const success = await watchCI();
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

	if (success) {
		if (!(await confirmReleased(version))) process.exit(1);
		console.log(`=== Released v${version} ===`);
	} else {
		// CI's `concurrency` block (.github/workflows/ci.yml) recognizes a
		// release run by its `chore: bump version to vX.Y.Z` subject (#2564),
		// so retries that keep that subject also get the per-sha, never-cancel
		// group. Reword the body, not the subject.
		console.log("\nTo retry after fixing (repeat until CI passes):");
		const signingLine = signing ? ` -m "Signing: ${signing}"` : "";
		console.log(`  git commit -S -m "chore: bump version to ${version}" -m "<what was fixed>"${signingLine}`);
		console.log(`  git tag -f v${version}`);
		console.log(
			`  git push --atomic origin refs/heads/main:refs/heads/main "+$(git rev-parse HEAD):refs/tags/v${version}"`,
		);
		console.log("  bun scripts/release.ts watch");
		process.exit(1);
	}
}

// =============================================================================
// Main
// =============================================================================

if (import.meta.main) {
	const { values, positionals } = parseArgs({
		args: process.argv.slice(2),
		allowPositionals: true,
		options: { signing: { type: "string" }, announced: { type: "string" } },
	});
	const [arg] = positionals;
	const signing = SIGNING_MODES.find(mode => mode === values.signing);
	const usage = () => {
		console.error("Usage:");
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		console.error("  bun scripts/release.ts <version|major|minor|patch|canary>   Full release");
		console.error(
			"  bun scripts/release.ts X.Y.Z-rigel.N                       Prepare tracking bump for a rigel-release PR",
		);
		console.error("  bun scripts/release.ts watch                               Watch CI for current commit");
		console.error("  bun scripts/release.ts deps                                Refresh third-party dependencies");
=======
		console.error(
			"  bun scripts/release.ts <version|major|minor|patch|canary> [--signing best-effort|required|skip]   Full release",
		);
		console.error("  bun scripts/release.ts watch                         Watch CI for current commit");
		console.error("  bun scripts/release.ts deps                          Full third-party dependency refresh");
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	};

	if (!arg || (values.signing !== undefined && !signing)) {
		usage();
		process.exit(1);
	}

	if (arg === "watch") {
		await cmdWatch(new Set(values.announced?.split(",").map(Number)));
	} else if (arg === "deps") {
		await cmdDeps();
	} else if (
		arg === "major" ||
		arg === "minor" ||
		arg === "patch" ||
		arg === "canary" ||
		validateExplicitVersion(arg) !== null
	) {
		await cmdRelease(arg, signing);
	} else {
		console.error(`Unknown command or invalid version: ${arg}`);
		usage();
		process.exit(1);
	}
}
