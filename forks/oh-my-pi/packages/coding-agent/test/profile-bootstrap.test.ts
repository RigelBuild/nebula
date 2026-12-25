import { describe, expect, it } from "bun:test";
import { parseArgs } from "../src/cli/args";
import { PROFILE_BOOTSTRAP_BOUNDARY_ARG } from "../src/cli/flag-tables";
import { extractProfileFlags } from "../src/cli/profile-bootstrap";

describe("extractProfileFlags", () => {
	const profile = ["--profile", "work"];
	const alias = ["--alias", "omp-work"];
	const end = ["--", ...profile, ...alias];

	it.each<[string, string[], string[], string?, string?]>([
		["separate profile value", profile, [], "work"],
		["inline profile value", ["foo", "--profile=work", "bar"], ["foo", "bar"], "work"],
		["literal string flag value", ["--system-prompt", ...profile], ["--system-prompt", ...profile]],
		["after a string flag value", ["--system-prompt", "hello", ...profile], ["--system-prompt", "hello"], "work"],
		["after end-of-options", end, end],
		["after a subcommand", ["grep", ...profile], ["grep", ...profile]],
		["before a subcommand", [...profile, "grep", ...profile], ["grep", ...profile], "work"],
		["explicit launch", ["launch", ...profile, ...alias], ["launch"], "work", "omp-work"],
		["explicit ACP", ["acp", ...profile], ["acp"], "work"],
		["subcommand-like text", ["launch", "grep", ...profile], ["launch", "grep"], "work"],
		["positional launch text", ["hello", "grep", ...profile], ["hello", "grep"], "work"],
		["implicit launch flag", ["--model", "opus", "grep", ...profile], ["--model", "opus", "grep"], "work"],
		["subcommand-like profile name", ["--profile", "config", "later"], ["later"], "config"],
		["extension value", ["--ext", "config", ...profile], ["--ext", "config"], "work"],
		["flag-looking extension successor", ["--ext", ...profile], ["--ext"], "work"],
		["alias after an extension flag", ["--ext", ...alias], ["--ext"], undefined, "omp-work"],
		["end-of-options after an extension flag", ["--ext", ...end], ["--ext", ...end]],
		["inline extension value", ["--ext=x", ...profile], ["--ext=x"], "work"],
	])("handles %s", (_case, input, argv, profile = undefined, aliasName = undefined) => {
		expect(extractProfileFlags(input)).toEqual({ argv, profile, aliasName });
	});

	it.each<[string[], string?]>([
		[["--resume", "id"], "id"],
		[["--resume"]],
		[["--resume", ""]],
		[["--session=/s.jsonl"], "/s.jsonl"],
		// A later bare flag opens the picker, as in args.ts; a bare --restore keeps the session.
		[["--session", "/s.jsonl", "--resume"]],
		[["--session", "/s.jsonl", "--restore"], "/s.jsonl"],
		[["--list-models", "@models.txt"]],
	])("preserves optional-value arguments before a profile (%j)", (argv, resume = undefined) =>
		expect(extractProfileFlags([...argv, ...profile])).toEqual({
			argv,
			profile: "work",
			aliasName: undefined,
			resume,
		}),
	);

	it.each(["--print", "-p"])("recognizes value-less launch flag %s", flag => {
		expect(extractProfileFlags([flag, ...profile])).toEqual({ argv: [flag], profile: "work", aliasName: undefined });
	});

	it.each([
		["--profile", "--profile requires a profile name"],
		["--alias", "--alias requires a command name"],
	])("rejects a missing value for %s", (flag, error) => {
		for (const input of [[flag], [flag, "--version"], [`${flag}=`]]) {
			expect(() => extractProfileFlags(input)).toThrow(error);
		}
	});

	it.each(["resume", "plan", "some-ext-flag"])("preserves the prompt boundary after --%s", name => {
		const flag = `--${name}`;
		const extracted = extractProfileFlags([flag, ...profile, "follow up"]);
		expect(extracted).toEqual({
			argv: [flag, PROFILE_BOOTSTRAP_BOUNDARY_ARG, "follow up"],
			profile: "work",
			aliasName: undefined,
		});
		const parsed = parseArgs(extracted.argv, new Map([["some-ext-flag", { type: "string" }]]));
		expect(parsed.messages).toEqual(["follow up"]);
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
	});

	it("does not consume empty-string resume values before a trailing profile", () => {
		// Shared OPTIONAL_FLAGS metadata drives the bootstrap too. Empty string is
		// "no value" for resume/session aliases, so the bootstrap must release it
		// and still activate the trailing --profile.
		const result = extractProfileFlags(["--resume", "", "--profile", "work"]);
		expect(result.argv).toEqual(["--resume", ""]);
		expect(result.profile).toBe("work");
	});

	it("honors `--` and stops scanning for flags", () => {
		const result = extractProfileFlags(["--", "--profile", "foo", "--alias", "bar"]);
		expect(result.profile).toBeUndefined();
		expect(result.aliasName).toBeUndefined();
		expect(result.argv).toEqual(["--", "--profile", "foo", "--alias", "bar"]);
	});

	it("rejects --profile without a value", () => {
		expect(() => extractProfileFlags(["--profile"])).toThrow("--profile requires a profile name");
		expect(() => extractProfileFlags(["--profile", "--version"])).toThrow("--profile requires a profile name");
		expect(() => extractProfileFlags(["--profile="])).toThrow("--profile requires a profile name");
	});

	it("rejects --alias without a value", () => {
		expect(() => extractProfileFlags(["--alias"])).toThrow("--alias requires a command name");
		expect(() => extractProfileFlags(["--alias", "--profile"])).toThrow("--alias requires a command name");
		expect(() => extractProfileFlags(["--alias="])).toThrow("--alias requires a command name");
	});

	it("stops extracting global flags at a subcommand boundary", () => {
		// `omp grep --profile <path>` must reach the grep subcommand intact; the
		// bootstrap must not treat `--profile <path>` as a profile selection.
		const result = extractProfileFlags(["grep", "--profile", "packages/coding-agent/src/cli.ts"]);
		expect(result.profile).toBeUndefined();
		expect(result.argv).toEqual(["grep", "--profile", "packages/coding-agent/src/cli.ts"]);
	});

	it("extracts a global --profile that precedes a subcommand", () => {
		const result = extractProfileFlags(["--profile", "work", "grep", "foo"]);
		expect(result.profile).toBe("work");
		expect(result.argv).toEqual(["grep", "foo"]);
	});

	it("treats explicit launch as the default command and keeps extracting globals", () => {
		expect(extractProfileFlags(["launch", "--profile", "work", "--alias", "omp-work"])).toEqual({
			argv: ["launch"],
			profile: "work",
			aliasName: "omp-work",
		});
	});

	it("treats explicit acp as launch-shaped and keeps extracting globals", () => {
		expect(extractProfileFlags(["acp", "--profile", "work"])).toEqual({
			argv: ["acp"],
			profile: "work",
			aliasName: undefined,
		});
	});

	it("treats later subcommand-shaped words as launch text after explicit launch", () => {
		const result = extractProfileFlags(["launch", "grep", "--profile", "work"]);
		expect(result.profile).toBe("work");
		expect(result.argv).toEqual(["launch", "grep"]);
	});

	it("still extracts --profile after a non-subcommand positional (launch message)", () => {
		const result = extractProfileFlags(["hello", "--profile", "work"]);
		expect(result.profile).toBe("work");
		expect(result.argv).toEqual(["hello"]);
	});

	it("continues extracting launch profiles after later subcommand-shaped words", () => {
		const result = extractProfileFlags(["hello", "grep", "--profile", "work"]);
		expect(result.profile).toBe("work");
		expect(result.argv).toEqual(["hello", "grep"]);
	});

	it("continues extracting launch profiles after launch flags before subcommand-shaped words", () => {
		const result = extractProfileFlags(["--model", "opus", "grep", "--profile", "work"]);
		expect(result.profile).toBe("work");
		expect(result.argv).toEqual(["--model", "opus", "grep"]);
	});

	it("does not treat a --profile value that names a subcommand as a boundary", () => {
		const result = extractProfileFlags(["--profile", "config", "later"]);
		expect(result.profile).toBe("config");
		expect(result.argv).toEqual(["later"]);
	});

	it("exempts known value-less launch flags so a trailing profile still activates", () => {
		// Boolean launch flags (--print, --yolo, --no-tools, -p) take no value, so
		// the token after them is a fresh argument: `omp --print --profile work`
		// must still select the profile.
		expect(extractProfileFlags(["--print", "--profile", "work"])).toEqual({
			argv: ["--print"],
			profile: "work",
			aliasName: undefined,
		});
		expect(extractProfileFlags(["--yolo", "--profile", "work"])).toEqual({
			argv: ["--yolo"],
			profile: "work",
			aliasName: undefined,
		});
		expect(extractProfileFlags(["--no-tools", "--profile", "work"])).toEqual({
			argv: ["--no-tools"],
			profile: "work",
			aliasName: undefined,
		});
		expect(extractProfileFlags(["--reapply-config", "--profile", "work"])).toEqual({
			argv: ["--reapply-config"],
			profile: "work",
			aliasName: undefined,
		});
		expect(extractProfileFlags(["-p", "--profile", "work"])).toEqual({
			argv: ["-p"],
			profile: "work",
			aliasName: undefined,
		});
	});

	it("protects a value-like successor of an unknown (extension) string flag", () => {
		// The bootstrap runs before extensions load and cannot know that `--bar`
		// is a string flag consuming its next token. When the successor is
		// value-like (does not start with `-`), `parseArgs` consumes it as the
		// extension flag's value, so the bootstrap forwards it untouched and never
		// mis-reads it as a global flag — even when it spells a subcommand name.
		expect(extractProfileFlags(["--bar", "value", "--profile", "work"])).toEqual({
			argv: ["--bar", "value"],
			profile: "work",
			aliasName: undefined,
		});
		expect(extractProfileFlags(["--bar", "config"])).toEqual({
			argv: ["--bar", "config"],
			profile: undefined,
			aliasName: undefined,
		});
	});

	it("does not hide a global --profile/--alias behind an unknown flag with a flag-looking successor", () => {
		// `parseArgs` never hands a flag-looking successor to an extension flag:
		// boolean extension flags consume nothing, and string extension flags only
		// consume value-like (non-`-`) successors. So `omp --some-ext-flag --profile
		// work` must still select profile `work`; the prior bootstrap forwarded
		// `--profile` as a protected successor and silently fell back to default.
		expect(extractProfileFlags(["--some-ext-flag", "--profile", "work"])).toEqual({
			argv: ["--some-ext-flag"],
			profile: "work",
			aliasName: undefined,
		});
		expect(extractProfileFlags(["--some-ext-flag", "--alias", "omp-work"])).toEqual({
			argv: ["--some-ext-flag"],
			profile: undefined,
			aliasName: "omp-work",
		});
	});

	it("treats a `--` successor of an unknown flag as end-of-options, not a protected value", () => {
		// `--` is the parser's end-of-options marker even after a string extension
		// flag. The bootstrap keeps that single meaning: everything after is
		// forwarded verbatim, so a `--profile` fenced behind `--` never silently
		// activates.
		expect(extractProfileFlags(["--some-ext-flag", "--", "--profile", "work"])).toEqual({
			argv: ["--some-ext-flag", "--", "--profile", "work"],
			profile: undefined,
			aliasName: undefined,
		});
	});

	it("still extracts a trailing profile after an unknown flag that carries its own =value", () => {
		// `--bar=x` carries its value inline, so the following token is a fresh
		// argument and the trailing --profile is a genuine global flag.
		expect(extractProfileFlags(["--bar=x", "--profile", "work"])).toEqual({
			argv: ["--bar=x"],
			profile: "work",
			aliasName: undefined,
		});
=======
		expect(parsed.unknownFlags.has("some-ext-flag")).toBe(false);
		if (name === "resume") expect(parsed.resume).toBe(true);
		if (name === "plan") {
			expect(parsed.plan).toBeUndefined();
			const shadowed = parseArgs(extracted.argv, new Map([["plan", { type: "boolean" }]]));
			expect(shadowed.unknownFlags.get("plan")).toBe(true);
			expect(shadowed.plan).toBeUndefined();
			expect(shadowed.messages).toEqual(["follow up"]);
		}
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	});
});
