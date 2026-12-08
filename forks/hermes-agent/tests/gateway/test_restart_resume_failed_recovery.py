"""Regression for RIG-12975: a restart-resume session that failed recovery must not crash startup.

When recovery fails, the session's live ``SessionAuthority.sessions`` entry can be absent. The startup
pass still releases the session's restart hold through ``SessionAuthority._schedule``. That call must
skip the session with a warning, not raise ``KeyError`` and abort gateway startup.
"""

from datetime import datetime
from unittest.mock import AsyncMock

import pytest

from gateway.config import Platform
from gateway.session import SessionEntry
from gateway.session_authority import SessionAuthority
from tests.gateway.restart_test_helpers import make_restart_runner, make_restart_source
from tests.gateway.test_session_authority_cancel_settlement import _authority, _submit


@pytest.mark.asyncio
async def test_startup_skips_held_session_whose_live_entry_is_gone(tmp_path, monkeypatch):
    db, authority = _authority(tmp_path, monkeypatch)
    monkeypatch.setattr(authority, '_schedule', lambda ref: None)
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    source = make_restart_source(chat_id='gone')
    entry = SessionEntry(
        session_key='agent:main:telegram:dm:gone',
        session_id='s',
        created_at=datetime.now(),
        updated_at=datetime.now(),
        origin=source,
        platform=Platform.TELEGRAM,
        chat_type='dm',
        resume_pending=True,
        resume_reason='restart_interrupted',
        last_resume_marked_at=datetime.now(),
    )
    runner.session_store._entries = {entry.session_key: entry}
    adapter.handle_message = AsyncMock()
    with db:
        await _submit(authority, 'pending-turn')
        db._execute_write(lambda conn: conn.execute(
            "UPDATE session_admissions SET status='started', owner_epoch=?, generation=1 "
            "WHERE request_id='pending-turn'", (authority.epoch,)))
        db._execute_write(lambda conn: conn.execute(
            "INSERT INTO state_meta(key,value) VALUES('restart_resume:lost','s')"))
        # Recovery failed: the live entry for the session was never restored.
        authority.sessions.pop('s')
        monkeypatch.setattr(authority, '_schedule', SessionAuthority._schedule.__get__(authority))

        assert await runner._schedule_resume_pending_sessions_async() == 0

        assert db._read_one("SELECT value FROM state_meta WHERE key='restart_resume:lost'") is None
        assert 's' not in authority.restart_resume_holds
    adapter.handle_message.assert_not_called()
