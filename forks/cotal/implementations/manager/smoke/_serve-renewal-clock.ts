/**
 * Controlled-clock cells for the manager's `endpoint-serve` renewal, run by
 * `manager-renewal-boundary.smoke.ts`. They drive the shipped `scheduleServeRenewal`,
 * `renewDaemonCreds`, `onCredRenewTick` and `onServeConnectionClosed` on a bare Manager, with
 * `Date.now` and the timers replaced. The broker edges are stubs: the serve executor mints a real
 * credential without the issuance gate, and `reconnect` and the re-dial only record the call.
 */
import { createSpaceAuth, inspectCredHealth, mintCreds, newIdentity, STANDING_RENEWABLE_TTL_SEC } from "@cotal-ai/core";
import { credRenewIntervalMs, Manager, STATIC_RECONCILE_RETRY_DELAYS_MS } from "../src/manager.js";

type Check = (name: string, cond: boolean, extra?: unknown) => void;

interface FakeTimer { at: number; delay: number; every?: number; fn: () => void; unref: () => void }

interface ServeState { creds: string; nc: { reconnect: () => Promise<void> }; handle?: unknown; grant: { epoch: number } }

/** The private Manager members these cells set or call. */
interface Harness {
  serviceServe: ServeState;
  leaseStopping: boolean;
  preservationAttemptId?: string;
  endpointServeRenewalTimer?: FakeTimer;
  scheduleServeRenewal(creds: string): void;
  renewDaemonCreds(): Promise<void>;
  abortPreservation(attemptId: string): void;
  onServeConnectionClosed(err: Error | undefined): Promise<void>;
}

/** Timers fire only when a cell says so, at the clock the cell sets. */
class FakeClock {
  now = Math.ceil(Date.now() / 1000) * 1000;
  readonly timers = new Set<FakeTimer>();

  install(): () => void {
    const real = { now: Date.now, setTimeout, clearTimeout, setInterval, clearInterval };
    const add = (fn: () => void, delay: number, every?: number): FakeTimer => {
      const timer: FakeTimer = { at: this.now + delay, delay, every, fn, unref: () => {} };
      this.timers.add(timer);
      return timer;
    };
    const clear = (timer: FakeTimer): void => { this.timers.delete(timer); };
    Date.now = () => this.now;
    Object.assign(globalThis, {
      setTimeout: (fn: () => void, ms = 0) => add(fn, ms),
      setInterval: (fn: () => void, ms = 0) => add(fn, ms, ms),
      clearTimeout: clear,
      clearInterval: clear,
    });
    return () => {
      Date.now = real.now;
      Object.assign(globalThis, {
        setTimeout: real.setTimeout, clearTimeout: real.clearTimeout,
        setInterval: real.setInterval, clearInterval: real.clearInterval,
      });
    };
  }

  /** Fire `timer` with the clock `earlyMs` short of its due time, as Node does now and then. */
  fire(timer: FakeTimer, earlyMs = 0): void {
    this.now = timer.at - earlyMs;
    if (timer.every === undefined) this.timers.delete(timer);
    else timer.at += timer.every;
    timer.fn();
  }
}

export async function runServeRenewalClockCells(check: Check): Promise<void> {
  const auth = await createSpaceAuth("serve-renewal-clock");
  const identity = newIdentity();
  const mint = () => mintCreds(auth, identity, "observer", { expiresInSeconds: STANDING_RENEWABLE_TTL_SEC });

  const cell = async (run: (clock: FakeClock, setup: () => Promise<{
    manager: Harness; first: string; renewAtMs: number; expMs: number;
    counts: { mints: number; pushes: number; dials: number }; settle: () => Promise<void>;
  }>) => Promise<void>): Promise<void> => {
    const clock = new FakeClock();
    const restore = clock.install();
    try {
      await run(clock, async () => {
        const first = await mint();
        const health = inspectCredHealth(first);
        const counts = { mints: 0, pushes: 0, dials: 0 };
        const passes: Promise<void>[] = [];
        const nc = { reconnect: async () => { counts.pushes++; } };
        const manager = Object.create(Manager.prototype) as Harness;
        Object.assign(manager, {
          auth, space: "serve-renewal-clock", userMode: false, executionState: { kind: "runtime" }, agents: new Map(),
          maintenanceState: "active", lifecycleInFlight: 0, lifecycleDrainWaiters: [], resumeRequired: false,
          leaseStopping: false, daemonRenewalOwner: false, staticReconcileItems: new Map(), staticReconcileStopping: false,
          serviceServe: { creds: first, nc, grant: { epoch: 1 } },
          claimDaemonRenewalOwnership: async () => {},
          warnOnSystemCredExpiry: () => {},
          withEndpointServeExecutor: async () => { counts.mints++; return mint(); },
          dialServeConnection: async () => { counts.dials++; return { nc, handle: {} }; },
          // The shipped pass, kept so a cell can await what the timer callbacks start and forget.
          renewDaemonCreds: () => {
            const pass = Manager.prototype["renewDaemonCreds"].call(manager);
            passes.push(pass);
            return pass;
          },
        });
        return {
          manager, first, counts,
          renewAtMs: health.renewAt! * 1000, expMs: health.exp! * 1000,
          settle: async () => { await Promise.all(passes); },
        };
      });
    } finally {
      restore();
    }
  };

  for (const earlyMs of [1, 2]) {
    console.log(`[clock] the one-shot fires ${earlyMs} ms early: it must be set again, then renew`);
    await cell(async (clock, setup) => {
      const { manager, first, renewAtMs, counts, settle } = await setup();
      manager.scheduleServeRenewal(first);
      const shot = manager.endpointServeRenewalTimer!;
      check(`${earlyMs} ms early: the one-shot aims at the 75% point`, shot.at === renewAtMs, { at: shot.at, renewAtMs });
      clock.fire(shot, earlyMs);
      await settle();
      check(`${earlyMs} ms early: the credential still reads healthy and is not renewed`,
        inspectCredHealth(first).state === "healthy" && counts.mints === 0, counts);
      const again = [...clock.timers];
      check(`${earlyMs} ms early: exactly one timer is set again, at the 1000 ms floor`,
        again.length === 1 && again[0]!.delay === 1_000, again.map((t) => t.delay));
      if (again[0]) clock.fire(again[0]);
      await settle();
      check(`${earlyMs} ms early: the second fire renews once and pushes the fresh credential`,
        counts.mints === 1 && counts.pushes === 1 && manager.serviceServe.creds !== first, counts);
      check(`${earlyMs} ms early: the fresh credential's own renewal is scheduled`,
        clock.timers.size === 1 && [...clock.timers][0]!.at > renewAtMs + 1_000);
    });
  }

  console.log("[clock] an early fire uses the current credential, and never sets a timer after a stop");
  await cell(async (clock, setup) => {
    const { manager, first, renewAtMs, counts, settle } = await setup();
    manager.scheduleServeRenewal(first);
    const shot = manager.endpointServeRenewalTimer!;
    clock.now += 3_600_000;
    const replaced = await mint();
    manager.serviceServe.creds = replaced;
    clock.fire(shot);
    await settle();
    const next = [...clock.timers];
    check("a replaced credential is timed from its own 75% point, not the old one",
      counts.mints === 0 && next.length === 1 && next[0]!.at === inspectCredHealth(replaced).renewAt! * 1000,
      { counts, at: next.map((t) => t.at), renewAtMs });
    manager.leaseStopping = true;
    if (next[0]) clock.fire(next[0], 1);
    await settle();
    check("a fire after stop sets no timer and renews nothing", clock.timers.size === 0 && counts.mints === 0, counts);
    manager.scheduleServeRenewal(replaced);
    check("a pass that finishes after stop sets no timer", clock.timers.size === 0);
  });

  const tickMs = credRenewIntervalMs(STANDING_RENEWABLE_TTL_SEC);
  // How far after the 75% point a periodic tick lands. -1 is the worst phase: that tick reads healthy
  // and the next one comes 1 ms before the expiry.
  for (const phaseMs of [-1, 0, tickMs / 2]) {
    console.log(`[clock] the one-shot is lost, periodic tick at the 75% point ${phaseMs >= 0 ? "+" : ""}${phaseMs} ms`);
    await cell(async (clock, setup) => {
      const { manager, first, renewAtMs, expMs, counts, settle } = await setup();
      const mintedAt = clock.now;
      clock.now = renewAtMs + phaseMs - 3 * tickMs;
      if (clock.now < mintedAt) clock.now += tickMs;
      // The abort path sets the same periodic timer `start()` does, without needing a broker.
      manager.preservationAttemptId = "clock";
      manager.abortPreservation("clock");
      const [tick] = [...clock.timers];
      check(`phase ${phaseMs}: the periodic timer is set at a quarter of the lifetime`, tick?.every === tickMs, tick?.every);
      while (tick && counts.mints === 0 && tick.at < expMs) {
        clock.fire(tick);
        await settle();
      }
      check(`phase ${phaseMs}: a periodic tick renews before the expiry`,
        counts.mints === 1 && counts.pushes === 1 && manager.serviceServe.creds !== first && clock.now < expMs,
        { counts, leftMs: expMs - clock.now });
      check(`phase ${phaseMs}: the periodic renewal sets the one-shot again`,
        manager.endpointServeRenewalTimer !== undefined && clock.timers.has(manager.endpointServeRenewalTimer));
    });
  }

  console.log("[clock] the one-shot and the periodic tick are both lost: the closed connection must recover");
  await cell(async (clock, setup) => {
    const { manager, first, expMs, counts } = await setup();
    clock.now = expMs;
    const recovery = manager.onServeConnectionClosed(new Error("User Authentication Expired"));
    const [wait] = [...clock.timers];
    check("closed: the first re-dial waits the first retry delay", wait?.delay === STATIC_RECONCILE_RETRY_DELAYS_MS[0], wait?.delay);
    if (wait) clock.fire(wait);
    await recovery;
    check("closed: the first attempt re-mints the expired credential and re-dials",
      counts.mints === 1 && counts.dials === 1 && inspectCredHealth(manager.serviceServe.creds).state === "healthy"
        && manager.serviceServe.creds !== first, counts);
    check("closed: the fresh credential's one-shot is set", clock.timers.size === 1 && clock.timers.has(manager.endpointServeRenewalTimer!));
  });
}
