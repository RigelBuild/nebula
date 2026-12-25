<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import { describe, expect, it, spyOn } from "bun:test";
=======
import type { FileSink } from "bun";
import { describe, expect, it } from "bun:test";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { Process } from "@oh-my-pi/pi-natives";
import { AbortError, type ChildProcess, exec, spawn } from "@oh-my-pi/pi-utils/ptree";

const BLOCK_FOREVER = `${JSON.stringify(process.execPath)} -e 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)'`;
const IDLE = [process.execPath, "-e", "console.log('ready'); setInterval(() => {}, 1000)"];
const onWindows = process.platform === "win32";

async function nextTurn(): Promise<void> {
	const { promise, resolve } = Promise.withResolvers<void>();
	setImmediate(resolve);
	await promise;
}

/** Runs `fn` and one more turn, asserts no rejection went unhandled meanwhile, and returns `fn`'s result. */
async function expectNoUnhandledRejection<T>(fn: () => Promise<T>): Promise<T> {
	const unhandled: unknown[] = [];
	const onUnhandled = (err: unknown) => unhandled.push(err);
	process.on("unhandledRejection", onUnhandled);
	try {
		const result = await fn();
		await nextTurn();
		expect(unhandled).toEqual([]);
		return result;
	} finally {
		process.off("unhandledRejection", onUnhandled);
	}
}

/**
 * Spawns `/bin/sh -c "<blocker> & echo $! > pid; <tail>"` so a descendant holds the pipes past the root's exit, runs
 * `body` with the child and (once readable) the orphan, then kills the orphan and settles `body`'s pending work.
 */
async function withPipeHoldingOrphan(
	tail: string,
	options: { detached?: boolean; stdin?: "pipe"; blockerStderr?: boolean },
	body: (child: ChildProcess, controller: AbortController, orphan: () => Promise<Process>) => Promise<void>,
): Promise<void> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-utils-abort-"));
	const pidFile = path.join(dir, "pid");
	const controller = new AbortController();
	const blocker = options.blockerStderr ? BLOCK_FOREVER : `${BLOCK_FOREVER} 2>/dev/null`;
	using child = spawn(["/bin/sh", "-c", `${blocker} & echo $! > '${pidFile}'; ${tail}`], {
		detached: options.detached,
		stdin: options.stdin,
		signal: controller.signal,
	});
	let orphan: Process | null = null;
	try {
		await body(child, controller, async () => {
			orphan = Process.fromPid(Number.parseInt(await Bun.file(pidFile).text(), 10));
			if (!orphan) throw new Error("the fixture must expose its pipe-holding descendant");
			return orphan;
		});
	} finally {
		const held = orphan as Process | null;
		if (held) {
			held.killTree(9);
			await held.waitForExit();
		}
		await fs.rm(dir, { recursive: true, force: true });
	}
}

describe("ptree signal abort handling", () => {
	it.skipIf(process.platform === "win32")("publishes the kill reason before the process exits", async () => {
		using child = spawn(["sleep", "30"]);
		const reason = new AbortError("cancelled", "");
		try {
			child.kill(reason, 1_000);
			expect(child.exitCode).toBeNull();
			expect(child.exitReason).toBe(reason);
		} finally {
			await child.exited.catch(() => {});
		}
	});

	it("does not trigger unhandledRejection when spawned with a pre-aborted signal", async () => {
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		const unhandled: unknown[] = [];
		const onUnhandled = (err: unknown) => {
			unhandled.push(err);
		};
		process.on("unhandledRejection", onUnhandled);

		try {
			const signal = AbortSignal.abort(new Error("pre-aborted"));
			using child = spawn([process.execPath, "-e", "setInterval(() => {}, 1000)"], { signal });
=======
		using child = spawn(IDLE, { signal: AbortSignal.abort(new Error("pre-aborted")) });
		await expectNoUnhandledRejection(async () => {
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
			await child.nothrow().text();
			await child.proc.exited;
		});
		expect(child.exitReason).toBeInstanceOf(AbortError);
	});

	it("does not trigger unhandledRejection when exec is called with an aborted signal and allowAbort", async () => {
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		const unhandled: unknown[] = [];
		const onUnhandled = (err: unknown) => {
			unhandled.push(err);
		};
		process.on("unhandledRejection", onUnhandled);

		try {
			const signal = AbortSignal.abort(new Error("pre-aborted"));
			const result = await exec([process.execPath, "-e", "setInterval(() => {}, 1000)"], {
				signal,
				allowAbort: true,
			});

			const nextTurn = Promise.withResolvers<void>();
			setImmediate(nextTurn.resolve);
			await nextTurn.promise;

			expect(result.ok).toBe(false);
			expect(result.exitError).toBeInstanceOf(AbortError);
			expect(unhandled.length).toBe(0);
		} finally {
			process.off("unhandledRejection", onUnhandled);
		}
	});

	it("does not trigger unhandledRejection when signal aborts mid-execution", async () => {
		const unhandled: unknown[] = [];
		const onUnhandled = (err: unknown) => {
			unhandled.push(err);
		};
		process.on("unhandledRejection", onUnhandled);

		try {
			const controller = new AbortController();
			using child = spawn([process.execPath, "-e", "setInterval(() => {}, 1000)"], {
				signal: controller.signal,
			});
=======
		const result = await expectNoUnhandledRejection(() =>
			exec(IDLE, { signal: AbortSignal.abort(new Error("pre-aborted")), allowAbort: true }),
		);
		expect(result.ok).toBe(false);
		expect(result.exitError).toBeInstanceOf(AbortError);
	});

	it("does not trigger unhandledRejection when signal aborts mid-execution", async () => {
		const controller = new AbortController();
		using child = spawn(IDLE, { signal: controller.signal });
		await expectNoUnhandledRejection(async () => {
			// A child that never started would pass the checks too, so read its first line before aborting.
			const reader = child.stdout.getReader();
			expect(new TextDecoder().decode((await reader.read()).value)).toContain("ready");
			reader.releaseLock();
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
			controller.abort(new Error("aborted mid-run"));
			await child.nothrow().text();
			await child.proc.exited;
		});
		expect(child.exitReason).toBeInstanceOf(AbortError);
	});

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	it("preserves buffered output when abort occurs after exit", async () => {
		const controller = new AbortController();
		using child = spawn([process.execPath, "-e", "console.log('token')"], { signal: controller.signal });
		await child.exited;
		await new Promise<void>(resolve => setImmediate(resolve));
		controller.abort();
		const result = await child.wait();
		expect(result.stdout).toBe("token\n");
		expect(result.exitCode).toBe(0);
		expect(result.exitError).toBeUndefined();
	});

	it("detaches and re-arms its abort listener around output reads", async () => {
		const controller = new AbortController();
		const add = spyOn(controller.signal, "addEventListener");
		const remove = spyOn(controller.signal, "removeEventListener");
		using child = spawn([process.execPath, "-e", "console.log('token')"], { signal: controller.signal });
		await child.exited;
		await new Promise<void>(resolve => setImmediate(resolve));
		expect(add).toHaveBeenCalledTimes(1);
		expect(remove).toHaveBeenCalledTimes(1);
		const result = child.wait();
		expect(add).toHaveBeenCalledTimes(2);
		expect((await result).stdout).toBe("token\n");
		expect(remove).toHaveBeenCalledTimes(2);
		add.mockRestore();
		remove.mockRestore();
	});

	it.skipIf(process.platform === "win32").each([false, true])(
=======
	// Collection starts only after root exit and stderr EOF detached the signal listener, so the read must re-arm
	// cancellation for inherited pipes; without a detached group, reader cutoff alone must release wait().
	it.skipIf(onWindows).each([false, true])(
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		"aborts a read started after the root exits (detached: %s)",
		async detached => {
			await withPipeHoldingOrphan("echo token", { detached }, async (child, controller, orphan) => {
				await child.exited;
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
				orphan = Process.fromPid(Number.parseInt(await Bun.file(pidFile).text(), 10));
				if (!orphan) throw new Error("the fixture must expose its pipe-holding descendant");
				const nextTurn = Promise.withResolvers<void>();
				setImmediate(nextTurn.resolve);
				await nextTurn.promise;

				// Start collection only after root exit and stderr EOF have detached
				// the signal listener. The read must re-arm cancellation for inherited pipes.
				// Without a detached group, reader cutoff alone must release wait().
				outcome = child.wait({ allowAbort: true });
				const kill = spyOn(child, "kill");
=======
				const descendant = await orphan();
				await nextTurn();
				const outcome = child.wait({ allowAbort: true });
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
				controller.abort("abort inherited output");
				if (!detached) expect(kill).not.toHaveBeenCalled();
				kill.mockRestore();
				expect(child.exitReason).toBeInstanceOf(AbortError);
				const result = await outcome;
				expect(result.exitError).toBeInstanceOf(AbortError);
				expect(result.stdout).toBe("token\n");
				if (detached)
					expect(await descendant.waitForExit(), "the detached descendant must be terminated").toBe(true);
			});
		},
	);

	it.skipIf(onWindows)(
		"aborts wait() when cancelled after root exit and stderr closure before wait() starts",
		async () => {
			await withPipeHoldingOrphan("echo token", { detached: true }, async (child, controller, orphan) => {
				await child.exited;
				const descendant = await orphan();
				await nextTurn();
				// Cancel while no pipe reader is active, then start wait().
				controller.abort("abort before wait starts");
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
				outcome = child.wait({ allowAbort: true });

				const result = await outcome;
				expect(child.exitReason).toBeInstanceOf(AbortError);
				expect(result.exitError).toBeInstanceOf(AbortError);
				expect(await orphan.waitForExit(), "the detached descendant must be terminated").toBe(true);
			} finally {
				if (orphan) {
					orphan.killTree(9);
					await orphan.waitForExit();
				}
				await outcome?.catch(() => {});
				await fs.rm(dir, { recursive: true, force: true });
			}
=======
				const outcome = child.wait({ allowAbort: true });
				expect(child.exitReason).toBeInstanceOf(AbortError);
				expect((await outcome).exitError).toBeInstanceOf(AbortError);
				expect(await descendant.waitForExit(), "the detached descendant must be terminated").toBe(true);
			});
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		},
	);

	it.skipIf(onWindows)("aborts a byte read started after the root exits", async () => {
		await withPipeHoldingOrphan("printf token", {}, async (child, controller, orphan) => {
			await child.exited;
			await orphan();
			await nextTurn();
			const outcome = child.bytes().then(
				() => undefined,
				(reason: unknown) => reason,
			);
			controller.abort("abort inherited byte output");
			expect(child.exitReason).toBeInstanceOf(AbortError);
			expect(await outcome).toBeInstanceOf(AbortError);
		});
	});
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	it.skipIf(process.platform === "win32")(
		"keeps abort armed across the root's exit while a read is open",
		async () => {
			const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-utils-abort-open-read-"));
			const pidFile = path.join(dir, "pid");
			const controller = new AbortController();
			// The root exits cleanly once its stdin closes; its descendant keeps stdout and stderr open, so no
			// later pipe event re-arms the signal after the root's exit.
			using child = spawn(["/bin/sh", "-c", `${BLOCK_FOREVER} & echo $! > '${pidFile}'; read _ || :`], {
				detached: true,
				signal: controller.signal,
				stdin: "pipe",
			});
			let orphan: Process | null = null;
			let outcome: Promise<ExecResult> | undefined;
			try {
=======

	// The root exits cleanly once its stdin closes; its descendant keeps stdout and stderr open, so no later pipe
	// event re-arms the signal after the root's exit.
	it.skipIf(onWindows)("keeps abort armed across the root's exit while a read is open", async () => {
		await withPipeHoldingOrphan(
			"read _ || :",
			{ detached: true, stdin: "pipe", blockerStderr: true },
			async (child, controller, orphan) => {
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
				// The read is open before the root exits, so the abort listener must stay attached through that exit.
				const outcome = child.wait({ allowAbort: true });
				(child.stdin as FileSink).end();
				expect(await child.exited).toBe(0);
				const descendant = await orphan();
				controller.abort("abort while a read is open");
				expect(child.exitReason).toBeInstanceOf(AbortError);
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c

				const result = await outcome;
				expect(result.exitError).toBeInstanceOf(AbortError);
				expect(await orphan.waitForExit(), "the detached descendant must be terminated").toBe(true);
			} finally {
				if (orphan) {
					orphan.killTree(9);
					await orphan.waitForExit();
				}
				await outcome?.catch(() => {});
				await fs.rm(dir, { recursive: true, force: true });
			}
		},
	);

	it.skipIf(process.platform === "win32")("aborts a pipe holder after an earlier graceful stop finishes", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-utils-abort-after-stop-"));
		const pidFile = path.join(dir, "pid");
		const controller = new AbortController();
		const holderScript =
			'const pidFile = process.argv[1]; await Bun.write(pidFile, String(process.pid)); process.stdout.write("ready\\n"); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)';
		using child = spawn(
			[
				"/bin/sh",
				"-c",
				`(trap "" TERM; exec ${JSON.stringify(process.execPath)} -e '${holderScript}' "$1") & trap 'exit 0' TERM; wait`,
				"sh",
				pidFile,
			],
			{ detached: true, signal: controller.signal },
		);
		let orphan: Process | null = null;
		let outcome: Promise<ExecResult> | undefined;
		try {
			const readyReader = child.stdout.getReader();
			const ready = await readyReader.read();
			readyReader.releaseLock();
			expect(ready.done).toBe(false);
			expect(new TextDecoder().decode(ready.value)).toContain("ready");
			orphan = Process.fromPid(Number.parseInt(await Bun.file(pidFile).text(), 10));
			if (!orphan) throw new Error("the fixture must expose its SIGTERM-ignoring descendant");
			outcome = child.wait({ allowAbort: true });

			// Force the direct-signal fallback. Its first graceful stop lets the root
			// exit cleanly but leaves the SIGTERM-ignoring descendant holding stdout.
			const lookup = spyOn(Process, "fromPid").mockReturnValue(null);
			try {
				child.kill(undefined, 1_000);
			} finally {
				lookup.mockRestore();
			}
			await child.exited;
			controller.abort("abort after graceful stop");
			expect(child.exitReason).toBeInstanceOf(AbortError);
			const result = await outcome;
			expect(result.exitError).toBeInstanceOf(AbortError);
			expect(await orphan.waitForExit(), "cancellation must start a fresh descendant cleanup").toBe(true);
		} finally {
			if (orphan) {
				orphan.killTree(9);
				await orphan.waitForExit();
			}
			await outcome?.catch(() => {});
			await fs.rm(dir, { recursive: true, force: true });
		}
=======
				expect((await outcome).exitError).toBeInstanceOf(AbortError);
				expect(await descendant.waitForExit(), "the detached descendant must be terminated").toBe(true);
			},
		);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	});
});
