import * as fs from "node:fs/promises";
import * as path from "node:path";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import {
	getLogsDir,
	getPuppeteerDir,
	isCompiledBinary,
	logger,
	untilAborted,
	withTimeout,
	workerHostEntry,
} from "@oh-my-pi/pi-utils";
=======
import { errorMessage, isCompiledBinary, logger, postmortem, untilAborted, workerHostEntry } from "@oh-my-pi/pi-utils";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
import type { Subprocess } from "bun";
import type { Browser, ConnectOptions } from "puppeteer-core";
import { ToolAbortError, ToolError } from "../tool-errors";
import { shortenPath } from "../../utils/render-utils";
import {
	buildSpawnArgs,
	findFreeCdpPort,
	findReusableCdp,
	gracefulKillTreeOnce,
	normalizeAppArgs,
	ownedChromiumProfile,
	waitForCdp,
} from "./attach";
import { type CmuxKind, CmuxUnavailableError } from "./cmux/rpc";
import { CmuxSocketClient } from "./cmux/socket-client";
import {
	BROWSER_PROTOCOL_TIMEOUT_MS,
	closeLaunchedBrowser,
	connectPuppeteer,
	DEFAULT_VIEWPORT,
	launchHeadlessBrowser,
	loadPuppeteer,
	removeUserDataDir,
	seedOwnedProfilePreferences,
	type StealthState,
} from "./launch";
import { reapOrphanSharedTargets, type SharedTargetScope } from "./orphan-registry";
import type { RelayKind } from "./relay/kind";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import { UPDATE_RELAY_EXTENSION, waitForRelayExtension } from "./relay/probe";
import {
	browserInstanceId,
	DOWNLOAD_STAGING_DIRNAME,
	ensureSharedBrowser,
	sharedBrowserProfileDir,
} from "./shared-daemon";
=======
import { canRunRelayNativeHostLauncher, relayNativeHostLauncher } from "./relay/native-host-manifest";
import {
	type RelayWaitOutcome,
	requestRelayRestart,
	UPDATE_RELAY_EXTENSION,
	waitForRelayExtension,
} from "./relay/probe";
import { ensureSharedBrowser } from "./shared-daemon";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
import type { TernKind } from "./tern/kind";
import { TernSocketClient } from "./tern/wire";
import type { UnitLease } from "./unit-lease";
import { WebKitHost } from "./webkit/host";
import type { WebKitKind } from "./webkit/kind";

export type PuppeteerBrowserKind =
	| {
			kind: "headless";
			headless: boolean;
			/** Process-local launch flag; shared browsers use the tab-scoped CDP override instead. */
			insecure?: boolean;
	  }
	| { kind: "spawned"; path: string; args?: string[] }
	| { kind: "connected"; cdpUrl: string }
	| RelayKind;

export type BrowserKind = PuppeteerBrowserKind | CmuxKind | TernKind | WebKitKind;

export type BrowserKindTag = BrowserKind["kind"];

interface BrowserHandleCommon {
	key: string;
	kind: BrowserKind;
	refCount: number;
}

export interface PuppeteerBrowserHandle extends BrowserHandleCommon {
	kind: PuppeteerBrowserKind;
	browser: Browser;
	/** Browser-level WebSocket endpoint tab workers attach through. */
	wsEndpoint: string;
	cdpUrl?: string;
	/** The browser's main process, which owns its windows on screen; unknown for connected endpoints and the relay. */
	pid?: number;
	/** OMP-owned temp Chromium profile directory removed on dispose (process-local headless launches). */
	userDataDir?: string;
	/** Daemon unit backing this handle; dispose disconnects instead of closing, kill routes to the daemon. */
	sharedDaemon?: { name: string; projectDir: string };
	/** Lease on the shared Chromium daemon unit this handle uses; released on dispose. */
	daemonLease?: UnitLease;
	subprocess?: Subprocess;
	stealth: StealthState;
}

export interface CmuxBrowserHandle extends BrowserHandleCommon {
	kind: CmuxKind;
	client: CmuxSocketClient;
	surface?: string;
}

/** A connection to the Tern daemon whose browser PiPs host this handle's tabs. */
export interface TernBrowserHandle extends BrowserHandleCommon {
	kind: TernKind;
	tern: TernSocketClient;
}

/** omp's own WebKit host process (started and stopped with the handle), whose web views are this handle's tabs. */
export interface WebKitBrowserHandle extends BrowserHandleCommon {
	kind: WebKitKind;
	webkit: WebKitHost;
}

export type BrowserHandle = PuppeteerBrowserHandle | CmuxBrowserHandle | TernBrowserHandle | WebKitBrowserHandle;

/**
 * Durable-ownership scope for a browser handle, or undefined unless it is the project-shared daemon-supervised
 * Chromium (the only browser whose targets outlive their creating process and need cross-process orphan reaping).
 */
export function sharedTargetScopeOf(handle: BrowserHandle): SharedTargetScope | undefined {
	if (!("browser" in handle) || handle.kind.kind !== "headless" || !handle.sharedDaemon) return undefined;
	return { projectDir: handle.sharedDaemon.projectDir, daemonName: handle.sharedDaemon.name };
}

/** Controls bounded browser-handle teardown and identifies the owning resource in timeout diagnostics. */
export interface ReleaseBrowserOptions {
	kill: boolean;
	timeoutMs?: number;
	resource?: string;
	/** Session releasing the hold; a spawned app parked by its last release belongs to it (issue #15953). */
	ownerId?: string;
}

const browsers = new Map<string, BrowserHandle>();

/** Whether `subprocess` has ended; a signal-killed process (POSIX SIGTERM/SIGKILL) keeps a null `exitCode`. */
function hasExited(subprocess: Subprocess): boolean {
	return subprocess.exitCode !== null || (subprocess.signalCode ?? null) !== null;
}

/** An application omp spawned whose last tab closed without `kill`: still omp's to reattach to and to terminate. */
interface ParkedSpawnedApp {
	subprocess: Subprocess;
	cdpUrl: string;
	ownerId?: string;
}

/**
 * Spawned apps kept running after their last tab, by browser key. A later open of the same app adopts the entry (and
 * the duty to kill it) instead of borrowing it through CDP discovery; the owning session's dispose, `close({ all, kill
 * })`, or process exit terminates it. Without this the process outlived every session that could reap it.
 */
const parkedSpawnedApps = new Map<string, ParkedSpawnedApp>();
let cancelParkedAppsExitCleanup: (() => void) | undefined;

function parkSpawnedApp(key: string, app: ParkedSpawnedApp): void {
	const previous = parkedSpawnedApps.get(key);
	parkedSpawnedApps.set(key, app);
	// A replaced entry is a second launch of the same app: nothing could adopt it anymore.
	if (previous && previous.subprocess !== app.subprocess) void killSpawnedApp(previous);
	cancelParkedAppsExitCleanup ??= postmortem.register(
		"browser-spawned-apps",
		async () => {
			await killParkedSpawnedApps();
		},
		{
			exitOnly: true,
		},
	);
}

async function killSpawnedApp(app: ParkedSpawnedApp): Promise<void> {
	if (hasExited(app.subprocess)) return;
	await gracefulKillTreeOnce(app.subprocess.pid).catch(err => {
		logger.debug("Failed to kill spawned browser app", { pid: app.subprocess.pid, error: errorMessage(err) });
	});
}

/**
 * Terminate spawned apps parked after their last tab closed: those `ownerId` released, or all of them when omitted.
 * Returns how many were still running.
 */
export async function killParkedSpawnedApps(ownerId?: string): Promise<number> {
	const doomed: ParkedSpawnedApp[] = [];
	for (const [key, app] of parkedSpawnedApps) {
		if (ownerId !== undefined && app.ownerId !== ownerId) continue;
		parkedSpawnedApps.delete(key);
		if (!hasExited(app.subprocess)) doomed.push(app);
	}
	if (parkedSpawnedApps.size === 0) {
		cancelParkedAppsExitCleanup?.();
		cancelParkedAppsExitCleanup = undefined;
	}
	await Promise.all(doomed.map(killSpawnedApp));
	return doomed.length;
}

/** Adopt the parked app for `key` when it still answers CDP; a dead or unreachable one is killed and dropped. */
async function adoptParkedSpawnedApp(
	kind: Extract<PuppeteerBrowserKind, { kind: "spawned" }>,
	key: string,
): Promise<PuppeteerBrowserHandle | undefined> {
	const parked = parkedSpawnedApps.get(key);
	if (!parked) return undefined;
	parkedSpawnedApps.delete(key);
	if (hasExited(parked.subprocess)) return undefined;
	try {
		const browser = await connectCdp({ browserURL: parked.cdpUrl });
		return puppeteerHandle(kind, browser, {
			cdpUrl: parked.cdpUrl,
			pid: parked.subprocess.pid,
			subprocess: parked.subprocess,
		});
	} catch (err) {
		logger.debug("Parked spawned app no longer answers CDP; relaunching", {
			cdpUrl: parked.cdpUrl,
			error: errorMessage(err),
		});
		await killSpawnedApp(parked);
		return undefined;
	}
}

/**
 * In-flight opens by browser key, so concurrent acquisitions share one launch instead of storming Chromium.
 * `settled` resolves once the open settles or its caller aborts, whichever comes first.
 */
const pendingOpens = new Map<string, { settled: Promise<void> }>();

export function browserKey(kind: BrowserKind): string {
	switch (kind.kind) {
		case "headless":
			return `headless:${kind.headless ? "1" : "0"}:${kind.insecure ? "tls" : ""}`;
		case "spawned":
			return `spawned:${JSON.stringify([kind.path, kind.args ?? []])}`;
		case "connected":
			return `connected:${kind.cdpUrl}`;
		case "relay":
			return kind.windowsInstance === undefined
				? `relay:${kind.cdpUrl}`
				: `relay-windows:${kind.cdpUrl}:${kind.windowsInstance}`;
		case "cmux":
			return `cmux:${kind.socketPath}`;
		case "tern":
			return `tern:${kind.socketPath}:${kind.pane}`;
		case "webkit":
			return `webkit:${kind.path}`;
	}
}

export interface AcquireBrowserOptions {
	cwd: string;
	viewport?: { width: number; height: number; deviceScaleFactor?: number };
	signal?: AbortSignal;
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	/** Remaining browser.open budget for work before and during launch. */
	timeoutMs?: number;
	/** Start, or replace an outdated, loopback relay daemon when a relay is not serving. Default true. */
	startRelay?: boolean;
=======
	/** Ask a relay served by an older omp to restart from the installed one. Default true. */
	restartRelay?: boolean;
}

function isConnected(handle: BrowserHandle): boolean {
	if ("client" in handle) return true;
	if ("tern" in handle) return handle.tern.connected;
	if ("webkit" in handle) return handle.webkit.client.connected;
	return handle.browser.connected;
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
}

export async function acquireBrowser(kind: BrowserKind, opts: AcquireBrowserOptions): Promise<BrowserHandle> {
	if (kind.kind === "spawned") kind = { ...kind, args: normalizeAppArgs(kind.path, kind.args, opts.cwd) };
	const key = browserKey(kind);
	for (;;) {
		const existing = browsers.get(key);
		if (existing) {
			if (isConnected(existing)) return existing;
			browsers.delete(key);
			await disposeBrowserHandle(existing, { kill: false });
			continue;
		}
		// The tool wrapper's `untilAborted` only rejects its outer promise on abort; without this check the open would
		// still fire and its result would land in `browsers` below.
		if (opts.signal?.aborted) throw new ToolAbortError("Browser open aborted");

		// Single-flight per key: N simultaneous opens would each launch a Chromium and leak all but the last.
		const pending = pendingOpens.get(key);
		if (pending) {
			await untilAborted(opts.signal, () => pending.settled);
			continue;
		}
		const open = openBrowserHandle(kind, opts);
		const settled = Promise.withResolvers<void>();
		const entry = { settled: settled.promise };
		// An open whose caller aborted stops being this key's single flight at once, so waiters start a fresh attempt
		// instead of waiting out a launch that may never return; only the registered entry is removed. A spawned app
		// keeps its key until its abandoned open is disposed: that kills the app a fresh attempt could otherwise adopt.
		const clearEntry = () => {
			opts.signal?.removeEventListener("abort", clearEntry);
			if (pendingOpens.get(key) === entry) pendingOpens.delete(key);
			settled.resolve();
		};
		if (kind.kind !== "spawned") opts.signal?.addEventListener("abort", clearEntry, { once: true });
		pendingOpens.set(key, entry);
		let handle: BrowserHandle;
		try {
			handle = await open;
		} catch (error) {
			clearEntry();
			throw error;
		}
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		// The launch may resolve AFTER the caller has already aborted: the outer
		// `untilAborted` rejects immediately on abort but does not cancel the
		// inner promise, which can settle in the same tick the signal fires.
		// Without this branch the completed handle sits in `browsers` at
		// refCount:0 forever — no tab ever takes a hold, `releaseBrowser` never
		// fires, and `releaseAllTabs` walks `tabs`, not `browsers`, so the
		// orphaned Chromium/app process / puppeteer handle survives to process
		// exit. (Issue #3963.)
=======
		// The launch may resolve after the caller aborted; published, the handle would sit at refCount 0 forever and its
		// process survive to exit (issue #3963).
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		if (opts.signal?.aborted) {
			await disposeBrowserHandle(handle, { kill: kind.kind === "spawned" }).catch(err => {
				logger.debug("Failed to dispose orphan browser after abort", { error: errorMessage(err) });
			});
			clearEntry();
			throw new ToolAbortError("Browser open aborted");
		}
		browsers.set(key, handle);
		clearEntry();
		return handle;
	}
}

export function normalizeConnectedCdpUrl(rawCdpUrl: string): string {
	const cdpUrl = rawCdpUrl.replace(/\/+$/, "");
	if (/^wss?:\/\//i.test(cdpUrl)) {
		throw new ToolError(
			"browser app CDP URL must be the HTTP CDP discovery endpoint (for example http://127.0.0.1:9222), not a ws:// browser websocket URL.",
		);
	}
	return cdpUrl;
}

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
async function openBrowserHandle(kind: BrowserKind, opts: AcquireBrowserOptions): Promise<BrowserHandle> {
	if (kind.kind === "cmux") {
		const client = new CmuxSocketClient({ socketPath: kind.socketPath, password: kind.password });
		await client.connect();
		return {
			key: browserKey(kind),
			kind,
			client,
			surface: kind.surface,
			refCount: 0,
		};
	}
	if (kind.kind === "tern") {
		const tern = new TernSocketClient({ socketPath: kind.socketPath });
		await tern.connect();
		return { key: browserKey(kind), kind, tern, refCount: 0 };
	}
	if (kind.kind === "webkit") {
		return {
			key: browserKey(kind),
			kind,
			webkit: await WebKitHost.launch(kind.path, kind.viewer, opts.signal),
			refCount: 0,
		};
	}
	if (kind.kind === "headless") {
		// Every real omp process (session, subagent, worker — anything with a CLI
		// worker host) MUST go through the project-shared broker-owned Chromium:
		// per-process launches are what produced launch storms and orphaned
		// process trees. The process-local launch survives only for hosts that
		// cannot spawn the broker (bun test, SDK embedding without a CLI entry).
		if (isCompiledBinary() || workerHostEntry() !== null) {
			return await openSharedHeadlessHandle(kind, opts);
		}
		const { browser, wsEndpoint, userDataDir } = await launchHeadlessBrowser({
			headless: kind.headless,
			viewport: opts.viewport,
			signal: opts.signal,
			timeoutMs: opts.timeoutMs,
			insecure: kind.insecure,
		});

		return {
			key: browserKey(kind),
			kind,
			browser,
			wsEndpoint,
			pid: browser.process()?.pid,
			userDataDir,
			refCount: 0,
			stealth: { browserSession: null, override: null },
		};
	}
	if (kind.kind === "connected") {
		const cdpUrl = normalizeConnectedCdpUrl(kind.cdpUrl);
		await waitForCdp(cdpUrl, 5_000, opts.signal);
		const puppeteer = await loadPuppeteer();
		const browser = await connectPuppeteer(puppeteer, {
			browserURL: cdpUrl,
			defaultViewport: null,
			protocolTimeout: BROWSER_PROTOCOL_TIMEOUT_MS,
		});
		return {
			key: browserKey(kind),
			kind,
			browser,
			wsEndpoint: browser.wsEndpoint(),
			cdpUrl,
			refCount: 0,
			stealth: { browserSession: null, override: null },
		};
	}
	if (kind.kind === "relay") {
		const cdpUrl = normalizeConnectedCdpUrl(kind.cdpUrl);
		// Loopback relays are owned by a machine-global broker and auto-started
		// on demand (the extension dials in on its own). Hosts without a CLI
		// worker entry (bun test, SDK embedding) never spawn brokers. Remote
		// relay URLs must already be serving.
		const autoStart =
			opts.startRelay !== false && isLoopbackRelayUrl(cdpUrl) && (isCompiledBinary() || workerHostEntry() !== null);
		if (autoStart) {
			await ensureRelayDaemon({ cdpUrl, signal: opts.signal });
		}
		// The relay answers /json/version with 503 until its extension dials in;
		// the wait fails fast when nothing serves the port or the server has
		// already outlived the window an installed extension needs to connect.
		let outcome = await waitForRelayExtension(cdpUrl, opts.signal);
		// A broker-owned relay outlives omp upgrades; replace an incompatible one
		// with this version's once, and a compatible older one only while no CDP
		// client uses it. A manually started relay is left to its owner.
		if (outcome === "outdated-relay" && autoStart && (await restartRelayDaemon({ cdpUrl, signal: opts.signal }))) {
			outcome = await waitForRelayExtension(cdpUrl, opts.signal);
		} else if (outcome === "idle-older-relay" && autoStart) {
			// Probe again even when it was kept: another omp may have replaced it since.
			await restartRelayDaemon({ cdpUrl, signal: opts.signal, idleOnly: true });
			outcome = await waitForRelayExtension(cdpUrl, opts.signal);
		}
		if (outcome === "unreachable") {
			throw new ToolError(
				`omp browser relay is not reachable at ${cdpUrl}. Start it with \`omp browser-relay\` (or check the endpoint), and make sure the OMP Browser Relay extension is loaded in Chrome.`,
			);
		}
		if (outcome === "no-extension") {
			throw new ToolError(
				`omp browser relay is serving at ${cdpUrl} but its extension never connected. Install it with \`omp browser-relay install\` and check the toolbar badge shows "on".`,
			);
		}
		if (outcome === "extension-gone") {
			throw new ToolError(
				`omp browser relay is serving at ${cdpUrl} but its extension disconnected and has not come back. Open Chrome with the OMP Browser Relay extension and check the toolbar badge shows "on".`,
			);
		}
		if (outcome === "outdated-relay") {
			throw new ToolError(
				`The browser relay at ${cdpUrl} is out of date. Restart the relay under this OMP version, then retry.`,
			);
		}
		if (outcome === "outdated-extension") {
			throw new ToolError(`The OMP Browser Relay extension is out of date. ${UPDATE_RELAY_EXTENSION}`);
		}
		const puppeteer = await loadPuppeteer();
		const browser = await connectPuppeteer(puppeteer, {
			browserURL: cdpUrl,
			defaultViewport: null,
			protocolTimeout: BROWSER_PROTOCOL_TIMEOUT_MS,
		});
		return {
			key: browserKey(kind),
			kind,
			browser,
			wsEndpoint: browser.wsEndpoint(),
			cdpUrl,
			refCount: 0,
			stealth: { browserSession: null, override: null },
		};
	}
=======
/** Connect puppeteer to a CDP endpoint with omp's protocol timeout and no viewport override. */
async function connectCdp(endpoint: Pick<ConnectOptions, "browserURL" | "browserWSEndpoint">): Promise<Browser> {
	return await connectPuppeteer(await loadPuppeteer(), {
		...endpoint,
		defaultViewport: null,
		protocolTimeout: BROWSER_PROTOCOL_TIMEOUT_MS,
	});
}
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

function puppeteerHandle(
	kind: PuppeteerBrowserKind,
	browser: Browser,
	fields: Partial<PuppeteerBrowserHandle> = {},
): PuppeteerBrowserHandle {
	return {
		key: browserKey(kind),
		kind,
		browser,
		refCount: 0,
		stealth: { browserSession: null, override: null },
		...fields,
		wsEndpoint: fields.wsEndpoint ?? browser.wsEndpoint(),
	};
}

/** Why a relay that is not ready cannot be used. */
const RELAY_FAILURES: Partial<Record<RelayWaitOutcome, (cdpUrl: string) => string>> = {
	unreachable: cdpUrl =>
		`Nothing serves the omp browser relay at ${cdpUrl}: Chrome is not running with the omp extension. Open Chrome; if the extension is loaded, run \`omp browser-relay install\` to register its native host.`,
	"no-extension": cdpUrl =>
		`The omp browser relay at ${cdpUrl} is up, but its browser never said hello. Reload the omp extension in Chrome.`,
	"outdated-relay": cdpUrl =>
		`The browser relay at ${cdpUrl} comes from an older omp. Run \`omp browser-relay install\` with this omp, then reload the omp extension in Chrome.`,
	"outdated-extension": () => `The omp extension is out of date. ${UPDATE_RELAY_EXTENSION}`,
};

async function openRelayHandle(kind: RelayKind, opts: AcquireBrowserOptions): Promise<PuppeteerBrowserHandle> {
	if (!kind.cdpUrl) {
		// Discovery found no live relay, which omp cannot tell apart from Chrome being closed, the extension missing or
		// its native host failing; every repair stays listed. A launcher that cannot run is the one cause omp can see.
		const launcher = relayNativeHostLauncher();
		const noLauncher = (await canRunRelayNativeHostLauncher(launcher))
			? ""
			: `, and no runnable native host launcher at ${shortenPath(launcher)}`;
		throw new ToolError(
			`No omp browser relay found: omp has no relay endpoint to use${noLauncher}. Chrome may be closed, the omp extension not loaded, or its native host unregistered or failing to start. Open Chrome if it is closed. If it is open with the omp extension, run \`omp browser-relay install --no-chrome\` to register its native host without restarting Chrome, then reload the extension. Without the extension, \`omp browser-relay install\` sets the relay up and tries to load it into Chrome, which can restart Chrome. Or configure browser.relayUrl.`,
		);
	}
	const cdpUrl = normalizeConnectedCdpUrl(kind.cdpUrl);
	// The omp extension's native host serves the relay while Chrome runs; nothing here starts it.
	const { windowsInstance } = kind;
	let outcome = await waitForRelayExtension(cdpUrl, opts.signal, { windowsInstance });
	if (windowsInstance !== undefined && outcome !== "ready") {
		const reason =
			outcome === "unreachable"
				? "the verified Windows relay did not answer from WSL"
				: outcome === "no-extension"
					? "the Windows relay has not heard from Chrome"
					: "the Windows relay or Chrome extension is incompatible";
		throw new ToolError(`Cannot connect to the Windows omp browser relay at ${cdpUrl}: ${reason}.`);
	}
	// A host from an older omp keeps serving across upgrades. Restart an incompatible one from the installed omp,
	// and a compatible older one only while no CDP client uses it; an older one that stays is still usable.
	if ((outcome === "outdated-relay" || outcome === "idle-older-relay") && opts.restartRelay !== false) {
		const idleOnly = outcome === "idle-older-relay";
		if (await requestRelayRestart(cdpUrl, { idleOnly, signal: opts.signal }))
			outcome = await waitForRelayExtension(cdpUrl, opts.signal, { restarted: true });
	}
	const failure = RELAY_FAILURES[outcome];
	if (failure) throw new ToolError(failure(cdpUrl));
	const browser = await connectCdp(
		windowsInstance === undefined
			? { browserURL: cdpUrl }
			: { browserWSEndpoint: `ws://${new URL(cdpUrl).host}/cdp` },
	);
	return puppeteerHandle(kind, browser, { cdpUrl });
}

async function openSpawnedHandle(
	kind: Extract<PuppeteerBrowserKind, { kind: "spawned" }>,
	opts: AcquireBrowserOptions,
): Promise<PuppeteerBrowserHandle> {
	const exe = kind.path;
	if (!path.isAbsolute(exe)) {
		throw new ToolError(
			`app must be an absolute executable path (got ${JSON.stringify(exe)}). Pass the binary inside Foo.app/Contents/MacOS/, not the .app bundle.`,
		);
	}
	const adopted = await adoptParkedSpawnedApp(kind, browserKey(kind));
	if (adopted) return adopted;
	const appArgs = kind.args ?? [];
	const reused = await findReusableCdp(exe, { signal: opts.signal, appArgs });
	let cdpUrl: string;
	let pid: number;
	let subprocess: Subprocess | undefined;
	if (reused) {
		logger.debug("Reusing existing CDP endpoint for attach", { exe, pid: reused.pid, cdpUrl: reused.cdpUrl });
		({ cdpUrl, pid } = reused);
	} else {
		const port = await findFreeCdpPort();
		const launchArgs = [...buildSpawnArgs(exe, appArgs), `--remote-debugging-port=${port}`];
		const owned = ownedChromiumProfile(exe, appArgs);
		if (owned !== null) await seedOwnedProfilePreferences(owned);
		const child = Bun.spawn([exe, ...launchArgs], {
			cwd: opts.cwd,
			stdout: "ignore",
			stderr: "ignore",
			stdin: "ignore",
		});
		child.unref();
		subprocess = child;
		pid = child.pid;
		cdpUrl = `http://127.0.0.1:${port}`;
		try {
			await waitForCdp(cdpUrl, 30_000, opts.signal);
		} catch (err) {
			await gracefulKillTreeOnce(child.pid).catch(() => undefined);
			if (err instanceof ToolAbortError || (err instanceof Error && err.name === "AbortError")) throw err;
			throw new ToolError(`Failed to attach to ${path.basename(exe)} on ${cdpUrl}: ${(err as Error).message}`);
		}
	}
	let browser: Browser;
	try {
		browser = await connectCdp({ browserURL: cdpUrl });
	} catch (err) {
		if (subprocess) await gracefulKillTreeOnce(subprocess.pid);
		throw new ToolError(`Connected to ${cdpUrl} but puppeteer.connect failed: ${(err as Error).message}`);
	}
	return puppeteerHandle(kind, browser, { cdpUrl, pid, subprocess });
}

async function openBrowserHandle(kind: BrowserKind, opts: AcquireBrowserOptions): Promise<BrowserHandle> {
	const key = browserKey(kind);
	switch (kind.kind) {
		case "cmux": {
			const client = new CmuxSocketClient({ socketPath: kind.socketPath, password: kind.password });
			await client.connect().catch((error: unknown) => {
				if (error instanceof ToolError && !(error instanceof ToolAbortError)) {
					throw new CmuxUnavailableError(error.message);
				}
				throw error;
			});
			return { key, kind, client, surface: kind.surface, refCount: 0 };
		}
		case "tern": {
			const tern = new TernSocketClient({ socketPath: kind.socketPath });
			await tern.connect();
			return { key, kind, tern, refCount: 0 };
		}
		case "webkit":
			return { key, kind, webkit: await WebKitHost.launch(kind.path, kind.viewer, opts.signal), refCount: 0 };
		case "headless": {
			// Every real omp process (anything with a CLI worker host) MUST use the project-shared daemon-supervised
			// Chromium: per-process launches produced launch storms and orphaned process trees. The process-local launch
			// survives only for hosts that cannot spawn the omp daemon (bun test, SDK embedding without a CLI entry).
			if (isCompiledBinary() || workerHostEntry() !== null) return await openSharedHeadlessHandle(kind, opts);
			const { browser, wsEndpoint, userDataDir } = await launchHeadlessBrowser({
				headless: kind.headless,
				viewport: opts.viewport,
				insecure: kind.insecure,
			});
			return puppeteerHandle(kind, browser, { wsEndpoint, pid: browser.process()?.pid, userDataDir });
		}
		case "connected": {
			const cdpUrl = normalizeConnectedCdpUrl(kind.cdpUrl);
			await waitForCdp(cdpUrl, 5_000, opts.signal);
			return puppeteerHandle(kind, await connectCdp({ browserURL: cdpUrl }), { cdpUrl });
		}
		case "relay":
			return await openRelayHandle(kind, opts);
		case "spawned":
			return await openSpawnedHandle(kind, opts);
	}
}

export function holdBrowser(handle: BrowserHandle): void {
	handle.refCount++;
}

export async function releaseBrowser(handle: BrowserHandle, opts: ReleaseBrowserOptions): Promise<void> {
	handle.refCount = Math.max(0, handle.refCount - 1);
	if (handle.refCount > 0) return;
	// Only evict if the registry still points at THIS handle: `acquireBrowser` may have replaced a disconnected one.
	if (browsers.get(handle.key) === handle) browsers.delete(handle.key);
	await disposeBrowserHandle(handle, opts);
}

function disconnect(handle: PuppeteerBrowserHandle, which: string): void {
	if (!handle.browser.connected) return;
	try {
		handle.browser.disconnect();
	} catch (err) {
		logger.debug(`Failed to disconnect from ${which} browser`, { error: (err as Error).message });
	}
}

async function disposeBrowserHandle(handle: BrowserHandle, opts: ReleaseBrowserOptions): Promise<void> {
	if ("client" in handle) return handle.client.close();
	if ("tern" in handle) return handle.tern.close();
	// The WebKit host is omp's own process whoever asked: it stops with its last tab, `kill` or not.
	if ("webkit" in handle) return await handle.webkit.close();
	const kind = handle.kind.kind;
	if (kind === "headless" && handle.sharedDaemon) {
		// The daemon owns the Chromium; drop only our CDP connection and lease (stopping the unit would tear down every
		// other session's tabs). It dies after the project's last lease, when unreachable after a failed tab cleanup
		// (`stopSharedBrowserIfUnreachable`), or on an explicit stop (`write proc://<name>/kill`).
		disconnect(handle, "shared");
		await handle.daemonLease?.release();
		return;
	}
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	if ("tern" in handle) {
		handle.tern.close();
		return;
	}
	if ("webkit" in handle) {
		// The host is omp's own process whoever asked: it stops with its last tab, `kill` or not.
		await handle.webkit.close();
		return;
	}
	if (handle.kind.kind === "headless") {
		if (handle.sharedDaemon) {
			// The broker owns the Chromium; this process only drops its CDP
			// connection. `kill` is scoped to spawned-app browsers — stopping the
			// shared daemon here would tear down every other session's tabs. The
			// daemon dies with the last omp client in the project (broker idle
			// teardown), when its CDP endpoint stops answering after a failed tab
			// cleanup (`stopSharedBrowserIfUnreachable`), or via an explicit stop
			// (`write proc://<name>/kill`).
			if (handle.browser.connected) {
				try {
					handle.browser.disconnect();
				} catch (err) {
					logger.debug("Failed to disconnect from shared browser", { error: (err as Error).message });
				}
			}
			return;
		}
		// Temp-profile staging is part of the profile cleanup. A process-local
		// browser without an owned profile stages outside it and needs separate cleanup.
		const staging = handle.userDataDir ? undefined : stagingDirectoryToRemove(handle);
		if (handle.browser.connected) {
			await closeLaunchedBrowser({ browser: handle.browser, userDataDir: handle.userDataDir });
		}
		if (staging) await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
		// OMP owns the profile directory (puppeteer's temp cleanup is disabled by
		// our explicit --user-data-dir), so remove it now the process tree has
		// exited. Tolerant of the Windows lock-held window (issue #7058).
=======
	if (kind === "headless") {
		if (handle.browser.connected) {
			await closeLaunchedBrowser({ browser: handle.browser, userDataDir: handle.userDataDir });
		} else if (handle.userDataDir) {
			await removeUserDataDir(handle.userDataDir);
		}
<<<<<<< 70fe9a6a88a28cc7fdb72b443a912eb9526c147c
		// OMP owns the profile directory (our explicit --user-data-dir disables puppeteer's cleanup); tolerant of the
		// Windows lock-held window (issue #7058).
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		if (handle.userDataDir) await removeUserDataDir(handle.userDataDir);
=======
>>>>>>> 625f2e2f61dd9a83614fb97bbdfd41bd328cb919
		return;
	}
	// Connected and relay browsers belong to the user: drop our CDP link, never kill.
	if (kind === "connected" || kind === "relay") {
		disconnect(handle, "remote");
		await handle.daemonLease?.release();
		return;
	}
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	// Read before disconnecting; only a browser OMP launched and now kills loses its staging folder.
	const staging = opts.kill && handle.subprocess ? stagingDirectoryToRemove(handle) : undefined;
	if (handle.browser.connected) {
		try {
			handle.browser.disconnect();
		} catch (err) {
			logger.debug("Failed to disconnect from spawned browser", { error: (err as Error).message });
		}
	}
	// A discovered CDP PID is borrowed, not ours to kill on close or abort.
	if (opts.kill && handle.subprocess) {
		if (handle.subprocess.exitCode === null) await gracefulKillTreeOnce(handle.subprocess.pid);
		// The owned process is gone either way, so nothing still writes to its staging folder.
		if (staging) await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
=======
	disconnect(handle, "spawned");
	// A discovered CDP PID is borrowed, not ours to kill on close or abort.
	const { subprocess, cdpUrl } = handle;
	if (!subprocess || hasExited(subprocess)) return;
	if (opts.kill) {
		await gracefulKillTreeOnce(subprocess.pid);
		return;
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	}
	// Left running for reattach, but still omp's: its session's end or process exit terminates it (issue #15953).
	if (cdpUrl) parkSpawnedApp(handle.key, { subprocess, cdpUrl, ownerId: opts.ownerId });
	else await gracefulKillTreeOnce(subprocess.pid);
}

/** A staging lookup failure must not abort the rest of a dispose. */
function stagingDirectoryToRemove(handle: PuppeteerBrowserHandle): string | undefined {
	try {
		return downloadStagingDirectory(handle);
	} catch {
		return undefined;
	}
}

/**
 * The one download folder every tab of `handle`'s browser points Chromium at, or undefined for a browser the user
 * drives. An OMP-owned profile (temp launch, shared daemon) holds it and it goes with that profile; any other browser
 * stages under the puppeteer dir, keyed by the running browser, and that folder is removed only when OMP kills it.
 */
export function downloadStagingDirectory(handle: PuppeteerBrowserHandle): string | undefined {
	if (handle.kind.kind === "connected" || handle.kind.kind === "relay") return undefined;
	if (handle.userDataDir) return path.join(handle.userDataDir, DOWNLOAD_STAGING_DIRNAME);
	if (handle.sharedDaemon) {
		// The daemon's profile outlives each Chrome, so key by the Chrome; the profile lock makes every sibling dead.
		const profile = sharedBrowserProfileDir(handle.sharedDaemon.projectDir, handle.sharedDaemon.name);
		return path.join(profile, DOWNLOAD_STAGING_DIRNAME, browserInstanceId(handle.browser.wsEndpoint()));
	}
	// Spawned apps and launches with the caller's own profile: that profile may be the user's, so stage outside it.
	// Still leaked: a reused or kill:false spawned app's folder, and any folder whose browser outlived an OMP crash.
	return path.join(getPuppeteerDir(), DOWNLOAD_STAGING_DIRNAME, browserInstanceId(handle.browser.wsEndpoint()));
}

/**
 * Attach to the project-shared daemon-supervised Chromium. Failures surface as `ToolError`: a CLI-host process never
 * falls back to a private Chromium, so a broken daemon cannot quietly recreate per-process launch storms.
 */
async function openSharedHeadlessHandle(
	kind: Extract<PuppeteerBrowserKind, { kind: "headless" }>,
	opts: AcquireBrowserOptions,
): Promise<PuppeteerBrowserHandle> {
	const vp = opts.viewport ?? DEFAULT_VIEWPORT;
	let lease: UnitLease | undefined;
	try {
		const shared = await ensureSharedBrowser({
			projectDir: opts.cwd,
			headless: kind.headless,
			viewport: vp,
			signal: opts.signal,
		});
		lease = shared.lease;
		const browser = await connectPuppeteer(await loadPuppeteer(), {
			browserWSEndpoint: shared.wsEndpoint,
			defaultViewport: kind.headless
				? {
						width: vp.width,
						height: vp.height,
						deviceScaleFactor: vp.deviceScaleFactor ?? DEFAULT_VIEWPORT.deviceScaleFactor,
					}
				: null,
			protocolTimeout: BROWSER_PROTOCOL_TIMEOUT_MS,
		});
		// Attaching is the natural point to sweep targets left by omp processes that died without teardown; detached so
		// a slow reap never delays the open (issue #10022).
		void reapOrphanSharedTargets(browser, { projectDir: shared.projectDir, daemonName: shared.daemonName });
		return puppeteerHandle(kind, browser, {
			wsEndpoint: shared.wsEndpoint,
			pid: shared.pid,
			sharedDaemon: { name: shared.daemonName, projectDir: shared.projectDir },
			daemonLease: shared.lease,
		});
	} catch (err) {
		await lease?.release();
		if (err instanceof ToolAbortError || err instanceof ToolError) throw err;
		if (opts.signal?.aborted) throw new ToolAbortError("Browser open aborted");
		throw new ToolError(`Shared browser attach failed: ${errorMessage(err)}`);
	}
}

/** Test-only accessor for the module-global browsers map. */
export function getBrowsersMapForTest(): ReadonlyMap<string, BrowserHandle> {
	return browsers;
}
