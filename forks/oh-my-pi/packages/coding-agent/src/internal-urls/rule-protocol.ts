/**
 * Protocol handler for rule:// URLs.
 *
 * URL forms:
 * - rule://<name> - Reads rule content
 */
import * as fs from "node:fs/promises";
import { isEnoent, parseFrontmatter } from "@oh-my-pi/pi-utils";
import { getActiveRules, type Rule } from "../capability/rule";
import ruleDoc from "../prompts/internal-urls/rule.md" with { type: "text" };
import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeHost,
	SchemeSpec,
	UrlCompletion,
} from "./types";

/** Rule addressed by `url` among the caller's rules; undefined when none has that name. Throws on a nameless URL. */
function lookupRule(url: InternalUrl, context?: ResolveContext): { rule: Rule | undefined; rules: readonly Rule[] } {
	const rules = context?.rules ?? getActiveRules();
	const ruleName = url.rawHost || url.hostname;
	if (!ruleName) {
		throw new Error("rule:// URL requires a rule name: rule://<name>");
	}
	return { rule: rules.find(r => r.name === ruleName), rules };
}

function findRule(url: InternalUrl, context?: ResolveContext): Rule {
	const { rule, rules } = lookupRule(url, context);
	if (!rule) {
		const ruleName = url.rawHost || url.hostname;
		const available = rules.map(r => r.name);
		const availableStr = available.length > 0 ? available.join(", ") : "none";
		throw new Error(`Unknown rule: ${ruleName}\nAvailable: ${availableStr}`);
	}
	return rule;
}

export class RuleProtocolHandler implements ProtocolHandler {
	readonly scheme = "rule";
	/** Virtual: resolved content is the rule body with frontmatter stripped, not the rule file's bytes. */
	readonly spec: SchemeSpec = {
		backing: "virtual",
		selectors: "lines",
		immutable: true,
		linkable: true,
	};

	/** Advertised only when the rulebook has addressable rules. */
	promptDoc(host: SchemeHost): string | undefined {
		return host.ruleCount > 0 ? ruleDoc.trim() : undefined;
	}

	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		const rule = findRule(url, context);
		let content = rule.content;
		if (rule._source.provider !== "builtin-defaults" && rule.path === rule._source.path) {
			try {
				const source = await fs.readFile(rule.path, "utf-8");
				content = parseFrontmatter(source, { source: rule.path }).body;
			} catch (error) {
				if (!isEnoent(error)) throw error;
			}
		}
		return {
			url: url.href,
			content,
			contentType: "text/markdown",
			size: Buffer.byteLength(content, "utf-8"),
			sourcePath: rule.path,
			notes: [],
		};
	}

	/** Rule source file (with frontmatter); null for unknown rules and rules with no file on disk. */
	async locate(url: InternalUrl, context?: ResolveContext): Promise<string | null> {
		const { rule } = lookupRule(url, context);
		if (!rule?.path) return null;
		try {
			await fs.stat(rule.path);
			return rule.path;
		} catch (error) {
			if (isEnoent(error)) return null;
			throw error;
		}
	}

	async complete(_query?: string, context?: ResolveContext): Promise<UrlCompletion[]> {
		return (context?.rules ?? getActiveRules()).map(rule => ({
			value: rule.name,
			...(rule.description ? { description: rule.description } : {}),
		}));
	}
}
