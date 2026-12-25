import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { $ } from "bun";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { removeWithRetries, setAgentDir, setProjectDir, VERSION } from "@oh-my-pi/pi-utils";
import { currentBuildHost, OMP_BUILD } from "../../src/cli/build-service";
import { fixedNpmRegistry } from "../../src/cli/npm-registry";
import {
	buildBunInstallArgs,
	buildNpmInstallArgs,
	getLatestRelease,
	isRigelBuildVersion,
	runUpdateCommand,
} from "../../src/cli/update-cli";
import { cfgUpdateChannel } from "../../src/modes/settings";
import { AgentStorage } from "../../src/session/agent-storage";
import { asGlobalFetch } from "../helpers/fetch-mock";
import { beginSettingsTest, restoreSettingsTestState, type SettingsTestState } from "../helpers/settings-test-state";
import { signedManifestRoutes, TEST_RELEASE_KEY } from "./build-manifest-fixture";

describe("isRigelBuildVersion", () => {
	it("matches only positive numbered Rigel build versions", () => {
		expect(isRigelBuildVersion("18.9.2-rigel.1")).toBe(true);
		expect(isRigelBuildVersion("18.9.2-rigel.12")).toBe(true);
		expect(isRigelBuildVersion("18.9.2-rigel.0")).toBe(false);
		expect(isRigelBuildVersion("18.9.2-rigel")).toBe(false);
		expect(isRigelBuildVersion("18.9.2-canary.1")).toBe(false);
	});
});
const npmjs = fixedNpmRegistry();
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
// Upstream-path tests pin a non-Rigel running version, so they hold on a Rigel build too.
const UPSTREAM = "18.9.2";
=======
const NOT_FOUND = () => new Response(null, { status: 404, statusText: "Not Found" });
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

interface RecordedRequest {
	url: string;
	authorization: string | null;
	signal?: AbortSignal | null;
}

/** Routes global fetch through `respond`, recording each request. */
function stubFetch(respond: (url: string) => Response | Promise<Response>): RecordedRequest[] {
	const requests: RecordedRequest[] = [];
	vi.spyOn(globalThis, "fetch").mockImplementation(
		asGlobalFetch((input, init) => {
			const url = String(input);
			requests.push({ url, authorization: new Headers(init?.headers).get("authorization"), signal: init?.signal });
			return respond(url);
		}),
	);
	return requests;
}

const urlsOf = (requests: RecordedRequest[]) => requests.map(request => request.url);

afterEach(() => {
	vi.restoreAllMocks();
});

describe("runUpdateCommand version source", () => {
	const dirs: string[] = [];
	let settingsState: SettingsTestState | undefined;

	// `runUpdateCommand` initializes the Settings singleton from project/agent dirs; keep the host config out.
	beforeEach(async () => {
		settingsState = beginSettingsTest();
		const scratch = await makeDir("omp-update-settings-");
		setProjectDir(scratch);
		setAgentDir(path.join(scratch, "agent"));
	});

	afterEach(async () => {
		AgentStorage.close();
		restoreSettingsTestState(settingsState);
		await Promise.all(dirs.splice(0).map(dir => removeWithRetries(dir)));
	});

	async function makeDir(prefix: string): Promise<string> {
		const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)));
		dirs.push(dir);
		return dir;
	}

	/** PATH holds only what the test puts there, so no host brew/mise/bun/npm/omp joins target resolution. */
	async function isolatePath(): Promise<string> {
		const dir = await makeDir("omp-update-path-");
		process.env.PATH = dir;
		process.env.PI_BUILD_URL = "https://build.test";
		return dir;
	}

	function quiet(): string[] {
		const logs: string[] = [];
		const record = (...args: unknown[]) => {
			logs.push(args.join(" "));
		};
		vi.spyOn(console, "log").mockImplementation(record);
		vi.spyOn(console, "error").mockImplementation(record);
		vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
			throw new Error(`process.exit(${code}): ${logs.join("\n")}`);
		}) as typeof process.exit);
		vi.spyOn(cfgUpdateChannel, "get").mockReturnValue("stable");
		return logs;
	}

	it("checks npm, with a timeout, when no standalone binary is on PATH", async () => {
		await isolatePath();
		quiet();
		const requests = stubFetch(() => Response.json({ version: "999.0.0" }));

		await runUpdateCommand({ force: false, check: true }, UPSTREAM);

		expect(requests.length).toBeGreaterThan(0);
		expect(requests.some(request => request.url.startsWith("https://build.test/"))).toBe(false);
		for (const request of requests) expect(request.signal).toBeInstanceOf(AbortSignal);
	});
	it("looks up Rigel releases with the rigel dist-tag and pins every npm package", async () => {
		vi.restoreAllMocks();
		const requests = stubFetch(() => Response.json({ version: "18.9.2" }));

		const release = await getLatestRelease({ registries: npmjs }, "18.9.2-rigel.1");

		expect(requests.map(request => request.url)).toEqual([
			"https://registry.npmjs.org/@rigelbuild%2fomp-coding-agent/rigel",
		]);
		expect(release.packages).toEqual({ pkg: "@rigelbuild/omp-coding-agent", natives: "@rigelbuild/omp-natives" });
		const bunArgs = buildBunInstallArgs(release.version, "linux-x64", undefined, {}, "18.9.2-rigel.1");
		const npmArgs = buildNpmInstallArgs(release.version, "linux-x64", undefined, {}, "18.9.2-rigel.1");
		for (const args of [bunArgs, npmArgs]) {
			expect(args).toContain("@rigelbuild/omp-coding-agent@18.9.2");
			expect(args).toContain("@rigelbuild/omp-natives@18.9.2");
			expect(args).toContain("@rigelbuild/omp-natives-linux-x64@18.9.2");
		}
	});

	it("keeps the upstream latest lookup for non-Rigel versions", async () => {
		vi.restoreAllMocks();
		const requests = stubFetch(() => Response.json({ version: "19.0.0" }));

		await getLatestRelease({ registries: npmjs }, "19.0.0");

		expect(requests.map(request => request.url)).toEqual([
			"https://registry.npmjs.org/@oh-my-pi%2fpi-coding-agent/latest",
		]);
	});
	it("refuses a Rigel canary lookup", async () => {
		await expect(getLatestRelease({ channel: "canary", registries: npmjs }, "18.9.2-rigel.1")).rejects.toThrow(
			"Canary updates are not available for Rigel builds",
		);
	});

	it("refuses a Rigel canary update with a non-zero exit", async () => {
		await isolatePath();
		const { logs } = quiet();
		const requests = stubFetch(() => Response.json({ version: "19.0.0-canary.1" }));

		await expect(
			runUpdateCommand({ force: false, check: false, channel: "canary" }, "18.9.2-rigel.1"),
		).rejects.toThrow("process.exit(1):");

		expect(logs.some(line => line.includes("Canary updates are not available for Rigel builds"))).toBe(true);
		expect(requests).toHaveLength(0);
	});
	it("refuses a persisted Rigel canary update", async () => {
		await isolatePath();
		const { logs } = quiet();
		vi.spyOn(cfgUpdateChannel, "get").mockReturnValue("canary");
		const requests = stubFetch(() => Response.json({ version: "18.9.2-canary.1" }));

		await expect(runUpdateCommand({ force: false, check: true }, "18.9.2-rigel.1")).rejects.toThrow(
			"process.exit(1):",
		);

		expect(logs.some(line => line.includes("Canary updates are not available for Rigel builds"))).toBe(true);
		expect(requests).toHaveLength(0);
	});

	it.skipIf(process.platform === "win32")("does not query upstream builds for a Rigel binary", async () => {
		const dir = await isolatePath();
		const ompPath = path.join(dir, "omp");
		await Bun.write(ompPath, "#!/bin/sh\necho omp/18.9.2-rigel.1\n");
		await fs.chmod(ompPath, 0o755);
		process.env.PI_BUILD_URL = "https://build.test";
		const { logs } = quiet();
		const requests = stubFetch(() => new Response(null, { status: 404 }));

		await expect(runUpdateCommand({ force: false, check: false }, "18.9.2-rigel.1")).rejects.toThrow(
			"process.exit(1):",
		);

		expect(
			logs.some(line => line.includes("Rigel binary updates from the GitHub releases of RigelBuild/oh-my-pi")),
		).toBe(true);
		expect(requests).toHaveLength(0);
	});

	/**
	 * Installs a standalone `omp` on PATH and a build service offering `version`
	 * (signed with the test release key), then runs `omp update` with `force`.
	 */
	async function updateStandalone(version: string, force: boolean) {
		const ompPath = path.join(await isolatePath(), "omp");
		const installed = "#!/bin/sh\necho omp/1.0.0\n";
		await Bun.write(ompPath, installed);
		await fs.chmod(ompPath, 0o755);
		const next = `#!/bin/sh\necho omp/${version}\n`;
		const host = await currentBuildHost();
		const check = `https://build.test/api/products/omp/latest/${host.target}?channel=stable&from_version=${VERSION}`;
		const file = {
			name: OMP_BUILD.fileName(host, version),
			size: Buffer.byteLength(next),
			sha256: Bun.SHA256.hash(next, "hex"),
		};
		const signed = signedManifestRoutes("https://build.test", {
			product: "omp",
			version,
			channel: "stable",
			source: `can1357/oh-my-pi@${"b".repeat(40)}`,
			files: [{ ...file, target: host.target }],
		});
		const logs = quiet();
		const requests = stubFetch(url => {
			if (url === check) return Response.json({ build: { version }, file, download: "https://r2.test/omp" });
			const manifestFile = signed.get(url);
			if (manifestFile) return new Response(manifestFile);
			return url === "https://r2.test/omp" ? new Response(next) : NOT_FOUND();
		});
		const trustedKeys = OMP_BUILD.trustedKeys;
		OMP_BUILD.trustedKeys = [TEST_RELEASE_KEY];
		try {
			await runUpdateCommand({ force, check: false });
		} finally {
			OMP_BUILD.trustedKeys = trustedKeys;
		}
		return { urls: urlsOf(requests), check, signed, installed, next, logs, binary: await Bun.file(ompPath).text() };
	}

	it.skipIf(process.platform === "win32")(
		"updates a standalone binary from the build service without asking npm",
		async () => {
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
			const dir = await isolatePath();
			const ompPath = path.join(dir, "omp");
			await Bun.write(ompPath, "#!/bin/sh\necho omp/1.0.0\n");
			await fs.chmod(ompPath, 0o755);
			const next = "#!/bin/sh\necho omp/999.0.0\n";
			const host = await currentBuildHost();
			const { target } = host;
			const fileName = OMP_BUILD.fileName(host, "999.0.0");
			process.env.PI_BUILD_URL = "https://build.test";
			const check = `https://build.test/api/products/omp/latest/${target}?channel=stable&from_version=${UPSTREAM}`;
			const { logs } = quiet();
			const requests = stubFetch(url => {
				if (url === check) {
					return Response.json({
						build: { version: "999.0.0" },
						file: { name: fileName, size: Buffer.byteLength(next), sha256: Bun.SHA256.hash(next, "hex") },
						download: "https://r2.test/omp",
					});
				}
				if (url === "https://r2.test/omp") return new Response(next);
				return new Response(null, { status: 404 });
			});

			await runUpdateCommand({ force: false, check: false }, UPSTREAM);
=======
			const run = await updateStandalone("999.0.0", false);

			expect(run.urls).toEqual([run.check, ...run.signed.keys(), "https://r2.test/omp"]);
			expect(run.binary).toBe(run.next);
			expect(run.logs.some(line => line.includes("Updated to 999.0.0"))).toBe(true);
		},
	);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

	it.skipIf(process.platform === "win32")(
		"never downgrades on --force, even to a validly signed older build",
		async () => {
			const run = await updateStandalone("0.0.1", true);

			expect(run.urls).not.toContain("https://r2.test/omp");
			expect(run.binary).toBe(run.installed);
			expect(run.logs.some(line => line.includes("Not downgrading to 0.0.1"))).toBe(true);
		},
	);

	// `active` is the tool `mise which omp --plugin` reports. A direct install on PATH
	// can belong to another tool than the active one; a shim always runs the active one.
	it.skipIf(process.platform === "win32").each([
		["installs/oh-my-pi/latest", "oh-my-pi", "github:can1357/oh-my-pi"],
		["installs/github-can1357-oh-my-pi/latest", "github:can1357/oh-my-pi", "oh-my-pi"],
		[
			"installs/npm-oh-my-pi-pi-coding-agent/latest",
			"npm:@oh-my-pi/pi-coding-agent",
			"npm:@oh-my-pi/pi-coding-agent",
		],
		["shims", "oh-my-pi", "oh-my-pi"],
		["shims", "github:can1357/oh-my-pi", "github:can1357/oh-my-pi"],
		["shims", "npm:@oh-my-pi/pi-coding-agent", "npm:@oh-my-pi/pi-coding-agent"],
	])("updates %s/omp through mise using %s (active: %s)", async (dir, tool, active) => {
		const root = await isolatePath();
		const bin = path.join(root, dir);
		const omp = path.join(bin, "omp");
		const mise = path.join(root, "mise");
		await Bun.write(omp, "#!/bin/sh\necho omp/1.0.0\n");
		await fs.chmod(omp, 0o755);
		await Bun.write(
			mise,
			`#!/bin/sh
case "$*" in
	"bin-paths oh-my-pi") echo "${root}/installs/oh-my-pi/latest" ;;
	"bin-paths github:can1357/oh-my-pi") echo "${root}/installs/github-can1357-oh-my-pi/latest" ;;
	"bin-paths npm:@oh-my-pi/pi-coding-agent") echo "${root}/installs/npm-oh-my-pi-pi-coding-agent/latest" ;;
	"which omp --plugin") echo "${active}" ;;
	"upgrade --help") echo --before ;;
	"upgrade ${tool} --bump --before 0s") ;;
	"install --force ${tool}@999.0.0") printf '#!/bin/sh\\necho omp/999.0.0\\n' > "${omp}" ;;
	*) exit 1 ;;
esac
`,
		);
		await fs.chmod(mise, 0o755);
		process.env.MISE_DATA_DIR = root;
		delete process.env.MISE_INSTALLS_DIR;
		process.env.PATH = `${bin}${path.delimiter}${root}`;
		quiet();
		const requests = stubFetch(() => Response.json({ version: "999.0.0" }));

		const outcome = await runUpdateCommand({ force: true, check: false });

		expect(outcome).toEqual({ kind: "installed", version: "999.0.0" });
		expect((await $`${omp} --version`.quiet()).text().trim()).toBe("omp/999.0.0");
		expect(requests.some(request => request.url.startsWith("https://build.test/"))).toBe(false);
	});

	// mise reports its `node` tool as the provider of every global package npm puts in that Node.
	it.skipIf(process.platform === "win32").each(["installs/node/lts/bin", "shims"])(
		"updates a global npm install under mise's Node through npm with %s on PATH",
		async dir => {
			const root = await isolatePath();
			const prefix = path.join(root, "installs/node/26.15.1");
			const cli = path.join(prefix, "lib/node_modules/@oh-my-pi/pi-coding-agent/dist/cli.js");
			const mise = path.join(root, "mise");
			const npm = path.join(prefix, "bin/npm");
			const calls = path.join(root, "calls");
			await Bun.write(cli, "#!/bin/sh\necho omp/1.0.0\n");
			await Bun.write(
				npm,
				`#!/bin/sh
case "$1" in
	prefix) echo "${prefix}" ;;
	install) echo "npm $*" >> "${calls}"; printf '#!/bin/sh\\necho omp/999.0.0\\n' > "${cli}" ;;
esac
`,
			);
			await Bun.write(
				mise,
				`#!/bin/sh
case "$*" in
	"which omp") echo "${root}/installs/node/lts/bin/omp" ;;
	"which omp --plugin") echo node ;;
	"bin-paths node") echo "${root}/installs/node/lts/bin" ;;
	upgrade*|install*) echo "mise $*" >> "${calls}" ;;
	*) exit 1 ;;
esac
`,
			);
			await Promise.all([cli, npm, mise].map(file => fs.chmod(file, 0o755)));
			await fs.symlink("26.15.1", path.join(root, "installs/node/lts"));
			await fs.symlink("../lib/node_modules/@oh-my-pi/pi-coding-agent/dist/cli.js", path.join(prefix, "bin/omp"));
			await fs.mkdir(path.join(root, "shims"));
			await fs.symlink(mise, path.join(root, "shims/omp"));
			await fs.symlink(npm, path.join(root, "shims/npm"));
			process.env.MISE_DATA_DIR = root;
			delete process.env.MISE_INSTALLS_DIR;
			process.env.PATH = [path.join(root, dir), root].join(path.delimiter);
			const logs = quiet();
			stubFetch(() => Response.json({ version: "999.0.0", omp: { dist: "npm" } }));

			const outcome = await runUpdateCommand({ force: false, check: false });

			expect(outcome).toEqual({ kind: "installed", version: "999.0.0" });
			const ran = (await Bun.file(calls).text()).trim().split("\n");
			expect(ran).toHaveLength(1);
			expect(ran[0]).toStartWith("npm install -g");
			expect(ran[0]).toContain("@oh-my-pi/pi-coding-agent@999.0.0");
			expect(logs.some(line => line.includes(`Updated to 999.0.0 at ${cli}`))).toBe(true);
		},
	);

	it("reports Rigel update candidates from npm without build-service calls", async () => {
		await isolatePath();
		const { logs } = quiet();
		const requests = stubFetch(() => Response.json({ version: "18.9.2" }));

		await runUpdateCommand({ force: false, check: true }, "18.9.2-rigel.1");

		expect(requests.map(request => request.url)).toEqual([
			"https://registry.npmjs.org/@rigelbuild%2fomp-coding-agent/rigel",
		]);
		expect(logs.some(line => line.includes("New version available: 18.9.2"))).toBe(true);
	});
});

describe("getLatestRelease on the public registry", () => {
	/** Serves the manifest of the first package name the decoded URL contains. */
	function stubRegistry(manifests: Record<string, unknown>): RecordedRequest[] {
		return stubFetch(url => {
			const decoded = decodeURIComponent(url);
			for (const pkg in manifests) if (decoded.includes(pkg)) return Response.json(manifests[pkg]);
			return NOT_FOUND();
		});
	}

	it("follows omp.rename to the new package and resolves version, dist, and names from its manifest", async () => {
		const requests = stubRegistry({
			"@new/omp": { version: "999.1.0", omp: { dist: "npm" } },
			"@oh-my-pi/pi-coding-agent": {
				version: "999.0.0",
				omp: { dist: "binary", rename: { package: "@new/omp", natives: "@new/natives" } },
			},
		});

		const release = await getLatestRelease({ registries: npmjs }, UPSTREAM);

		expect(release).toMatchObject({
			version: "999.1.0",
			dist: "npm",
			packages: { pkg: "@new/omp", natives: "@new/natives" },
		});
		expect(urlsOf(requests)).toEqual([
			"https://registry.npmjs.org/@oh-my-pi%2fpi-coding-agent/latest",
			"https://registry.npmjs.org/@new%2fomp/latest",
		]);
	});

	it("fetches the canary dist-tag when checking the canary channel", async () => {
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		const urls = stubRegistry({
			"@oh-my-pi/pi-coding-agent": { version: "999.0.0-canary.1" },
		});

		await getLatestRelease({ channel: "canary", registries: npmjs }, UPSTREAM);

		expect(urls).toEqual(["https://registry.npmjs.org/@oh-my-pi%2fpi-coding-agent/canary"]);
=======
		const requests = stubRegistry({ "@oh-my-pi/pi-coding-agent": { version: "999.0.0-canary.1" } });
		await getLatestRelease({ channel: "canary", registries: npmjs });
		expect(urlsOf(requests)).toEqual(["https://registry.npmjs.org/@oh-my-pi%2fpi-coding-agent/canary"]);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	});

	it("ignores a rename pointer that cycles back to an already-visited package", async () => {
		const requests = stubRegistry({
			"@oh-my-pi/pi-coding-agent": { version: "999.0.0", omp: { rename: { package: "@oh-my-pi/pi-coding-agent" } } },
		});

		const release = await getLatestRelease({ registries: npmjs }, UPSTREAM);

		expect(requests).toHaveLength(1);
		expect(release).toMatchObject({
			version: "999.0.0",
			packages: { pkg: "@oh-my-pi/pi-coding-agent", natives: "@oh-my-pi/pi-natives" },
		});
	});

	it("translates Bun's UnsupportedProxyProtocol fetch failure into an actionable CLI message", async () => {
		stubFetch(() => {
			throw new Error(
				'UnsupportedProxyProtocol fetching "https://registry.npmjs.org/@oh-my-pi/pi-coding-agent/latest". ' +
					"For more information, pass `verbose: true` in the second argument to fetch()",
			);
		});

		const message = await getLatestRelease({ timeoutMs: 5000, registries: npmjs }).then(
			() => "",
			(e: unknown) => (e as Error).message,
		);

		// The raw fetch() instruction the CLI user cannot act on must not leak; supported schemes are named instead.
		expect(message).not.toContain("verbose: true");
		expect(message).not.toContain("fetch()");
		expect(message).toMatch(/SOCKS/i);
		expect(message).toMatch(/https?:\/\//i);
	});
});

describe("getLatestRelease configured registry", () => {
	const FEED = "https://npm.corp.example/api/npm/feed/";
	const SHORTCUT = `${FEED}@oh-my-pi%2fpi-coding-agent/latest`;
	const PACKUMENT = `${FEED}@oh-my-pi%2fpi-coding-agent`;
	const feed = () => ({ url: FEED, source: "/home/u/.npmrc", authorization: "Bearer s3cret" });
	const packument = (version: string) => ({
		"dist-tags": { latest: version },
		versions: { [version]: { version, omp: { dist: "binary" } } },
	});

	it("queries the configured feed with its credentials and reports it for the install pin", async () => {
		const requests = stubFetch(() => Response.json({ version: "999.0.0" }));

		const release = await getLatestRelease({ registries: feed }, UPSTREAM);

		expect(requests).toMatchObject([{ url: SHORTCUT, authorization: "Bearer s3cret" }]);
		expect(release.registry).toBe(FEED);
	});
	it("uses the Rigel dist-tag when falling back to a full packument", async () => {
		const urls: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(
			Object.assign(
				async (input: FetchInput) => {
					const url = String(input);
					urls.push(url);
					if (url.endsWith("/rigel")) return new Response(null, { status: 404, statusText: "Not Found" });
					return Response.json({
						"dist-tags": { rigel: "18.9.2-rigel.1" },
						versions: { "18.9.2-rigel.1": { version: "18.9.2-rigel.1" } },
					});
				},
				{ preconnect: globalThis.fetch.preconnect },
			),
		);

		const release = await getLatestRelease({ registries: feed }, "18.9.2-rigel.1");

		expect(urls).toEqual([
			"https://npm.corp.example/api/npm/feed/@rigelbuild%2fomp-coding-agent/rigel",
			"https://npm.corp.example/api/npm/feed/@rigelbuild%2fomp-coding-agent",
		]);
		expect(release.version).toBe("18.9.2-rigel.1");
	});
	it("reports a missing Rigel dist-tag after feed shortcut fallback", async () => {
		const urls: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(
			Object.assign(
				async (input: FetchInput) => {
					const url = String(input);
					urls.push(url);
					if (url.endsWith("/rigel")) return new Response(null, { status: 404, statusText: "Not Found" });
					return Response.json({
						"dist-tags": { latest: "18.9.2" },
						versions: { "18.9.2": { version: "18.9.2" } },
					});
				},
				{ preconnect: globalThis.fetch.preconnect },
			),
		);

		await expect(getLatestRelease({ registries: feed }, "18.9.2-rigel.1")).rejects.toThrow("missing dist-tags.rigel");
		expect(urls).toEqual([
			"https://npm.corp.example/api/npm/feed/@rigelbuild%2fomp-coding-agent/rigel",
			"https://npm.corp.example/api/npm/feed/@rigelbuild%2fomp-coding-agent",
		]);
	});

	it.each([
		["the feed does not serve the dist-tag shortcut", NOT_FOUND],
		// A curated tag's empty packument fields must not shadow the real packument.
		[
			"a tagged manifest has empty packument fields",
			() => Response.json({ version: "999.9.0", "dist-tags": {}, versions: {}, time: {} }),
		],
		["the shortcut returns 200 without a version", () => Response.json({ success: false, error: "not found" })],
		["the shortcut returns 200 with a non-JSON body", () => new Response("<html>Nexus</html>", { status: 200 })],
	])("falls back to the full packument when %s", async (_label, shortcut) => {
		const requests = stubFetch(url => (url.endsWith("/latest") ? shortcut() : Response.json(packument("999.2.0"))));

		const release = await getLatestRelease({ registries: feed }, UPSTREAM);

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		expect(urls).toEqual([
			"https://npm.corp.example/api/npm/feed/@oh-my-pi%2fpi-coding-agent/latest",
			"https://npm.corp.example/api/npm/feed/@oh-my-pi%2fpi-coding-agent",
		]);
		expect(release.version).toBe("999.2.0");
		expect(release.dist).toBe("binary");
	});

	it("uses the curated packument tag when a tagged manifest has empty packument fields", async () => {
		const urls: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(
			Object.assign(
				async (input: FetchInput) => {
					const url = String(input);
					urls.push(url);
					if (url.endsWith("/rigel")) {
						return Response.json({ version: "999.9.0", "dist-tags": {}, versions: {}, time: {} });
					}
					return Response.json({
						"dist-tags": { rigel: "999.2.0" },
						versions: { "999.2.0": { version: "999.2.0", omp: { dist: "binary" } } },
					});
				},
				{ preconnect: globalThis.fetch.preconnect },
			),
		);

		const release = await getLatestRelease({ registries: feed }, "18.18.3-rigel.4");

		expect(urls).toEqual([
			"https://npm.corp.example/api/npm/feed/@rigelbuild%2fomp-coding-agent/rigel",
			"https://npm.corp.example/api/npm/feed/@rigelbuild%2fomp-coding-agent",
		]);
		expect(release.version).toBe("999.2.0");
		expect(release.dist).toBe("binary");
=======
		expect(urlsOf(requests)).toEqual([SHORTCUT, PACKUMENT]);
		expect(release).toMatchObject({ version: "999.2.0", dist: "binary" });
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	});

	it("resolves the tagged version when the feed answers the dist-tag shortcut with the full packument", async () => {
		const requests = stubFetch(() => Response.json(packument("999.3.0")));

		const release = await getLatestRelease({ registries: feed }, UPSTREAM);

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		expect(urls).toEqual(["https://npm.corp.example/api/npm/feed/@oh-my-pi%2fpi-coding-agent/latest"]);
		expect(release.version).toBe("999.3.0");
		expect(release.dist).toBe("binary");
	});

	it("falls back to the full packument when the shortcut returns 200 without a version", async () => {
		const urls: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(
			Object.assign(
				async (input: FetchInput) => {
					const url = String(input);
					urls.push(url);
					if (url.endsWith("/latest")) return Response.json({ success: false, error: "not found" });
					return Response.json({
						"dist-tags": { latest: "999.4.0" },
						versions: { "999.4.0": { version: "999.4.0" } },
					});
				},
				{ preconnect: globalThis.fetch.preconnect },
			),
		);

		const release = await getLatestRelease({ registries: feed }, UPSTREAM);

		expect(urls).toHaveLength(2);
		expect(release.version).toBe("999.4.0");
	});

	it("falls back to the full packument when the shortcut returns 200 with a non-JSON body", async () => {
		const urls: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(
			Object.assign(
				async (input: FetchInput) => {
					const url = String(input);
					urls.push(url);
					if (url.endsWith("/latest")) return new Response("<html>Nexus</html>", { status: 200 });
					return Response.json({
						"dist-tags": { latest: "999.5.0" },
						versions: { "999.5.0": { version: "999.5.0" } },
					});
				},
				{ preconnect: globalThis.fetch.preconnect },
			),
		);

		const release = await getLatestRelease({ registries: feed }, UPSTREAM);

		expect(urls).toHaveLength(2);
		expect(release.version).toBe("999.5.0");
=======
		expect(urlsOf(requests)).toEqual([SHORTCUT]);
		expect(release).toMatchObject({ version: "999.3.0", dist: "binary" });
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	});

	it("surfaces a body-read failure on the shortcut instead of retrying the packument", async () => {
		const requests = stubFetch(
			() =>
				new Response(
					new ReadableStream({
						start(controller) {
							controller.error(new Error("connection reset mid-body"));
						},
					}),
					{ status: 200 },
				),
		);

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		await expect(getLatestRelease({ registries: feed }, UPSTREAM)).rejects.toThrow("connection reset mid-body");
		expect(urls).toHaveLength(1);
=======
		await expect(getLatestRelease({ registries: feed })).rejects.toThrow("connection reset mid-body");
		expect(requests).toHaveLength(1);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	});

	it("reports a missing canary dist-tag on the feed as no canary release", async () => {
		stubFetch(url => (url.endsWith("/canary") ? NOT_FOUND() : Response.json(packument("1.0.0"))));

		await expect(getLatestRelease({ channel: "canary", registries: feed }, UPSTREAM)).rejects.toThrow(
			"No canary release has been published",
		);
	});
});
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c

describe("getLatestRelease proxy errors", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("translates Bun's UnsupportedProxyProtocol fetch failure into an actionable CLI message", async () => {
		const fetchStub = Object.assign(
			async () => {
				throw new Error(
					'UnsupportedProxyProtocol fetching "https://registry.npmjs.org/@oh-my-pi/pi-coding-agent/latest". ' +
						"For more information, pass `verbose: true` in the second argument to fetch()",
				);
			},
			{ preconnect: globalThis.fetch.preconnect },
		);
		vi.spyOn(globalThis, "fetch").mockImplementation(fetchStub);

		const err = await getLatestRelease({ timeoutMs: 5000, registries: npmjs }, UPSTREAM).then(
			() => null,
			(e: unknown) => e as Error,
		);

		expect(err).toBeInstanceOf(Error);
		// The raw fetch() instruction the CLI user cannot act on must not leak through.
		expect(err?.message).not.toContain("verbose: true");
		expect(err?.message).not.toContain("fetch()");
		// Instead the user gets actionable guidance about supported proxy schemes.
		expect(err?.message).toMatch(/SOCKS/i);
		expect(err?.message).toMatch(/https?:\/\//i);
	});
});
=======
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
