/**
 * Bearer-token file helpers shared by the auth broker and auth gateway CLIs.
 */
import * as crypto from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import { isEnoent, withFileLock } from "@oh-my-pi/pi-utils";
import { replaceFileAtomically } from "../utils/atomic-file";
=======
import { isEnoent } from "@oh-my-pi/pi-utils";
import { withFileLock } from "@oh-my-pi/pi-utils/file-lock";
import { writeFileAtomically } from "../utils/atomic-file";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

/** Read a token file; `null` when it is missing or blank. */
export async function readTokenFile(file: string): Promise<string | null> {
	try {
		const raw = await fs.readFile(file, "utf8");
		const trimmed = raw.trim();
		return trimmed.length > 0 ? trimmed : null;
	} catch (err) {
		if (isEnoent(err)) return null;
		throw err;
	}
}

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
/** Replace the token at `file` atomically; the caller holds the file lock. */
async function publishTokenFile(file: string, token: string): Promise<void> {
	const temp = `${file}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
	try {
		await fs.writeFile(temp, token, { mode: 0o600 });
		try {
			await fs.chmod(temp, 0o600);
		} catch {
			// Best-effort (e.g. Windows).
		}
		await replaceFileAtomically(temp, file);
	} finally {
		await fs.rm(temp, { force: true });
	}
}

/**
 * Write a token file readable only by the current user. Writers share a
 * cross-process lock and replace the file atomically, so readers never see a partial token.
 */
export async function writeTokenFile(file: string, token: string): Promise<void> {
	await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
	await withFileLock(file, () => publishTokenFile(file, token));
}

/**
 * Read the token at `file`, or mint one. The missing-file check-and-mint runs
 * under the writers' lock, so concurrent first callers return one token. A read
 * that overlaps a rotation may return the pre-rotation token.
 */
export async function ensureTokenFile(file: string): Promise<string> {
	const existing = await readTokenFile(file);
	if (existing) return existing;
	await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
	return withFileLock(file, async () => {
		const winner = await readTokenFile(file);
		if (winner) return winner;
		const token = generateToken();
		await publishTokenFile(file, token);
		return token;
	});
}

=======
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
/** Generate a random URL-safe bearer token. */
function generateToken(): string {
	return crypto.randomBytes(32).toString("base64url");
}

/**
 * Run `fn` while holding the cross-process lock for the token `file`. The parent folder is created
 * first because the lock lives next to the file.
 */
async function withTokenFileLock<T>(file: string, fn: () => Promise<T>): Promise<T> {
	await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
	return withFileLock(file, fn);
}

/**
 * Read the token at `file`, creating it when missing. Creation runs under a cross-process lock, so
 * concurrent first runs agree on one token, and the file is replaced in one step, so a reader
 * without the lock never sees it blank or half-written.
 */
export async function ensureTokenFile(file: string): Promise<string> {
	const existing = await readTokenFile(file);
	if (existing) return existing;

	return withTokenFileLock(file, async () => {
		// Another process may have created the token while this one waited for the lock.
		const winner = await readTokenFile(file);
		if (winner) return winner;
		const token = generateToken();
		await writeFileAtomically(file, token);
		return token;
	});
}

/**
 * The `token [--regenerate] [--json]` verb both CLIs share: print the token at `file` (created when
 * missing), or write and print a fresh one with `regenerate`; `json` prints `{token, path}`.
 */
export async function printTokenFile(file: string, options: { regenerate?: boolean; json?: boolean }): Promise<void> {
	let token: string;
	if (options.regenerate) {
		token = generateToken();
		await withTokenFileLock(file, () => writeFileAtomically(file, token));
	} else {
		token = await ensureTokenFile(file);
	}
	process.stdout.write(options.json ? `${JSON.stringify({ token, path: file })}\n` : `${token}\n`);
}
