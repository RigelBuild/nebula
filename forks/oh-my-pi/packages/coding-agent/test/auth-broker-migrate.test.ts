import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import { AuthStorage, SqliteAuthCredentialStore } from "@oh-my-pi/pi-ai";
import { AuthBrokerClient, type AuthBrokerServerHandle, startAuthBroker } from "@oh-my-pi/pi-ai/auth-broker";
import { runAuthBrokerCommand } from "@oh-my-pi/pi-coding-agent/cli/auth-broker-cli";
import { getAgentDbPath, removeWithRetries, setAgentDir } from "@oh-my-pi/pi-utils";
import { beginSettingsTest, restoreSettingsTestState, type SettingsTestState } from "./helpers/settings-test-state";
=======
import { SqliteAuthCredentialStore } from "@oh-my-pi/pi-ai";
import { runAuthBrokerCommand } from "@oh-my-pi/pi-coding-agent/cli/auth-broker-cli";
import { getAgentDbPath, removeWithRetries, setAgentDir } from "@oh-my-pi/pi-utils";
import { captureStdout, saveEnv, startTestBroker, type TestBroker } from "./helpers/t-coding-agen-41";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

const TEAM_ORG = "org-team-1111";
const TOKEN = "broker-migrate-bearer";

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
async function runMigrateCapturingStdout(
	options: { includeEnv?: boolean; dryRun?: boolean; json?: boolean } = {},
): Promise<string> {
	const originalWrite = process.stdout.write.bind(process.stdout);
	let captured = "";
	process.stdout.write = ((chunk: string | Uint8Array): boolean => {
		captured += typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk);
		return true;
	}) as typeof process.stdout.write;
	try {
		await runAuthBrokerCommand({
			action: "migrate",
			flags: {
				fromLocal: true,
				includeOauth: true,
				includeEnv: options.includeEnv,
				dryRun: options.dryRun,
				json: options.json,
			},
		});
=======
type OAuthRow = Record<string, unknown> & { refresh: string };

const oauth = (row: OAuthRow, ttlMs = 3_600_000) => ({
	type: "oauth" as const,
	access: `access-${row.refresh}`,
	expires: Date.now() + ttlMs,
	...row,
});

const migrate = () =>
	captureStdout(() => runAuthBrokerCommand({ action: "migrate", flags: { fromLocal: true, includeOauth: true } }));

async function seedLocal(provider: string, ...rows: OAuthRow[]): Promise<void> {
	const store = await SqliteAuthCredentialStore.open(getAgentDbPath());
	try {
		for (const row of rows) await store.upsertAuthCredential(provider, oauth(row));
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	} finally {
		store.close();
	}
}

describe("auth-broker migrate", () => {
	let agentDir = "";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	let brokerAgentDir = "";
	let brokerStore: SqliteAuthCredentialStore | undefined;
	let brokerStorage: AuthStorage | undefined;
	let handle: AuthBrokerServerHandle | undefined;
	const token = "broker-migrate-bearer";
	// `setAgentDir()` installs a process-wide agent dir (and writes
	// PI_CODING_AGENT_DIR); without a restore it leaked this suite's
	// since-deleted temp dir into every later suite in the same worker.
	let settingsState: SettingsTestState | undefined;
	const savedEnv: Record<string, string | undefined> = {};

	beforeEach(async () => {
		settingsState = beginSettingsTest();
		savedEnv.OMP_AUTH_BROKER_URL = process.env.OMP_AUTH_BROKER_URL;
		savedEnv.OMP_AUTH_BROKER_TOKEN = process.env.OMP_AUTH_BROKER_TOKEN;
=======
	let brokerDir = "";
	let restoreEnv: () => void;
	let broker: TestBroker;

	/** Stores `row` on the broker as its newer copy, then makes the broker serve it. */
	async function seedBroker(provider: string, row: OAuthRow): Promise<void> {
		await broker.store.upsertAuthCredential(provider, oauth(row, 7_200_000));
		await broker.storage.credentials.reload();
	}

	beforeEach(async () => {
		restoreEnv = saveEnv(["OMP_AUTH_BROKER_URL", "OMP_AUTH_BROKER_TOKEN"]);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		agentDir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-migrate-client-"));
		brokerDir = await fs.mkdtemp(path.join(os.tmpdir(), "omp-migrate-broker-"));
		setAgentDir(agentDir);
		broker = await startTestBroker(path.join(brokerDir, "agent.db"), TOKEN);
		process.env.OMP_AUTH_BROKER_URL = broker.url;
		process.env.OMP_AUTH_BROKER_TOKEN = TOKEN;
	});

	afterEach(async () => {
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		restoreSettingsTestState(settingsState);
		settingsState = undefined;
		await handle?.close();
		brokerStorage?.close();
		brokerStore?.close();
=======
		await broker[Symbol.asyncDispose]();
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		await removeWithRetries(agentDir);
		await removeWithRetries(brokerDir);
		restoreEnv();
	});

	test("rerun skips an already-migrated org-only row instead of re-uploading a stale refresh token", async () => {
		// Login recovered neither email nor account: the org id is the only identity the snapshot can echo back.
		await seedLocal("anthropic", { refresh: "refresh-local-stale", orgId: TEAM_ORG, orgName: "Team" });
		expect(await migrate()).toContain("uploaded");
		expect(broker.store.getOAuth("anthropic")).toMatchObject({ refresh: "refresh-local-stale", orgId: TEAM_ORG });

		// The broker rotates the token after migration; a rerun must not clobber it with the local copy.
		await seedBroker("anthropic", { refresh: "refresh-rotated", orgId: TEAM_ORG, orgName: "Team" });
		const secondRun = await migrate();
		expect(secondRun).toContain("already on broker");
		expect(secondRun).toContain("Nothing to migrate");
		expect(broker.store.getOAuth("anthropic")?.refresh).toBe("refresh-rotated");
		expect(broker.store.listAuthCredentials("anthropic")).toHaveLength(1);
	});

	test("uploads openai-codex accounts that only share a workspace id with an account on the broker", async () => {
		const workspace = { accountId: "ws-team-2222", orgId: "ws-team-2222" };
		await seedBroker("openai-codex", { email: "carol@example.com", refresh: "refresh-broker-carol", ...workspace });
		await seedLocal("openai-codex", { email: "alice@example.com", refresh: "refresh-local-alice", ...workspace });
		await migrate();
		expect(broker.store.listAuthCredentials("openai-codex").map(row => row.credential)).toMatchObject([
			{ email: "carol@example.com", refresh: "refresh-broker-carol" },
			{ email: "alice@example.com", refresh: "refresh-local-alice" },
		]);
	});

	test("uploads distinct local API keys for the same provider", async () => {
		const keys = ["sk-ant-api03-local-credential-0001", "sk-ant-api03-local-credential-0002"];
		const localStore = await SqliteAuthCredentialStore.open(getAgentDbPath());
		try {
			for (const key of keys) await localStore.upsertAuthCredential("anthropic", { type: "api_key", key });
		} finally {
			localStore.close();
		}

		const output = await runMigrateCapturingStdout();
		expect(output.match(/uploaded \[local-sqlite\] anthropic/g)).toHaveLength(2);
		expect(output).toContain("…0001");
		expect(output).toContain("…0002");
		for (const key of keys) expect(output).not.toContain(key);
		const brokerKeys = brokerStore!
			.listAuthCredentials("anthropic")
			.map(row => (row.credential.type === "api_key" ? row.credential.key : undefined))
			.filter((key): key is string => key !== undefined);
		expect(brokerKeys).toEqual(expect.arrayContaining(keys));
		expect(brokerKeys).toHaveLength(2);
	});

	test("skips only the exact API key already on the broker", async () => {
		const existingKey = "sk-ant-api03-broker-credential-0001";
		const newKey = "sk-ant-api03-local-credential-0002";
		await brokerStore!.upsertAuthCredential("anthropic", { type: "api_key", key: existingKey });
		await brokerStorage!.credentials.reload();
		const localStore = await SqliteAuthCredentialStore.open(getAgentDbPath());
		try {
			await localStore.upsertAuthCredential("anthropic", { type: "api_key", key: existingKey });
			await localStore.upsertAuthCredential("anthropic", { type: "api_key", key: newKey });
		} finally {
			localStore.close();
		}

		const output = await runMigrateCapturingStdout();
		expect(output).toContain("already on broker");
		expect(output.match(/uploaded \[local-sqlite\] anthropic/g)).toHaveLength(1);
		expect(brokerStore!.listAuthCredentials("anthropic")).toHaveLength(2);
	});

	test("env keys deduplicate against the exact local key already planned", async () => {
		const originalAnthropicKey = process.env.ANTHROPIC_API_KEY;
		const brokerKey = "sk-ant-api03-broker-credential-0001";
		const plannedKey = "sk-ant-api03-local-credential-0002";
		try {
			process.env.ANTHROPIC_API_KEY = plannedKey;
			await brokerStore!.upsertAuthCredential("anthropic", { type: "api_key", key: brokerKey });
			await brokerStorage!.credentials.reload();
			const localStore = await SqliteAuthCredentialStore.open(getAgentDbPath());
			try {
				await localStore.upsertAuthCredential("anthropic", { type: "api_key", key: plannedKey });
			} finally {
				localStore.close();
			}

			const output = await runMigrateCapturingStdout({ includeEnv: true });
			expect(output).toContain("already planned");
			expect(output.match(/uploaded \[local-sqlite\] anthropic/g)).toHaveLength(1);
			expect(brokerStore!.listAuthCredentials("anthropic")).toHaveLength(2);
			expect(
				brokerStore!
					.listAuthCredentials("anthropic")
					.some(row => row.credential.type === "api_key" && row.credential.key === plannedKey),
			).toBe(true);
		} finally {
			if (originalAnthropicKey === undefined) delete process.env.ANTHROPIC_API_KEY;
			else process.env.ANTHROPIC_API_KEY = originalAnthropicKey;
		}
	});

	test("uploads an env key when the broker has a different API key", async () => {
		const originalAnthropicKey = process.env.ANTHROPIC_API_KEY;
		const brokerKey = "sk-ant-api03-broker-credential-0001";
		const envKey = "sk-ant-api03-env-credential-0002";
		try {
			process.env.ANTHROPIC_API_KEY = envKey;
			await brokerStore!.upsertAuthCredential("anthropic", { type: "api_key", key: brokerKey });
			await brokerStorage!.credentials.reload();

			const output = await runMigrateCapturingStdout({ includeEnv: true });
			expect(output).toContain("uploaded [env] anthropic");
			expect(output).toContain("…0002");
			expect(output).not.toContain(envKey);
			const anthropicKeys = brokerStore!
				.listAuthCredentials("anthropic")
				.map(row => (row.credential.type === "api_key" ? row.credential.key : undefined))
				.filter((key): key is string => key !== undefined);
			expect(anthropicKeys).toEqual(expect.arrayContaining([brokerKey, envKey]));
			expect(anthropicKeys).toHaveLength(2);
		} finally {
			if (originalAnthropicKey === undefined) delete process.env.ANTHROPIC_API_KEY;
			else process.env.ANTHROPIC_API_KEY = originalAnthropicKey;
		}
	});

	test("skips an env key that exactly matches a broker API key", async () => {
		const originalAnthropicKey = process.env.ANTHROPIC_API_KEY;
		const brokerKey = "sk-ant-api03-shared-credential-0001";
		try {
			process.env.ANTHROPIC_API_KEY = brokerKey;
			await brokerStore!.upsertAuthCredential("anthropic", { type: "api_key", key: brokerKey });
			await brokerStorage!.credentials.reload();

			const output = await runMigrateCapturingStdout({ includeEnv: true });
			expect(output).toContain("skip [env] anthropic (api key …0001): already on broker");
			expect(output).not.toContain("uploaded [env] anthropic");
			expect(brokerStore!.listAuthCredentials("anthropic")).toHaveLength(1);
		} finally {
			if (originalAnthropicKey === undefined) delete process.env.ANTHROPIC_API_KEY;
			else process.env.ANTHROPIC_API_KEY = originalAnthropicKey;
		}
	});

	test.each([
		{
			// Stored before its email was recovered, so keyed by account: uploading would claim it and overwrite the token.
			held: "an email-less row keyed by account",
			provider: "anthropic",
			onBroker: { accountId: "acct-3333", orgId: TEAM_ORG, orgName: "Team" },
			local: { email: "alice@example.com", accountId: "acct-3333", orgId: TEAM_ORG, orgName: "Team" },
		},
		{
			// Only the local row carries an account id, so uploading would add a second row for the same account.
			held: "a row keyed by email while the local one is keyed by account",
			provider: "openai-codex",
			onBroker: { email: "alice@example.com" },
			local: { email: "alice@example.com", accountId: "acct-4444" },
		},
	])("keeps the broker's newer token for an account it holds as $held", async ({ provider, onBroker, local }) => {
		await seedBroker(provider, { ...onBroker, refresh: "refresh-broker-newer" });
		await seedLocal(provider, { ...local, refresh: "refresh-local-stale" });
		expect(await migrate()).toContain("already on broker");
		expect(broker.store.listAuthCredentials(provider)).toHaveLength(1);
		expect(broker.store.getOAuth(provider)?.refresh).toBe("refresh-broker-newer");
	});

	test("replans a matching local OAuth account after the broker disables its active account", async () => {
		const provider = "anthropic";
		const email = "alice@example.com";
		await brokerStore!.upsertAuthCredential(provider, {
			type: "oauth",
			access: "access-broker-active",
			refresh: "refresh-broker-active",
			expires: Date.now() + 7_200_000,
			email,
			accountId: "acct-disabled-regression",
			orgId: TEAM_ORG,
			orgName: "Team",
		});
		await brokerStorage!.credentials.reload();

		const localStore = await SqliteAuthCredentialStore.open(getAgentDbPath());
		try {
			await localStore.upsertAuthCredential(provider, {
				type: "oauth",
				access: "access-local",
				refresh: "refresh-local",
				expires: Date.now() + 3_600_000,
				email,
				accountId: "acct-disabled-regression",
				orgId: TEAM_ORG,
				orgName: "Team",
			});
		} finally {
			localStore.close();
		}

		const beforeDisable: unknown = JSON.parse(await runMigrateCapturingStdout({ dryRun: true, json: true }));
		expect(beforeDisable).toMatchObject({
			dryRun: true,
			plan: [],
			skipped: [
				{
					source: "local-sqlite",
					provider,
					identity: `${email} (Team)`,
					reason: "already on broker",
				},
			],
		});
		expect(brokerStore!.getOAuth(provider)).toMatchObject({
			access: "access-broker-active",
			refresh: "refresh-broker-active",
		});

		const client = new AuthBrokerClient({ url: handle!.url, token });
		const activeSnapshot = await client.fetchSnapshot();
		if (activeSnapshot.status !== 200) throw new Error("expected active broker snapshot");
		expect(activeSnapshot.snapshot.credentials).toHaveLength(1);
		const activeCredential = activeSnapshot.snapshot.credentials[0];
		if (!activeCredential) throw new Error("expected broker OAuth credential");
		expect(activeCredential.credential).toMatchObject({ type: "oauth", access: "access-broker-active" });
		const disableResult = await client.disableCredential(
			activeCredential.id,
			"disabled by migration regression test",
		);
		expect(disableResult.ok).toBe(true);

		const disabledSnapshot = await client.fetchSnapshot();
		if (disabledSnapshot.status !== 200) throw new Error("expected disabled broker snapshot");
		expect(disabledSnapshot.snapshot.credentials).toHaveLength(0);
		expect(brokerStore!.listAuthCredentials(provider)).toHaveLength(0);
		const disabledRows = await client.listDisabledCredentials(provider);
		expect(disabledRows).toHaveLength(1);
		expect(disabledRows).toMatchObject([
			{
				id: activeCredential.id,
				provider,
				type: "oauth",
				email,
				accountId: "acct-disabled-regression",
				orgId: TEAM_ORG,
				cause: "disabled by migration regression test",
			},
		]);
		expect(JSON.stringify(disabledRows)).not.toContain("refresh-broker-active");

		const afterDisable: unknown = JSON.parse(await runMigrateCapturingStdout({ dryRun: true, json: true }));
		expect(afterDisable).toMatchObject({
			dryRun: true,
			plan: [
				{
					source: "local-sqlite",
					provider,
					identity: `${email} (Team)`,
				},
			],
			skipped: [],
		});
	});
});
