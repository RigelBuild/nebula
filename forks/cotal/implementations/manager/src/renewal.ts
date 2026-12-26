import { credsRenewalDelayMs, inspectCredHealth } from "@cotal-ai/core";

/** Whether a managed-static credential has reached its off-tick renewal point. Renewing at 37.5%
 *  keeps the manager's TTL/4 pass ahead of the endpoint's 75% re-read. */
export function managedStaticCredOffTickRenewalDue(iat: number, exp: number, nowSec: number): boolean {
  return nowSec >= Math.ceil(iat + 0.375 * (exp - iat));
}

export interface ServeRenewalHooks {
  stopping: () => boolean;
  /** The credential held when the timer fires, which a re-dial may have replaced since it was set. */
  current: () => string | undefined;
  rearm: (creds: string) => void;
  renew: () => void;
}

/** Set the one-shot timer for a serve credential's 75% renewal point. The 1s floor stops a tight loop. */
export function armServeRenewal(creds: string, hooks: ServeRenewalHooks): { timer: NodeJS.Timeout; delayMs: number } {
  const delayMs = Math.max(1_000, credsRenewalDelayMs(creds));
  const timer = setTimeout(() => {
    if (hooks.stopping()) return;
    const current = hooks.current();
    if (current === undefined) return;
    // Node can fire a timer 1-2 ms early, while the whole-second health check still reads healthy.
    if (inspectCredHealth(current).state === "healthy") hooks.rearm(current);
    else hooks.renew();
  }, delayMs);
  timer.unref?.();
  return { timer, delayMs };
}
