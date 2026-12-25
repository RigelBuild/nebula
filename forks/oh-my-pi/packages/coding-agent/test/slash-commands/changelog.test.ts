import { describe, expect, it, vi } from "bun:test";
import {
	CHANGELOG_COMMAND_USAGE,
	getChangelogPath,
	parseChangelog,
	RECENT_CHANGELOG_ENTRY_LIMIT,
} from "@oh-my-pi/pi-coding-agent/utils/changelog";
import { acpSlash, tuiSlash } from "../helpers/codingagen-29";

async function printedHeadings(input: string): Promise<string[]> {
	const h = acpSlash({});
	await h.run(input);
	return h.printed().match(/^## \[[^\]]+\]/gm) ?? [];
}

describe("/changelog", () => {
	it("shows the recent default, one release for bare last, N releases for last N, and all for full", async () => {
		const all = await parseChangelog(getChangelogPath());
		expect(all.length).toBeGreaterThan(RECENT_CHANGELOG_ENTRY_LIMIT);
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c

		const recent = acpRuntime();
		await executeAcpBuiltinSlashCommand("/changelog", recent.runtime);
		expect(versionHeadings(recent.chunks.join("\n"))).toEqual(
			all
				.slice(0, RECENT_CHANGELOG_ENTRY_LIMIT)
				.map(
					entry =>
						`## [${entry.major}.${entry.minor}.${entry.patch}${entry.prerelease ? `-${entry.prerelease}` : ""}]`,
				),
		);

		const last = acpRuntime();
		await executeAcpBuiltinSlashCommand("/changelog last", last.runtime);
		expect(versionHeadings(last.chunks.join("\n"))).toEqual([
			`## [${all[0]!.major}.${all[0]!.minor}.${all[0]!.patch}${all[0]!.prerelease ? `-${all[0]!.prerelease}` : ""}]`,
		]);

		const lastTwo = acpRuntime();
		await executeAcpBuiltinSlashCommand("/changelog last 2", lastTwo.runtime);
		expect(versionHeadings(lastTwo.chunks.join("\n"))).toEqual(
			all
				.slice(0, 2)
				.map(
					entry =>
						`## [${entry.major}.${entry.minor}.${entry.patch}${entry.prerelease ? `-${entry.prerelease}` : ""}]`,
				),
		);

		const full = acpRuntime();
		await executeAcpBuiltinSlashCommand("/changelog full", full.runtime);
		const headings = all.map(
			entry => `## [${entry.major}.${entry.minor}.${entry.patch}${entry.prerelease ? `-${entry.prerelease}` : ""}]`,
		);
		expect(versionHeadings(full.chunks.join("\n"))).toEqual(headings);
=======
		const headings = all.map(entry => `## [${entry.major}.${entry.minor}.${entry.patch}]`);
		expect(await printedHeadings("/changelog")).toEqual(headings.slice(0, RECENT_CHANGELOG_ENTRY_LIMIT));
		expect(await printedHeadings("/changelog last")).toEqual(headings.slice(0, 1));
		expect(await printedHeadings("/changelog last 2")).toEqual(headings.slice(0, 2));
		expect(await printedHeadings("/changelog full")).toEqual(headings);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	});

	it.each([
		["/changelog last 0", "positive integer"],
		["/changelog yesterday", CHANGELOG_COMMAND_USAGE],
	])("rejects %j", async (input, message) => {
		const h = acpSlash({});
		await h.run(input);
		expect(h.printed()).toContain(message);
	});

	it("forwards TUI args and clears the editor", async () => {
		const h = tuiSlash({ handleChangelogCommand: vi.fn(async () => {}) });
		expect(await h.run("/changelog last 3")).toBe(true);
		expect(h.handleChangelogCommand).toHaveBeenCalledWith("last 3");
		expect(h.composer.clearDraft).toHaveBeenCalledWith({ recall: false });
	});
});
