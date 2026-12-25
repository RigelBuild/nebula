import { spawn, spawnSync, existsSync, join, BIN, check, HOST_ENV, freshCfg, seedDir, manifestPath, readJson, track, finishScenario } from "./harness.js";

try {
  // ── direct `supervise` (the agent supervisor) SEEDS on a fresh config — it is NOT a skipped daemon ─
  {
    const cfg = track(freshCfg());
    const officials = ["@cotal-ai/connector-claude-code", "@cotal-ai/connector-opencode", "@cotal-ai/connector-codex", "@cotal-ai/connector-hermes", "@cotal-ai/connector-jcode", "@cotal-ai/pi", "@cotal-ai/omp"];
    const seededOnDisk = (): number => {
      try {
        return (readJson(manifestPath(cfg)).extensions as { pkg: string }[]).filter((e) => officials.includes(e.pkg)).length;
      } catch {
        return 0;
      }
    };
    // A direct `cotal supervise` is a USER command, not a spawner child, so it must run the first-run
    // seed before it would launch any agent. Point it at an unreachable broker; the boot-gate seed runs
    // BEFORE the connect attempt, so the connectors appear regardless of the connect outcome — poll the
    // manifest on disk (not `ext list`, which would itself seed) and kill the daemon once they exist.
    const child = spawn("node", [BIN, "supervise", "--space", "seedsmoke", "--server", "nats://127.0.0.1:59998"], {
      env: { ...HOST_ENV, XDG_CONFIG_HOME: cfg, COTAL_ALLOW_CHECKOUT_SEED: "1" },
      stdio: "ignore",
    });
<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
    const deadline = Date.now() + 90000;
    // Wait for the COMPLETE seed commit (the stamp lands after all nine extensions + authority),
    // not the connector subtotal — killing mid-commit would tear the web seed / cursor state.
    try {
      while (Date.now() < deadline && !(seededOnDisk() >= 7 && existsSync(join(seedDir(cfg), "stamp.json"))))
=======
    const closed = new Promise<void>((resolve) => child.once("close", () => resolve()));
    let spawnError: Error | undefined;
    child.once("error", (error) => { spawnError = error; });
    const running = () => child.pid !== undefined && child.exitCode === null && child.signalCode === null;
    // A cold seed runs npm for seven packages and may share the runner with another cold seed.
    const deadline = Date.now() + 300_000;
    // The stamp lands after all seven extensions and the authority record are committed.
    const seeded = () => seededOnDisk() === 6 && existsSync(join(seedDir(cfg), "stamp.json"));
    try {
      while (running() && Date.now() < deadline && !seeded())
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
        await new Promise((r) => setTimeout(r, 1000));
    } finally {
      if (running()) {
        if (process.platform === "win32") {
          // npm can still hold the fixture open if only the supervise process is stopped.
          const stop = spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", timeout: 15_000 });
          if (stop.status !== 0) child.kill("SIGKILL");
        } else child.kill("SIGKILL");
      }
      await closed;
    }
<<<<<<< aec4b8ccbbf1462da32492bb32683ccdf48149f9
    check("direct `supervise` seeds all seven connectors on a fresh config (public command, not exempted)", seededOnDisk() === 7);
=======
    check("direct `supervise` seeds all six connectors on a fresh config (public command, not exempted)", seeded(), spawnError);
>>>>>>> f1c8e1ad6aecf6ad0c43fa50227dc19ab3a5e3de
  }
} finally {
  finishScenario();
}
