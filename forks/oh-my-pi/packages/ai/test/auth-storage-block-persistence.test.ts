import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { AuthStorage, type AuthStorageOptions, type OAuthCredential, SqliteAuthCredentialStore } from "@oh-my-pi/pi-ai";
import { TempDir } from "@oh-my-pi/pi-utils/temp";
import { authSchemaVersion, createLegacyCredentialSchema, oauthCredential as oauth } from "./helpers/uai1";

const PROVIDER = "anthropic";
const PROVIDER_KEY = "anthropic:oauth";
const CODEX_PROVIDER = "openai-codex";
const CODEX_PROVIDER_KEY = "openai-codex:oauth";
const FUTURE_BLOCK_MS = 1_899_999_999_000;
const EXPIRED_BLOCK_MS = 1;
const LEGACY_TIMESTAMP = 1_700_000_000;

function oauthCredential(suffix: string): OAuthCredential {
	return oauth(suffix, { accountId: `account-${suffix}`, email: `${suffix}@example.com` });
}

function readAuthSchemaVersion(dbPath: string): number | undefined {
	using db = new Database(dbPath, { readonly: true });
	return authSchemaVersion(db);
}

function tableExists(dbPath: string, tableName: string): boolean {
	using db = new Database(dbPath, { readonly: true });
	return db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(tableName) !== null;
}

interface BlockRow {
	credential_id: number;
	provider_key: string;
	block_scope: string;
	blocked_until_ms: number;
	updated_at: number;
}

function blockRow(
	credential_id: number,
	provider_key: string,
	block_scope: string,
	blocked_until_ms: number,
	updated_at: number,
): BlockRow {
	return { credential_id, provider_key, block_scope, blocked_until_ms, updated_at };
}

function readCredentialBlockRows(dbPath: string) {
	using db = new Database(dbPath, { readonly: true });
	return db
		.query<BlockRow, []>(`
		SELECT credential_id, provider_key, block_scope, blocked_until_ms, updated_at
		FROM auth_credential_blocks ORDER BY credential_id, provider_key, block_scope
	`)
		.all();
}

function readLegacyCodexSharedBlock(dbPath: string, credentialId: number, nowMs = Date.now()) {
	using db = new Database(dbPath, { readonly: true });
	return (
		db
			.query<{ blocked_until_ms: number; updated_at: number }, [number, string, number]>(`
		SELECT blocked_until_ms, updated_at FROM auth_credential_blocks
		WHERE credential_id = ? AND provider_key = ? AND block_scope = 'shared' AND blocked_until_ms > ?
	`)
			.get(credentialId, CODEX_PROVIDER_KEY, nowMs) ?? undefined
	);
}

function currentBlock(
	credentialId: number,
	providerKey: string,
	blockScope: string,
	blockedUntilMs: number,
	updatedAtMs: number,
) {
	return { credentialId, providerKey, blockScope, blockedUntilMs, updatedAtMs };
}

function prepareV6BlockSchema(db: Database): void {
	db.run(`
		DROP TRIGGER IF EXISTS auth_codex_shared_insert_to_meters;
		DROP TRIGGER IF EXISTS auth_codex_shared_update_to_meters;
		DROP TRIGGER IF EXISTS auth_codex_meter_insert_to_shared;
		DROP TRIGGER IF EXISTS auth_codex_meter_update_to_shared;
		DROP TRIGGER IF EXISTS auth_codex_shared_delete_to_meters;
		DROP TRIGGER IF EXISTS auth_codex_meter_delete_to_shared;
		DROP TABLE IF EXISTS auth_credential_block_mirror_guard;
		UPDATE auth_schema_version SET version = 6 WHERE id = 1;
	`);
}

describe("AuthStorage credential block persistence", () => {
	let dir: TempDir;
	let dbPath: string;
	const connections = new Set<{ close(): void }>();
	const localOptions = { usageProviderResolver: () => undefined, rankingStrategyResolver: () => undefined };

	beforeEach(async () => {
		dir = await TempDir.create();
		dbPath = dir.join("agent.db");
	});
	afterEach(async () => {
		for (const connection of connections) connection.close();
		connections.clear();
		await dir?.remove();
	});

	async function openStore(provider = PROVIDER, ...suffixes: string[]): Promise<SqliteAuthCredentialStore> {
		const store = await SqliteAuthCredentialStore.open(dbPath);
		connections.add(store);
		for (const suffix of suffixes) await store.saveOAuth(provider, oauthCredential(suffix));
		return store;
	}

	async function openAuth(store: SqliteAuthCredentialStore, options?: AuthStorageOptions): Promise<AuthStorage> {
		const auth = new AuthStorage(store, options);
		connections.delete(store);
		connections.add(auth);
		await auth.credentials.reload();
		return auth;
	}

	function close(connection: { close(): void }): void {
		connections.delete(connection);
		connection.close();
	}

	function block(
		credentialId: number,
		blockScope: string,
		blockedUntilMs = FUTURE_BLOCK_MS,
		providerKey = PROVIDER_KEY,
	) {
		return { credentialId, providerKey, blockScope, blockedUntilMs };
	}

	it("honors scoped and unscoped blocks after restart", async () => {
		const store = await openStore(PROVIDER, "1", "2", "3");
		const [first, second] = store.listAuthCredentials(PROVIDER);
		const auth = await openAuth(store);
		auth.blocks.upsert(block(first.id, "tier:fable"));
		auth.blocks.upsert(block(second.id, ""));
		close(auth);
		const reopened = await openAuth(await openStore());
		expect(await reopened.keys.get(PROVIDER, "session-3", { modelId: "claude-fable-5" })).toBe("access-3");
	});

	it("keeps the later expiry when upserting a shorter block for the same key", async () => {
		const store = await openStore(PROVIDER, "1");
		const [row] = store.listAuthCredentials(PROVIDER);
		const auth = await openAuth(store);
		const longer = FUTURE_BLOCK_MS + 60_000;
		auth.blocks.upsert(block(row.id, "tier:fable", longer));
		auth.blocks.upsert(block(row.id, "tier:fable"));
		// Same-deadline refreshes are observable through the SQLite write timestamp (#4980).
		expect(auth.blocks.list([row.id])).toEqual([
			currentBlock(row.id, PROVIDER_KEY, "tier:fable", longer, expect.any(Number)),
		]);
	});

	it.each([false, true])("retires a cleared in-memory mirror even when the sibling reblocks (%p)", async reinsert => {
		const storeA = await openStore(PROVIDER, "1");
		const [row] = storeA.listAuthCredentials(PROVIDER);
		const storeB = await openStore();
		const a = await openAuth(storeA, localOptions);
		const short = { credentialId: row.id, retryAfterMs: 60_000, providerTimed: true };
		await a.limits.markReached(PROVIDER, "a", { ...short, retryAfterMs: 3 * 24 * 3_600_000 });

		storeB.deleteCredentialBlock(row.id, PROVIDER_KEY, "");
		if (reinsert) await (await openAuth(storeB, localOptions)).limits.markReached(PROVIDER, "b", short);

		const result = await a.limits.markReached(PROVIDER, "a", short);
		const threshold = Date.now() + 120_000;
		expect(result.blockedUntilMs).toBeLessThan(threshold);
		expect(storeA.getCredentialBlock(row.id, PROVIDER_KEY, "")).toBeLessThan(threshold);
	});

	it("keeps an explicit session pin after hundreds of newer sessions evict its in-memory entry", async () => {
		const store = await openStore(PROVIDER, "1", "2");
		const [first, second] = store.listAuthCredentials(PROVIDER);
		const auth = await openAuth(store, localOptions);
		expect(auth.sessions.pin(PROVIDER, "pinned-session", second.id)).toBe(true);
		for (let i = 0; i < 300; i++) expect(auth.sessions.pin(PROVIDER, `filler-${i}`, first.id)).toBe(true);
		expect(await auth.keys.get(PROVIDER, "pinned-session")).toBe("access-2");
	});

	it("omits expired blocks and bumps credential generation on scoped and bulk deletes", async () => {
		const store = await openStore(PROVIDER, "1");
		const [row] = store.listAuthCredentials(PROVIDER);
		const auth = await openAuth(store);
		const live = block(row.id, "tier:fable");
		auth.blocks.upsert(live);
		auth.blocks.upsert(block(row.id, "", EXPIRED_BLOCK_MS));
		expect(auth.blocks.list([row.id])).toEqual([{ ...live, updatedAtMs: expect.any(Number) }]);

		for (const all of [false, true]) {
			const generation = auth.credentials.generation;
			if (all) auth.blocks.deleteAll(row.id);
			else auth.blocks.delete(row.id, PROVIDER_KEY, "tier:fable");
			expect(auth.blocks.list([row.id])).toEqual([]);
			expect(auth.credentials.generation).toBe(generation + 1);
			if (!all) auth.blocks.upsert(live);
		}
	});

	it("keeps a block attached to the same credential row when a sibling is disabled", async () => {
		const store = await openStore(PROVIDER, "1", "2", "3");
		const [first, second] = store.listAuthCredentials(PROVIDER);
		const auth = await openAuth(store);
		auth.blocks.upsert(block(second.id, ""));
		close(auth);

		const disabling = await openStore();
		await disabling.deleteAuthCredential(first.id, "disabled for test");
		close(disabling);
		const reopened = await openAuth(await openStore());
		expect(await reopened.keys.get(PROVIDER, "a")).toBe("access-3");
	});

	it("migrates v6 Codex shared blocks to meter rows while retaining a legacy mirror", async () => {
		const setupStore = await openStore(CODEX_PROVIDER, "codex");
		await setupStore.saveOAuth(PROVIDER, oauthCredential("anthropic"));
		const [codexRow] = setupStore.listAuthCredentials(CODEX_PROVIDER);
		const [anthropicRow] = setupStore.listAuthCredentials(PROVIDER);
		close(setupStore);
		if (!codexRow || !anthropicRow) throw new Error("expected credential rows");

		const sharedExpiryMs = FUTURE_BLOCK_MS + 60_000;
		const chatExpiryMs = FUTURE_BLOCK_MS + 120_000;
		const sparkExpiryMs = FUTURE_BLOCK_MS;
		const sharedUpdatedAt = LEGACY_TIMESTAMP;
		const chatUpdatedAt = LEGACY_TIMESTAMP - 100;
		const sparkUpdatedAt = LEGACY_TIMESTAMP + 100;
		using db = new Database(dbPath);
		prepareV6BlockSchema(db);
		const insert = db.prepare(
			"INSERT INTO auth_credential_blocks (credential_id, provider_key, block_scope, blocked_until_ms, updated_at) VALUES (?, ?, ?, ?, ?)",
		);
		insert.run(codexRow.id, CODEX_PROVIDER_KEY, "shared", sharedExpiryMs, sharedUpdatedAt);
		insert.run(codexRow.id, CODEX_PROVIDER_KEY, "chat", chatExpiryMs, chatUpdatedAt);
		insert.run(codexRow.id, CODEX_PROVIDER_KEY, "spark", sparkExpiryMs, sparkUpdatedAt);
		insert.run(anthropicRow.id, PROVIDER_KEY, "shared", FUTURE_BLOCK_MS, LEGACY_TIMESTAMP);
		insert.finalize();

		const preMigrationRows = [
			blockRow(codexRow.id, CODEX_PROVIDER_KEY, "chat", chatExpiryMs, chatUpdatedAt),
			blockRow(codexRow.id, CODEX_PROVIDER_KEY, "shared", sharedExpiryMs, sharedUpdatedAt),
			blockRow(codexRow.id, CODEX_PROVIDER_KEY, "spark", sparkExpiryMs, sparkUpdatedAt),
			blockRow(anthropicRow.id, PROVIDER_KEY, "shared", FUTURE_BLOCK_MS, LEGACY_TIMESTAMP),
		];
		using failureDb = new Database(dbPath);
		failureDb.run(`
			CREATE TRIGGER fail_auth_schema_v7_version_write
			BEFORE INSERT ON auth_schema_version
			WHEN NEW.version = 7
			BEGIN
				SELECT RAISE(ABORT, 'forced v7 version write failure');
			END;
		`);

		await expect(SqliteAuthCredentialStore.open(dbPath)).rejects.toThrow("forced v7 version write failure");
		expect(readCredentialBlockRows(dbPath)).toEqual(preMigrationRows);
		expect(readAuthSchemaVersion(dbPath)).toBe(6);

		using cleanupDb = new Database(dbPath);
		cleanupDb.run("DROP TRIGGER fail_auth_schema_v7_version_write");

		const expectedRows = [
			blockRow(codexRow.id, CODEX_PROVIDER_KEY, "chat", chatExpiryMs, sharedUpdatedAt),
			blockRow(codexRow.id, CODEX_PROVIDER_KEY, "shared", chatExpiryMs, sparkUpdatedAt),
			blockRow(codexRow.id, CODEX_PROVIDER_KEY, "spark", sharedExpiryMs, sparkUpdatedAt),
			blockRow(anthropicRow.id, PROVIDER_KEY, "shared", FUTURE_BLOCK_MS, LEGACY_TIMESTAMP),
		];

		const firstReopen = await openStore();
		expect(firstReopen.listCredentialBlocks([codexRow.id])).toEqual([
			currentBlock(codexRow.id, CODEX_PROVIDER_KEY, "chat", chatExpiryMs, sharedUpdatedAt * 1000),
			currentBlock(codexRow.id, CODEX_PROVIDER_KEY, "spark", sharedExpiryMs, sparkUpdatedAt * 1000),
		]);
		expect(firstReopen.getCredentialBlock(codexRow.id, CODEX_PROVIDER_KEY, "shared")).toBeUndefined();
		close(firstReopen);
		expect(readCredentialBlockRows(dbPath)).toEqual(expectedRows);
		expect(readLegacyCodexSharedBlock(dbPath, codexRow.id)?.blocked_until_ms).toBe(chatExpiryMs);
		expect(readAuthSchemaVersion(dbPath)).toBe(9);

		const secondReopen = await openStore();
		close(secondReopen);
		expect(readCredentialBlockRows(dbPath)).toEqual(expectedRows);
		expect(readAuthSchemaVersion(dbPath)).toBe(9);
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	});

	it("upgrades a real v8 file: keeps a manual block, adds reason and by, and keeps attribution on a repeat block", async () => {
		const setupStore = await SqliteAuthCredentialStore.open(dbPath);
		await setupStore.saveOAuth(PROVIDER, oauthCredential("upgrade"));
		const [row] = setupStore.listAuthCredentials(PROVIDER);
		setupStore.close();
		if (!row) throw new Error("expected credential row");

		// Rebuild the block table in its v8 shape: no reason or by column, and no triggers.
		const db = new Database(dbPath);
		try {
			for (const { name } of db
				.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'auth_credential_blocks'")
				.all() as Array<{ name: string }>) {
				db.run(`DROP TRIGGER IF EXISTS "${name}"`);
			}
			db.run(`
				DROP TABLE auth_credential_blocks;
				CREATE TABLE auth_credential_blocks (
					credential_id INTEGER NOT NULL,
					provider_key TEXT NOT NULL,
					block_scope TEXT NOT NULL DEFAULT '',
					blocked_until_ms INTEGER NOT NULL,
					updated_at INTEGER NOT NULL,
					PRIMARY KEY (credential_id, provider_key, block_scope)
				);
				UPDATE auth_schema_version SET version = 8 WHERE id = 1;
			`);
			db.run(
				"INSERT INTO auth_credential_blocks (credential_id, provider_key, block_scope, blocked_until_ms, updated_at) VALUES (?, ?, ?, ?, ?)",
				[row.id, PROVIDER_KEY, "manual", FUTURE_BLOCK_MS, LEGACY_TIMESTAMP],
			);
		} finally {
			db.close();
		}
		expect(readAuthSchemaVersion(dbPath)).toBe(8);

		const upgraded = await SqliteAuthCredentialStore.open(dbPath);
		try {
			expect(readAuthSchemaVersion(dbPath)).toBe(9);
			// The pre-upgrade row survives the migration with no attribution.
			expect(upgraded.listCredentialBlocks([row.id])).toEqual([
				{
					credentialId: row.id,
					providerKey: PROVIDER_KEY,
					blockScope: "manual",
					blockedUntilMs: FUTURE_BLOCK_MS,
					updatedAtMs: LEGACY_TIMESTAMP * 1000,
				},
			]);

			// A block with attribution stores it.
			upgraded.upsertCredentialBlock({
				credentialId: row.id,
				providerKey: PROVIDER_KEY,
				blockScope: "manual",
				blockedUntilMs: FUTURE_BLOCK_MS,
				reason: "upgrade hold",
				by: "matt",
			});
			expect(upgraded.listCredentialBlocks([row.id])[0]).toEqual(
				expect.objectContaining({ reason: "upgrade hold", by: "matt" }),
			);

			// A repeat block without attribution keeps the stored reason and caller.
			upgraded.upsertCredentialBlock({
				credentialId: row.id,
				providerKey: PROVIDER_KEY,
				blockScope: "manual",
				blockedUntilMs: FUTURE_BLOCK_MS,
			});
			expect(upgraded.listCredentialBlocks([row.id])[0]).toEqual(
				expect.objectContaining({ reason: "upgrade hold", by: "matt" }),
			);
		} finally {
			upgraded.close();
		}
=======
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	});

	it("mirrors a legacy Codex shared insert into meter rows while hiding shared from current APIs", async () => {
		const store = await openStore(CODEX_PROVIDER, "late");
		const [row] = store.listAuthCredentials(CODEX_PROVIDER);
		const blockedUntilMs = FUTURE_BLOCK_MS + 60_000;
		using db = new Database(dbPath);
		db.prepare(
			"INSERT INTO auth_credential_blocks (credential_id, provider_key, block_scope, blocked_until_ms, updated_at) VALUES (?, ?, ?, ?, ?)",
		).run(row.id, CODEX_PROVIDER_KEY, "shared", blockedUntilMs, LEGACY_TIMESTAMP);

		expect(readLegacyCodexSharedBlock(dbPath, row.id)).toEqual({
			blocked_until_ms: blockedUntilMs,
			updated_at: LEGACY_TIMESTAMP,
		});
		expect(store.getCredentialBlock(row.id, CODEX_PROVIDER_KEY, "chat")).toBe(blockedUntilMs);
		expect(store.getCredentialBlock(row.id, CODEX_PROVIDER_KEY, "shared")).toBeUndefined();
		expect(store.listCredentialBlocks([row.id]).map(block => block.blockScope)).toEqual(["chat", "spark"]);
		// The bulk read behind `blocks.blockedUntil` hides the legacy row exactly like the point reads.
		expect(store.getCredentialBlockScopes(row.id, CODEX_PROVIDER_KEY)).toEqual(
			new Map([
				["chat", blockedUntilMs],
				["spark", blockedUntilMs],
			]),
		);
		expect(readCredentialBlockRows(dbPath)).toEqual([
			blockRow(row.id, CODEX_PROVIDER_KEY, "chat", blockedUntilMs, LEGACY_TIMESTAMP),
			blockRow(row.id, CODEX_PROVIDER_KEY, "shared", blockedUntilMs, LEGACY_TIMESTAMP),
			blockRow(row.id, CODEX_PROVIDER_KEY, "spark", blockedUntilMs, LEGACY_TIMESTAMP),
		]);
		close(store);
	});

	it("mirrors a late legacy Codex upsert before calculating scoped reconciliation", async () => {
		const store = await openStore(CODEX_PROVIDER, "late-reconcile");
		const [row] = store.listAuthCredentials(CODEX_PROVIDER);
		const insertedAtMs = Date.now();
		const insertedAtSec = Math.floor(insertedAtMs / 1000);
		const blockedUntilMs = FUTURE_BLOCK_MS + 60_000;
		using db = new Database(dbPath);
		db.prepare(
			"INSERT INTO auth_credential_blocks (credential_id, provider_key, block_scope, blocked_until_ms, updated_at) VALUES (?, ?, ?, ?, ?)",
		).run(row.id, CODEX_PROVIDER_KEY, "shared", blockedUntilMs, insertedAtSec);

		store.deleteCredentialBlock(row.id, CODEX_PROVIDER_KEY, "chat");
		expect(store.listCredentialBlocks([row.id]).map(block => block.blockScope)).toEqual(["spark"]);
		expect(readLegacyCodexSharedBlock(dbPath, row.id)?.blocked_until_ms).toBe(blockedUntilMs);

		using legacyWriter = new Database(dbPath);
		legacyWriter
			.prepare(
				`INSERT INTO auth_credential_blocks (
					credential_id,
					provider_key,
					block_scope,
					blocked_until_ms,
					updated_at
				)
				VALUES (?, ?, ?, ?, ?)
				ON CONFLICT(credential_id, provider_key, block_scope) DO UPDATE SET
					blocked_until_ms = MAX(blocked_until_ms, excluded.blocked_until_ms),
					updated_at = excluded.updated_at`,
			)
			.run(row.id, CODEX_PROVIDER_KEY, "shared", blockedUntilMs, insertedAtSec + 1);

		const reconcileAfterMs = store.getCredentialBlockReconcileAfter(row.id, CODEX_PROVIDER_KEY, "chat");
		expect(reconcileAfterMs).toBeGreaterThan(insertedAtMs);
		expect(reconcileAfterMs).toBeLessThan(blockedUntilMs);
		expect(store.listCredentialBlocks([row.id]).map(block => block.blockScope)).toEqual(["chat", "spark"]);
		expect(readCredentialBlockRows(dbPath).map(block => block.block_scope)).toEqual(["chat", "shared", "spark"]);
		close(store);
	});

	it("keeps steady-state Codex block reads read-only while another connection owns the writer lock", async () => {
		const store = await openStore(CODEX_PROVIDER, "read-only");
		const [row] = store.listAuthCredentials(CODEX_PROVIDER);
		const blockedUntilMs = FUTURE_BLOCK_MS + 60_000;
		store.upsertCredentialBlock(block(row.id, "chat", blockedUntilMs, CODEX_PROVIDER_KEY));
		expect(readLegacyCodexSharedBlock(dbPath, row.id)?.blocked_until_ms).toBe(blockedUntilMs);

		const writer = new Database(dbPath);
		let writerLocked = false;
		try {
			writer.run("BEGIN IMMEDIATE");
			writerLocked = true;

			expect(store.getCredentialBlock(row.id, CODEX_PROVIDER_KEY, "chat")).toBe(blockedUntilMs);
			expect(store.getCredentialBlock(row.id, CODEX_PROVIDER_KEY, "shared")).toBeUndefined();
			const reconcileAfterMs = store.getCredentialBlockReconcileAfter(row.id, CODEX_PROVIDER_KEY, "chat");
			expect(reconcileAfterMs).toBeGreaterThan(Date.now());
			expect(reconcileAfterMs).toBeLessThan(blockedUntilMs);
		} finally {
			if (writerLocked) writer.run("ROLLBACK");
			writer.close();
			close(store);
		}
	});

	it("answers block reads when the expired-row sweep finds the writer lock held", async () => {
		const seed = await openStore(PROVIDER, "busy");
		const [row] = seed.listAuthCredentials(PROVIDER);
		seed.upsertCredentialBlock(block(row.id, "", FUTURE_BLOCK_MS, PROVIDER_KEY));
		close(seed);

		// A fresh store sweeps on its first block read; the held lock makes that sweep fail busy.
		const store = await openStore();
		const writer = new Database(dbPath);
		let writerLocked = false;
		try {
			writer.run("PRAGMA busy_timeout = 0");
			writer.run("BEGIN IMMEDIATE");
			writerLocked = true;

			expect(store.getCredentialBlockScopes(row.id, PROVIDER_KEY)).toEqual(new Map([["", FUTURE_BLOCK_MS]]));
			expect(store.listCredentialBlocks([row.id]).map(block => block.blockedUntilMs)).toEqual([FUTURE_BLOCK_MS]);
		} finally {
			if (writerLocked) writer.run("ROLLBACK");
			writer.close();
			close(store);
		}
	});

	it("persists a Codex shared upsert as meter rows plus a hidden compatibility mirror", async () => {
		const store = await openStore(CODEX_PROVIDER, "upsert");
		const [row] = store.listAuthCredentials(CODEX_PROVIDER);
		const blockedUntilMs = FUTURE_BLOCK_MS + 60_000;

		store.upsertCredentialBlock(block(row.id, "shared", blockedUntilMs, CODEX_PROVIDER_KEY));
		store.upsertCredentialBlock(block(row.id, "shared", FUTURE_BLOCK_MS, CODEX_PROVIDER_KEY));

		expect(store.listCredentialBlocks([row.id])).toEqual([
			currentBlock(row.id, CODEX_PROVIDER_KEY, "chat", blockedUntilMs, expect.any(Number)),
			currentBlock(row.id, CODEX_PROVIDER_KEY, "spark", blockedUntilMs, expect.any(Number)),
		]);
		expect(readLegacyCodexSharedBlock(dbPath, row.id)?.blocked_until_ms).toBe(blockedUntilMs);
		expect(readCredentialBlockRows(dbPath).map(block => block.block_scope)).toEqual(["chat", "shared", "spark"]);
		close(store);
	});

	it("recomputes and removes the legacy mirror as meter blocks are deleted", async () => {
		const store = await openStore(CODEX_PROVIDER, "delete-mirror");
		const [row] = store.listAuthCredentials(CODEX_PROVIDER);
		const chatBlockedUntilMs = FUTURE_BLOCK_MS + 120_000;
		const sparkBlockedUntilMs = FUTURE_BLOCK_MS + 60_000;

		store.upsertCredentialBlock(block(row.id, "chat", chatBlockedUntilMs, CODEX_PROVIDER_KEY));
		store.upsertCredentialBlock(block(row.id, "spark", sparkBlockedUntilMs, CODEX_PROVIDER_KEY));

		expect(readLegacyCodexSharedBlock(dbPath, row.id)?.blocked_until_ms).toBe(chatBlockedUntilMs);
		store.deleteCredentialBlock(row.id, CODEX_PROVIDER_KEY, "chat");
		expect(store.listCredentialBlocks([row.id])).toEqual([
			currentBlock(row.id, CODEX_PROVIDER_KEY, "spark", sparkBlockedUntilMs, expect.any(Number)),
		]);
		expect(readLegacyCodexSharedBlock(dbPath, row.id)?.blocked_until_ms).toBe(sparkBlockedUntilMs);

		store.deleteCredentialBlock(row.id, CODEX_PROVIDER_KEY, "spark");
		expect(store.listCredentialBlocks([row.id])).toEqual([]);
		expect(readLegacyCodexSharedBlock(dbPath, row.id)).toBeUndefined();
		expect(readCredentialBlockRows(dbPath)).toEqual([]);
		close(store);
	});

	it("keeps current bulk deletes and legacy shared deletes synchronized", async () => {
		const store = await openStore(CODEX_PROVIDER, "delete-compatible");
		const [row] = store.listAuthCredentials(CODEX_PROVIDER);
		const upsertMeterBlocks = (): void => {
			for (const blockScope of ["chat", "spark"]) {
				store.upsertCredentialBlock({
					credentialId: row.id,
					providerKey: CODEX_PROVIDER_KEY,
					blockScope,
					blockedUntilMs: FUTURE_BLOCK_MS,
				});
			}
		};

		upsertMeterBlocks();
		store.deleteCredentialBlocks(row.id);
		expect(readCredentialBlockRows(dbPath)).toEqual([]);

		upsertMeterBlocks();
		using legacyWriter = new Database(dbPath);
		legacyWriter
			.prepare(
				"DELETE FROM auth_credential_blocks WHERE credential_id = ? AND provider_key = ? AND block_scope = 'shared'",
			)
			.run(row.id, CODEX_PROVIDER_KEY);
		expect(store.listCredentialBlocks([row.id])).toEqual([]);
		expect(readCredentialBlockRows(dbPath)).toEqual([]);
		close(store);
	});

	it("backfills refresh leases for a v5 auth database", async () => {
		const legacyDb = new Database(dbPath);
		createLegacyCredentialSchema(legacyDb, 5, { modernDefaults: true });
		legacyDb.close();

		const migratedStore = await openStore();
		try {
			const expiresAtMs = Date.now() + 3_600_000;
			expect(migratedStore.tryAcquireCredentialRefreshLease(1, "test-owner", expiresAtMs)).toBe(true);
			expect(migratedStore.getCredentialRefreshLeaseExpiresAt(1)).toBe(expiresAtMs);
			expect(readAuthSchemaVersion(dbPath)).toBe(9);
		} finally {
			close(migratedStore);
		}
	});

	it("migrates a v4 auth database to the current version without dropping credential rows", async () => {
		const legacyDb = new Database(dbPath);
		createLegacyCredentialSchema(legacyDb, 4, { modernDefaults: true });
		legacyDb
			.prepare(
				"INSERT INTO auth_credentials (provider, credential_type, data, disabled_cause, identity_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
			)
			.run(
				PROVIDER,
				"oauth",
				JSON.stringify({
					access: "legacy-access",
					refresh: "legacy-refresh",
					expires: Date.now() + 3_600_000,
					accountId: "legacy-account",
					email: "legacy@example.com",
				}),
				null,
				"email:legacy@example.com",
				LEGACY_TIMESTAMP,
				LEGACY_TIMESTAMP,
			);
		legacyDb.close();

		const migratedStore = await openStore();
		try {
			const rows = migratedStore.listAuthCredentials(PROVIDER);
			expect(rows).toHaveLength(1);
			expect(rows[0]!.credential).toMatchObject({ type: "oauth", access: "legacy-access" });
			expect(readAuthSchemaVersion(dbPath)).toBe(9);
			expect(tableExists(dbPath, "auth_credential_blocks")).toBe(true);
		} finally {
			close(migratedStore);
		}
	});

	it("keeps a manual block out of plain selection until its deadline", async () => {
		const store = await SqliteAuthCredentialStore.open(dbPath);
		await store.saveOAuth(PROVIDER, oauthCredential("1"));
		await store.saveOAuth(PROVIDER, oauthCredential("2"));
		const rows = store.listAuthCredentials(PROVIDER);
		const storage = new AuthStorage(store);
		await storage.credentials.reload();
		try {
			const row = rows[0];
			if (!row) throw new Error("expected credential row");
			storage.blocks.upsert({
				credentialId: row.id,
				providerKey: PROVIDER_KEY,
				blockScope: "manual",
				blockedUntilMs: FUTURE_BLOCK_MS,
			});
			// A plain request names no scope, so only protected scopes can keep row 1 out.
			expect(await storage.keys.get(PROVIDER, "plain-manual")).toBe("access-2");
		} finally {
			storage.close();
		}
	});

	it("lifts a manual block at blockedUntilMs on the real clock", async () => {
		const store = await SqliteAuthCredentialStore.open(dbPath);
		await store.saveOAuth(PROVIDER, oauthCredential("1"));
		await store.saveOAuth(PROVIDER, oauthCredential("2"));
		const [row] = store.listAuthCredentials(PROVIDER);
		if (!row) throw new Error("expected credential row");
		const storage = new AuthStorage(store);
		await storage.credentials.reload();
		const blockedUntilMs = Date.now() + 10 * 60_000;
		const realNow = Date.now;
		try {
			storage.blocks.upsert({
				credentialId: row.id,
				providerKey: PROVIDER_KEY,
				blockScope: "manual",
				blockedUntilMs,
			});
			// Before the deadline the only account stays out of plain selection; at the deadline it is back.
			Date.now = () => blockedUntilMs - 1;
			expect(await storage.keys.get(PROVIDER, "manual-before")).toBe("access-2");
			Date.now = () => blockedUntilMs;
			expect(await storage.keys.get(PROVIDER, "manual-at")).toBe("access-1");
		} finally {
			Date.now = realNow;
			storage.close();
		}
	});

	it("control: a non-protected scope is not kept by a plain request", async () => {
		// Proves the manual selection test can fail: a scope the request does not name is not checked.
		const store = await SqliteAuthCredentialStore.open(dbPath);
		await store.saveOAuth(PROVIDER, oauthCredential("1"));
		await store.saveOAuth(PROVIDER, oauthCredential("2"));
		const rows = store.listAuthCredentials(PROVIDER);
		const storage = new AuthStorage(store);
		await storage.credentials.reload();
		try {
			const row = rows[0];
			if (!row) throw new Error("expected credential row");
			storage.blocks.upsert({
				credentialId: row.id,
				providerKey: PROVIDER_KEY,
				blockScope: "tier:fable",
				blockedUntilMs: FUTURE_BLOCK_MS,
			});
			expect(await storage.keys.get(PROVIDER, "plain-tier")).toBe("access-1");
		} finally {
			storage.close();
		}
	});
});
