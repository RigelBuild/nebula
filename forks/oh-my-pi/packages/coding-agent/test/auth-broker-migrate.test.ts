import { afterEach, beforeEach, describe, expect, test, vi } from "bun:test";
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
import { AuthBrokerClient } from "@oh-my-pi/pi-ai/auth-broker";
import { AuthBrokerError } from "@oh-my-pi/pi-ai/error";
import { registerOAuthProvider, unregisterOAuthProvider } from "@oh-my-pi/pi-ai/oauth";
import { runAuthBrokerCommand } from "@oh-my-pi/pi-coding-agent/cli/auth-broker-cli";
import { getAgentDbPath, removeWithRetries, setAgentDir } from "@oh-my-pi/pi-utils";
import { captureStdout, saveEnv, startTestBroker, type TestBroker } from "./helpers/t-coding-agen-41";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

const TEAM_ORG = "org-team-1111";
const TOKEN = "broker-migrate-bearer";
const PROVIDERS = ["anthropic", "openai-codex"];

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

const migrate = (dryRun = false) =>
	captureStdout(() =>
		runAuthBrokerCommand({ action: "migrate", flags: { fromLocal: true, includeOauth: true, dryRun } }),
	);

async function withLocal<T>(run: (store: SqliteAuthCredentialStore) => T | Promise<T>): Promise<T> {
	const store = await SqliteAuthCredentialStore.open(getAgentDbPath());
	try {
<<<<<<< 7d09f671de2934958d79c130f6a5539998d6534f
		for (const row of rows) await store.upsertAuthCredential(provider, oauth(row));
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
=======
		return await run(store);
>>>>>>> 7b5ec28dd3c837da61846376f60f5d7a062ed003
	} finally {
		store.close();
	}
}

const seedLocal = (provider: string, ...rows: OAuthRow[]) =>
	withLocal(async store => {
		for (const row of rows) await store.upsertAuthCredential(provider, oauth(row));
	});

const refreshTokens = (store: SqliteAuthCredentialStore, provider: string) =>
	store.listAuthCredentials(provider).map(row => (row.credential.type === "oauth" ? row.credential.refresh : ""));

/** Refresh tokens of the logins still active in the local store. */
const localRefreshTokens = (provider: string) => withLocal(store => refreshTokens(store, provider));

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
	let previousExitCode: typeof process.exitCode;
	let broker: TestBroker;
	/** Refresh tokens spent at the provider, in order. Each refresh of `x` returns `x+`. */
	let spent: string[];
	/** Makes the provider fail every refresh with this message. */
	let refreshError: string | undefined;

	/** Stores `row` on the broker as its newer copy, then makes the broker serve it. */
	async function seedBroker(provider: string, row: OAuthRow): Promise<void> {
		await broker.store.upsertAuthCredential(provider, oauth(row, 7_200_000));
		await broker.storage.credentials.reload();
	}

	beforeEach(async () => {
		previousExitCode = process.exitCode;
		process.exitCode = 0;
		spent = [];
		refreshError = undefined;
		for (const id of PROVIDERS) {
			registerOAuthProvider({
				id,
				name: id,
				login: async () => oauth({ refresh: "unused" }),
				refreshToken: async credentials => {
					if (refreshError !== undefined) throw new Error(refreshError);
					// Refresh tokens are single-use, as at the real providers.
					if (spent.includes(credentials.refresh)) throw new Error("invalid_grant: refresh token already used");
					spent.push(credentials.refresh);
					return { ...credentials, ...oauth({ refresh: `${credentials.refresh}+` }) };
				},
			});
		}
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
<<<<<<< 7d09f671de2934958d79c130f6a5539998d6534f
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		restoreSettingsTestState(settingsState);
		settingsState = undefined;
		await handle?.close();
		brokerStorage?.close();
		brokerStore?.close();
=======
=======
		vi.restoreAllMocks();
		for (const id of PROVIDERS) unregisterOAuthProvider(id);
		process.exitCode = previousExitCode ?? 0;
>>>>>>> 7b5ec28dd3c837da61846376f60f5d7a062ed003
		await broker[Symbol.asyncDispose]();
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		await removeWithRetries(agentDir);
		await removeWithRetries(brokerDir);
		restoreEnv();
	});

	test("moves a login: the broker refreshes it and the local copy is retired", async () => {
		await seedLocal("anthropic", { email: "a@example.com", refresh: "local" });
		expect(await migrate()).toContain("uploaded");
		expect(refreshTokens(broker.store, "anthropic")).toEqual(["local+"]);
		expect(await localRefreshTokens("anthropic")).toEqual([]);
	});

	test("a dry run neither refreshes nor moves a login", async () => {
		await seedLocal("anthropic", { email: "a@example.com", refresh: "local" });
		expect(await migrate(true)).toContain("would upload 1");
		expect(spent).toEqual([]);
		expect(await localRefreshTokens("anthropic")).toEqual(["local"]);
	});

	test.each([
		["is rejected", "invalid_grant: refresh token is expired or revoked", "no longer works"],
		["fails for another reason", "provider unavailable", "provider unavailable"],
	])("keeps only the local login when its refresh %s", async (_case, error, message) => {
		refreshError = error;
		await seedLocal("anthropic", { email: "a@example.com", refresh: "local" });
		expect(await migrate()).toContain(message);
		expect(process.exitCode).toBe(1);
		expect(refreshTokens(broker.store, "anthropic")).toEqual([]);
		expect(await localRefreshTokens("anthropic")).toEqual(["local"]);
	});

	test("a rerun finishes a move whose answer was lost, without spending the token again", async () => {
		// No email, account or org, so nothing but the broker's own record links the two copies.
		await seedLocal("anthropic", { refresh: "local" });
		const adopt = AuthBrokerClient.prototype.adoptCredential;
		const spy = vi.spyOn(AuthBrokerClient.prototype, "adoptCredential").mockImplementation(async function (
			this: AuthBrokerClient,
			...args
		) {
			await adopt.apply(this, args);
			throw new AuthBrokerError("connection reset");
		});
		expect(await migrate()).toContain("Run migrate again");
		expect(process.exitCode).toBe(1);
		expect(await localRefreshTokens("anthropic")).toEqual(["local"]);

		spy.mockRestore();
		expect(await migrate()).toContain("uploaded");
		expect(spent).toEqual(["local"]);
		expect(refreshTokens(broker.store, "anthropic")).toEqual(["local+"]);
		expect(await localRefreshTokens("anthropic")).toEqual([]);
	});

	test("says to rerun when a proxy answers instead of the broker", async () => {
		await seedLocal("anthropic", { email: "a@example.com", refresh: "local" });
		vi.spyOn(AuthBrokerClient.prototype, "adoptCredential").mockRejectedValue(
			new AuthBrokerError("Auth broker request failed: 404 Not Found", { status: 404, body: "<html>proxy</html>" }),
		);
		expect(await migrate()).toContain("Run migrate again");
		expect(await localRefreshTokens("anthropic")).toEqual(["local"]);
	});

	test("keeps the local login and names the broker's API key when that is in the way", async () => {
		await broker.storage.credentials.upsert("anthropic", { type: "api_key", key: "sk-broker" });
		await seedLocal("anthropic", { email: "a@example.com", refresh: "local" });
		const output = await migrate();
		expect(output).toContain("Remove that key on the broker");
		expect(output).not.toContain("auth-broker logout");
		expect(await localRefreshTokens("anthropic")).toEqual(["local"]);
	});

	test("leaves a login alone when the broker serves the same database", async () => {
		await seedLocal("anthropic", { refresh: "shared" });
		await using shared = await startTestBroker(getAgentDbPath(), TOKEN);
		process.env.OMP_AUTH_BROKER_URL = shared.url;
		expect(await migrate()).toContain("serves this same database");
		expect(process.exitCode).toBe(0);
		expect(spent).toEqual([]);
		expect(await localRefreshTokens("anthropic")).toEqual(["shared"]);
	});

	test("copies API keys and keeps them locally, even when a login cannot move", async () => {
		refreshError = "provider unavailable";
		await seedLocal("anthropic", { email: "a@example.com", refresh: "local" });
		await withLocal(store => store.upsertAuthCredential("openrouter", { type: "api_key", key: "sk-local" }));
		await migrate();
		expect(broker.store.listAuthCredentials("openrouter")).toHaveLength(1);
		expect(await withLocal(store => store.listAuthCredentials("openrouter"))).toHaveLength(1);
	});

	test.each([
		["is refreshing", 60_000],
		["may still be saving after its lease lapsed", -1_000],
	])("does not move a login another process %s", async (_state, leaseMs) => {
		await seedLocal("anthropic", { email: "a@example.com", refresh: "local" });
		await withLocal(store => {
			const [row] = store.listAuthCredentials("anthropic");
			expect(store.tryAcquireCredentialRefreshLease(row!.id, "peer", Date.now() + leaseMs)).toBe(true);
		});
		expect(await migrate()).toContain("another omp process is refreshing");
		expect(process.exitCode).toBe(1);
		expect(spent).toEqual([]);
		expect(await localRefreshTokens("anthropic")).toEqual(["local"]);
	});

	test("takes over from a migrate that died", async () => {
		await seedLocal("anthropic", { email: "a@example.com", refresh: "local" });
		await withLocal(store => {
			const [row] = store.listAuthCredentials("anthropic");
			store.tryAcquireCredentialRefreshLease(row!.id, "auth-broker-migrate:dead", Date.now() - 1_000);
		});
		expect(await migrate()).toContain("uploaded");
		expect(await localRefreshTokens("anthropic")).toEqual([]);
	});

	test("keeps a local login saved while the old one was moving", async () => {
		await seedLocal("anthropic", { email: "a@example.com", refresh: "local" });
		const adopt = AuthBrokerClient.prototype.adoptCredential;
		vi.spyOn(AuthBrokerClient.prototype, "adoptCredential").mockImplementation(async function (
			this: AuthBrokerClient,
			...args
		) {
			const response = await adopt.apply(this, args);
			await seedLocal("anthropic", { email: "a@example.com", refresh: "relogin" });
			return response;
		});
		expect(await migrate()).toContain("was not retired");
		expect(await localRefreshTokens("anthropic")).toEqual(["relogin"]);
	});

	describe("with a broker that lacks the adopt route", () => {
		beforeEach(() => {
			vi.spyOn(AuthBrokerClient.prototype, "adoptCredential").mockRejectedValue(
				new AuthBrokerError("Auth broker is too old to take over logins; update it", {
					status: 404,
					body: JSON.stringify({ error: "No route: POST /v1/credential/adopt" }),
				}),
			);
		});

		/** Uploads reach the broker, but their answers and every later request are lost. */
		function loseBrokerAfterUpload(): () => void {
			const upload = AuthBrokerClient.prototype.uploadCredential;
			const snapshot = AuthBrokerClient.prototype.fetchSnapshot;
			let lost = false;
			const spies = [
				vi.spyOn(AuthBrokerClient.prototype, "uploadCredential").mockImplementation(async function (
					this: AuthBrokerClient,
					...args
				) {
					await upload.apply(this, args);
					lost = true;
					throw new AuthBrokerError("connection reset");
				}),
				vi.spyOn(AuthBrokerClient.prototype, "fetchSnapshot").mockImplementation(async function (
					this: AuthBrokerClient,
					...args
				) {
					if (lost) throw new AuthBrokerError("connection refused");
					return snapshot.apply(this, args);
				}),
			];
			return () => {
				for (const spy of spies) spy.mockRestore();
			};
		}

		test("refreshes the login here, uploads it and retires the local copy", async () => {
			await seedLocal("anthropic", { email: "a@example.com", refresh: "local" });
			expect(await migrate()).toContain("uploaded");
			expect(spent).toEqual(["local"]);
			expect(refreshTokens(broker.store, "anthropic")).toEqual(["local+"]);
			expect(await localRefreshTokens("anthropic")).toEqual([]);
		});

		test.each([
			["is rejected", "invalid_grant: refresh token is expired or revoked", "no longer works"],
			["fails for another reason", "provider unavailable", "provider unavailable"],
		])("uploads nothing when the refresh %s", async (_case, error, message) => {
			refreshError = error;
			await seedLocal("anthropic", { email: "a@example.com", refresh: "local" });
			expect(await migrate()).toContain(message);
			expect(process.exitCode).toBe(1);
			expect(refreshTokens(broker.store, "anthropic")).toEqual([]);
			expect(await localRefreshTokens("anthropic")).toEqual(["local"]);
		});

		test("a rerun finishes a move whose answer was lost, though both rows have the same id", async () => {
			await seedLocal("anthropic", { refresh: "local" });
			const restore = loseBrokerAfterUpload();
			expect(await migrate()).toContain("Run migrate again to finish");
			expect(await localRefreshTokens("anthropic")).toEqual(["local+"]);
			const localIds = await withLocal(store => store.listAuthCredentials("anthropic").map(row => row.id));
			expect(broker.store.listAuthCredentials("anthropic").map(row => row.id)).toEqual(localIds);

			restore();
			expect(await migrate()).toContain("uploaded");
			// The rerun replaces the copy the first run left, so the broker ends with one working login.
			expect(refreshTokens(broker.store, "anthropic")).toEqual(["local++"]);
			expect(await localRefreshTokens("anthropic")).toEqual([]);
		});

		test("replaces an unrefreshed copy that an older omp left on the broker", async () => {
			const login = oauth({ email: "a@example.com", refresh: "local" });
			await withLocal(store => store.upsertAuthCredential("anthropic", login));
			await broker.storage.credentials.upsert("anthropic", login);
			expect(await migrate()).toContain("uploaded");
			expect(refreshTokens(broker.store, "anthropic")).toEqual(["local+"]);
			expect(await localRefreshTokens("anthropic")).toEqual([]);
		});

		test("does not upload over a copy the broker refreshed first", async () => {
			const login = oauth({ email: "a@example.com", refresh: "local" });
			await withLocal(store => store.upsertAuthCredential("anthropic", login));
			await broker.storage.credentials.upsert("anthropic", login);
			const snapshot = AuthBrokerClient.prototype.fetchSnapshot;
			let reads = 0;
			vi.spyOn(AuthBrokerClient.prototype, "fetchSnapshot").mockImplementation(async function (
				this: AuthBrokerClient,
				...args
			) {
				const result = await snapshot.apply(this, args);
				// The first read plans; the broker's sweep lands right after the second, which looks for a copy.
				if (++reads === 2) {
					await broker.storage.oauth.refresh(broker.store.listAuthCredentials("anthropic")[0]!.id);
				}
				return result;
			});
			expect(await migrate()).toContain("unless an earlier run already gave this login to the broker");
			expect(refreshTokens(broker.store, "anthropic")).toEqual(["local+"]);
			expect(await localRefreshTokens("anthropic")).toEqual(["local"]);
		});

		test("retires the local login when the broker refreshes the upload before it is confirmed", async () => {
			await seedLocal("anthropic", { email: "a@example.com", refresh: "local" });
			const upload = AuthBrokerClient.prototype.uploadCredential;
			vi.spyOn(AuthBrokerClient.prototype, "uploadCredential").mockImplementation(async function (
				this: AuthBrokerClient,
				...args
			) {
				const response = await upload.apply(this, args);
				await broker.storage.oauth.refresh(response.entries[0]!.id);
				return response;
			});
			expect(await migrate()).toContain("uploaded");
			expect(refreshTokens(broker.store, "anthropic")).toEqual(["local++"]);
			expect(await localRefreshTokens("anthropic")).toEqual([]);
		});

		test("keeps a login this machine has no provider for, without calling it dead", async () => {
			await seedLocal("not-loaded-here", { email: "a@example.com", refresh: "local" });
			const output = await migrate();
			expect(output).toContain("could not refresh this login");
			expect(output).not.toContain("no longer works");
			expect(await localRefreshTokens("not-loaded-here")).toEqual(["local"]);
		});

		test("leaves a login alone when the broker serves the same database", async () => {
			await seedLocal("anthropic", { refresh: "shared" });
			await using shared = await startTestBroker(getAgentDbPath(), TOKEN);
			process.env.OMP_AUTH_BROKER_URL = shared.url;
			expect(await migrate()).toContain("serves this same database");
			expect(process.exitCode).toBe(0);
			expect(await localRefreshTokens("anthropic")).toEqual(["shared+"]);
		});

		test("spends no token when the broker has its own login or an API key", async () => {
			await seedBroker("anthropic", { email: "a@example.com", refresh: "broker" });
			await broker.storage.credentials.upsert("openai-codex", { type: "api_key", key: "sk-broker" });
			await seedLocal("anthropic", { email: "a@example.com", refresh: "local-a" });
			await seedLocal("openai-codex", { email: "b@example.com", refresh: "local-b" });
			const output = await migrate();
			expect(output).toContain("already has a login for this account");
			expect(output).toContain("Remove that key on the broker");
			expect(spent).toEqual([]);
			expect(refreshTokens(broker.store, "anthropic")).toEqual(["broker"]);
			expect(broker.store.listAuthCredentials("openai-codex").map(row => row.credential.type)).toEqual(["api_key"]);
		});
	});

	test("moves openai-codex accounts that only share a workspace id with an account on the broker", async () => {
		const workspace = { accountId: "ws-team-2222", orgId: "ws-team-2222" };
		await seedBroker("openai-codex", { email: "carol@example.com", refresh: "carol", ...workspace });
		await seedLocal("openai-codex", { email: "alice@example.com", refresh: "alice", ...workspace });
		await migrate();
		expect(refreshTokens(broker.store, "openai-codex")).toEqual(["carol", "alice+"]);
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
			// Login recovered neither email nor account: the org id is the only identity.
			held: "an org-only row",
			provider: "anthropic",
			onBroker: { orgId: TEAM_ORG, orgName: "Team" },
			local: { orgId: TEAM_ORG, orgName: "Team" },
		},
		{
			// Stored before its email was recovered, so keyed by account: storing the local one would overwrite it.
			held: "an email-less row keyed by account",
			provider: "anthropic",
			onBroker: { accountId: "acct-3333", orgId: TEAM_ORG, orgName: "Team" },
			local: { email: "alice@example.com", accountId: "acct-3333", orgId: TEAM_ORG, orgName: "Team" },
		},
		{
			// Only the local row carries an account id, so storing it would add a second row for the same account.
			held: "a row keyed by email while the local one is keyed by account",
			provider: "openai-codex",
			onBroker: { email: "alice@example.com" },
			local: { email: "alice@example.com", accountId: "acct-4444" },
		},
	])("keeps both logins when the broker has its own for the account, as $held", async row => {
		await seedBroker(row.provider, { ...row.onBroker, refresh: "broker" });
		await seedLocal(row.provider, { ...row.local, refresh: "local" });
		const output = await migrate();
		expect(output).toContain("already has a login for this account");
		expect(output).toContain("still active");
		expect(spent).toEqual([]);
		expect(refreshTokens(broker.store, row.provider)).toEqual(["broker"]);
		expect(await localRefreshTokens(row.provider)).toEqual(["local"]);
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
