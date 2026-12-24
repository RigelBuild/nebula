"""A heartbeat that stops firing is reported once, whatever state the poller is in."""

import asyncio
import json
from contextlib import nullcontext
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest

from gateway.config import Platform
from gateway.run_heartbeat_watchdog import ALERT_PREFIX, HeartbeatWatchdog, stall_reason
from hermes_cli.heartbeat import HeartbeatState, save_route_heartbeat

HOUR, DAY = 3600, 86400


def _at(day, hour, minute=0):
    """January 2026: the 5th is a Monday."""
    return datetime(2026, 1, day, hour, minute, tzinfo=UTC).timestamp()


def _scheduled(expr, created, **fields):
    return HeartbeatState(prompt="secret prompt", interval_seconds=0, schedule=expr, timezone="UTC",
                          created_at=created, **fields)


@pytest.mark.parametrize("expr", ["30 7 * * *", "30 7 * * 1"], ids=["daily", "weekly"])
def test_missed_fixed_time_slot_without_interval_stalls_after_an_hour(expr):
    fired = _at(5, 7, 30)
    state = _scheduled(expr, _at(1, 0), last_fired_at=fired + 4, schedule_anchor=fired)
    slot = fired + (DAY if expr.endswith("* * *") else 7 * DAY)
    assert stall_reason(state, slot - 1, 0) is None
    assert stall_reason(state, slot + HOUR, 0) is None
    assert stall_reason(state, slot + HOUR + 1, 0) == "scheduled slot missed by over 1 hour"


def test_healthy_daily_schedule_stays_quiet_for_days():
    state = _scheduled("30 7 * * *", _at(5, 0))
    for hour in range(6 * 24):
        now = _at(5, 0) + hour * HOUR
        if state.is_due(now):
            state.last_fired_at = now
            state.schedule_anchor = state.next_fire()
        assert stall_reason(state, now, 0) is None
    assert state.last_fired_at > _at(10, 0)


def test_weekday_schedule_is_quiet_over_the_weekend():
    friday = _at(9, 7, 30)
    state = _scheduled("30 7 * * 1-5", _at(5, 0), last_fired_at=friday, schedule_anchor=friday)
    assert stall_reason(state, _at(11, 23), 0) is None
    assert stall_reason(state, _at(12, 8, 31), 0)


def test_new_schedule_is_quiet_until_its_first_slot_is_an_hour_late():
    state = _scheduled("30 7 * * *", _at(5, 8))
    assert stall_reason(state, _at(6, 8, 30), 0) is None
    assert stall_reason(state, _at(6, 8, 31), 0)


@pytest.mark.parametrize("fired", [0.0, 5000.0])
def test_interval_stalls_only_past_three_intervals(fired):
    state = HeartbeatState(prompt="p", interval_seconds=600, created_at=1000.0, last_fired_at=fired)
    anchor = fired or 1000.0
    assert stall_reason(state, anchor + 1800, 0) is None
    assert stall_reason(state, anchor + 1801, 0) == "no fire for over 3 intervals"


def test_startup_grace_paused_and_cleared_are_quiet():
    state = HeartbeatState(prompt="p", interval_seconds=60, created_at=1.0)
    assert stall_reason(state, 10299, 10000) is None
    assert stall_reason(state, 10300, 10000)
    for status in ("paused", "cleared"):
        state.status = status
        assert stall_reason(state, 10300, 10000) is None


@pytest.mark.parametrize("fields", [
    {"interval_seconds": 0}, {"interval_seconds": 5}, {"interval_seconds": 0, "schedule": "not a cron"},
])
def test_invalid_cadence_is_stalled_without_changing_the_state(fields):
    state = HeartbeatState(prompt="p", created_at=1000.0, **fields)
    assert stall_reason(state, 1001, 0).startswith("Invalid heartbeat cadence")
    assert state.last_error == ""


ROUTE = "agent:main:telegram:dm:42"


@pytest.fixture
def gateway():
    """A runner with one Discord home channel; ``outcomes`` scripts send results (default: delivered)."""
    from hermes_cli import goals

    goals._DB_CACHE.clear()
    clock = SimpleNamespace(now=10_000.0)
    sent, outcomes, turns = [], [], {}
    cfg = SimpleNamespace(extra={"approval_text_approver_id": "1234"})
    channels = [("work", Platform.DISCORD, cfg, "work-home", None), (None, Platform.TELEGRAM, cfg, "tg-home", None),
                (None, Platform.DISCORD, cfg, "launch-home", None)]

    async def send(platform, home, transport, message, failure_fmt):
        sent.append((home, message))
        return outcomes.pop(0) if outcomes else True

    runner = SimpleNamespace(
        config=None, _standalone_launch_scope=nullcontext, _run_in_executor_with_context=asyncio.to_thread,
        _served_home_channel_transports=lambda: iter(channels), _send_home_channel_message=send,
        _peek_session_state=turns.get)
    yield SimpleNamespace(runner=runner, clock=clock, sent=sent, outcomes=outcomes, channels=channels, cfg=cfg,
                          turns=turns, db=goals._get_session_db())
    goals._DB_CACHE.clear()


def _watchdog(gateway):
    """A watchdog whose startup grace has already passed."""
    watchdog = HeartbeatWatchdog(gateway.runner, clock=lambda: gateway.clock.now)
    gateway.clock.now += 300
    return watchdog


def _save(gateway, route=ROUTE, **fields):
    state = HeartbeatState(**{"prompt": "secret prompt", "interval_seconds": 60, "created_at": 1000.0, **fields})
    assert save_route_heartbeat(route, state, gateway.db)


def _marks(gateway):
    return {key.removeprefix(ALERT_PREFIX) for key, _mark in gateway.db.list_meta_prefix(ALERT_PREFIX)}


BUSY = SimpleNamespace(turn=SimpleNamespace(agent=object()))


@pytest.mark.asyncio
async def test_one_alert_per_stall_across_checks_and_a_restart(gateway, caplog):
    _save(gateway, last_error="adapter offline")
    watchdog = _watchdog(gateway)
    await watchdog.check()
    gateway.clock.now += 60
    await watchdog.check()
    await _watchdog(gateway).check()

    assert len(gateway.sent) == 1
    home, text = gateway.sent[0]
    assert home == "launch-home"  # never another profile's channel
    assert text.startswith("<@1234> ")
    assert ROUTE in text and "every 1m" in text and "Last fire: never" in text and "adapter offline" in text
    assert "secret prompt" not in text
    assert sum("Heartbeat stalled" in record.message for record in caplog.records) == 1


@pytest.mark.asyncio
async def test_failed_send_is_retried_on_the_next_check(gateway):
    _save(gateway)
    gateway.outcomes.append(False)
    watchdog = _watchdog(gateway)
    for _ in range(3):
        await watchdog.check()
    assert len(gateway.sent) == 2  # refused, delivered, then quiet


@pytest.mark.asyncio
async def test_recovered_heartbeat_alerts_again_when_it_stalls_again(gateway):
    _save(gateway)
    watchdog = _watchdog(gateway)
    await watchdog.check()
    _save(gateway, last_fired_at=gateway.clock.now, fire_count=1)
    await watchdog.check()
    assert len(gateway.sent) == 1
    gateway.clock.now += 181
    await watchdog.check()
    await watchdog.check()
    assert len(gateway.sent) == 2


@pytest.mark.asyncio
async def test_missing_home_channel_leaves_the_alert_owed(gateway, caplog):
    _save(gateway)
    launch = gateway.channels.pop()
    watchdog = _watchdog(gateway)
    await watchdog.check()
    assert gateway.sent == []
    assert any("no live Discord home channel" in record.message for record in caplog.records)
    gateway.channels.append(launch)
    gateway.cfg.extra = {}
    await watchdog.check()
    assert [text.splitlines()[0] for _home, text in gateway.sent] == [f"Heartbeat stalled: {ROUTE}"]


@pytest.mark.asyncio
async def test_emergency_stop_is_quiet_and_restarts_the_grace(gateway):
    from agent import estop

    _save(gateway)
    watchdog = _watchdog(gateway)
    estop.engage(reason="maintenance")
    try:
        await watchdog.check()
    finally:
        estop.disengage()
    gateway.clock.now += 60
    await watchdog.check()
    assert gateway.sent == []
    gateway.clock.now += 240
    await watchdog.check()
    assert len(gateway.sent) == 1


@pytest.mark.asyncio
async def test_every_served_profile_is_checked(gateway, tmp_path, monkeypatch):
    from gateway.run import _profile_runtime_scope
    from hermes_cli.goals import _get_session_db

    homes = []
    for name in ("alpha", "beta"):
        home = tmp_path / name
        home.mkdir()
        (home / "config.yaml").write_text("{}\n")
        with _profile_runtime_scope(home):
            assert save_route_heartbeat(f"agent:{name}:route", HeartbeatState(
                prompt="p", interval_seconds=60, created_at=1000.0), _get_session_db())
        homes.append((name, home))
    gateway.runner.config = SimpleNamespace(multiplex_profiles=True)
    monkeypatch.setattr("gateway.run._multiplex_profile_homes", lambda config: homes)
    await _watchdog(gateway).check()
    assert {home for home, _text in gateway.sent} == {"launch-home"}
    assert ["agent:alpha:route" in gateway.sent[0][1], "agent:beta:route" in gateway.sent[1][1]] == [True, True]


@pytest.mark.asyncio
async def test_long_healthy_turns_stay_quiet(gateway):
    watchdog = _watchdog(gateway)
    for fires in range(1, 4):
        _save(gateway, interval_seconds=600, last_fired_at=gateway.clock.now, fire_count=fires)
        gateway.turns[ROUTE] = BUSY
        for _ in range(45):
            gateway.clock.now += 60
            await watchdog.check()
        del gateway.turns[ROUTE]
        gateway.clock.now += 60
        await watchdog.check()  # the turn is over; the poller has not fired the held tick yet
    assert gateway.sent == []


@pytest.mark.asyncio
async def test_turn_past_the_busy_limit_alerts_once(gateway):
    fired = gateway.clock.now
    _save(gateway, interval_seconds=600, last_fired_at=fired, fire_count=1)
    gateway.turns[ROUTE] = BUSY
    watchdog = _watchdog(gateway)
    gateway.clock.now = fired + 3 * 600 + 7200
    await watchdog.check()
    assert gateway.sent == []
    for _ in range(3):
        gateway.clock.now += 60
        await watchdog.check()
    assert len(gateway.sent) == 1 and "session busy" in gateway.sent[0][1]


@pytest.mark.asyncio
async def test_tick_not_fired_after_a_turn_ends_alerts(gateway):
    fired = gateway.clock.now
    _save(gateway, interval_seconds=600, last_fired_at=fired, fire_count=1)
    gateway.turns[ROUTE] = BUSY
    watchdog = _watchdog(gateway)
    gateway.clock.now = fired + 2700
    await watchdog.check()
    gateway.turns.clear()
    gateway.clock.now += 299
    await watchdog.check()
    assert gateway.sent == []
    gateway.clock.now += 1
    await watchdog.check()
    assert len(gateway.sent) == 1


@pytest.mark.requires_wal
@pytest.mark.asyncio
@pytest.mark.parametrize("status,payload,alerts", [
    ("queued", {"native_text_v1": {"automation": {"heartbeat": "s"}}}, 0),
    ("started", {"local_automation_v1": {"heartbeat": "s"}}, 0),
    ("unknown", {"native_text_v1": {"automation": {"heartbeat": "s"}}}, 1),
    ("queued", {"native_text_v1": {"automation": {}}}, 1),
])
async def test_pending_heartbeat_admission_is_busy_without_the_store_lock(
        gateway, monkeypatch, status, payload, alerts):
    monkeypatch.setattr("gateway.run_heartbeat_watchdog.SAVE_WAIT_SECONDS", 0.05)
    gateway.db.create_session("s", "telegram")
    gateway.db._execute_write(lambda conn: conn.execute(
        "INSERT INTO session_admissions (admission_id, request_id, principal_id, target_session_id, lineage_json,"
        " payload_json, payload_digest, intent, status, owner_epoch, generation)"
        " VALUES ('a', 'r', ?, 's', '[]', ?, 'd', 'queue', ?, 1, 1)",
        ("automation:" + ROUTE, json.dumps(payload), status)))
    _save(gateway, created_at=gateway.clock.now)
    watchdog = _watchdog(gateway)
    with gateway.db._lock:
        await asyncio.wait_for(watchdog.check(), 10)
    assert len(gateway.sent) == alerts


@pytest.mark.requires_wal
@pytest.mark.asyncio
async def test_held_store_lock_blocks_no_alert_and_marks_are_saved_later(gateway, monkeypatch):
    monkeypatch.setattr("gateway.run_heartbeat_watchdog.SAVE_WAIT_SECONDS", 0.05)
    writes, set_meta = [], gateway.db.set_meta

    def counted(key, value):
        writes.append(key)
        set_meta(key, value)

    _save(gateway, "route-a")
    _save(gateway, "route-b")
    _save(gateway, "route-c", last_fired_at=gateway.clock.now + 300, fire_count=1)
    monkeypatch.setattr(gateway.db, "set_meta", counted)
    watchdog = _watchdog(gateway)
    with gateway.db._lock:
        await asyncio.wait_for(watchdog.check(), 10)
        assert len(gateway.sent) == 2
        gateway.clock.now += 181
        await asyncio.wait_for(watchdog.check(), 10)
        await asyncio.wait_for(watchdog.check(), 10)
        assert ["route-c" in text for _home, text in gateway.sent] == [False, False, True]
        assert len(writes) == 1, "one outstanding save per store"
        assert _marks(gateway) == set()
    monkeypatch.setattr("gateway.run_heartbeat_watchdog.SAVE_WAIT_SECONDS", 10)
    await watchdog.check()
    await watchdog.check()
    assert _marks(gateway) == {"route-a", "route-b", "route-c"}
    await _watchdog(gateway).check()
    assert len(gateway.sent) == 3


@pytest.mark.asyncio
async def test_failed_save_is_retried_without_sending_again(gateway, monkeypatch):
    _save(gateway)
    set_meta, failures = gateway.db.set_meta, [OSError("disk full")]

    def flaky(key, value):
        if failures:
            raise failures.pop()
        set_meta(key, value)

    monkeypatch.setattr(gateway.db, "set_meta", flaky)
    watchdog = _watchdog(gateway)
    await watchdog.check()
    assert _marks(gateway) == set()
    await watchdog.check()
    assert _marks(gateway) == {ROUTE}
    assert len(gateway.sent) == 1
