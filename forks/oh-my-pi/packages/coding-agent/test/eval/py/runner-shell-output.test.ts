import { describe, expect, it } from "bun:test";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { $which } from "@oh-my-pi/pi-utils";

interface RunnerFrame {
	type?: string;
	id?: string;
	data?: string;
	status?: string;
	evalue?: string;
}

const pythonPath = $which(Bun.env.PYTHON ?? "python3") ?? $which("python");
const runnerPath = path.resolve(import.meta.dir, "../../../src/eval/py/runner.py");
const repoRoot = path.resolve(import.meta.dir, "../../../../..");
const encoder = new TextEncoder();
=======
import { pythonPath, type RunnerFrame, spawnRunner, stdoutOf } from "../../helpers/codingagen-18";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a

/** Quote for the shell `!cmd` runs through: cmd.exe on Windows (shell=True), a POSIX shell elsewhere. */
function shellQuote(value: string): string {
	if (process.platform === "win32") return `"${value.replaceAll('"', '""')}"`;
	return `'${value.replaceAll("'", `'"'"'`)}'`;
}

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
async function runCell(code: string, environment: NodeJS.ProcessEnv = process.env): Promise<RunnerFrame[]> {
	const [frames] = await runCells([code], environment);
	return frames;
}

/** Runs each cell on one runner, sending the next request only after the previous cell's done frame. */
async function runCells(codes: string[], environment: NodeJS.ProcessEnv = process.env): Promise<RunnerFrame[][]> {
	if (!pythonPath) throw new Error("Python is required for runner shell tests");
	const proc = Bun.spawn([pythonPath, "-u", runnerPath], {
		cwd: repoRoot,
		stdin: "pipe",
		stdout: "pipe",
		stderr: "pipe",
		env: {
			...environment,
			PYTHONUNBUFFERED: "1",
			PYTHONIOENCODING: "utf-8",
		},
	});
	const stderr = new Response(proc.stderr).text();
	const reader = proc.stdout.getReader();
	const decoder = new TextDecoder();
	let pending = "";

	async function readFrame(): Promise<RunnerFrame> {
		while (true) {
			const newline = pending.indexOf("\n");
			if (newline >= 0) {
				const line = pending.slice(0, newline);
				pending = pending.slice(newline + 1);
				const frame = JSON.parse(line) as RunnerFrame;
				// Child processes write \r\n on Windows.
				if (typeof frame.data === "string") frame.data = frame.data.replaceAll("\r\n", "\n");
				return frame;
			}
			const { value, done } = await reader.read();
			if (done) {
				throw new Error(`Python runner exited before done frame: ${await stderr}`);
			}
			pending += decoder.decode(value, { stream: true });
		}
	}

	try {
		const results: RunnerFrame[][] = [];
		for (const [index, code] of codes.entries()) {
			proc.stdin.write(encoder.encode(`${JSON.stringify({ id: `r${index + 1}`, code })}\n`));
			proc.stdin.flush();
			const frames: RunnerFrame[] = [];
			while (true) {
				const frame = await readFrame();
				frames.push(frame);
				if (frame.type === "done") break;
			}
			results.push(frames);
		}
		proc.stdin.write(encoder.encode(`${JSON.stringify({ type: "exit" })}\n`));
		proc.stdin.end();
		const exitCode = await proc.exited;
		if (exitCode !== 0) {
			throw new Error(`Python runner exited ${exitCode}: ${await stderr}`);
		}
		return results;
	} finally {
		try {
			reader.releaseLock();
		} catch {
			// Reader may already be released by stream closure.
		}
		try {
			proc.kill("SIGKILL");
		} catch {
			// Process already exited.
		}
	}
}

const describeMissingBash = process.platform === "win32" ? describe.skip : describe;

describeMissingBash("Python runner Bash lookup", () => {
	it("reports a missing Bash executable without running another shell", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bash-absent-"));
		try {
			const frames = await runCell("%%bash\necho should-not-run", { ...process.env, PATH: dir });
			expect(frames.find(frame => frame.type === "error")?.evalue).toBe("%%bash requires bash on PATH");
			expect(frames.find(frame => frame.type === "done")?.status).toBe("error");
			expect(frames.filter(frame => frame.type === "stdout")).toEqual([]);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});

describe("Python runner shell output streaming", () => {
	it("streams !cmd output chunks before the child process exits", async () => {
		const child = [
			"import sys,time",
			"sys.stdout.write('first\\n')",
			"sys.stdout.flush()",
			"time.sleep(0.2)",
			"sys.stdout.write('second\\n')",
			"sys.stdout.flush()",
		].join(";");
		const frames = await runCell(
			[
				`result = !${shellQuote(pythonPath ?? "python3")} -c ${shellQuote(child)}`,
				"print('return=' + str(result.returncode) + ' lines=' + repr(list(result)))",
			].join("\n"),
		);
		const stdout = frames.filter(frame => frame.type === "stdout").map(frame => frame.data);

=======
/** Runs each cell on one runner in turn; the runner must then exit cleanly. */
async function runCells(...codes: string[]): Promise<RunnerFrame[][]> {
	await using runner = spawnRunner();
	const results: RunnerFrame[][] = [];
	for (const [index, code] of codes.entries()) results.push(await runner.cell(`r${index + 1}`, code));
	const exitCode = await runner.exit();
	if (exitCode !== 0) throw new Error(`Python runner exited ${exitCode}: ${await runner.stderr}`);
	return results;
}

/** Runs `!python -c <child>` and then `report`, returning the cell's stdout chunks. */
async function shellCell(child: string[], report: string): Promise<string[]> {
	const [frames] = await runCells(`result = !${pythonPath} -c ${shellQuote(child.join(";"))}\nprint(${report})`);
	return frames.filter(frame => frame.type === "stdout").map(frame => frame.data ?? "");
}

const streamingChild = (sep: string) => [
	"import sys,time",
	`sys.stdout.write('first${sep}')`,
	"sys.stdout.flush()",
	"time.sleep(0.2)",
	`sys.stdout.write('second${sep}')`,
	"sys.stdout.flush()",
];
const listing = "'return=' + str(result.returncode) + ' lines=' + repr(list(result))";

describe("Python runner shell output streaming", () => {
	it("streams !cmd output chunks before the child process exits", async () => {
		const stdout = await shellCell(streamingChild("\\n"), listing);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		expect(stdout[0]).toBe("first\n");
		expect(stdout.join("")).toContain("second\n");
		expect(stdout.join("")).toContain("return=0 lines=['first', 'second']");
	});

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	it("caps !cmd output and captured result by line count with a truncation notice", async () => {
		const child = ["import sys", "sys.stdout.write(('x' + chr(10)) * 3100)", "sys.stdout.flush()"].join(";");
		const frames = await runCell(
			[
				`result = !${shellQuote(pythonPath ?? "python3")} -c ${shellQuote(child)}`,
				"print('captured=' + str(len(result)) + ' return=' + str(result.returncode))",
			].join("\n"),
		);
		const stdout = frames
			.filter(frame => frame.type === "stdout")
			.map(frame => frame.data)
			.join("");

		expect(stdout).toContain("[output truncated: shell helper exceeded");
		expect(stdout).toContain("captured=3000 return=0");
		expect(stdout).not.toContain("captured=3100");
	});

	it("caps newline-free !cmd output by bytes with a truncation notice", async () => {
		const child = ["import sys", "sys.stdout.write('z' * (1024 * 1024 + 17))", "sys.stdout.flush()"].join(";");
		const frames = await runCell(
			[
				`result = !${shellQuote(pythonPath ?? "python3")} -c ${shellQuote(child)}`,
				"print('capturedChars=' + str(len(result.n)) + ' return=' + str(result.returncode))",
			].join("\n"),
		);
		const stdout = frames
			.filter(frame => frame.type === "stdout")
			.map(frame => frame.data)
			.join("");

		expect(stdout).toContain("[output truncated: shell helper exceeded");
		expect(stdout).toContain("capturedChars=1048576 return=0");
		expect(stdout).not.toContain("capturedChars=1048593");
	});

	it("isolates !cmd children from the runner's stdin control channel", async () => {
		// The runner's stdin carries the host's NDJSON frames. A child that
		// inherits it can steal frames or block forever waiting for input;
		// with stdin=DEVNULL a stdin-reading child sees immediate EOF instead.
		const child = ["import sys", "data = sys.stdin.read()", "print('read=' + repr(data))"].join(";");
		const frames = await runCell(
			[
				`result = !${shellQuote(pythonPath ?? "python3")} -c ${shellQuote(child)}`,
				"print('return=' + str(result.returncode) + ' lines=' + repr(list(result)))",
			].join("\n"),
		);
		const stdout = frames
			.filter(frame => frame.type === "stdout")
			.map(frame => frame.data)
			.join("");

=======
	it.each([
		["line count", "sys.stdout.write(('x' + chr(10)) * 3100)", "len(result)", "captured=3000", "captured=3100"],
		[
			"bytes when newline-free",
			"sys.stdout.write('z' * (1024 * 1024 + 17))",
			"len(result.n)",
			"captured=1048576",
			"captured=1048593",
		],
	])(
		"caps !cmd output and captured result by %s with a truncation notice",
		async (_name, write, size, kept, dropped) => {
			const stdout = (
				await shellCell(
					["import sys", write, "sys.stdout.flush()"],
					`'captured=' + str(${size}) + ' return=' + str(result.returncode)`,
				)
			).join("");
			expect(stdout).toContain("[shell output truncated:");
			expect(stdout).toContain(`${kept} return=0`);
			expect(stdout).not.toContain(dropped);
		},
	);

	it("isolates !cmd children from the runner's stdin control channel", async () => {
		// The runner's stdin carries the host's NDJSON frames; with stdin=DEVNULL a stdin-reading child sees EOF.
		const stdout = (
			await shellCell(["import sys", "data = sys.stdin.read()", "print('read=' + repr(data))"], listing)
		).join("");
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		expect(stdout).toContain("read=''");
		expect(stdout).toContain("return=0");
	});

	it("gives processes started by plain user code EOF on stdin instead of the control channel", async () => {
		// An inherited fd 0 must not be the host's control pipe: a stdin-reading child (e.g. `omp -p`) would
		// block until the timeout below, or steal frames meant for the runner.
		const child = "import sys; print('read=' + repr(sys.stdin.read()))";
		const [first, second] = await runCells(
			[
				"import subprocess, sys",
				`proc = subprocess.run([sys.executable, "-c", ${JSON.stringify(child)}], capture_output=True, text=True, timeout=10)`,
				"print(proc.stdout, end='')",
			].join("\n"),
			"print('second request served')",
		);
		expect(stdoutOf(first)).toBe("read=''\n");
		expect(first.at(-1)?.status).toBe("ok");
		expect(stdoutOf(second)).toBe("second request served\n");
		expect(second.at(-1)?.status).toBe("ok");
	}, 30_000);

	it("streams newline-free %%bash output without waiting for EOF", async () => {
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		const child = [
			"import sys,time",
			"sys.stdout.write('first')",
			"sys.stdout.flush()",
			"time.sleep(0.2)",
			"sys.stdout.write('second')",
			"sys.stdout.flush()",
		].join(";");
		const frames = await runCell(`%%bash\n${shellQuote(pythonPath ?? "python3")} -c ${shellQuote(child)}`);
		const stdout = frames.filter(frame => frame.type === "stdout").map(frame => frame.data);

		expect(stdout[0]).toBe("first");
=======
		const [frames] = await runCells(`%%bash\n${pythonPath} -c ${shellQuote(streamingChild("").join(";"))}`);
		expect(frames.find(frame => frame.type === "stdout")?.data).toBe("first");
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
		// The cell has no value of its own: nothing follows the command's output.
		expect(stdoutOf(frames)).toBe("firstsecond");
	});

	it("reports a failing %%bash cell's exit status", async () => {
		const [frames] = await runCells("%%bash\nexit 3");
		expect(stdoutOf(frames)).toBe("");
		expect(frames.filter(frame => frame.type === "stderr").map(frame => frame.data)).toEqual([
			"%%bash: exit status 3\n",
		]);
	});
});
