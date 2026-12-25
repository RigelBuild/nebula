import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentToolContext } from "@oh-my-pi/pi-agent-core";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { InternalUrlRouter } from "@oh-my-pi/pi-coding-agent/internal-urls/router";
import type { ClientBridge } from "@oh-my-pi/pi-coding-agent/session/client-bridge";
import { getConflictHistory } from "@oh-my-pi/pi-coding-agent/tools/conflict-detect";
import { wrapToolWithMetaNotice } from "@oh-my-pi/pi-coding-agent/tools/output-meta";
import { ReadTool } from "@oh-my-pi/pi-coding-agent/tools/read";
import { formatTruncationMetaNotice } from "@oh-my-pi/pi-coding-agent/tools/output-meta-format";
import { DEFAULT_MAX_BYTES } from "@oh-my-pi/pi-coding-agent/tools/streaming-output";
import { writeArchive } from "@oh-my-pi/pi-utils/ar";

import { resultText as getTextOutput, toolSession } from "../helpers/Ucodingagen5";

function makeSession(cwd: string, bridge?: ClientBridge) {
	return toolSession(cwd, {
		getSessionFile: () => path.join(cwd, "session.jsonl"),
		getArtifactsDir: () => path.join(cwd, "session"),
		getClientBridge: bridge ? () => bridge : undefined,
	});
}

function registerBody(content: string) {
	InternalUrlRouter.resetForTests();
	InternalUrlRouter.instance().register({
		scheme: "verbatim",
		spec: { backing: "virtual", selectors: "lines", immutable: true },
		resolve: async url => ({ url: url.href, content, contentType: "text/plain" }),
	});
}

describe("read tool raw range exactness", () => {
	let testDir: string;
	let filePath: string;
	let tool: ReadTool;
	const programmaticContext = { programmatic: true } as AgentToolContext;
	const read = (selector: string, target = filePath, context?: AgentToolContext) =>
		tool.execute("read", { path: `${target}:${selector}` }, undefined, undefined, context);
	const wrappedRead = (selector: string, path = filePath) =>
		wrapToolWithMetaNotice(tool).execute("read", { path: `${path}:${selector}` });

	beforeEach(async () => {
		testDir = await fs.mkdtemp(path.join(os.tmpdir(), "read-raw-range-"));
		filePath = path.join(testDir, "data.txt");
		const lines = Array.from({ length: 60 }, (_, index) => `L${String(index + 1).padStart(2, "0")}`);
		await Bun.write(filePath, lines.join("\n"));
		tool = new ReadTool(makeSession(testDir));
	});

	afterEach(async () => {
		InternalUrlRouter.resetForTests();
		await fs.rm(testDir, { recursive: true, force: true });
	});

	describe.each(["disk", "located", "in-memory"])("%s raw reads", source => {
		let target: string;
		const entity = source === "in-memory" ? "resource" : "file";

		beforeEach(async () => {
			const body = "A\nB\nC\nD\n";
			if (source === "located") {
				await Bun.write(path.join(testDir, "session", "local", "0.log"), body);
				target = "local://0.log";
			} else if (source === "in-memory") {
				registerBody(body);
				target = "verbatim://fixture";
			} else {
				await Bun.write(filePath, body);
				target = filePath;
			}
		});

		it.each([
			["raw:2", "B\n"],
			["2:raw", "B\n"],
			["2-2:raw", "B\n"],
			["raw:1,3", "A\nC\n"],
			["1,3:raw", "A\nC\n"],
			["1-1:raw,3:raw", "A\nC\n"],
			["raw:3-4,2-3", "B\nC\nD\n"],
			["raw:-2", "C\nD\n"],
			["2-:raw", "B\nC\nD\n"],
			["raw:1,3-", "A\nC\nD\n"],
			["raw:1,3-99", "A\nC\nD\n"],
			["raw:1,99", "A\n"],
		])("returns only selected source lines for %s", async (selector, expected) => {
			const result = await wrappedRead(selector, target);
			expect(getTextOutput(result)).toBe(expected);
			expect(result.details?.meta?.truncation).toBeUndefined();
			if (selector === "raw:1,99") {
				expect(result.details?.notes?.join("\n")).toContain("beyond end");
			}
		});

		it("explains a raw range past EOF in the body", async () => {
			const result = await wrappedRead("99-100:raw", target);
			const text = getTextOutput(result);
			expect(text).toContain(`Line 99 is beyond end of ${entity} (4 lines total)`);
			expect(text).toContain(":4 to read the last line");
			expect(result.details?.raw).toBe(true);
		});

		it("explains each skipped range in the body when a raw list is entirely past EOF", async () => {
			const result = await wrappedRead("99-100,201-202:raw", target);
			const text = getTextOutput(result);
			expect(text).toContain(`Range 99-100 is beyond end of ${entity} (4 lines total)`);
			expect(text).toContain(`Range 201-202 is beyond end of ${entity} (4 lines total)`);
			expect(result.details?.raw).toBe(true);
		});

		it.each<[string, string[]]>([
			["99-100:raw", [`Line 99 is beyond end of ${entity} (4 lines total)`]],
			[
				"99-100,201-202:raw",
				[
					`Range 99-100 is beyond end of ${entity} (4 lines total)`,
					`Range 201-202 is beyond end of ${entity} (4 lines total)`,
				],
			],
		])("keeps past-EOF diagnostics in notes for a programmatic %s read", async (selector, expectedNotices) => {
			const result = await read(selector, target, programmaticContext);
			expect(getTextOutput(result)).toBe("");
			const notes = result.details?.notes?.join("\n");
			for (const notice of expectedNotices) expect(notes).toContain(notice);
		});
	});

	it.each(["disk", "in-memory"])("keeps skipped ranges in notes for an empty %s source", async source => {
		let target = filePath;
		if (source === "disk") await Bun.write(filePath, "");
		else {
			registerBody("");
			target = "verbatim://fixture";
		}

		const result = await wrappedRead("2,4:raw", target);
		expect(getTextOutput(result)).toBe("");
		const entity = source === "disk" ? "file" : "resource";
		const notes = result.details?.notes?.join("\n");
		expect(notes).toContain(`Range 2-2 is beyond end of ${entity}`);
		expect(notes).toContain(`Range 4-4 is beyond end of ${entity}`);
	});

	it("keeps a programmatic raw archive member's past-EOF notice out of its bytes", async () => {
		await writeArchive(path.join(testDir, "fixture.zip"), "zip", [["data.txt", "A\nB\n"]]);
		const result = await read("99-100:raw", "fixture.zip:data.txt", programmaticContext);
		expect(getTextOutput(result)).toBe("");
		expect(result.details?.notes?.join("\n")).toContain("Line 99 is beyond end of archive entry (2 lines total)");
	});

	it.each(["disk", "in-memory"])("keeps non-raw out-of-bounds notices in the %s body", async source => {
		await Bun.write(filePath, "A\nB\n");
		registerBody("A\nB\n");

		const target = source === "disk" ? filePath : "verbatim://fixture";
		const result = await tool.execute("normal-bounds", { path: `${target}:1-1,99-99` });
		expect(getTextOutput(result)).toContain("A");
		expect(getTextOutput(result)).toContain("Range 99-99 is beyond end");
		expect(result.details?.notes).toBeUndefined();
	});

	it.each(["disk", "bridge", "archive", "json"])(
		"keeps a recovered %s source path in details rather than a raw prefix",
		async source => {
			const nested = path.join(testDir, "nested");
			let target: string;
			let bridge: ClientBridge | undefined;
			if (source === "archive") {
				await writeArchive(path.join(nested, "recovered.zip"), "zip", [["lines.txt", "A\nB\n"]]);
				target = "recovered.zip:lines.txt";
			} else if (source === "json") {
				await Bun.write(path.join(nested, "recovered.json"), '["A","B"]');
				target = "recovered.json?q=.[]&raw=true";
			} else {
				await Bun.write(path.join(nested, "recovered.txt"), source === "bridge" ? "disk A\ndisk B\n" : "A\nB\n");
				target = "recovered.txt";
				if (source === "bridge") {
					bridge = {
						capabilities: { readTextFile: true },
						readTextFile: async () => "A\nB\n",
					};
				}
			}
			const read = wrapToolWithMetaNotice(new ReadTool(makeSession(testDir, bridge)));
			for (const [selector, expected] of [
				// The query output's last line has no terminator.
				["2:raw", source === "json" ? "B" : "B\n"],
				["1,99:raw", "A\n"],
			]) {
				const result = await read.execute("recovered-raw", { path: `${target}:${selector}` });
				expect(getTextOutput(result)).toBe(expected);
				expect(result.details?.suffixResolution?.to).toContain("nested/recovered.");
			}
			expect(getTextOutput(await read.execute("recovered-normal", { path: target }))).toContain("via suffix match");
		},
	);

	it("keeps repeated raw content unchanged while retaining the loop diagnostic in details", async () => {
		await Bun.write(filePath, "A\nB\n");
		const read = wrapToolWithMetaNotice(tool);
		for (let count = 1; count <= 4; count++) {
			const result = await read.execute("repeat-raw", { path: `${filePath}:2:raw` });
			expect(getTextOutput(result)).toBe("B\n");
			if (count >= 3) expect(result.details?.notes?.join("\n")).toContain(`identical output ${count} times`);
		}
		const normal = wrapToolWithMetaNotice(new ReadTool(makeSession(testDir)));
		await normal.execute("normal-first", { path: filePath });
		await normal.execute("normal-second", { path: filePath });
		expect(getTextOutput(await normal.execute("normal-third", { path: filePath }))).toContain(
			"identical output 3 times",
		);
	});

	it.each([
		["1,3:raw", "A\r\nC\r\n"],
		["2:raw", "B\r\n"],
		["raw:3-", "C\r\nD\r\n"],
	])("preserves CRLF and original terminators for %s", async (selector, expected) => {
		await Bun.write(filePath, "A\r\nB\r\nC\r\nD\r\n");
		expect(getTextOutput(await wrappedRead(selector))).toBe(expected);
	});

	it("keeps conflict diagnostics in details without changing raw bytes or conflict registration", async () => {
		const conflict = "<<<<<<< ours\nours\n=======\ntheirs\n>>>>>>> theirs";
		await Bun.write(filePath, `before\n${conflict}\nafter\n`);
		const session = makeSession(testDir);
		const wrapped = wrapToolWithMetaNotice(new ReadTool(session));
		const raw = await wrapped.execute("raw-conflict", { path: `${filePath}:2-6:raw` });

		expect(getTextOutput(raw)).toBe(`${conflict}\n`);
		expect(raw.details?.conflictCount).toBe(1);
		expect(raw.details?.notes?.join("\n")).toContain("conflict://<N>");
		expect(getConflictHistory(session).entries()).toMatchObject([{ id: 1, startLine: 2, endLine: 6 }]);

		const normal = await wrapped.execute("normal-conflict", { path: `${filePath}:2-6` });
		expect(getTextOutput(normal)).toContain("conflict://<N>");
		expect(normal.details?.conflictCount).toBe(1);
		expect(normal.details?.notes).toBeUndefined();
	});

	it("reports a finite raw byte ceiling and accounts for its partial line (#10768)", async () => {
		const line = "x".repeat(DEFAULT_MAX_BYTES + 10);
		await Bun.write(filePath, `first\n${line}\nlast\n`);
		const result = await wrappedRead("2:raw");
		const truncation = result.details?.meta?.truncation;
		if (!truncation) throw new Error("expected byte-limit metadata");
		expect(truncation).toMatchObject({
			truncatedBy: "bytes",
			partialLine: true,
			outputLines: 1,
			outputBytes: DEFAULT_MAX_BYTES,
			totalBytes: line.length,
		});
		const notice = formatTruncationMetaNotice(truncation);
		expect(getTextOutput(result)).toBe(`${line.slice(0, DEFAULT_MAX_BYTES)}\n\n[${notice}]`);
		expect(notice).toContain("(partial,");
		expect(notice).not.toMatch(/Showing 0 of|0B limit/);
	});

	it("still reports a real line ceiling for an open-ended raw read", async () => {
		await Bun.write(filePath, Array.from({ length: 320 }, (_, i) => `line ${i + 1}`).join("\n"));
		const result = await wrappedRead("raw");
		const truncation = result.details?.meta?.truncation;
		if (!truncation) throw new Error("expected line-limit metadata");

		expect(truncation).toMatchObject({
			truncatedBy: "lines",
			shownRange: { start: 1, end: 300 },
			nextOffset: 301,
		});
		expect(getTextOutput(result)).toEndWith(`\n\n[${formatTruncationMetaNotice(truncation)}]`);
	});

	it.each([
		["raw:31-31", "L31\n"],
		["raw:1-2", "L01\nL02\n"],
		["58-:raw", "L58\nL59\nL60"],
	])("does not pad %s with surrounding lines", async (selector, expected) => {
		expect(getTextOutput(await read(selector))).toBe(expected);
	});

	it("returns only a closed raw range from a newline-terminated file and counts its lines", async () => {
		const lines = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`);
		await Bun.write(filePath, `${lines.join("\n")}\n`);

		const result = await read("raw:5-8");
		expect(getTextOutput(result)).toBe(`${lines.slice(4, 8).join("\n")}\n`);
		expect(result.details?.totalLines).toBe(40);

		const last = await read("raw:-1");
		expect(getTextOutput(last)).toBe("line 40\n");

		const open = await read("raw:40-");
		expect(getTextOutput(open)).toBe("line 40\n");
		expect(open.details?.totalLines).toBe(40);
	});

	it("returns a closed raw range without a paging footer when the file is streamed", async () => {
		const streamedFile = path.join(testDir, "large.txt");
		await Bun.write(streamedFile, `${"x".repeat(4 * 1024 * 1024)}\nline 2\nline 3\nline 4\n`);

		const result = await wrappedRead("raw:2-3", streamedFile);
		expect(getTextOutput(result)).toBe("line 2\nline 3\n");
	});

	it("reads an empty archive member verbatim in raw mode, matching an empty disk file", async () => {
		await writeArchive(path.join(testDir, "empty.zip"), "zip", [["empty.txt", ""]]);
		await Bun.write(filePath, "");

		const archive = await tool.execute("empty-archive-raw", { path: "empty.zip:empty.txt:raw" });
		const disk = await read("raw");
		expect(getTextOutput(archive)).toBe("");
		expect(getTextOutput(disk)).toBe("");
		expect(archive.details?.totalLines).toBe(disk.details?.totalLines);
	});

	it("keeps the terminal newline when the last raw multi-range is open-ended", async () => {
		await Bun.write(filePath, "one\ntwo\nthree\n");
		const streamedFile = path.join(testDir, "large-multi.txt");
		await Bun.write(streamedFile, `${"x".repeat(4 * 1024 * 1024)}\ntwo\nthree\nfour\n`);

		const buffered = await read("raw:1,3-");
		const streamed = await tool.execute("streamed-open-multi", { path: `${streamedFile}:raw:2,4-` });
		expect(getTextOutput(buffered)).toBe("one\nthree\n");
		expect(getTextOutput(streamed)).toBe("two\nfour\n");
	});

	it("keeps context padding for numbered range reads", async () => {
		// Numbered mode intentionally pads (leading anchor buffer + trailing
		// disambiguation lines) — line numbers make the padding self-describing.
		const result = await read("31-31");
		const output = getTextOutput(result);

		expect(output).toContain("L31");
		expect(output).toContain("L30");
		expect(output).toContain("L32");
	});

	it("keeps the continuation when the byte budget stops inside requested buffered content", async () => {
		const bufferedFile = path.join(testDir, "buffered-range.txt");
		await Bun.write(
			bufferedFile,
			Array.from({ length: 100 }, (_, index) => `line-${index + 1} ${"x".repeat(1_016)}`).join("\n"),
		);

		const result = await read("1-100", bufferedFile);
		const output = getTextOutput(result);
		const truncation = result.details?.meta?.truncation;

		expect(output).not.toContain("could not fit after preceding context");
		expect(output).not.toContain(":raw:");
		if (!truncation) throw new Error("expected truncation metadata");
		const shownRange = truncation.shownRange;
		if (!shownRange) throw new Error("expected shown range");
		expect(truncation.nextOffset).toBe(shownRange.end + 1);
		expect(formatTruncationMetaNotice(truncation)).toContain(`Use :${truncation.nextOffset}- to continue`);
	});

	it("reports an oversized selected line from a buffered local file with a safe raw recovery selector", async () => {
		const bufferedFile = path.join(testDir, "buffered-oversized.txt");
		await Bun.write(
			bufferedFile,
			["leading-context", `oversized-${"x".repeat(70_000)}-end`, "trailing-one", "trailing-two"].join("\n"),
		);

		// Uncapped, so the line is charged its full size rather than its column-cut display.
		const uncapped = new ReadTool({
			...makeSession(testDir),
			settings: Settings.isolated({ "tools.outputMaxColumns": 0 }),
		});
		const result = await uncapped.execute("call-buffered-oversized-selected", { path: `${bufferedFile}:2-2` });
		const output = getTextOutput(result);

		expect(output).toContain("leading-context");
		expect(output).toContain("Line 2 is 68.4KB");
		expect(output).toContain("50.0KB read budget");
		expect(output).toContain(":raw:2-2");
		const truncation = result.details?.meta?.truncation;
		expect(truncation?.totalBytes).toBeGreaterThan(70_000);
		expect(truncation?.nextOffset).toBeUndefined();
		if (!truncation) throw new Error("expected truncation metadata");
		expect(formatTruncationMetaNotice(truncation)).not.toContain("Use :2- to continue");

		const recovered = await read("raw:2-2", bufferedFile);
		const recoveredOutput = getTextOutput(recovered);
		expect(recoveredOutput).toStartWith("oversized-");
		expect(recoveredOutput).not.toContain("leading-context");
		expect(recoveredOutput).not.toContain("trailing-one");
		expect(recovered.details?.meta?.truncation?.partialLine).toBe(true);
	});
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c

	it("accounts for the displayed preview when a single raw line exceeds the byte budget", async () => {
		// Regression #10768: an oversized first line collects no complete line but
		// still renders a ~50 KB byte-capped preview. The truncation meta used to
		// report outputLines=0/outputBytes=0/totalBytes=0, so the notice claimed
		// "Showing 0 of N lines (0B limit)" over visible content.
		const bigFile = path.join(testDir, "big.txt");
		const bigLine = "x".repeat(70000);
		await Bun.write(bigFile, `first\n${bigLine}\nlast\n`);

		const result = await tool.execute("call-oversized-line", { path: `${bigFile}:raw:2-2` });
		const body = getTextOutput(result);
		expect(Buffer.byteLength(body, "utf-8")).toBeGreaterThan(50000);

		const truncation = result.details?.meta?.truncation;
		expect(truncation).toBeDefined();
		if (!truncation) throw new Error("expected truncation meta");
		expect(truncation.partialLine).toBe(true);
		expect(truncation.outputLines).toBe(1);
		expect(truncation.outputBytes).toBe(Buffer.byteLength(body, "utf-8"));
		expect(truncation.totalBytes).toBe(70000);

		const notice = formatTruncationMetaNotice(truncation);
		expect(notice).toContain("(partial,");
		expect(notice).not.toMatch(/Showing 0 of/);
		expect(notice).not.toContain("0B limit");
	});

	describe("private-key blocks across pages", () => {
		const MASK = "[REDACTED:PRIVATE_KEY]";
		const DASH = "-".repeat(5);
		const BEGIN = [DASH, "BEGIN", " RSA PRIVATE KEY", DASH].join("");
		const END = [DASH, "END", " RSA PRIVATE KEY", DASH].join("");
		const BODY = ["KEYBODYONE", "KEYBODYTWO", "KEYBODYTHREE", "KEYBODYFOUR"];

		it("masks a key block on every page of one file, including a page wholly inside it", async () => {
			await Bun.write(filePath, ["before", BEGIN, ...BODY, `${END} tail`, "after"].join("\n"));
			const read = wrapToolWithMetaNotice(new ReadTool(makeSession(testDir)));
			const pages = [
				getTextOutput(await read.execute("page-1", { path: `${filePath}:raw:1-3` })),
				getTextOutput(await read.execute("page-2", { path: `${filePath}:raw:4-5` })),
				getTextOutput(await read.execute("page-3", { path: `${filePath}:raw:6-8` })),
			];

			expect(pages).toEqual([`before\n${MASK}\n${MASK}`, `${MASK}\n${MASK}`, `${MASK}\n${MASK} tail\nafter`]);
			for (const page of pages) {
				for (const body of BODY) expect(page).not.toContain(body);
			}

			const numbered = getTextOutput(await read.execute("numbered-middle", { path: `${filePath}:4-5` }));
			for (const body of BODY) expect(numbered).not.toContain(body);
			expect(numbered).toContain("after");
		});

		it("masks an unterminated BEGIN to end of file and leaves a later clean read untouched", async () => {
			await Bun.write(
				filePath,
				["head", [DASH, "BEGIN", " OPENSSH PRIVATE KEY", DASH].join(""), ...BODY].join("\n"),
			);
			const read = wrapToolWithMetaNotice(new ReadTool(makeSession(testDir)));
			const inside = getTextOutput(await read.execute("unterminated-middle", { path: `${filePath}:raw:3-4` }));
			expect(inside).toBe(`${MASK}\n${MASK}`);
			for (const body of BODY) expect(inside).not.toContain(body);

			await Bun.write(filePath, ["head", "ordinary text", "after"].join("\n"));
			const clean = getTextOutput(await read.execute("clean-after-unterminated", { path: `${filePath}:raw:2-3` }));
			expect(clean).toBe("ordinary text\nafter");
		});

		it("does not recognize a private-key header split across lines", async () => {
			const malformed = [DASH, "BEGIN RSA\n", " PRIVATE KEY", DASH].join("");
			await Bun.write(filePath, [malformed, ...BODY].join("\n"));
			const read = wrapToolWithMetaNotice(new ReadTool(makeSession(testDir)));
			const output = getTextOutput(await read.execute("split-header", { path: `${filePath}:raw:1-6` }));

			expect(output).toContain(BODY[0]);
			expect(output).toContain(BODY[3]);
		});
	});

	it("matches buffered key masking when streamed chunks split marker syntax", async () => {
		const DASH = "-".repeat(5);
		const suffix = `PRIVATE KEY${DASH}`;
		const chunkSize = 8 * 1024;
		const largePreambleBytes = 4 * 1024 * 1024;
		const fixtures = [
			{ name: "BEGIN token", headerBreak: " ", splitAt: () => 7, prefix: "" },
			{
				name: "label suffix",
				headerBreak: " ",
				splitAt: (line: string) => line.indexOf(suffix) + 5,
				prefix: "",
			},
			{
				name: "CRLF header break",
				headerBreak: "\r\n",
				prefix: "",
				splitAt: (line: string) => line.indexOf("\r\n") + 1,
			},
			{
				name: "escaped CRLF header break",
				headerBreak: "\\\\r\\\\n",
				prefix: "",
				splitAt: (line: string) => line.indexOf("\\\\r\\\\n") + 3,
			},
			{
				name: "UTF-8 column tracking",
				headerBreak: " ",
				prefix: "before😀",
				splitAt: (line: string) => line.indexOf("😀"),
			},
		] satisfies Array<{
			name: string;
			headerBreak: string;
			prefix: string;
			splitAt: (line: string) => number;
		}>;
		const read = wrapToolWithMetaNotice(new ReadTool(makeSession(testDir)));

		for (const [index, fixture] of fixtures.entries()) {
			const begin = `${DASH}BEGIN RSA${fixture.headerBreak}PRIVATE KEY${DASH}`;
			const end = `${DASH}END RSA${fixture.headerBreak}PRIVATE KEY${DASH}`;
			const markerLine = `${fixture.prefix}${begin} begin-suffix`;
			const content = `${markerLine}\nkey-material\n${end} end-suffix\nafter`;
			const splitAt =
				Buffer.byteLength(markerLine.slice(0, fixture.splitAt(markerLine))) +
				(fixture.name === "UTF-8 column tracking" ? 2 : 0);
			const preamblePadding = (chunkSize - ((largePreambleBytes + 1 + splitAt) % chunkSize)) % chunkSize;
			const streamedPath = path.join(testDir, `streamed-boundary-${index}.txt`);
			const bufferedPath = path.join(testDir, `buffered-boundary-${index}.txt`);
			await Bun.write(streamedPath, `${"x".repeat(largePreambleBytes + preamblePadding)}\n${content}`);
			await Bun.write(bufferedPath, content);
			expect((await fs.stat(streamedPath)).size).toBeGreaterThan(largePreambleBytes);

			const lineCount = content.split("\n").length;
			const streamed = getTextOutput(
				await read.execute(`streamed-boundary-${index}`, {
					path: `${streamedPath}:raw:2-${lineCount + 1}`,
				}),
			);
			const buffered = getTextOutput(
				await read.execute(`buffered-boundary-${index}`, { path: `${bufferedPath}:raw:1-${lineCount}` }),
			);
			expect(streamed, fixture.name).toBe(buffered);
		}
	});

	it("closes overlong streamed blocks at any overlong END label", async () => {
		const DASH = "-".repeat(5);
		const largePreamble = "x".repeat(4 * 1024 * 1024 + 1);
		const beginLabel = `${"A".repeat(1024 * 1024)} PRIVATE KEY`;
		const otherLabel = `${"B".repeat(1024 * 1024)} PRIVATE KEY`;
		const marker = (kind: "BEGIN" | "END", label: string) => `${DASH}${kind} ${label}${DASH}`;
		const bodyBeforeMismatch = "secret-before-mismatched-end";
		const bodyAfterMismatch = "secret-after-mismatched-end";
		const bodyBeforeMatch = "secret-before-matching-end";
		const bodyAfterMatch = "secret-after-matching-end";
		await Bun.write(
			filePath,
			[
				largePreamble,
				marker("BEGIN", beginLabel),
				bodyBeforeMismatch,
				marker("END", otherLabel),
				bodyAfterMismatch,
				marker("BEGIN", beginLabel),
				bodyBeforeMatch,
				marker("END", beginLabel),
				bodyAfterMatch,
			].join("\n"),
		);
		expect((await fs.stat(filePath)).size).toBeGreaterThan(5 * 1024 * 1024);

		const read = wrapToolWithMetaNotice(tool);
		for (const line of [3, 4, 7, 8]) {
			const result = await read.execute(`long-label-masked-${line}`, { path: `${filePath}:raw:${line}-${line}` });
			const output = getTextOutput(result);
			expect(output).toContain("[REDACTED:PRIVATE_KEY]");
			expect(output).not.toContain(bodyBeforeMismatch);
			expect(output).not.toContain(bodyBeforeMatch);
			if (line === 4 || line === 8) {
				const truncation = result.details?.meta?.truncation;
				expect(truncation).toBeDefined();
				if (!truncation) throw new Error("expected partial-line metadata");
				expect(truncation).toMatchObject({
					truncatedBy: "bytes",
					partialLine: true,
					outputBytes: DEFAULT_MAX_BYTES,
				});
				const label = line === 4 ? otherLabel : beginLabel;
				const markerBytes = Buffer.byteLength(marker("END", label));
				expect(truncation.totalBytes).toBe(markerBytes);
				const notice = formatTruncationMetaNotice(truncation);
				expect(notice).toContain("(partial,");
				if (line === 4) {
					expect(result.details?.truncation).toBeUndefined();
					expect(Object.hasOwn(truncation, "totalLines")).toBe(false);
					expect(notice).not.toContain(`) of `);
					expect(output.match(/file not scanned to EOF/g)).toHaveLength(1);
				} else {
					expect(result.details?.truncation).toBeDefined();
					expect(truncation).toMatchObject({
						totalLines: 9,
						outputLines: 1,
						shownRange: { start: 8, end: 8 },
					});
					expect(notice).toContain(") of 9");
					expect(output).not.toContain("file not scanned to EOF");
				}
				expect(output).toContain(`[${notice}]`);

				const bufferedPath = path.join(testDir, `buffered-long-label-${line}.txt`);
				const bufferedLines = [
					...Array.from({ length: line - 3 }, () => "padding"),
					marker("BEGIN", beginLabel),
					"secret",
					marker("END", label),
					"after",
				];
				await Bun.write(bufferedPath, bufferedLines.join("\n"));
				const bufferedResult = await read.execute(`buffered-long-label-${line}`, {
					path: `${bufferedPath}:raw:${line}-${line}`,
				});
				const bufferedOutput = getTextOutput(bufferedResult);
				const bufferedTruncation = bufferedResult.details?.meta?.truncation;
				expect(bufferedTruncation).toBeDefined();
				if (!bufferedTruncation) throw new Error("expected buffered partial-line metadata");
				expect(bufferedTruncation).toMatchObject({
					truncatedBy: "bytes",
					partialLine: true,
					totalLines: line + 1,
					totalBytes: markerBytes,
					outputBytes: DEFAULT_MAX_BYTES,
					outputLines: 1,
					shownRange: { start: line, end: line },
				});
				expect(truncation.outputLines).toBe(bufferedTruncation.outputLines);
				expect(truncation.shownRange).toEqual(bufferedTruncation.shownRange);
				expect(bufferedOutput).toContain("[REDACTED:PRIVATE_KEY]");
				expect(bufferedOutput).toContain(`) of ${line + 1}`);
				expect(bufferedOutput.match(/\) of \d+/g)).toHaveLength(1);
				expect(bufferedOutput).not.toContain("file not scanned to EOF");
				expect(output).toContain(`[Showing line ${line} (partial,`);
			} else {
				expect(output).toBe("[REDACTED:PRIVATE_KEY]");
			}
		}
		for (const [line, expected] of [
			[5, bodyAfterMismatch],
			[9, bodyAfterMatch],
		] as const) {
			const output = getTextOutput(
				await read.execute(`long-label-visible-${line}`, { path: `${filePath}:raw:${line}-${line}` }),
			);
			expect(output).toBe(expected);
		}
	});

	it("keeps exact totals and the notice format for a complete streamed read", async () => {
		const streamedFile = path.join(testDir, "streamed-complete-read.txt");
		const lines = Array.from({ length: 320 }, (_, index) => `line-${index + 1}`);
		await Bun.write(streamedFile, `${"x".repeat(4 * 1024 * 1024 + 1)}\n${lines.join("\n")}`);
		const read = wrapToolWithMetaNotice(tool);
		const result = await read.execute("streamed-complete-read", { path: `${streamedFile}:raw:2-` });
		const output = getTextOutput(result);
		const truncation = result.details?.meta?.truncation;
		expect(truncation).toBeDefined();
		if (!truncation) throw new Error("expected streamed line-limit metadata");
		expect(truncation.totalLines).toBe(lines.length + 1);
		const notice = formatTruncationMetaNotice(truncation);
		expect(output).toEndWith(`\n\n[${notice}]`);
		expect(notice).toContain(`of ${lines.length + 1}`);
		expect(output).not.toContain("file not scanned to EOF");
	});
	it("masks private-key ranges across streamed pages without carrying state between reads", async () => {
		const dash = "-".repeat(5);
		const begin = `${dash}BEGIN PRIVATE KEY${dash}`;
		const end = `${dash}END PRIVATE KEY${dash}`;
		const mismatchedEnd = `${dash}END RSA PRIVATE KEY${dash}`;
		const largePreamble = "x".repeat(4 * 1024 * 1024 + 1);
		const bodyLines = Array.from({ length: 602 }, (_, index) => `body-${index + 1}-secret-material`);
		const lines = [
			largePreamble,
			`orphan-prefix ${end} orphan-tail`,
			"outside-before",
			`begin-prefix ${begin} begin-suffix`,
			...bodyLines,
			`mismatched-prefix ${mismatchedEnd} mismatch-suffix`,
			`matched-prefix ${end} matched-suffix`,
			"outside-after",
			`unterminated-prefix ${begin} unterminated-suffix`,
			"unterminated-body",
			"unterminated-tail",
		];
		await Bun.write(filePath, lines.join("\n"));
		expect((await fs.stat(filePath)).size).toBeGreaterThan(4 * 1024 * 1024);

		const read = wrapToolWithMetaNotice(tool);
		const readLine = async (selector: string) =>
			getTextOutput(await read.execute("streamed-private-key", { path: `${filePath}:${selector}` }));

		const orphanEnd = await readLine("raw:2-2");
		expect(orphanEnd).toBe("[REDACTED:PRIVATE_KEY] orphan-tail");
		expect(await readLine("raw:3-3")).toBe("outside-before");
		expect(await readLine("raw:4-4")).toBe("begin-prefix [REDACTED:PRIVATE_KEY]");

		const firstBodyPage = await readLine("raw:5-304");
		expect(firstBodyPage).toContain("[REDACTED:PRIVATE_KEY]");
		expect(firstBodyPage).not.toContain(bodyLines[0]);
		const laterBodyPage = await readLine("raw:305-604");
		expect(laterBodyPage).toContain("[REDACTED:PRIVATE_KEY]");
		expect(laterBodyPage).not.toContain(bodyLines[300]);

		const numberedBody = await readLine("5-5");
		expect(numberedBody).toContain("[REDACTED:PRIVATE_KEY]");
		expect(numberedBody).not.toContain(bodyLines[0]);
		expect(await readLine("raw:607-607")).toBe("[REDACTED:PRIVATE_KEY]");
		expect(await readLine("raw:608-608")).toBe("[REDACTED:PRIVATE_KEY] matched-suffix");
		expect(await readLine("raw:609-609")).toBe("outside-after");
		expect(await readLine("raw:610-612")).toBe(
			"unterminated-prefix [REDACTED:PRIVATE_KEY]\n[REDACTED:PRIVATE_KEY]\n[REDACTED:PRIVATE_KEY]",
		);

		await Bun.write(filePath, `${largePreamble}\nfresh-clean-line`);
		expect(await readLine("raw:2-2")).toBe("fresh-clean-line");
	});

	it.each([
		["empty", "", ""],
		["CR-only", "\r", "\r"],
		["preamble", "ordinary preamble", "[REDACTED:PRIVATE_KEY]"],
	])("masks a streamed orphan END after a %s first line", async (_name, firstLine, expected) => {
		const dash = "-".repeat(5);
		const end = `${dash}END PRIVATE KEY${dash}`;
		await Bun.write(filePath, `${firstLine}\n${end} tail\n${"x".repeat(4 * 1024 * 1024 + 1)}`);
		const read = wrapToolWithMetaNotice(tool);
		const raw = getTextOutput(await read.execute("orphan-first-raw", { path: `${filePath}:raw:1-1` }));
		expect(raw).toBe(expected);
		const numbered = getTextOutput(await read.execute("orphan-first-numbered", { path: `${filePath}:1-1` }));
		const firstNumberedLine = numbered.split("\n").find(line => line.startsWith("1:"));
		expect(firstNumberedLine).toBeDefined();
		if (firstLine === "ordinary preamble") {
			expect(firstNumberedLine).toContain("[REDACTED:PRIVATE_KEY]");
		} else {
			expect(firstNumberedLine).not.toContain("[REDACTED:PRIVATE_KEY]");
		}
	});

	it("masks streamed key bodies after an overlong BEGIN label", async () => {
		const dash = "-".repeat(5);
		const label = `${"A".repeat(4097)} PRIVATE KEY`;
		const begin = `${dash}BEGIN ${label}${dash}`;
		const end = `${dash}END ${label}${dash}`;
		const secret = "overlong-label-secret-body";
		await Bun.write(filePath, `${"x".repeat(4 * 1024 * 1024 + 1)}\n${begin}\n${secret}\n${end}\nafter`);
		const read = wrapToolWithMetaNotice(tool);
		for (const selector of ["raw:3-3", "3-3"]) {
			const output = getTextOutput(await read.execute("overlong-key-body", { path: `${filePath}:${selector}` }));
			expect(output).toContain("[REDACTED:PRIVATE_KEY]");
			expect(output).not.toContain(secret);
		}
		const after = getTextOutput(await read.execute("overlong-key-after", { path: `${filePath}:raw:5-5` }));
		expect(after).toBe("after");
	});

	it("masks streamed orphan END markers with overlong labels through the marker", async () => {
		const dash = "-".repeat(5);
		const end = `${dash}END ${"A".repeat(4097)} PRIVATE KEY${dash}END PRIVATE KEY${dash}`;
		const keyMaterial = "key-material-before-end";
		const largePreamble = `${keyMaterial}${"x".repeat(4 * 1024 * 1024 + 1)}`;
		await Bun.write(filePath, `${largePreamble}\ninline-${keyMaterial} ${end} clean-suffix\nclean-after`);
		expect((await fs.stat(filePath)).size).toBeGreaterThan(4 * 1024 * 1024);

		const read = wrapToolWithMetaNotice(tool);
		const preambleResult = await read.execute("overlong-orphan-end-preamble", { path: `${filePath}:raw:1-1` });
		const preamble = getTextOutput(preambleResult);
		expect(preamble).toContain("[REDACTED:PRIVATE_KEY]");
		expect(preamble).not.toContain(keyMaterial);
		const truncation = preambleResult.details?.meta?.truncation;
		expect(truncation).toBeDefined();
		if (!truncation) throw new Error("expected partial-line metadata");
		expect(truncation).toMatchObject({
			truncatedBy: "bytes",
			partialLine: true,
			outputBytes: DEFAULT_MAX_BYTES,
		});
		expect(truncation.totalBytes).toBeGreaterThan(truncation.outputBytes);
		expect(formatTruncationMetaNotice(truncation)).toContain("(partial,");
		expect(preamble).toContain("[Showing line 1 (partial,");
		const markerLine = getTextOutput(
			await read.execute("overlong-orphan-end-marker", { path: `${filePath}:raw:2-2` }),
		);
		expect(markerLine).toBe("[REDACTED:PRIVATE_KEY]END PRIVATE KEY----- clean-suffix");
		expect(markerLine).not.toContain(keyMaterial);
	});

	it("closes an overlong streamed key block before masking a later orphan END", async () => {
		const dash = "-".repeat(5);
		const label = "A".repeat(4097);
		const begin = `${dash}BEGIN ${label} PRIVATE KEY${dash}`;
		const end = `${dash}END ${label} PRIVATE KEY${dash}`;
		const orphanEnd = `${dash}END RSA PRIVATE KEY${dash}`;
		const largeTail = "x".repeat(4 * 1024 * 1024 + 1);
		await Bun.write(
			filePath,
			["secret-before", begin, "key-body", end, orphanEnd, "clean-suffix", largeTail].join("\n"),
		);
		expect((await fs.stat(filePath)).size).toBeGreaterThan(4 * 1024 * 1024);

		const read = wrapToolWithMetaNotice(tool);
		const preamble = getTextOutput(
			await read.execute("overlong-closure-orphan-preamble", { path: `${filePath}:raw:1-1` }),
		);
		expect(preamble).toBe("[REDACTED:PRIVATE_KEY]");
		expect(preamble).not.toContain("secret-before");

		const suffix = getTextOutput(
			await read.execute("overlong-closure-orphan-suffix", { path: `${filePath}:raw:6-6` }),
		);
		expect(suffix).toBe("clean-suffix");
	});

	it("closes a streamed key block at its matching END after a nested overlong BEGIN", async () => {
		const dash = "-".repeat(5);
		const begin = `${dash}BEGIN RSA PRIVATE KEY${dash}`;
		const nestedBegin = `${dash}BEGIN ${"A".repeat(4097)} PRIVATE KEY${dash}END RSA PRIVATE KEY${dash}`;
		const body = "key-body-before-nested-begin";
		const nestedBody = "key-body-after-nested-begin";
		const end = `${dash}END RSA PRIVATE KEY${dash}`;
		const largePreamble = "x".repeat(4 * 1024 * 1024 + 1);
		await Bun.write(filePath, [largePreamble, begin, body, nestedBegin, nestedBody, end, "clean-after"].join("\n"));
		expect((await fs.stat(filePath)).size).toBeGreaterThan(4 * 1024 * 1024);

		const read = wrapToolWithMetaNotice(tool);
		const nestedSecret = getTextOutput(
			await read.execute("nested-overlong-begin-body", { path: `${filePath}:raw:3-5` }),
		);
		expect(nestedSecret).toBe("[REDACTED:PRIVATE_KEY]\n[REDACTED:PRIVATE_KEY]\n[REDACTED:PRIVATE_KEY]");
		expect(nestedSecret).not.toContain(body);
		expect(nestedSecret).not.toContain(nestedBody);

		const closingEnd = getTextOutput(
			await read.execute("nested-overlong-begin-end", { path: `${filePath}:raw:6-6` }),
		);
		expect(closingEnd).toBe("[REDACTED:PRIVATE_KEY]");

		const after = getTextOutput(await read.execute("nested-overlong-begin-after", { path: `${filePath}:raw:7-7` }));
		expect(after).toBe("clean-after");
	});

	it("closes a streamed key block at an overlong mismatched END", async () => {
		const dash = "-".repeat(5);
		const begin = `${dash}BEGIN RSA PRIVATE KEY${dash}`;
		const overlongEnd = `${dash}END ${"A".repeat(4097)} PRIVATE KEY${dash}`;
		const bodyBefore = "key-body-before-overlong-end";
		const bodyAfter = "key-body-after-overlong-end";
		const largePreamble = "x".repeat(4 * 1024 * 1024 + 1);
		await Bun.write(filePath, [largePreamble, begin, bodyBefore, overlongEnd, bodyAfter, "clean-after"].join("\n"));
		const read = wrapToolWithMetaNotice(tool);
		const keyRange = getTextOutput(await read.execute("overlong-end-range", { path: `${filePath}:raw:3-5` }));
		expect(keyRange).toBe(`[REDACTED:PRIVATE_KEY]\n[REDACTED:PRIVATE_KEY]\n${bodyAfter}`);
		expect(keyRange).not.toContain(bodyBefore);
	});
=======
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
});
