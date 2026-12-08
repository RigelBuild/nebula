import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const cotal = fileURLToPath(new URL("..", import.meta.url));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const sdk = { version: "22.23.3", headers: sha256("fixture headers"), libraries: { x64: sha256("fixture x64 library"), arm64: sha256("fixture arm64 library") } };
const inputs = [
  ["win32", "x64", "WORKSPACE_NATIVE_X64"], ["win32", "arm64", "WORKSPACE_NATIVE_ARM64"],
  ["darwin", "x64", "WORKSPACE_NATIVE_DARWIN_X64"], ["darwin", "arm64", "WORKSPACE_NATIVE_DARWIN_ARM64"],
];
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgSign=false", "-c", `core.hooksPath=${join(cwd, "no-hooks")}`, ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** Minimal binary that passes verifyNative's header checks for the platform and architecture. */
function binary(platform, arch) {
  if (platform === "win32") {
    const bytes = Buffer.alloc(96);
    bytes.write("MZ", 0, "ascii");
    bytes.writeUInt32LE(64, 60);
    bytes.write("PE\0\0", 64, "ascii");
    bytes.writeUInt16LE(arch === "x64" ? 0x8664 : 0xaa64, 68);
    bytes.writeUInt16LE(0x2000, 86);
    return bytes;
  }
  const bytes = Buffer.alloc(32);
  bytes.writeUInt32LE(0xfeedfacf, 0);
  bytes.writeUInt32LE(arch === "x64" ? 0x01000007 : 0x0100000c, 4);
  bytes.writeUInt32LE(8, 12);
  return bytes;
}

test("assembles natives from committed sources in a nested forks/cotal checkout", () => {
  const base = mkdtempSync(join(tmpdir(), "workspace-natives-"));
  try {
    // The checkout root is the git toplevel; forks/cotal is a subdirectory, as in nebula.
    const checkout = join(base, "checkout");
    const pkg = join(checkout, "forks", "cotal");
    const ws = join(pkg, "packages", "workspace");
    const sources = {
      "native/win32-process.c": "fixture win32 process identity",
      "native/win32-system-id.cpp": "fixture win32 system id",
      "native/darwin-process.c": "fixture darwin process identity",
      "native/node-sdk.json": JSON.stringify(sdk),
      "scripts/build-native.mjs": "fixture build recipe",
      "scripts/native-contract.mjs": readFileSync(join(cotal, "packages", "workspace", "scripts", "native-contract.mjs")),
    };
    const sourceHashes = Object.fromEntries(Object.entries(sources).map(([path, bytes]) => [path, sha256(bytes)]));
    mkdirSync(checkout, { recursive: true });
    git(checkout, "init", "-q");
    for (const [path, bytes] of Object.entries(sources)) {
      mkdirSync(dirname(join(ws, path)), { recursive: true });
      writeFileSync(join(ws, path), bytes);
    }
    mkdirSync(join(pkg, "scripts"), { recursive: true });
    copyFileSync(join(cotal, "scripts", "workspace-assemble-natives.mjs"), join(pkg, "scripts", "workspace-assemble-natives.mjs"));
    git(checkout, "add", ".");
    git(checkout, "commit", "-qm", "test: nested natives fixture");
    const source = git(checkout, "rev-parse", "HEAD");

    const env = { ...process.env };
    delete env.NATIVE_SOURCE;
    for (const [platform, arch, variable] of inputs) {
      const dir = join(base, "inputs", `${platform}-${arch}`);
      const bytes = binary(platform, arch);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, platform === "win32" ? "creation.node" : "process.node"), bytes);
      writeFileSync(join(dir, "build.json"), JSON.stringify({
        version: 1, platform, arch, nodeApi: 8, source, sourceHashes,
        nodeHeaders: sdk.version, compiler: "fixture-cc", headersSha256: sdk.headers,
        ...(platform === "win32" ? { windowsSdk: "fixture-sdk", librarySha256: sdk.libraries[arch] } : { macosSdk: "fixture-sdk", deploymentTarget: "11.0" }),
        sha256: sha256(bytes),
      }));
      env[variable] = dir;
    }

    const out = execFileSync(process.execPath, [join(pkg, "scripts", "workspace-assemble-natives.mjs")], { cwd: pkg, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    assert.match(out, /source-matched builds assembled/);
    assert.equal(existsSync(join(ws, "build", "Release", "win32-x64", "creation.node")), true);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
