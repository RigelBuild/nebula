"""Alert once when a persisted heartbeat stops firing, independently of the poller that fires it."""
from __future__ import annotations

import asyncio
import json
import logging
import time
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from typing import Any, Optional

from gateway.config import Platform
from hermes_cli.heartbeat import HeartbeatState

logger = logging.getLogger("gateway.run")

STARTUP_GRACE_SECONDS = 300  # overdue heartbeats catch up first after a restart
CHECK_SECONDS = 60
STALE_INTERVALS = 3
SLOT_GRACE_SECONDS = 3600
# Added to the usual limit while the route is busy: the poller holds ticks during a turn. The gateway
# ends a turn after 30 idle minutes (agent.gateway_timeout), so 2 hours clears long working turns and
# still reports one that never ends.
BUSY_EXTRA_SECONDS = 7200
BUSY_SETTLE_SECONDS = 300  # after a turn ends, the poller needs a pass to fire the held tick
SAVE_WAIT_SECONDS = 5
# Outside "heartbeat:", whose rows are all read as heartbeats.
ALERT_PREFIX = "heartbeat_alert:"


def stall_reason(state: HeartbeatState, now: float, started_at: float, busy: bool = False) -> Optional[str]:
    """Why an active heartbeat counts as stalled at *now*, or None while it is healthy."""
    if state.status != "active" or now - started_at < STARTUP_GRACE_SECONDS:
        return None
    probe = replace(state)  # next_fire_or_none writes last_error on the state it is given
    due = probe.next_fire_or_none()
    if due is None:
        return probe.last_error
    if state.schedule:
        late, limit, reason = now - due, SLOT_GRACE_SECONDS, "scheduled slot missed by over 1 hour"
    else:
        late = now - (state.last_fired_at or state.created_at)
        limit, reason = STALE_INTERVALS * state.interval_seconds, f"no fire for over {STALE_INTERVALS} intervals"
    if busy:
        limit, reason = limit + BUSY_EXTRA_SECONDS, f"{reason} plus 2 hours, with the session busy"
    return reason if late > limit else None


def _heartbeat_admission_pending(db: Any, route: str) -> bool:
    """Whether an admitted heartbeat of *route* is queued or running. Never waits on the store lock:
    with no pooled reader free the answer is unknown and counts as pending, which only delays an alert."""
    from gateway.session_unattended_unknown import heartbeat_session

    with db._read_ctx(pooled_only=True) as conn:
        if conn is None:
            return True
        rows = conn.execute(
            "SELECT payload_json FROM session_admissions WHERE principal_id = ? AND status IN ('queued', 'started')",
            ("automation:" + route,)).fetchall()
    return any(heartbeat_session({"payload": json.loads(row[0])}) for row in rows)


@dataclass(frozen=True)
class _Stall:
    scope: str
    route: str
    state: HeartbeatState
    reason: str
    db: Any

    @property
    def mark(self) -> str:
        # created_at tells apart two heartbeats set on one route that both never fired.
        return repr(self.state.last_fired_at or self.state.created_at)

    @property
    def key(self) -> tuple[str, str, str]:
        return self.scope, self.route, self.mark

    def message(self) -> str:
        fired = self.state.last_fired_at
        last = datetime.fromtimestamp(fired, UTC).strftime("%Y-%m-%d %H:%M UTC") if fired else "never"
        return (f"Heartbeat stalled: {self.route}\nReason: {self.reason}\n"
                f"Cadence: {self.state.cadence_description()}\nLast fire: {last}\n"
                f"Last error: {self.state.last_error or 'none recorded'}")


class HeartbeatWatchdog:
    """One gateway's stall checks. Shares no task, lock or in-memory watch with the heartbeat poller."""

    def __init__(self, runner, clock=lambda: time.time()):
        self.runner, self.clock = runner, clock
        self.started_at = clock()
        self._quiet_from: dict[str, float] = {}  # scope -> last pass that saw its emergency stop
        self._busy_at: dict[tuple[str, str], float] = {}  # (scope, route) -> last pass that saw it busy
        self._warned: set = set()
        self._sent: set = set()  # sent, even while the alert row is unsaved
        self._unsaved: dict[str, dict[str, _Stall]] = {}  # scope -> route -> sent alert to save
        self._saves: dict[str, asyncio.Task] = {}  # scope -> its one outstanding save

    def _scan(self) -> list[_Stall]:
        """Unreported stalls of every served profile. Runs in the executor: storage and profile scopes block."""
        from gateway.run import _multiplex_profile_homes, _profile_runtime_scope
        from gateway.run_idle_gates import profile_has_active_heartbeat

        config = getattr(self.runner, "config", None)
        homes = ([home for _name, home in _multiplex_profile_homes(config)]
                 if getattr(config, "multiplex_profiles", False) else [None])
        stalls = []
        for home in homes:
            scope = str(home or "")
            try:
                if home is not None and not profile_has_active_heartbeat(home):
                    continue
                with (_profile_runtime_scope(home) if home is not None else self.runner._standalone_launch_scope()):
                    stalls.extend(self._scan_scope(scope))
                self._warned.discard(scope)
            except Exception:
                if scope not in self._warned:
                    self._warned.add(scope)
                    logger.warning("heartbeat watchdog cannot check profile %s", scope or "default", exc_info=True)
        return stalls

    def _scan_scope(self, scope: str) -> list[_Stall]:
        from agent.estop import is_engaged
        from hermes_cli.goals import _get_session_db
        from hermes_cli.heartbeat import list_heartbeats

        now = self.clock()
        if is_engaged():
            self._quiet_from[scope] = now  # the held ticks get the startup grace again after a resume
            return []
        db = _get_session_db()
        if db is None:
            raise RuntimeError("session store unavailable")
        # list_meta_prefix, not get_meta: get_meta waits on the store lock a stuck poller may hold.
        reported = dict(db.list_meta_prefix(ALERT_PREFIX))
        started_at = max(self.started_at, self._quiet_from.get(scope, 0.0))
        stalls = []
        for route, state in list_heartbeats(db):
            session = self.runner._peek_session_state(route)
            if session is not None and session.turn.agent is not None:
                self._busy_at[scope, route] = now
            if stall_reason(state, now, started_at) is None:
                continue
            if self._busy_at.get((scope, route)) != now and _heartbeat_admission_pending(db, route):
                self._busy_at[scope, route] = now
            busy_at = self._busy_at.get((scope, route))
            busy = busy_at is not None and now - busy_at < BUSY_SETTLE_SECONDS
            reason = stall_reason(state, now, started_at, busy)
            if reason is None:
                continue
            stall = _Stall(scope, route, state, reason, db)
            if stall.key not in self._sent and reported.get(ALERT_PREFIX + route) != stall.mark:
                stalls.append(stall)
        return stalls

    async def check(self) -> None:
        for stall in await self.runner._run_in_executor_with_context(self._scan):
            message = stall.message()
            if stall.key not in self._warned:
                self._warned.add(stall.key)
                logger.warning("%s", message.replace("\n", "; "))
            try:
                sent = await self._send(message)
            except Exception:
                logger.warning("Heartbeat stall alert for %s failed; retrying", stall.route, exc_info=True)
                continue
            if sent:  # otherwise the next pass retries it
                self._sent.add(stall.key)
                self._unsaved.setdefault(stall.scope, {})[stall.route] = stall
        await self._save_marks()

    async def _save_marks(self) -> None:
        """Save sent alerts so a restart does not repeat them. A held store lock can block a save for as
        long as it is held, so the wait is bounded and the save keeps running for a later pass."""
        for scope, stalls in self._unsaved.items():
            if stalls and scope not in self._saves:
                self._saves[scope] = asyncio.create_task(self._save_scope(scope, list(stalls.values())))
        if self._saves:
            await asyncio.wait(list(self._saves.values()), timeout=SAVE_WAIT_SECONDS)

    async def _save_scope(self, scope: str, stalls: list[_Stall]) -> None:
        def write():
            for stall in stalls:
                stall.db.set_meta(ALERT_PREFIX + stall.route, stall.mark)

        try:
            await self.runner._run_in_executor_with_context(write)
            for stall in stalls:
                if self._unsaved[scope].get(stall.route) is stall:  # a newer alert is still owed its save
                    del self._unsaved[scope][stall.route]
        except Exception:
            logger.warning("Heartbeat alert state for %s not saved; retrying", scope or "default", exc_info=True)
        finally:
            del self._saves[scope]

    async def _send(self, message: str) -> bool:
        """Ping the owner in the launch profile's Discord home channel; False when it was not delivered."""
        for profile, platform, cfg, home, transport in self.runner._served_home_channel_transports():
            if profile is None and platform == Platform.DISCORD:
                owner = str((cfg.extra or {}).get("approval_text_approver_id") or "").strip()
                return await self.runner._send_home_channel_message(
                    platform, home, transport, f"<@{owner}> {message}" if owner else message,
                    "Heartbeat stall alert to %s:%s failed: %s")
        if "no-channel" not in self._warned:
            self._warned.add("no-channel")
            logger.warning("Heartbeat stall alert not sent: no live Discord home channel; retrying")
        return False


async def heartbeat_watchdog(runner) -> None:
    watchdog = HeartbeatWatchdog(runner)
    await asyncio.sleep(STARTUP_GRACE_SECONDS)
    while True:
        try:
            await watchdog.check()
        except Exception:
            logger.warning("heartbeat watchdog check failed; retrying", exc_info=True)
        await asyncio.sleep(CHECK_SECONDS)
