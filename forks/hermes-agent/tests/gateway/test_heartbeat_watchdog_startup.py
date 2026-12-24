"""A started gateway reports a heartbeat that missed its fixed-time slot, even when its poller hangs."""

import asyncio
import heapq
import time
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio

from gateway.config import GatewayConfig, HomeChannel, Platform, PlatformConfig
from gateway.platforms.base import SendResult
from gateway.run import GatewayRunner
from gateway.session import SessionStore
from hermes_cli.heartbeat import HeartbeatState, save_route_heartbeat
from tests.gateway.test_heartbeat_poller import _HeartbeatAdapter

ROUTE = "agent:main:discord:channel:finance"
_real_sleep = asyncio.sleep


def _at(day, hour, minute=0):
    """January 2026: the 5th is a Monday."""
    return datetime(2026, 1, day, hour, minute, tzinfo=UTC).timestamp()


class _FakeTime:
    """Virtual ``time.time`` and ``asyncio.sleep``: sleepers wake in order as the test advances the clock."""

    def __init__(self, now):
        self.now, self.sleepers, self.count, self.stuck = now, [], 0, 0

    async def sleep(self, delay, result=None):
        if delay <= 0:
            return await _real_sleep(0, result)
        wake = asyncio.get_running_loop().create_future()
        self.count += 1
        heapq.heappush(self.sleepers, (self.now + delay, self.count, wake))
        await wake
        return result

    async def advance_to(self, end):
        while self.sleepers and self.sleepers[0][0] <= end:
            loops = len(self.sleepers) + self.stuck
            due, _count, wake = heapq.heappop(self.sleepers)
            self.now = due
            wake.set_result(None)
            deadline = time.monotonic() + 30
            while len(self.sleepers) + self.stuck < loops:  # the woken loop finishes its pass
                assert time.monotonic() < deadline, "a woken background loop never slept again"
                await _real_sleep(0)
        self.now = end


@pytest_asyncio.fixture
async def gateway(monkeypatch):
    """The real post-connect startup over a Discord home channel whose transport records sends."""
    from hermes_cli import goals, heartbeat

    clock = _FakeTime(_at(12, 7))
    monkeypatch.setattr(time, "time", lambda: clock.now)
    monkeypatch.setattr(asyncio, "sleep", clock.sleep)
    monkeypatch.setattr(heartbeat, "POLL_SECONDS", 60.0)
    monkeypatch.setattr("gateway.channel_directory.build_channel_directory", AsyncMock(return_value={}))
    goals._DB_CACHE.clear()
    platform = PlatformConfig(enabled=True, extra={"approval_text_approver_id": "1234"},
                              home_channel=HomeChannel(Platform.DISCORD, "99", "home"))
    config = GatewayConfig(platforms={Platform.DISCORD: platform})
    sent = []

    async def send(chat_id, content, reply_to=None, metadata=None):
        sent.append((chat_id, content))
        return SendResult(success=True, message_id="wire-1")

    adapter = _HeartbeatAdapter(platform, Platform.DISCORD)
    monkeypatch.setattr(adapter, "send", send)
    runner = GatewayRunner.__new__(GatewayRunner)
    runner.config = config
    runner.adapters = {Platform.DISCORD: adapter}
    runner.session_store = SessionStore(config.sessions_dir, config)
    runner.hooks = SimpleNamespace(loaded_hooks=[], emit=AsyncMock())
    runner._running = True
    runner._background_tasks = set()
    runner._run_in_executor_with_context = asyncio.to_thread
    runner._ensure_hosted_room_worker = AsyncMock()
    runner._hosted_room_worker_watcher = AsyncMock()
    runner._start_loop_heartbeat_task = lambda: None
    runner._send_update_notification = AsyncMock(return_value=True)
    db = await asyncio.to_thread(goals._get_session_db)
    # The route has no session, so the poller never watches it and the slot passes unfired.
    fired = _at(5, 7, 30)
    assert save_route_heartbeat(ROUTE, HeartbeatState(
        prompt="secret finance prompt", interval_seconds=0, schedule="30 7 * * 1", timezone="UTC",
        created_at=_at(1, 0), last_fired_at=fired, schedule_anchor=fired, fire_count=1), db)
    yield runner, clock, sent
    tasks = list(runner._background_tasks)
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
    runner.session_store.close_all_db_handles()
    goals._DB_CACHE.clear()


async def _let_loops_start():
    for _ in range(10):
        await _real_sleep(0)


@pytest.mark.asyncio
async def test_missed_weekly_finance_slot_sends_exactly_one_discord_alert(gateway):
    runner, clock, sent = gateway
    await runner._start_post_connect_services(0)
    await _let_loops_start()

    await clock.advance_to(_at(12, 8, 30))
    assert sent == [], "the slot is not yet over an hour late"
    await clock.advance_to(_at(12, 12))

    assert len(sent) == 1, "a missed fixed-time slot must send one Discord alert"
    chat_id, text = sent[0]
    assert chat_id == "99"
    assert text.startswith("<@1234> ")
    assert ROUTE in text and "30 7 * * 1" in text and "2026-01-05 07:30 UTC" in text
    assert "secret finance prompt" not in text


@pytest.mark.asyncio
async def test_alert_is_sent_while_startup_restore_and_the_poll_loop_hang(gateway, monkeypatch):
    runner, clock, sent = gateway
    calls = 0

    async def hang(_runner):
        nonlocal calls
        calls += 1
        if calls > 1:  # the first call is startup itself; the second is the poll loop
            clock.stuck += 1
        await asyncio.Event().wait()

    monkeypatch.setattr("gateway.run_heartbeat_restore.restore_heartbeat_watches", hang)
    startup = asyncio.create_task(runner._start_post_connect_services(0))
    try:
        await _let_loops_start()
        await clock.advance_to(_at(12, 12))
        assert calls == 2 and not startup.done()
        assert len(sent) == 1
    finally:
        startup.cancel()
        await asyncio.gather(startup, return_exceptions=True)
