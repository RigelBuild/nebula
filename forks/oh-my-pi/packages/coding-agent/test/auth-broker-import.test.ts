import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { SqliteAuthCredentialStore } from "@oh-my-pi/pi-ai";
import { runAuthBrokerCommand } from "@oh-my-pi/pi-coding-agent/cli/auth-broker-cli";
import { getAgentDbPath, removeWithRetries, setAgentDir } from "@oh-my-pi/pi-utils";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import { beginSettingsTest, restoreSettingsTestState, type SettingsTestState } from "./helpers/settings-test-state";
=======
import { captureStdout, saveEnv, startTestBroker } from "./helpers/t-coding-agen-41";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

let agentDir = "";
let cliproxyDir = "";
let restoreEnv: () => void;

beforeEach(async () => {
	restoreEnv = saveEnv(["OMP_AGENT_DIR", "OMP_AUTH_BROKER_URL", "OMP_AUTH_BROKER_TOKEN"]);
	delete process.env.OMP_AUTH_BROKER_URL;
	delete process.env.OMP_AUTH_BROKER_TOKEN;
	agentDir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-import-agent-"));
	cliproxyDir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-import-cliproxy-"));
	setAgentDir(agentDir);
});

afterEach(async () => {
	await removeWithRetries(agentDir);
	await removeWithRetries(cliproxyDir);
	restoreEnv();
});

/** Writes a CLIProxyAPI credential JSON (a Claude login unless `body` overrides it). */
function writeCliProxyJson(name: string, body: Record<string, unknown>): Promise<number> {
	return Bun.write(
		path.join(cliproxyDir, name),
		JSON.stringify({
			type: "claude",
			access_token: "a",
			refresh_token: "b",
			expired: "2099-12-31T23:59:59Z",
			...body,
		}),
	);
}

/** Runs `auth-broker import` from the CLIProxyAPI dir; returns its stdout. */
const runImport = (flags: Record<string, unknown> = {}) =>
	captureStdout(() => runAuthBrokerCommand({ action: "import", flags: { source: cliproxyDir, ...flags } }));

async function localCredentials(provider?: string) {
	const store = await SqliteAuthCredentialStore.open(getAgentDbPath());
	try {
		return store.listAuthCredentials(provider).map(row => row.credential);
	} finally {
		store.close();
	}
}

describe("auth-broker import (CLIProxyAPI)", () => {
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	let agentDir = "";
	let cliproxyDir = "";
	// `setAgentDir()` writes PI_CODING_AGENT_DIR, not OMP_AGENT_DIR, so restoring
	// the latter left this suite's (since-deleted) temp dir installed as the
	// process-wide agent dir. A later suite's refreshDirsFromEnv() then resolved
	// against it, writing its fixtures under one root and reading config from
	// another. The shared helper snapshots and restores the whole env, including
	// PI_CODING_AGENT_DIR, and resets the settings singleton with it.
	let settingsState: SettingsTestState | undefined;
	const savedEnv: Record<string, string | undefined> = {};

	beforeEach(async () => {
		settingsState = beginSettingsTest();
		savedEnv.OMP_AUTH_BROKER_URL = process.env.OMP_AUTH_BROKER_URL;
		savedEnv.OMP_AUTH_BROKER_TOKEN = process.env.OMP_AUTH_BROKER_TOKEN;
		delete process.env.OMP_AUTH_BROKER_URL;
		delete process.env.OMP_AUTH_BROKER_TOKEN;
		agentDir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-import-agent-"));
		cliproxyDir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-import-cliproxy-"));
		setAgentDir(agentDir);
	});

	afterEach(async () => {
		process.stdout.write = ORIGINAL_STDOUT_WRITE;
		restoreSettingsTestState(settingsState);
		settingsState = undefined;
		await removeWithRetries(agentDir);
		await removeWithRetries(cliproxyDir);
		for (const key of ["OMP_AUTH_BROKER_URL", "OMP_AUTH_BROKER_TOKEN"] as const) {
			if (savedEnv[key] === undefined) delete process.env[key];
			else process.env[key] = savedEnv[key];
		}
	});

	async function writeCliProxyJson(name: string, body: Record<string, unknown>): Promise<string> {
		const file = path.join(cliproxyDir, name);
		await Bun.write(file, JSON.stringify(body));
		return file;
	}

	test("imports a directory of CLIProxyAPI JSONs and maps types to omp providers", async () => {
=======
	test("imports a directory of CLIProxyAPI JSONs, maps types to omp providers, and skips disabled rows", async () => {
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		await writeCliProxyJson("claude-sample.json", {
			access_token: "claude-access-1",
			refresh_token: "claude-refresh-1",
			email: "claude-user@example.com",
			id_token: "ignored",
			last_refresh: "2025-01-01T00:00:00Z",
		});
		await writeCliProxyJson("codex-sample.json", {
			type: "codex",
			access_token: "codex-access-1",
			email: "codex-user@example.com",
			account_id: "acct-codex-1",
			websockets: true,
		});
		await writeCliProxyJson("disabled.json", { email: "disabled@example.com", disabled: true });
		await runImport({ json: false });

		expect(await localCredentials("anthropic")).toEqual([
			expect.objectContaining({
				type: "oauth",
				access: "claude-access-1",
				refresh: "claude-refresh-1",
				email: "claude-user@example.com",
				expires: Date.parse("2099-12-31T23:59:59Z"),
			}),
		]);
		expect(await localCredentials("openai-codex")).toEqual([
			expect.objectContaining({ access: "codex-access-1", accountId: "acct-codex-1" }),
		]);
	});

	test("dry-run does not write any credentials", async () => {
		await writeCliProxyJson("claude.json", { email: "dryrun@example.com" });
		const output = await runImport({ dryRun: true, json: true });
		expect(await localCredentials()).toHaveLength(0);
		const parsed = JSON.parse(output.trim().split("\n").pop() ?? "{}");
		expect(parsed).toMatchObject({ dryRun: true, plan: [{ provider: "anthropic" }] });
		expect(parsed.plan).toHaveLength(1);
	});

	test.each([
		[
			"--provider forces a provider id for an unrecognized type",
			{ type: "some-future-type" },
			{ provider: "anthropic" },
		],
		["--include-disabled imports rows marked disabled", { disabled: true }, { includeDisabled: true }],
	])("%s", async (_label, body, flags) => {
		await writeCliProxyJson("row.json", { email: "row@example.com", ...body });
		await runImport(flags);
		expect(await localCredentials("anthropic")).toHaveLength(1);
	});
});

describe("auth-broker import (broker-routed)", () => {
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	let agentDir = "";
	let brokerAgentDir = "";
	let cliproxyDir = "";
	let brokerStore: SqliteAuthCredentialStore | undefined;
	let brokerStorage: AuthStorage | undefined;
	let handle: AuthBrokerServerHandle | undefined;
	const token = "broker-import-bearer";
	const savedEnv: Record<string, string | undefined> = {};

	// This block also installs a process-wide agent dir via `setAgentDir()` and
	// previously restored nothing at all, leaking a since-deleted temp dir into
	// every later suite in the same worker.
	let settingsState: SettingsTestState | undefined;

	beforeEach(async () => {
		settingsState = beginSettingsTest();
		savedEnv.OMP_AUTH_BROKER_URL = process.env.OMP_AUTH_BROKER_URL;
		savedEnv.OMP_AUTH_BROKER_TOKEN = process.env.OMP_AUTH_BROKER_TOKEN;
		agentDir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-import-client-"));
		brokerAgentDir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-import-broker-"));
		cliproxyDir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-import-cliproxy-broker-"));
		setAgentDir(agentDir);

		brokerStore = await SqliteAuthCredentialStore.open(path.join(brokerAgentDir, "agent.db"));
		brokerStorage = new AuthStorage(brokerStore);
		await brokerStorage.credentials.reload();
		handle = startAuthBroker({
			storage: brokerStorage,
			bind: "127.0.0.1:0",
			bearerTokens: [token],
			disableRefresher: true,
		});
		process.env.OMP_AUTH_BROKER_URL = handle.url;
		process.env.OMP_AUTH_BROKER_TOKEN = token;
	});

	afterEach(async () => {
		restoreSettingsTestState(settingsState);
		settingsState = undefined;
		await handle?.close();
		brokerStorage?.close();
		brokerStore?.close();
		await removeWithRetries(agentDir);
		await removeWithRetries(brokerAgentDir);
		await removeWithRetries(cliproxyDir);
		for (const key of ["OMP_AUTH_BROKER_URL", "OMP_AUTH_BROKER_TOKEN"] as const) {
			if (savedEnv[key] === undefined) delete process.env[key];
			else process.env[key] = savedEnv[key];
		}
	});
=======
	const routed = async () => {
		const broker = await startTestBroker(path.join(agentDir, "broker.db"), "broker-import-bearer");
		process.env.OMP_AUTH_BROKER_URL = broker.url;
		process.env.OMP_AUTH_BROKER_TOKEN = "broker-import-bearer";
		return broker;
	};
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

	test("uploads CLIProxyAPI JSONs to the broker when configured, not the local store", async () => {
		await using broker = await routed();
		await writeCliProxyJson("claude-foo@bar.json", {
			access_token: "broker-access",
			refresh_token: "broker-refresh-real",
			email: "foo@bar.com",
		});
		const output = await runImport();
		// The broker persisted the real refresh token; the local store was not touched.
		expect(broker.store.getOAuth("anthropic")).toMatchObject({
			access: "broker-access",
			refresh: "broker-refresh-real",
			email: "foo@bar.com",
		});
		expect(await localCredentials()).toHaveLength(0);
		expect(output).toContain("uploaded");
		expect(output).toContain(broker.url);
	});

	test("dry-run does not upload even when broker is configured", async () => {
		await using broker = await routed();
		await writeCliProxyJson("claude-dry.json", { email: "dry@example.com" });
		await runImport({ dryRun: true });
		expect(broker.store.listAuthCredentials()).toHaveLength(0);
	});
});
