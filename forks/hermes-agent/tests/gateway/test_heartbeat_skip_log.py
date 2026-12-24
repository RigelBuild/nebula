"""A due heartbeat that does not fire logs why, once per reason, without writing to the store."""

import asyncio
from types import SimpleNamespace

import pytest

from gateway.config import GatewayConfig, Platform
from gateway.platforms.event import MessageEvent
from gateway.run import GatewayRunner
from gateway.session import SessionSource, SessionStore
from hermes_cli.heartbeat import HeartbeatManager, HeartbeatState, save_route_heartbeat
from hermes_state import SessionDB
from tests.gateway.test_heartbeat_poller import poller
from tests.waiting import async_wait_until


@pytest.fixture
def writes(monkeypatch):
    """Every ``set_meta`` key written from here on."""
    keys, set_meta = [], SessionDB.set_meta

    def recorded(db, key, value):
        keys.append(key)
        return set_meta(db, key, value)

    monkeypatch.setattr(SessionDB, "set_meta", recorded)
    return keys


def _skips(caplog):
    return [r.getMessage() for r in caplog.records if r.levelname == "WARNING" and "did not fire" in r.getMessage()]


@pytest.mark.asyncio
@pytest.mark.parametrize("mode,authorized", [("idle", True), ("steer", False)])
async def test_busy_route_logs_once_and_again_after_a_fire(poller, caplog, writes, mode, authorized):
    runner, adapter, watch, key, clock = poller
    runner._is_user_authorized_for_source = lambda source, **kwargs: authorized
    HeartbeatManager("heartbeat-session").set("check status", 60, delivery_mode=mode)

    async def ran(event):
        event._heartbeat_execution_started = True

    adapter.set_message_handler(ran)
    turn = runner._session_state(key).turn
    turn.agent = object()
    writes.clear()
    await runner._heartbeat_poll_once(watch)
    assert _skips(caplog) == [], "a tick that is not due was not skipped"
    clock.now += 60
    await runner._heartbeat_poll_once(watch)
    await runner._heartbeat_poll_once(watch)
    assert len(_skips(caplog)) == 1 and "busy" in _skips(caplog)[0]
    assert writes == []

    turn.agent = None
    await runner._heartbeat_poll_once(watch)
    await asyncio.gather(*adapter._background_tasks)
    await asyncio.sleep(0)
    assert HeartbeatManager("heartbeat-session").state.fire_count == 1
    clock.now += 60
    turn.agent = object()
    await runner._heartbeat_poll_once(watch)
    assert len(_skips(caplog)) == 2


@pytest.mark.asyncio
async def test_undeliverable_route_and_refused_turn_each_log_once(poller, caplog, writes):
    runner, adapter, watch, _key, clock = poller
    clock.now += 60
    deliver, runner._delivery_adapter_for = runner._delivery_adapter_for, lambda source: None
    await runner._heartbeat_poll_once(watch)
    await runner._heartbeat_poll_once(watch)
    assert len(_skips(caplog)) == 1 and "no connected adapter" in _skips(caplog)[0]
    assert writes == []

    async def refused(event):
        return None

    runner._delivery_adapter_for = deliver
    adapter.set_message_handler(refused)
    for _ in range(2):
        await runner._heartbeat_poll_once(watch)
        await asyncio.gather(*adapter._background_tasks)
        await asyncio.sleep(0)
    assert len(_skips(caplog)) == 2 and "before the agent started" in _skips(caplog)[1]


async def _queued_heartbeat(monkeypatch):
    """A real gateway whose session runs a long turn with one heartbeat queued behind it."""
    from gateway.run_heartbeat_acceptance import admit_heartbeat
    from hermes_cli import heartbeat
    from tests.gateway.test_authority_lane_moves_on import _chat, _gateway

    runner, adapter, authority, source, sent, ran, gates = await _gateway(monkeypatch)
    await _chat(adapter, source, sent, "seed provenance")
    entry = await runner.async_session_store.get_or_create_session(source)
    manager = HeartbeatManager(entry.session_id)
    manager.set("check status", 60, delivery_mode="idle")
    clock = SimpleNamespace(now=manager.state.created_at + 61)
    monkeypatch.setattr(heartbeat, "time", SimpleNamespace(time=lambda: clock.now))
    key, sid = runner._session_key_for_source(source), entry.session_id
    gate = gates["long turn"] = asyncio.Event()
    await adapter.handle_message(MessageEvent(text="long turn", source=source, message_id="long"))
    await async_wait_until(lambda: any(row[0] == "long turn" for row in ran), what="long turn starts")

    async def admit():
        await admit_heartbeat(runner, adapter, source, sid, key)

    await admit()
    return SimpleNamespace(runner=runner, authority=authority, clock=clock, key=key, sid=sid, gate=gate, admit=admit)


@pytest.mark.asyncio
async def test_tick_behind_a_pending_heartbeat_logs_once(monkeypatch, caplog, writes):
    gw = await _queued_heartbeat(monkeypatch)
    try:
        assert _skips(caplog) == [], "a queued tick is not skipped"
        gw.clock.now += 60
        writes.clear()
        await gw.admit()
        await gw.admit()
        assert len(_skips(caplog)) == 1 and "earlier heartbeat" in _skips(caplog)[0]
        assert [name for name in writes if name.startswith("heartbeat:")] == []
    finally:
        gw.gate.set()


@pytest.mark.asyncio
async def test_queued_heartbeat_refused_after_its_session_is_replaced_logs_once(monkeypatch, caplog):
    from gateway.session_contract import SessionRef
    from hermes_state_runtime import list_session_admissions

    gw = await _queued_heartbeat(monkeypatch)
    ref = SessionRef(gw.authority.profile_id, gw.authority.logical_owner(gw.sid))

    def refused():
        return next((row for row in list_session_admissions(
            gw.authority.db, session_id=ref.session_id, pending_only=False)
            if row["principal_id"] == "automation:" + gw.key and row["outcome"] == "cancelled"), None)

    try:
        await gw.runner.async_session_store.reset_session(gw.key)
    finally:
        gw.gate.set()
    row = await async_wait_until(refused, what="the drain refuses the queued heartbeat")
    await async_wait_until(lambda: row["admission_id"] not in gw.authority.cancel_obligations, what="it settles")
    assert await gw.authority._refuse_head(ref, row["admission_id"], "admission_conflict")
    assert len(_skips(caplog)) == 1 and _skips(caplog)[0].endswith("did not fire: admission_conflict")


@pytest.mark.asyncio
@pytest.mark.parametrize("change", ["replaced", "suspended", "replaced after the first check"])
async def test_owner_check_refusal_logs_once(caplog, change):
    from gateway.run_heartbeat_acceptance import heartbeat_owner_is_current, resolve_heartbeat_owner

    entry = SimpleNamespace(session_key="route", session_id="old", suspended=False)
    store = SimpleNamespace(lookup_by_session_key=lambda key: entry,
                            _db_for_key=lambda key: SimpleNamespace(get_compression_tip=lambda sid: sid))
    runner = SimpleNamespace(session_store=store, _run_in_executor_with_context=asyncio.to_thread)
    event = SimpleNamespace(_heartbeat_session_id="old")
    if change == "replaced after the first check":
        assert await resolve_heartbeat_owner(runner, event, entry)
        assert _skips(caplog) == []
        entry.session_id = "new"
        assert not heartbeat_owner_is_current(runner, event, "route")
    else:
        entry.session_id = "new" if change == "replaced" else "old"
        entry.suspended = change == "suspended"
        assert not await resolve_heartbeat_owner(runner, event, entry)
    assert _skips(caplog) == ["Heartbeat route route did not fire: its session was replaced or suspended"]
    assert await resolve_heartbeat_owner(runner, SimpleNamespace(), entry), "an ordinary turn is not a heartbeat"
    assert len(_skips(caplog)) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("cause,reason", [("suspended", "suspended"), ("unrestorable", "could not be restored")])
async def test_route_the_restore_scan_cannot_watch_logs_once(tmp_path, caplog, writes, cause, reason):
    from gateway.run_heartbeat_restore import restore_heartbeat_watches
    from hermes_cli.goals import _get_session_db

    runner = GatewayRunner.__new__(GatewayRunner)
    runner.config = GatewayConfig()
    runner.session_store = SessionStore(tmp_path / "sessions", runner.config)
    runner._heartbeat_watch = {}
    runner._start_heartbeat_poller = lambda: None
    runner._run_in_executor_with_context = asyncio.to_thread
    source = SessionSource(platform=Platform.TELEGRAM, chat_id="stopped", user_id="owner")
    entry = runner.session_store.get_or_create_session(source)
    db = await asyncio.to_thread(_get_session_db)
    save_route_heartbeat(entry.session_key, HeartbeatState(prompt="work", interval_seconds=60, created_at=1), db)
    if cause == "suspended":
        runner.session_store.suspend_session(entry.session_key)
    else:
        def fail(entry):
            raise RuntimeError("secret detail")
        runner._restored_source = fail
    writes.clear()
    try:
        await restore_heartbeat_watches(runner)
        await restore_heartbeat_watches(runner)
        assert runner._heartbeat_watch == {}
        assert len(_skips(caplog)) == 1 and reason in _skips(caplog)[0]
        assert "secret detail" not in _skips(caplog)[0]
        assert writes == []
    finally:
        runner.session_store.close_all_db_handles()
