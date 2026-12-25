<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
"""Unknown unattended admissions settle interrupted; people and heartbeats still pause."""
=======
"""GW-10 (#139532): an ``unknown`` admission no person is waiting on settles as interrupted.

A turn lost across an owner restart is fenced ``unknown`` and pauses the session's FIFO until a
person resolves it, because only they know whether to resend it. An automation delivery (a cron
run, a ``local_automation_v1`` completion, a native automation envelope) has nobody to ask: it
settles ``interrupted`` (never replayed), the transcript gets a notice, and the FIFO moves on.
Real ``SessionStore`` SQLite, two real owner epochs; no store monkeypatching.
"""
import logging
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
import queue
from types import SimpleNamespace

import pytest

from gateway.config import GatewayConfig, Platform
from gateway.session import SessionSource, SessionStore
from gateway.session_authority import LiveSession, admission_row, initialize_session_authority
from gateway.session_contract import SessionRef, Submission
from gateway.session_controls import AuthorityConnection
from persistence.authority.vocabulary import CRON_PRINCIPAL_ID
from tests.fixtures.storage_read import transcript_rows
from tests.fixtures.storage_seed import seed_messages, seed_session
from tests.waiting import async_wait_until


class Peer:
    def __init__(self):
        self.frames = queue.Queue()

    def write(self, frame):
        self.frames.put(frame)
        return True


def _runner(tmp_path, monkeypatch, executed):
    monkeypatch.setenv('HERMES_HOME', str(tmp_path))
    store = SessionStore(tmp_path / 'sessions', GatewayConfig())

    async def answer(event):
        from gateway.session_results import execution_result
        executed.append(event.text)
        execution_result.get()['result'] = {'final_response': 'ACK_' + event.text, 'completed': True, 'messages': []}
        return 'ACK_' + event.text

    runner = SimpleNamespace(_session_db=store.persistence, session_store=store, _draining=False,
                             _handle_message=answer, _adapter_for_source=lambda source: None)
    return store, runner


async def _lost_head_then_restart(tmp_path, monkeypatch, executed, admit_head):
    """Owner 1 admits a head (via ``admit_head``) and a person's follower, claims the head, dies.
    Owner 2 starts on the same store. Returns (store, owner2, head_id, follower_id)."""
    store, runner = _runner(tmp_path, monkeypatch, executed)
    db = store.persistence
    source = SessionSource(platform=Platform.TELEGRAM, chat_id='gw10')
    seed_session(db, 's', 'telegram')
    first = await initialize_session_authority(runner, profile_id='p', instance_id='owner-1')
    first.sessions['s'] = LiveSession(source, 's')
    ref = SessionRef('p', 's')
    actor = AuthorityConnection(first, Peer(), {'user_id': 'human'}).actor
    first._schedule = lambda ref: None
    head_id = await admit_head(first, actor, ref)
    follower = await first.submit(actor, Submission('follower', ref, {'text': 'FOLLOWER'}, 'queue'))
    claimed = db.admissions.claim(epoch=first.epoch, session_id='s')
    assert claimed.admission_id == head_id
    seed_messages(db, 's', {'role': 'user', 'content': 'HEAD'})  # the lost turn got as far as its user row
    second = await initialize_session_authority(runner, profile_id='p', instance_id='owner-2')
    second.sessions['s'] = LiveSession(source, 's')
    return store, second, head_id, follower.admission_id


async def _automation_head(authority, _actor, _ref):
    row, _created = authority.persistence.admissions.admit(
        epoch=authority.epoch, principal_id='automation:agent:main:telegram:dm:gw10', session_id='s',
        request_id='completion-1', payload={'text': 'HEAD', 'local_automation_v1': {'identity': 'proc-1', 'owner': 's'}})
    return row.admission_id


async def _cron_head(authority, _actor, _ref):
    row, _created = authority.persistence.admissions.admit(
        epoch=authority.epoch, principal_id=CRON_PRINCIPAL_ID, session_id='s', request_id='cron:job:exec-1',
        payload={'text': 'HEAD'})
    return row.admission_id


async def _webhook_head(authority, _actor, _ref):
    # A webhook delivery: a messaging principal and a native envelope carrying its delivery
    # destination, no automation block. The provider already got its 202; nobody can resend it.
    row, _created = authority.persistence.admissions.admit(
        epoch=authority.epoch, principal_id='messaging:[null,"webhook","r",null,null]', session_id='s',
        request_id='delivery-1', payload={'text': 'HEAD', 'native_text_v1': {
            'event': {'message_id': 'delivery-1'}, 'webhook_delivery': {'deliver': 'log'}, 'webhook_route': 'digest'}})
    return row.admission_id


async def _heartbeat_head(authority, _actor, _ref):
    row = admit_session_input(authority.db, epoch=authority.epoch, principal_id='automation:agent:main:telegram:dm:gw10',
                              session_id='s', request_id='heartbeat-1',
                              payload={'text': 'HEARTBEAT', 'local_automation_v1': {'heartbeat': 'tip'}})
    return row['admission_id']


async def _person_head(authority, actor, ref):
    receipt = await authority.submit(actor, Submission('head', ref, {'text': 'HEAD'}, 'queue'))
    return receipt.admission_id


def _statuses(db):
    return {r.admission_id: (r.status, r.outcome) for r in db.admissions.list(session_id='s', pending_only=False)}


@pytest.mark.asyncio
@pytest.mark.parametrize('admit_head', [_automation_head, _cron_head, _webhook_head],
                         ids=['local_automation_v1', 'cron', 'webhook_delivery'])
<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
async def test_unknown_automation_settles_and_runs_follower_after_restart(tmp_path, monkeypatch, admit_head):
=======
async def test_unknown_automation_settles_interrupted_and_fifo_moves_on(tmp_path, monkeypatch, caplog, admit_head):
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
    executed = []
    with caplog.at_level(logging.WARNING):
        store, authority, head_id, follower_id = await _lost_head_then_restart(tmp_path, monkeypatch, executed, admit_head)
    try:
<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
=======
        assert 'unknown_execution' not in caplog.text  # settled, so no lost-turn barrier to warn about
        # The restart settled the lost automation turn: terminal/interrupted, never `unknown`.
        assert _statuses(authority.persistence)[head_id] == ('terminal', 'interrupted')
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
        authority._schedule(SessionRef('p', 's'))
        live = authority.sessions['s']
        await async_wait_until(lambda: live.task is not None and live.task.done(), what='drain finished')
        statuses = _statuses(authority.db)
        assert statuses[head_id] == ('terminal', 'interrupted')
        assert statuses[follower_id] == ('terminal', 'completed')
        assert executed == ['FOLLOWER']
<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
    finally:
        store.close_all_db_handles()


@pytest.mark.asyncio
async def test_heartbeat_unknown_stays_paused_after_restart(tmp_path, monkeypatch):
    executed = []
    store, authority, head_id, follower_id = await _lost_head_then_restart(tmp_path, monkeypatch, executed, _heartbeat_head)
    try:
        assert _statuses(authority.db)[head_id] == ('unknown', None)
        authority._schedule(SessionRef('p', 's'))
        live = authority.sessions['s']
        await async_wait_until(lambda: live.task is not None and live.task.done(), what='heartbeat drain paused')
        assert executed == []
        assert _statuses(authority.db)[follower_id] == ('queued', None)
        assert _statuses(authority.db)[head_id] == ('unknown', None)
=======
        assert _statuses(authority.persistence)[follower_id] == ('terminal', 'completed')
        # A Hermes notice in the transcript says the automated delivery was interrupted.
        messages = transcript_rows(authority.persistence, 's')
        notices = [m for m in messages if m.get('display_kind') == 'failed_turn']
        assert notices and 'automat' in notices[0]['content'].lower(), messages
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
    finally:
        store.close_all_db_handles()


@pytest.mark.asyncio
async def test_a_persons_unknown_turn_still_pauses_the_fifo(tmp_path, monkeypatch, caplog):
    executed = []
    with caplog.at_level(logging.WARNING):
        store, authority, head_id, follower_id = await _lost_head_then_restart(tmp_path, monkeypatch, executed, _person_head)
    try:
        # Boot names the barrier even before any route or adapter recovers to send a pause notice.
        warnings = [r.getMessage() for r in caplog.records if 'unknown_execution' in r.getMessage()]
        assert len(warnings) == 1 and f'Session s admission {head_id}' in warnings[0], caplog.text
        assert '/discard' in warnings[0] and 'not replayed' in warnings[0] and 'HEAD' not in warnings[0]
        assert _statuses(authority.persistence)[head_id] == ('unknown', None)
        authority._schedule(SessionRef('p', 's'))
        live = authority.sessions['s']
        await async_wait_until(lambda: live.task is not None and live.task.done(), what='drain paused')
        assert executed == []
        assert _statuses(authority.persistence)[follower_id] == ('queued', None)
    finally:
        store.close_all_db_handles()


@pytest.mark.asyncio
async def test_automation_fenced_unknown_in_this_owner_settles_and_runs_follower(tmp_path, monkeypatch):
    """A lost managed worker's unattended head settles interrupted, then its follower runs."""
    executed = []
    store, runner = _runner(tmp_path, monkeypatch, executed)
    db = store.persistence
    source = SessionSource(platform=Platform.TELEGRAM, chat_id='gw10')
    seed_session(db, 's', 'telegram')
    authority = await initialize_session_authority(runner, profile_id='p', instance_id='owner-1')
    authority.sessions['s'] = LiveSession(source, 's')
    ref = SessionRef('p', 's')
    actor = AuthorityConnection(authority, Peer(), {'user_id': 'human'}).actor
    authority._schedule = lambda ref: None
    head_id = await _automation_head(authority, actor, ref)
    follower = await authority.submit(actor, Submission('follower', ref, {'text': 'FOLLOWER'}, 'queue'))
<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
    claimed = claim_session_input(db, epoch=authority.epoch, session_id='s')
    assert claimed['admission_id'] == head_id
    db._execute_write(lambda c: c.execute("UPDATE session_admissions SET status='unknown' WHERE admission_id=?", (head_id,)))
=======
    claimed = db.admissions.claim(epoch=authority.epoch, session_id='s')
    assert claimed.admission_id == head_id
    # The managed-worker verdict: the claimed row is committed ``unknown`` under this same epoch.
    assert db.admissions.mark_unknown(epoch=authority.epoch, admission_id=head_id, generation=claimed.generation) == 'unknown'
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
    try:
        del authority._schedule
        authority._schedule(ref)
        live = authority.sessions['s']
        await async_wait_until(lambda: live.task is not None and live.task.done(), what='drain finished')
        statuses = _statuses(db)
        assert executed == ['FOLLOWER']
        assert statuses[head_id] == ('terminal', 'interrupted')
        assert statuses[follower.admission_id] == ('terminal', 'completed')
<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
=======
        # Nothing restarted on this path: the notice must not claim a restart (review #141357).
        notices = [m['content'] for m in transcript_rows(db, 's') if m.get('display_kind') == 'failed_turn']
        assert notices and all('restart' not in n.lower() for n in notices), notices
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
    finally:
        store.close_all_db_handles()


@pytest.mark.asyncio
async def test_messaging_pause_notice_names_discard_and_discard_resumes_the_fifo(tmp_path, monkeypatch):
    """Messaging: the paused notice says why and offers `/discard` in the chat; `/discard` there
    resolves the person's lost turn through the same ``resolve_unknown`` and the follower runs."""
    from gateway.session_ingress import pause_notice
    from gateway.slash_commands_session import discard_lost_turns
    executed = []
    store, authority, head_id, _follower_id = await _lost_head_then_restart(tmp_path, monkeypatch, executed, _person_head)
    try:
        notice = pause_notice(authority, SessionRef('p', 's'), 'unknown_execution')
        assert '/discard' in notice and 'restarted' in notice, notice
        reply = await discard_lost_turns(authority, 's')
        assert '1' in reply and 'discard' in reply.lower(), reply
        live = authority.sessions['s']
        await async_wait_until(lambda: live.task is not None and live.task.done(), what='drain finished')
        assert executed == ['FOLLOWER']
        assert _statuses(authority.persistence)[head_id] == ('terminal', 'interrupted')
        assert 'nothing' in (await discard_lost_turns(authority, 's')).lower()
    finally:
        store.close_all_db_handles()


@pytest.mark.asyncio
async def test_captured_completed_automation_result_gets_no_restart_notice(tmp_path, monkeypatch):
    """Review #141357 F6: an automation turn fenced ``unknown`` only because its settlement write
    failed, while this owner holds its completed result, commits that result as completed. Its
    transcript must not also claim the turn was interrupted by a restart."""
    from gateway.session_persistence import authority_persistence
    from gateway.session_results import admission_result
    from gateway.session_settlement_recovery import recover_failed_settlement
    store, runner = _runner(tmp_path, monkeypatch, [])
    db = store.persistence
    seed_session(db, 's', 'telegram')
    authority = await initialize_session_authority(runner, profile_id='p', instance_id='owner-1')
    authority.sessions['s'] = LiveSession(SessionSource(platform=Platform.TELEGRAM, chat_id='gw10'), 's')
    authority._schedule = lambda ref: None
    try:
        db.admissions.admit(epoch=authority.epoch, principal_id='automation:probe', session_id='s',
                            request_id='done', payload={'text': 'done'})
        row = admission_row(db.admissions.claim(epoch=authority.epoch, session_id='s'))
        seed_messages(db, 's', {'role': 'user', 'content': 'done'}, {'role': 'assistant', 'content': 'REAL_FINISHED_ANSWER'})
        authority.pending_results[row['admission_id']] = {'result': {
            'final_response': 'REAL_FINISHED_ANSWER', 'completed': True, 'messages': []}, 'usage': {}}
        await recover_failed_settlement(authority, row)
        await authority.resolve_unknown_as_owner(SessionRef('p', 's'), row['admission_id'], row['generation'])
        assert _statuses(db)[row['admission_id']] == ('terminal', 'completed')
        assert admission_result(authority_persistence(authority), row['admission_id'])['result']['final_response'] == 'REAL_FINISHED_ANSWER'
        assert not [m for m in transcript_rows(db, 's') if m.get('display_kind') == 'failed_turn']
    finally:
        store.close_all_db_handles()


@pytest.mark.asyncio
async def test_unknown_person_turn_logs_exact_discard_command(monkeypatch, caplog):
    from gateway.session_unattended_unknown import warn_unattended_unknown
    import hermes_state_runtime

    rows = [{'status': 'unknown', 'principal_id': 'user:alice', 'payload': {},
             'admission_id': 'lost-1', 'generation': 4}]
    monkeypatch.setattr(hermes_state_runtime, 'list_session_admissions', lambda *args, **kwargs: rows)
    messages = []
    async def send(*args):
        messages.append(args[3])
        return True
    runner = SimpleNamespace(_served_home_channel_transports=lambda: [('p', 'platform', None, 'home', 'transport')],
                             _send_home_channel_message=send)
    authority = SimpleNamespace(db=object(), runner=runner)
    await warn_unattended_unknown(authority, SessionRef('p', 's'))
    await warn_unattended_unknown(authority, SessionRef('p', 's'))
    assert 'hermes sessions discard s --admission lost-1' in caplog.text
    assert len(messages) == 1
    assert 'hermes sessions discard s --admission lost-1' in messages[0]


@pytest.mark.asyncio
async def test_unknown_warning_retries_without_transport_and_after_failure(monkeypatch):
    from gateway.session_unattended_unknown import warn_unattended_unknown
    import hermes_state_runtime

    rows = [{'status': 'unknown', 'principal_id': 'user:alice', 'payload': {}, 'admission_id': 'lost', 'generation': 1}]
    monkeypatch.setattr(hermes_state_runtime, 'list_session_admissions', lambda *a, **kw: rows)
    transports = []
    attempts = []
    async def send(*args):
        attempts.append(args[3])
        return len(attempts) > 1
    runner = SimpleNamespace(_served_home_channel_transports=lambda: transports, _send_home_channel_message=send)
    authority = SimpleNamespace(db=object(), runner=runner)
    ref = SessionRef('p', 's')
    await warn_unattended_unknown(authority, ref)
    assert not authority._unknown_alerted
    transports.append(('p', 'platform', None, 'home', 'transport'))
    await warn_unattended_unknown(authority, ref)
    assert not authority._unknown_alerted
    await warn_unattended_unknown(authority, ref)
    await warn_unattended_unknown(authority, ref)
    assert len(attempts) == 2
    assert 'hermes sessions discard s --admission lost' in attempts[0]


def test_heartbeat_unknown_reserved_for_route_recovery():
    from gateway.session_unattended_unknown import _unattended_unknown
    heartbeat = {'status': 'unknown', 'principal_id': 'automation:route',
                 'payload': {'local_automation_v1': {'heartbeat': 'tip'}}}
    cron = {'status': 'unknown', 'principal_id': CRON_PRINCIPAL_ID, 'payload': {}}
    assert _unattended_unknown([heartbeat, cron]) == [cron]


@pytest.mark.asyncio
async def test_lost_automation_worker_settles_and_runs_queued_follower(tmp_path, monkeypatch):
    """A managed worker lost mid-turn settles unattended and lets the FIFO advance."""
    from gateway.session_managed_worker import ManagedExecutionUnknown
    from gateway.session_settlement_recovery import recover_failed_settlement
    store, runner = _runner(tmp_path, monkeypatch, [])
    db = store.persistence
    seed_session(db, 's', 'telegram')
    authority = await initialize_session_authority(runner, profile_id='p', instance_id='owner-1')
    authority.sessions['s'] = LiveSession(SessionSource(platform=Platform.TELEGRAM, chat_id='gw10'), 's')
    ref = SessionRef('p', 's')
    actor = AuthorityConnection(authority, Peer(), {'user_id': 'human'}).actor
    ran = []
    try:
        authority._schedule = lambda ref: None
        head_id = await _automation_head(authority, actor, ref)
        follower = await authority.submit(actor, Submission('follower', ref, {'text': 'FOLLOWER'}, 'queue'))

        async def execute(owner, ref, row):
            if row['admission_id'] == head_id:
                await recover_failed_settlement(owner, row)
                raise ManagedExecutionUnknown('managed_worker_unknown')
            ran.append(row['payload']['text'])
            return 'ACK'
        monkeypatch.setattr('gateway.session_finite.execute_finite_admission', execute)
        del authority._schedule
        authority._schedule(ref)
        live = authority.sessions['s']
        await async_wait_until(lambda: live.task is not None and live.task.done(), what='drain finished')
        statuses = _statuses(db)
        assert ran == ['FOLLOWER']
        assert statuses[head_id] == ('terminal', 'interrupted')
        assert statuses[follower.admission_id][0] == 'terminal'
    finally:
        store.close_all_db_handles()


@pytest.mark.asyncio
@pytest.mark.parametrize('lands', ['before_the_read', 'during_the_read', 'after_the_pause'])
async def test_a_discard_during_the_lost_workers_own_exit_still_runs_the_queued_follower(tmp_path, monkeypatch, lands):
    """A person's /discard resolves the lost turn while the drain that ran it is on its way out: its
    wake only marks that drain, which must go on to the follower instead of ending with it queued."""
    from gateway import session_ingress, session_unattended_unknown
    from gateway.session_managed_worker import ManagedExecutionUnknown
    from gateway.session_settlement_recovery import recover_failed_settlement
    from gateway.slash_commands_session import discard_lost_turns
    store, runner = _runner(tmp_path, monkeypatch, [])
    db = store.persistence
    seed_session(db, 's', 'telegram')
    authority = await initialize_session_authority(runner, profile_id='p', instance_id='owner-1')
    authority.sessions['s'] = LiveSession(SessionSource(platform=Platform.TELEGRAM, chat_id='gw10'), 's')
    ref = SessionRef('p', 's')
    actor = AuthorityConnection(authority, Peer(), {'user_id': 'human'}).actor
    ran = []
    try:
        authority._schedule = lambda ref: None
        head = await authority.submit(actor, Submission('head', ref, {'text': 'HEAD'}, 'queue'))
        replies = []

        async def discard():
            if not replies:
                replies.append(await discard_lost_turns(authority, 's'))
        read, delivered = session_unattended_unknown.unknown_admission_current, session_ingress.fire_post_delivery

        async def read_then_discard(owner, ref):
            current = await read(owner, ref)
            if lands == 'during_the_read':
                assert current or replies  # the first read saw the turn unknown
                await discard()
            return current

        async def discard_then_deliver(owner, admission_id):
            if lands == 'after_the_pause' and admission_id == head.admission_id:
                await discard()
            return await delivered(owner, admission_id)
        monkeypatch.setattr(session_unattended_unknown, 'unknown_admission_current', read_then_discard)
        monkeypatch.setattr(session_ingress, 'fire_post_delivery', discard_then_deliver)
        follower = await authority.submit(actor, Submission('follower', ref, {'text': 'FOLLOWER'}, 'queue'))

        async def execute(owner, ref, row):
            if row['admission_id'] == head.admission_id:
                await recover_failed_settlement(owner, row)
                if lands == 'before_the_read':
                    await discard()
                raise ManagedExecutionUnknown('managed_worker_unknown')
            ran.append(row['payload']['text'])
            return 'ACK'
        monkeypatch.setattr('gateway.session_finite.execute_finite_admission', execute)
        del authority._schedule
        authority._schedule(ref)
        live = authority.sessions['s']
        await async_wait_until(lambda: live.task is not None and live.task.done(), what='drain finished')
        assert '1' in replies[0] and ran == ['FOLLOWER']
        statuses = _statuses(db)
        assert statuses[head.admission_id] == ('terminal', 'interrupted')
        assert statuses[follower.admission_id][0] == 'terminal'
    finally:
        store.close_all_db_handles()


@pytest.mark.asyncio
async def test_a_lost_turn_nobody_resolved_pauses_the_queue_however_many_messages_arrive(tmp_path, monkeypatch):
    """New input wakes the drain during every read; an unresolved turn must still pause it."""
    from gateway import session_unattended_unknown
    from gateway.session_managed_worker import ManagedExecutionUnknown
    from gateway.session_settlement_recovery import recover_failed_settlement
    store, runner = _runner(tmp_path, monkeypatch, [])
    db = store.persistence
    seed_session(db, 's', 'telegram')
    authority = await initialize_session_authority(runner, profile_id='p', instance_id='owner-1')
    authority.sessions['s'] = LiveSession(SessionSource(platform=Platform.TELEGRAM, chat_id='gw10'), 's')
    ref = SessionRef('p', 's')
    actor = AuthorityConnection(authority, Peer(), {'user_id': 'human'}).actor
    ran = []
    try:
        authority._schedule = lambda ref: None
        head = await authority.submit(actor, Submission('head', ref, {'text': 'HEAD'}, 'queue'))
        follower = await authority.submit(actor, Submission('follower', ref, {'text': 'FOLLOWER'}, 'queue'))
        del authority._schedule
        settle = session_unattended_unknown.settle_unattended_unknown

        async def busy_chat(owner, ref):
            settled = await settle(owner, ref)
            owner._schedule(ref)
            return settled

        async def execute(owner, ref, row):
            ran.append(row['payload']['text'])
            await recover_failed_settlement(owner, row)
            raise ManagedExecutionUnknown('managed_worker_unknown')
        monkeypatch.setattr(session_unattended_unknown, 'settle_unattended_unknown', busy_chat)
        monkeypatch.setattr('gateway.session_finite.execute_finite_admission', execute)
        authority._schedule(ref)
        live = authority.sessions['s']
        await async_wait_until(lambda: live.task is not None and live.task.done(), what='drain paused')
        assert ran == ['HEAD']
        statuses = _statuses(db)
        assert statuses[head.admission_id][0] == 'unknown' and statuses[follower.admission_id][0] == 'queued'
    finally:
        store.close_all_db_handles()
