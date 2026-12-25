import { afterAll, describe, expect, test } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { disposeAllVmContexts } from "@oh-my-pi/pi-coding-agent/eval/js/context-manager";
import { createBrowserPrelude } from "@oh-my-pi/pi-coding-agent/tools/browser";
import { publicHeaders } from "@oh-my-pi/pi-coding-agent/tools/browser/network";
import { releaseAllTabs } from "@oh-my-pi/pi-coding-agent/tools/browser/tab-supervisor";
import type { ToolSession } from "@oh-my-pi/pi-coding-agent/tools/index";
=======
import { browserHost, disposeBrowsers, valueOf } from "../helpers/Ucodingagen6";
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
import { chromiumAvailable } from "./chromium-probe";

describe("public network headers", () => {
	test("masks cookie headers", () => {
		expect(publicHeaders({ Cookie: "a=b" })).toEqual({ Cookie: "***" });
	});
});

function expectMaskedOrAbsent(value: string | undefined): void {
	expect(value === undefined || value === "***").toBe(true);
}

const CHROMIUM_AVAILABLE = await chromiumAvailable();
const cors = { "access-control-allow-origin": "*" };
const server = Bun.serve({
	port: 0,
	fetch(request) {
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		const { pathname } = new URL(request.url);
		if (pathname === "/seed") {
			return new Response("seed", {
				headers: {
					"set-cookie": "session=omp-cookie-secret; Path=/; SameSite=Lax",
					"x-csrf-token": "omp-response-csrf-secret",
					"access-control-allow-origin": "*",
				},
			});
		}
		if (pathname === "/text") {
			return new Response("response body", {
				headers: { "content-type": "text/plain", "access-control-allow-origin": "*" },
			});
		}
		if (pathname === "/api") {
			return Response.json(
				{ source: "fixture" },
				{
					headers: {
						"access-control-allow-origin": "*",
						"x-xsrf-token": "omp-response-xsrf-secret",
					},
				},
			);
		}
		if (pathname === "/image") {
			return new Response(Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), {
				headers: { "content-type": "image/png", "access-control-allow-origin": "*" },
			});
		}
		return new Response("<!doctype html><title>network fixture</title>", {
			headers: { "content-type": "text/html" },
		});
=======
		switch (new URL(request.url).pathname) {
			case "/api":
				return Response.json({ source: "fixture" }, { headers: cors });
			case "/text":
				return new Response("response body", { headers: { "content-type": "text/plain", ...cors } });
			case "/graphql":
				return new Response(JSON.stringify({ data: { viewer: "fixture" } }), {
					headers: { "content-type": "application/graphql; charset=UTF-8", ...cors },
				});
			case "/ndjson":
				return new Response('{"n":1}\n{"n":"é"}\n', {
					headers: { "content-type": "application/x-ndjson", ...cors },
				});
			case "/image":
				return new Response(Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), {
					headers: { "content-type": "image/png", ...cors },
				});
			default:
				return new Response("<!doctype html><title>network fixture</title>", {
					headers: { "content-type": "text/html" },
				});
		}
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	},
});
const baseUrl = `http://127.0.0.1:${server.port}`;
const harPath = path.join(os.tmpdir(), `omp-browser-network-${process.pid}-${Date.now()}.har`);
const FETCH_API = `return await tab.evaluate(async url => await (await fetch(url)).json(), ${JSON.stringify(`${baseUrl}/api`)})`;
const fetchAll = (urls: string[]) =>
	`await tab.evaluate(async urls => { for (const url of urls) await fetch(url); }, ${JSON.stringify(urls)});`;

/** Run code that leaves the page's CDP session unable to answer `Fetch.disable`. */
const STALL_FETCH_DISABLE = `const client = page._client();
const send = client.send.bind(client);
client.send = (method, ...args) => (method === "Fetch.disable" ? Promise.withResolvers().promise : send(method, ...args));`;

/** A fresh host with tab `name` open on the fixture page. */
async function openTab(name: string, extra: object = {}) {
	const host = browserHost();
	await host.invoke({ action: "open", name, url: `${baseUrl}/`, ...extra });
	return host;
}

afterAll(async () => {
	await disposeBrowsers();
	server.stop(true);
	await fs.rm(harPath, { force: true });
});

describe.skipIf(!CHROMIUM_AVAILABLE)("browser network helpers", () => {
	test("persists cooperative routes across runs and removes them with unroute", async () => {
		const { run, call } = await openTab("routes");
		await call("routes", "route", "**/api", { body: { source: "route" } });
		expect(await run("routes", FETCH_API)).toEqual({ source: "route" });

		const intercepted = `let seen = 0;
await page.setRequestInterception(true);
page.on("request", async request => {
  if (request.url().endsWith("/api")) seen += 1;
  if (!request.isInterceptResolutionHandled()) await request.continue({}, 5);
});
const body = await tab.evaluate(async url => await (await fetch(url)).json(), ${JSON.stringify(`${baseUrl}/api`)});
return { body, seen };`;
		expect(await run("routes", intercepted)).toEqual({ body: { source: "route" }, seen: 1 });

		await call("routes", "unroute", "**/api");
		expect(await run("routes", FETCH_API)).toEqual({ source: "fixture" });
	});

	test("limits abort routes by resource type", async () => {
		const { run, call } = await openTab("resource-route");
		await call("resource-route", "route", "**/image", { abort: true, resourceType: "image" });
		const code = `return await tab.evaluate(async url => {
  const fetched = await fetch(url).then(response => response.status);
  const image = await new Promise(resolve => {
    const element = new Image();
    element.onload = () => resolve("loaded");
    element.onerror = () => resolve("blocked");
    element.src = url;
  });
  return { fetched, image };
}, ${JSON.stringify(`${baseUrl}/image`)})`;
		expect(await run("resource-route", code)).toEqual({ fetched: 200, image: "blocked" });
	});

	test("filters request logs, loads response bodies, and writes matching HAR entries", async () => {
		const { run, call } = await openTab("log");
		await call("log", "clearRequests");
		await run("log", fetchAll([`${baseUrl}/text`, `${baseUrl}/missing`]));
		const successful = await call<{ id: string; url: string; status: number }[]>("log", "requests", {
			status: "2xx",
		});
		const textRequest = successful.find(request => request.url.endsWith("/text"));
		expect(textRequest?.status).toBe(200);
		expect((await call<{ body?: unknown }>("log", "request", textRequest!.id)).body).toBe("response body");

<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
		await invoke({ action: "call", name: "log", chain: [{ method: "harStart", args: [{ content: "text" }] }] });
		await invoke({
			action: "run",
			name: "log",
			code: `await tab.evaluate(async urls => { for (const url of urls) await fetch(url, { headers: { "X-CSRF-Token": "omp-request-csrf-secret", "X-XSRF-TOKEN": "omp-request-xsrf-secret", "X-CSRFToken": "omp-request-csrftoken-secret" } }); }, ${JSON.stringify([
				`${baseUrl}/seed`,
				`${baseUrl}/text?har=1`,
				`${baseUrl}/api?har=2`,
			])});`,
		});
		const publicRequests = valueOf(
			await invoke({ action: "call", name: "log", chain: [{ method: "requests", args: [] }] }),
		) as Array<{ id: string; url: string; requestHeaders: Record<string, string>; responseHeaders?: Record<string, string> }>;
		const capturedApi = publicRequests.find(request => request.url.endsWith("/api?har=2"));
		const capturedSeed = publicRequests.find(request => request.url.endsWith("/seed"));
		expect(capturedApi).toBeDefined();
		expect(capturedSeed).toBeDefined();
		// Puppeteer request.headers() may include or omit browser-added cookies.
		expectMaskedOrAbsent(Object.entries(capturedApi!.requestHeaders).find(([name]) => name.toLowerCase() === "cookie")?.[1]);
		for (const name of ["x-csrf-token", "x-xsrf-token", "x-csrftoken"]) {
			expect(Object.entries(capturedApi!.requestHeaders).find(([header]) => header.toLowerCase() === name)?.[1]).toBe("***");
		}
		expect(Object.entries(capturedSeed!.responseHeaders ?? {}).find(([name]) => name.toLowerCase() === "set-cookie")?.[1]).toBe("***");
		expect(Object.entries(capturedSeed!.responseHeaders ?? {}).find(([name]) => name.toLowerCase() === "x-csrf-token")?.[1]).toBe("***");
		const apiDetail = valueOf(
			await invoke({ action: "call", name: "log", chain: [{ method: "request", args: [capturedApi!.id] }] }),
		) as { requestHeaders: Record<string, string> };
		expectMaskedOrAbsent(Object.entries(apiDetail.requestHeaders).find(([name]) => name.toLowerCase() === "cookie")?.[1]);
		for (const name of ["x-csrf-token", "x-xsrf-token", "x-csrftoken"]) {
			expect(Object.entries(apiDetail.requestHeaders).find(([header]) => header.toLowerCase() === name)?.[1]).toBe("***");
		}
		const stoppedPath = valueOf(
			await invoke({
				action: "call",
				name: "log",
				chain: [{ method: "harStop", args: [{ path: harPath }] }],
			}),
		);
		expect(stoppedPath).toBe(harPath);
		const harText = await Bun.file(harPath).text();
		expect(harText).not.toContain("omp-cookie-secret");
		const har = JSON.parse(harText) as {
			log: {
				entries: Array<{
					request: { url: string; headers: Array<{ name: string; value: string }>; cookies: unknown[] };
					response: { headers: Array<{ name: string; value: string }>; cookies: unknown[] };
				}>;
			};
		};
		expect(har.log.entries).toHaveLength(3);
		const serialized = JSON.stringify(har);
		for (const secret of [
			"omp-cookie-secret",
			"omp-response-csrf-secret",
			"omp-response-xsrf-secret",
			"omp-request-csrf-secret",
			"omp-request-xsrf-secret",
			"omp-request-csrftoken-secret",
		]) {
			expect(serialized).not.toContain(secret);
		}
		const seedHarEntry = har.log.entries.find(entry => entry.request.url.endsWith("/seed"));
		const apiHarEntry = har.log.entries.find(entry => entry.request.url.endsWith("/api?har=2"));
		expect(seedHarEntry).toBeDefined();
		expect(apiHarEntry).toBeDefined();
		expect(seedHarEntry!.response.headers.find(header => header.name.toLowerCase() === "set-cookie")?.value).toBe("***");
		expect(seedHarEntry!.response.headers.find(header => header.name.toLowerCase() === "x-csrf-token")?.value).toBe("***");
		expectMaskedOrAbsent(apiHarEntry!.request.headers.find(header => header.name.toLowerCase() === "cookie")?.value);
		for (const name of ["x-csrf-token", "x-xsrf-token", "x-csrftoken"]) {
			expect(apiHarEntry!.request.headers.find(header => header.name.toLowerCase() === name)?.value).toBe("***");
		}
		for (const entry of har.log.entries) {
			expect(entry.request.cookies).toEqual([]);
			expect(entry.response.cookies).toEqual([]);
		}

=======
		await call("log", "harStart", { content: "text" });
		await run("log", fetchAll([`${baseUrl}/text?har=1`, `${baseUrl}/api?har=2`]));
		expect(await call("log", "harStop", { path: harPath })).toBe(harPath);
		const har = JSON.parse(await Bun.file(harPath).text()) as { log: { entries: unknown[] } };
		expect(har.log.entries).toHaveLength(2);
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
	});

	test("reads GraphQL and NDJSON response bodies as text", async () => {
		const { run, call } = await openTab("bodies");
		await call("bodies", "clearRequests");
		const paths = ["/graphql", "/ndjson"];
		await run("bodies", fetchAll(paths.map(pathname => `${baseUrl}${pathname}`)));
		const logged = await call<{ id: string; url: string }[]>("bodies", "requests");
		const bodies: Record<string, unknown> = {};
		for (const pathname of paths) {
			const record = logged.find(request => request.url.endsWith(pathname));
			bodies[pathname] = (await call<{ body?: unknown }>("bodies", "request", record!.id)).body;
		}
		expect(bodies).toEqual({
			"/graphql": '{"data":{"viewer":"fixture"}}',
			"/ndjson": '{"n":1}\n{"n":"é"}\n',
		});
	});

	test("enforces allowed_domains and logs blocked cross-host fetches", async () => {
		const { run, call } = await openTab("allowlist", { allowed_domains: ["127.0.0.1"] });
		const code = `return await tab.evaluate(async urls => {
  const allowed = await fetch(urls.allowed).then(response => response.text());
  const blocked = await fetch(urls.blocked).then(() => false, () => true);
  return { allowed, blocked };
}, ${JSON.stringify({ allowed: `${baseUrl}/text`, blocked: `http://localhost:${server.port}/text` })})`;
		expect(await run("allowlist", code)).toEqual({ allowed: "response body", blocked: true });
		expect(await call("allowlist", "allowedDomains")).toEqual(["127.0.0.1"]);
		const blocked = await call<{ failureText?: string }[]>("allowlist", "requests", { filter: "localhost" });
		expect(blocked.some(request => request.failureText === "blocked by allowed_domains")).toBe(true);
	});

	test("keeps a run's result when interception cannot be reset, touched or not", async () => {
		const { run, invoke } = await openTab("stuck-interception");
		expect(await run("stuck-interception", `${STALL_FETCH_DISABLE}\nreturn "done";`)).toBe("done");

		const completed = await invoke({
			action: "run",
			name: "stuck-interception",
			code: `await page.setRequestInterception(true);\n${STALL_FETCH_DISABLE}\nreturn "done";`,
		});
		expect(valueOf(completed)).toBe("done");
		// The result arrives with the reattach and what it reset, not in place of them.
		const notes = completed.content.flatMap(block => (block.type === "text" ? [block.text] : []));
		expect(
			notes.some(
				note =>
					note.includes("interception could not be reset after this run") &&
					note.includes("reattached to a new worker") &&
					note.includes("tab.route routes"),
			),
		).toBe(true);
		expect(await run("stuck-interception", FETCH_API)).toEqual({ source: "fixture" });
	});

	test("keeps a failed run's own error when its interception cannot be reset", async () => {
		const { run, invoke } = await openTab("failed-stuck-interception");
		// Before: the cleanup failure replaced the run's error.
		const failure = await invoke({
			action: "run",
			name: "failed-stuck-interception",
			code: `await page.setRequestInterception(true);\n${STALL_FETCH_DISABLE}\nthrow new Error("PRIMARY");`,
		}).catch((error: unknown) => error);
		const message = failure instanceof Error ? failure.message : "";
		expect(message).toStartWith("PRIMARY");
		expect(message).toContain(
			"Browser request interception could not be reset after this run; the tab was reattached",
		);
		expect(await run("failed-stuck-interception", `return "next";`)).toBe("next");
	});

	test("keeps Authorization values out of the tool result for listed and detailed requests", async () => {
		const { invoke } = browserHost();
		const token = "synthetic-19582-token";
		await invoke({ action: "open", name: "auth", url: `${baseUrl}/` });
		await invoke({ action: "call", name: "auth", chain: [{ method: "clearRequests", args: [] }] });
		await invoke({
			action: "run",
			name: "auth",
			code: `await tab.evaluate(async url => { await fetch(url, { headers: { Authorization: ${JSON.stringify(token)} } }); }, ${JSON.stringify(`${baseUrl}/api`)});`,
		});
		const listing = await invoke({ action: "call", name: "auth", chain: [{ method: "requests", args: [] }] });
		expect(JSON.stringify(listing)).not.toContain(token);
		const record = (valueOf(listing) as Array<{ id: string; url: string }>).find(request =>
			request.url.endsWith("/api"),
		);
		expect(record).toBeDefined();
		const detail = await invoke({ action: "call", name: "auth", chain: [{ method: "request", args: [record!.id] }] });
		expect(JSON.stringify(detail)).not.toContain(token);
	});
});
