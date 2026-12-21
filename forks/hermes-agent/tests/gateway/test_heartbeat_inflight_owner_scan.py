"""The heartbeat poller coalesces behind an in-flight heartbeat admission wherever it lives: on the
route's logical owner after compression, and as a LOCAL route's local_automation_v1 row."""
from types import SimpleNamespace

import pytest

from gateway.config import Platform
from gateway.session import SessionSource
from gateway.session_authority import SessionAuthority
from hermes_cli.heartbeat import HeartbeatState, save_heartbeat
from hermes_state import SessionDB
from hermes_state_runtime import admit_session_input, begin_runtime_epoch


@pytest.mark.asyncio
@pytest.mark.parametrize('envelope', [
    {'native_text_v1': {'automation': {'heartbeat': 'root'}}},
    {'local_automation_v1': {'heartbeat': 'root'}},
], ids=['native', 'local'])
async def test_inflight_heartbeat_on_the_logical_owner_blocks_another(tmp_path, monkeypatch, envelope):
    from gateway.run_heartbeat_acceptance import admit_heartbeat
    monkeypatch.setenv('HERMES_HOME', str(tmp_path))
    db = SessionDB(tmp_path / 'state.db')
    try:
        db.create_session('root', 'telegram')
        db.publish_compression_child(
            parent_session_id='root', child_session_id='tip', source='telegram',
            require_compression_lease=False, model='offline', model_config={},
            system_prompt='offline', messages=[{'role': 'user', 'content': 'retained'}])
        epoch = begin_runtime_epoch(db, instance_id='test')
        admit_session_input(db, epoch=epoch, principal_id='automation:route', session_id='root',
                            request_id='hb-1', payload={'text': 'check', **envelope})
        save_heartbeat('tip', HeartbeatState(prompt='check', interval_seconds=60, created_at=1))
        admitted = []
        authority = SimpleNamespace(db=db)
        authority.logical_owner = lambda sid: SessionAuthority.logical_owner(authority, sid)

        async def admit_automation(adapter, event, identity):
            admitted.append(identity)
        authority.admit_automation = admit_automation
        runner = SimpleNamespace(session_authority=authority, _is_session_running=lambda route: False)
        source = SessionSource(platform=Platform.TELEGRAM, chat_id='1', user_id='1')
        await admit_heartbeat(runner, object(), source, 'tip', 'route')
        assert admitted == []
    finally:
        db.close()


@pytest.mark.asyncio
async def test_heartbeat_recovery_exact_fence_and_repeat(tmp_path, monkeypatch):
    import time
    from gateway.run_heartbeat_acceptance import recover_stalled_heartbeat
    import hermes_state_runtime
    import json

    clock = [100.0]
    monkeypatch.setattr(time, 'time', lambda: clock[0])
    calls, messages = [], []
    terminal = {}
    monkeypatch.setattr(hermes_state_runtime, 'get_session_admission',
                        lambda db, *, admission_id: terminal.get(admission_id))
    async def resolve(ref, admission, generation):
        calls.append((ref.session_id, admission, generation))
        terminal[admission] = {'status': 'terminal', 'outcome': 'interrupted',
                               'generation': generation, 'target_session_id': ref.session_id}
    async def send(*args):
        messages.append(args[3])
        if len(messages) == 1:
            raise OSError('delivery failed')
        return True
    runner = SimpleNamespace(_served_home_channel_transports=lambda: [('p', 'platform', None, 'home', 'transport')],
                             _send_home_channel_message=send)
    db = SessionDB(tmp_path / 'state.db')
    authority = SimpleNamespace(db=db, profile_id='p', logical_owner=lambda sid: 'root', resolve_unknown_as_owner=resolve)
    state = HeartbeatState(prompt='check', interval_seconds=60, created_at=1)
    row = {'status': 'unknown', 'admission_id': 'one', 'generation': 7, 'target_session_id': 'root',
           'payload': {'local_automation_v1': {'heartbeat': 'tip'}}}
    async def observe():
        await recover_stalled_heartbeat(runner, authority, 'tip', 'route', state, [row])
    await observe()
    runner = SimpleNamespace(_served_home_channel_transports=lambda: [('p', 'platform', None, 'home', 'transport')],
                             _send_home_channel_message=send)
    clock[0] += 65
    await observe()
    assert not calls
    clock[0] += 1
    await observe()
    assert calls == [('root', 'one', 7)]
    assert len(json.loads(db.get_meta('heartbeat:recovery:route'))['notices']) == 1
    runner = SimpleNamespace(_served_home_channel_transports=lambda: [('p', 'platform', None, 'home', 'transport')],
                             _send_home_channel_message=send)
    await recover_stalled_heartbeat(runner, authority, 'tip', 'route', state, [])
    assert len(messages) == 2
    assert not json.loads(db.get_meta('heartbeat:recovery:route'))['notices']
    runner = SimpleNamespace(_served_home_channel_transports=lambda: [('p', 'platform', None, 'home', 'transport')],
                             _send_home_channel_message=send)
    row['admission_id'] = 'two'
    await observe()
    clock[0] += 66
    await observe()
    assert calls[-1] == ('root', 'two', 7)
    assert 'repeat stall' in messages[-1]
    db.close()


@pytest.mark.asyncio
async def test_heartbeat_recovery_follows_original_tip_after_compression(tmp_path, monkeypatch):
    import time
    from gateway.run_heartbeat_acceptance import recover_stalled_heartbeat
    import hermes_state_runtime

    clock = [100.0]
    monkeypatch.setattr(time, 'time', lambda: clock[0])
    monkeypatch.setattr(hermes_state_runtime, 'get_session_admission', lambda *a, **kw: None)
    calls = []

    async def resolve(ref, admission, generation):
        calls.append((ref.session_id, admission, generation))

    db = SessionDB(tmp_path / 'state.db')
    db.create_session('root', 'telegram')
    for parent, child in (('root', 'original-tip'), ('original-tip', 'compressed-tip')):
        db.publish_compression_child(
            parent_session_id=parent, child_session_id=child, source='telegram',
            require_compression_lease=False, model='offline', model_config={},
            system_prompt='offline', messages=[{'role': 'user', 'content': 'retained'}])
    authority = SimpleNamespace(db=db, profile_id='p',
                                logical_owner=lambda sid: SessionAuthority.logical_owner(authority, sid),
                                resolve_unknown_as_owner=resolve)
    runner = SimpleNamespace()
    state = HeartbeatState(prompt='check', interval_seconds=60, created_at=1)
    row = {'status': 'unknown', 'admission_id': 'compressed-heartbeat', 'generation': 11,
           'target_session_id': 'root',
           'payload': {'local_automation_v1': {'heartbeat': 'original-tip'}}}

    await recover_stalled_heartbeat(runner, authority, 'compressed-tip', 'route', state, [row])
    clock[0] += 66
    await recover_stalled_heartbeat(runner, authority, 'compressed-tip', 'route', state, [row])

    assert calls == [('root', 'compressed-heartbeat', 11)]
    db.close()


@pytest.mark.asyncio
async def test_recovery_reconstructs_committed_attempt_after_restart(tmp_path, monkeypatch):
    import json
    import time
    import hermes_state_runtime
    from gateway.run_heartbeat_acceptance import recover_stalled_heartbeat

    monkeypatch.setattr(time, 'time', lambda: 200.0)
    terminal = {'status': 'terminal', 'outcome': 'interrupted', 'generation': 7,
                'target_session_id': 'root'}
    monkeypatch.setattr(hermes_state_runtime, 'get_session_admission', lambda *a, **kw: terminal)
    db = SessionDB(tmp_path / 'state.db')
    db.set_meta('heartbeat:recovery:route', json.dumps({
        'last_recovery': 100.0,
        'observation': {'identity': ['lost', 7], 'since': 120.0, 'attempted': True, 'attempted_at': 190.0}}))
    messages = []
    async def send(*args):
        messages.append(args[3])
        return False
    runner = SimpleNamespace(_served_home_channel_transports=lambda: [('p', 'x', None, 'h', 't')],
                             _send_home_channel_message=send)
    async def forbidden(*args):
        raise AssertionError('must not repeat resolver')
    authority = SimpleNamespace(db=db, profile_id='p', logical_owner=lambda sid: 'root',
                                resolve_unknown_as_owner=forbidden)
    state = HeartbeatState(prompt='check', interval_seconds=60, created_at=1)
    await recover_stalled_heartbeat(runner, authority, 'tip', 'route', state, [])
    recovery = json.loads(db.get_meta('heartbeat:recovery:route'))
    assert recovery['last_recovery'] == 190.0
    assert 'observation' not in recovery
    assert 'repeat stall' in recovery['notices'][0]
    assert 'admission lost, generation 7, unknown age 70s' in messages[0]
    db.close()


@pytest.mark.asyncio
async def test_heartbeat_recovery_does_not_retry_changed_generation(tmp_path, monkeypatch):
    import time
    from gateway.run_heartbeat_acceptance import recover_stalled_heartbeat
    import hermes_state_runtime
    monkeypatch.setattr(hermes_state_runtime, 'get_session_admission', lambda *a, **kw: None)

    clock = [0.0]
    monkeypatch.setattr(time, 'time', lambda: clock[0])
    calls = []
    async def resolve(ref, admission, generation):
        calls.append((admission, generation))
        raise RuntimeError('conflict')
    runner = SimpleNamespace()
    db = SessionDB(tmp_path / 'state.db')
    authority = SimpleNamespace(db=db, profile_id='p', logical_owner=lambda sid: 'root', resolve_unknown_as_owner=resolve)
    state = HeartbeatState(prompt='check', interval_seconds=60)
    row = {'status': 'unknown', 'admission_id': 'one', 'generation': 1, 'target_session_id': 'root',
           'payload': {'native_text_v1': {'automation': {'heartbeat': 'tip'}}}}
    await recover_stalled_heartbeat(runner, authority, 'tip', 'route', state, [row])
    clock[0] = 66
    await recover_stalled_heartbeat(runner, authority, 'tip', 'route', state, [row])
    row['generation'] = 2
    clock[0] = 200
    await recover_stalled_heartbeat(runner, authority, 'tip', 'route', state, [row])
    assert calls == [('one', 1)]
    db.close()


@pytest.mark.asyncio
async def test_heartbeat_stale_warning_after_three_intervals(monkeypatch, caplog):
    import time
    from gateway.run_heartbeat_acceptance import recover_stalled_heartbeat

    clock = [180.0]
    monkeypatch.setattr(time, 'time', lambda: clock[0])
    runner = SimpleNamespace()
    state = HeartbeatState(prompt='check', interval_seconds=60, created_at=1)
    await recover_stalled_heartbeat(runner, None, 'tip', 'route', state, [])
    assert 'is stale' not in caplog.text
    clock[0] = 182
    await recover_stalled_heartbeat(runner, None, 'tip', 'route', state, [])
    assert 'Heartbeat route route is stale' in caplog.text


