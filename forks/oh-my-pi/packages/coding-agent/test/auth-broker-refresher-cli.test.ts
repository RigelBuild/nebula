import { describe, expect, test } from "bun:test";
import { resolveDisableRefresher } from "../src/cli/auth-broker-refresher";

describe("auth-broker serve background refresher", () => {
	test("the refresher remains enabled by default", () => {
		expect(resolveDisableRefresher(undefined, {})).toBe(false);
	});

	test("--disable-refresher disables the background refresher", () => {
		expect(resolveDisableRefresher(true, {})).toBe(true);
	});

	test("OMP_AUTH_BROKER_DISABLE_REFRESHER=1 disables the background refresher", () => {
		expect(resolveDisableRefresher(undefined, { OMP_AUTH_BROKER_DISABLE_REFRESHER: "1" })).toBe(true);
	});

	test("other environment values leave the refresher enabled", () => {
		for (const value of ["0", ""]) {
			expect(resolveDisableRefresher(undefined, { OMP_AUTH_BROKER_DISABLE_REFRESHER: value })).toBe(false);
		}
	});
});
