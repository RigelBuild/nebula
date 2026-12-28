"""Tests for the resume_pending session continuity path.

Covers the behaviour introduced to fix the ``Gateway shutting down ...
task will be interrupted`` follow-up bug (spec: PR #11852, builds on
PRs #9850, #9934, #7536):

1. When a gateway restart drain times out and agents are force-interrupted,
   the affected sessions are flagged ``resume_pending=True`` — not
   ``suspended`` — so the next user message on the same session_key
   auto-resumes from the existing transcript instead of being converted
   into a fresh session.

2. ``suspended=True`` (from ``/stop`` or stuck-loop escalation) still
   wins over ``resume_pending`` — the forced-wipe path is preserved.

3. The restart-resume system note injected into the next user message is
   a superset of the existing tool-tail auto-continue note (from
   PR #9934), using session-entry metadata rather than just transcript
   shape so it fires even when the interrupted transcript does NOT end
   with a ``tool`` role.

4. The existing ``.restart_failure_counts`` stuck-loop counter from
   PR #7536 remains the single source of escalation — no parallel
   counter is added on ``SessionEntry``.
"""

import asyncio
import logging
import os
import time
from datetime import datetime, timezone, UTC
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from session_rules.recovery import DANGLING_NOTICES
from gateway.config import GatewayConfig, HomeChannel, Platform
from gateway.platforms.base import SendResult
from gateway.platforms.event import MessageEvent, MessageType
from gateway.run import (
    _AGENT_PENDING_SENTINEL,
    _auto_continue_freshness_window,
    _coerce_gateway_timestamp,
    _is_fresh_gateway_interruption,
    _last_transcript_timestamp,
    _prepare_resume_pending_message,
    _should_clear_resume_pending_after_turn,
    build_resume_recovery_note,
)
from gateway.session import SessionEntry, SessionSource, SessionStore
from gateway.session_contract import GATEWAY_RESTART_CAUSE, GATEWAY_SHUTDOWN_CAUSE
from tests.gateway.restart_test_helpers import (
    RestartTestAdapter,
    make_restart_runner,
    make_restart_source,
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def test_resume_pending_is_cleared_only_after_successful_turn():
    """Interrupted/failed drain results must keep the restart recovery marker.

    Regression for dogfood failure: during gateway restart the interrupted run
    returned an empty final response and was normalized into a user-facing
    fallback, but the gateway cleared ``resume_pending`` before startup could
    auto-resume it.
    """
    assert _should_clear_resume_pending_after_turn({"final_response": "done"}) is True
    assert _should_clear_resume_pending_after_turn({"completed": True}) is True
    assert _should_clear_resume_pending_after_turn({"interrupted": True}) is False
    assert _should_clear_resume_pending_after_turn({"completed": False}) is False
    assert _should_clear_resume_pending_after_turn({"failed": True}) is False
    assert _should_clear_resume_pending_after_turn({"partial": True}) is False
    assert _should_clear_resume_pending_after_turn({"error": "boom"}) is False


def _make_source(platform=Platform.TELEGRAM, chat_id="123", user_id="u1"):
    return SessionSource(platform=platform, chat_id=chat_id, user_id=user_id)


def _make_store(tmp_path):
    return SessionStore(sessions_dir=tmp_path, config=GatewayConfig())


def _call(name, call_id):
    return {"id": call_id, "type": "function", "function": {"name": name, "arguments": '{"to": "bob"}'}}


def _tool_row(*calls, **fields):
    return {"role": "assistant", "content": "", "tool_calls": list(calls), **fields}


def _result_row(call_id):
    return {"role": "tool", "tool_call_id": call_id, "content": "done"}


# ---------------------------------------------------------------------------
# SessionStore.mark_resume_pending / clear_resume_pending
# ---------------------------------------------------------------------------


class TestMarkResumePending:
    def test_marks_existing_session(self, tmp_path):
        store = _make_store(tmp_path)
        source = _make_source()
        entry = store.get_or_create_session(source)

        assert store.mark_resume_pending(entry.session_key) is True
        refreshed = store._entries[entry.session_key]
        assert refreshed.resume_pending is True
        assert refreshed.resume_reason == "restart_timeout"
        assert refreshed.last_resume_marked_at is not None



class TestClearResumePending:

    def test_returns_false_when_not_pending(self, tmp_path):
        store = _make_store(tmp_path)
        source = _make_source()
        entry = store.get_or_create_session(source)
        # Not marked
        assert store.clear_resume_pending(entry.session_key) is False


# ---------------------------------------------------------------------------
# SessionStore.get_or_create_session resume_pending behaviour
# ---------------------------------------------------------------------------


class TestGetOrCreateResumePending:

    def test_resume_pending_follows_compression_tip(self, tmp_path):
        """Interrupted platform mappings must not stay pinned to compressed roots."""
        store = _make_store(tmp_path)
        source = _make_source(
            platform=Platform.DISCORD,
            chat_id="wx-chat",
            user_id="wx-user",
        )
        first = store.get_or_create_session(source)
        original_sid = first.session_id
        store.mark_resume_pending(first.session_key)

        with patch.object(
            store, "_compression_tip_for_session_id", return_value="child-session"
        ) as mock_tip:
            second = store.get_or_create_session(source)

        assert second.session_id == "child-session"
        assert second.resume_pending is True
        mock_tip.assert_called_with(original_sid)


# ---------------------------------------------------------------------------
# Restart-resume system-note injection
# ---------------------------------------------------------------------------


class TestResumePendingSystemNote:
<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
    def _pending_entry(self, reason="restart_timeout") -> SessionEntry:
        now = datetime.now()
        return SessionEntry(
            session_key="agent:main:telegram:dm:1",
            session_id="sid",
            created_at=now,
            updated_at=now,
            resume_pending=True,
            resume_reason=reason,
            last_resume_marked_at=now,
        )

    def test_empty_message_resumes_task(self):
        note = build_resume_recovery_note("restart_timeout", "")
        assert "resumed after gateway restart" in note
=======
    def test_empty_message_noninteractive_note_continues_task(self):
        """Non-interactive platforms (webhook, API server): nobody can answer
        'what next?', so the resumed turn must complete the interrupted work
        instead of acknowledging (#57056)."""
        note = build_resume_recovery_note("restart_timeout", "", interactive=False)
        assert note != build_resume_recovery_note("restart_timeout", "", interactive=True)
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
        assert "CONTINUE the interrupted task" in note
        assert "outcome is unknown" in note
        assert "check the state before retrying" in note
        assert "already appear in the history" in note

    @pytest.mark.parametrize("interactive", [True, False])
    def test_empty_message_note_continues_task_and_guards_unknown_effects(self, interactive):
        """Startup auto-resume continues the unanswered task on every platform (a chat user no
        longer gets "restored — what next?"), and a tool call with no recorded result is treated as
        an unknown effect to inspect, not something to blindly redo."""
        note = build_resume_recovery_note("restart_timeout", "", interactive=interactive)
        assert "CONTINUE the interrupted task" in note
        assert "ask what they would like to do next" not in note
        assert "skip any unfinished work" not in note
        assert "first step that has no recorded result" in note
        assert "UNKNOWN effect" in note
        assert "inspect current state before retrying" in note

    def test_real_new_message_comes_first_and_can_resume_the_task(self):
        """After a restart the user is told "send any message and I'll resume": their "continue"
        must not arrive wrapped in "skip any unfinished work", while an unrelated message still wins."""
        note = build_resume_recovery_note("restart_timeout", "continue", interactive=True)
        assert "NEW message below comes first" in note
        assert "If it asks to continue" in note
        assert "follow the new message instead" in note
        assert "skip any unfinished work" not in note
        assert "UNKNOWN effect" in note
        assert note.endswith("\n\ncontinue")

    def test_unanswered_tool_call_survives_sequence_repair_in_the_model_facing_history(self):
        """Sequence repair drops a tool call with no recorded result before the model sees the
        history, so the resume note itself must carry the call's name, arguments and id."""
        from session_rules.turns import repair_message_sequence
        history = [
            {"role": "user", "content": "buy one unit of SKU-7"},
            {"role": "assistant", "content": "", "tool_calls": [{"id": "call_order_1", "type": "function",
             "function": {"name": "submit_order", "arguments": '{"sku": "SKU-7", "qty": 1}'}}]},
        ]
        note, _ = _prepare_resume_pending_message("restart_timeout", "", interactive=True, history=history)
        model_facing = [*history, {"role": "user", "content": note}]
        repair_message_sequence(None, model_facing)
        assert not any(m.get("tool_calls") for m in model_facing)  # the structured call is gone...
        seen = "\n".join(str(m.get("content")) for m in model_facing)
        # ...but the model still sees what may have run.
        assert "submit_order" in seen and '"sku": "SKU-7"' in seen and "call_order_1" in seen
        assert "outcome UNKNOWN" in seen

    def test_id_reused_by_an_unanswered_later_round_is_still_named(self):
        """A result for an id in round 1 of a turn does not answer a later call that reuses the id (providers
        with constant ids); host-fed histories reach the note unrepaired and un-uniquified."""
        def call(name):
            return {"id": "call_0", "type": "function", "function": {"name": name, "arguments": "{}"}}
        history = [
            {"role": "user", "content": "read the file, then tell Bob"},
            {"role": "assistant", "content": "", "tool_calls": [call("read_file")]},
            {"role": "tool", "tool_call_id": "call_0", "content": "data"},
            {"role": "assistant", "content": "", "tool_calls": [call("send_message")]},
        ]
        note, _ = _prepare_resume_pending_message("restart_timeout", "", interactive=True, history=history)
        assert "- send_message {} (call id call_0)" in note
        assert note.count("(call id ") == 1

    @pytest.mark.parametrize(('turn', 'named'), [
        pytest.param([_tool_row(_call('send_message', 'call_0'), _call('list_dir', 'call_1')), _result_row('call_1'),
                      _tool_row(_call('read_file', 'call_0')), _result_row('call_0')],
                     'send_message', id='earlier-round-unanswered-later-round-answered'),
        pytest.param([_tool_row(_call('send_message', 'call_0')), _tool_row(_call('read_file', 'call_0')),
                      _result_row('call_0')],
                     'send_message', id='consecutive-rows-one-result'),
        pytest.param([_tool_row(_call('interim_x', 'call_0'), codex_reasoning_items=[
                          {'id': 'rs_1', 'type': 'reasoning', 'encrypted_content': 'x'}]),
                      _tool_row(_call('send_message', 'call_0')), _result_row('call_0')],
                     'interim_x', id='codex-interim-before-answered-call'),
    ])
    def test_answer_to_a_reused_id_never_covers_another_rounds_unanswered_call(self, turn, named):
        """One result answers one call: an answered later call that reuses an earlier unanswered call's id must
        not hide the earlier call, nor get named in its place."""
        history = [{"role": "user", "content": "tell Bob, then read the file"}, *turn]
        note, _ = _prepare_resume_pending_message("restart_timeout", "", interactive=True, history=history)
        assert f'- {named} {{"to": "bob"}} (call id call_0)' in note
        assert note.count("(call id ") == 1

    @pytest.mark.parametrize(('search_result', 'named'), [
        pytest.param('partial\n[Command interrupted]', ['read_file', 'search_files'], id='interrupted-read-only-batch'),
        pytest.param('hits', [], id='successful-batch'),
    ])
    def test_interrupted_read_only_batch_dropped_from_replay_is_named(self, search_result, named):
        """Sequence repair merges consecutive call rows; the request copy then drops the whole read-only block
        with an interrupted result, so the model sees neither read answered and the note must name both."""
        history = [
            {"role": "user", "content": "look around"},
            _tool_row(_call('read_file', 'call_read')), _tool_row(_call('search_files', 'call_search')),
            _result_row('call_read'), {"role": "tool", "tool_call_id": "call_search", "content": search_result},
        ]
        note = build_resume_recovery_note("restart_timeout", "", history=history, shown=history)
        assert [n for n in ('read_file', 'search_files') if f'- {n} ' in note] == named
        assert note.count("(call id ") == len(named)

    def test_interrupted_side_effecting_block_keeps_its_orphan_notice_unnamed(self):
        """A side-effecting interrupted block stays in the replay with an UNKNOWN-effect notice of its own."""
        history = [
            {"role": "user", "content": "restart it"}, _tool_row(_call('terminal', 'call_term')),
            {"role": "tool", "tool_call_id": "call_term", "content": "[Command interrupted]"},
        ]
        note = build_resume_recovery_note("restart_timeout", "", history=history, shown=history)
        assert "(call id " not in note

    # answers = stored results (read first, then write); named = calls the note must list;
    # shown = tool results the model-facing history keeps.
    @pytest.mark.parametrize(('case', 'answers', 'text', 'named', 'shown'), [
        pytest.param('plain', 0, '', {'call_read', 'call_write'}, [DANGLING_NOTICES[0]], id='no-result'),
        pytest.param('started', 0, '', {'call_read', 'call_write'}, [DANGLING_NOTICES[0]], id='read-dispatch-recorded'),
        # The replay's projected warning for the write is not its result, so the recorded dispatch stays named.
        pytest.param('started_write', 1, '', {'call_write'}, ['read data', DANGLING_NOTICES[0]],
                     id='write-dispatch-recorded-read-result-only'),
        pytest.param('started_write', 2, '', set(), ['read data', 'saved'], id='write-dispatch-recorded-both-results'),
        pytest.param('plain', 1, '', {'call_write'}, ['read data', DANGLING_NOTICES[0]], id='read-result-only'),
        pytest.param('plain', 1, 'continue', {'call_write'}, ['read data', DANGLING_NOTICES[0]], id='read-result-only-user-text'),
        pytest.param('plain', 2, '', set(), ['read data', 'saved'], id='both-results'),
        pytest.param('cached', 1, '', set(), ['read data', 'saved'], id='newer-live-history-has-write'),
        pytest.param('cached_dangling', 0, '', {'call_write'}, ['read data', DANGLING_NOTICES[0]],
                     id='newer-live-history-ends-in-unanswered-write'),
        pytest.param('merged', 1, '', {'call_write'}, ['read data', DANGLING_NOTICES[0]], id='merged-request'),
        pytest.param('observed', 1, '', {'call_write'}, ['read data', DANGLING_NOTICES[0]], id='observed-chatter-after-results'),
        pytest.param('addressed', 1, '', set(), ['read data', DANGLING_NOTICES[0]], id='later-addressed-message'),
        # A mismatched fresh read falls back to the snapshot, which now retains the unanswered
        # write. Name that action, never the newer turn's call_late (late_addressed below).
        pytest.param('mismatched', 1, '', {'call_write'}, ['read data', DANGLING_NOTICES[0]], id='last-user-mismatch'),
        pytest.param('read_failure', 1, '', set(), ['read data', DANGLING_NOTICES[0]], id='evidence-read-fails'),
        pytest.param('split_calls', 2, '', set(), ['read data', 'saved'], id='one-call-per-assistant-row'),
        pytest.param('chatter_between', 2, '', {'call_write'}, ['read data', DANGLING_NOTICES[0]], id='observed-chatter-between-results'),
        pytest.param('reused_id', 0, '', {'call_write'}, ['read data', DANGLING_NOTICES[0]], id='reused-id-second-round-unanswered'),
        pytest.param('late_chatter', 1, '', {'call_write'}, ['read data', DANGLING_NOTICES[0]], id='observed-chatter-after-initial-load'),
        pytest.param('late_addressed', 1, '', {'call_write'}, ['read data', DANGLING_NOTICES[0]], id='newer-addressed-call-then-chatter-after-load'),
    ])
    def test_reopened_transcript_names_only_missing_results(self, tmp_path, caplog, case, answers, text, named, shown):
        from gateway.run_turn_runner import TurnRunner
        from gateway.turn_context import TurnContext

        source = _make_source()
        store = _make_store(tmp_path)
        entry = store.get_or_create_session(source)
        sid = entry.session_id
        if case == 'merged':
            store.append_to_transcript(sid, {'role': 'user', 'content': 'first instruction'})
        store.append_to_transcript(sid, {'role': 'user', 'content': 'read then write'})
        calls = [
            {'id': 'call_read', 'type': 'function', 'function': {'name': 'read_file', 'arguments': '{}'}},
            {'id': 'fc_item', 'call_id': 'call_write', 'type': 'function',
             'function': {'name': 'write_file', 'arguments': '{"path":"target.txt"}'}},
        ]
        if case == 'reused_id':
            # An answered first round reads under the id the unanswered write reuses.
            store.append_to_transcript(sid, {'role': 'assistant', 'content': '', 'tool_calls': [
                dict(calls[1], function={'name': 'read_file', 'arguments': '{}'})]})
            store.append_to_transcript(sid, {'role': 'tool', 'tool_call_id': 'call_write', 'content': 'read data'})
            calls = calls[1:]
        for row_calls in {'split_calls': [calls[:1], calls[1:]], 'cached_dangling': []}.get(case, [calls]):
            store.append_to_transcript(sid, {'role': 'assistant', 'content': '', 'tool_calls': row_calls})
        started = {'started': 'call_read', 'started_write': 'call_write'}.get(case)
        if started:
            owner = store._persistence_for_session_id(sid)
            request = store.load_transcript(sid, repair_alternation=False)[-1]
            assert owner.coordination.try_acquire_turn_lease(session_id=sid, holder='turn', ttl_seconds=300.0)
            assert owner.messages.record_tool_attempt(
                sid, message_uid=request['message_uid'], call_id=started, call_uid=request['_tool_call_uids'][started],
                attempt_uid='first', turn_lease_holder='turn',
            )
            owner.coordination.release_turn_lease(session_id=sid, holder='turn')
        results = [('call_read', 'read data'), ('call_write', 'saved')][:answers]
        for n, (call_id, result) in enumerate(results):
            if case == 'chatter_between' and n:
                store.append_to_transcript(sid, {'role': 'user', 'content': 'side chatter', 'observed': True})
            store.append_to_transcript(sid, {'role': 'tool', 'tool_call_id': call_id, 'content': result})
        if case in ('observed', 'addressed'):
            store.append_to_transcript(sid, {'role': 'user', 'content': 'later message', 'observed': case == 'observed'})
        assert store.mark_resume_pending(entry.session_key)
        store.close_all_db_handles()

        runner, _ = make_restart_runner()
        runner.session_store = reopened = _make_store(tmp_path)
        try:
            assert reopened.get_or_create_session(source).session_id == sid
            ctx = TurnContext(source=source, session_id=sid, session_key=entry.session_key, message=text,
                              history=reopened.load_transcript(sid), user_config={},
                              channel_prompt='observed Telegram group context' if case in (
                                  'observed', 'addressed', 'chatter_between', 'late_chatter', 'late_addressed') else None)
            if case == 'mismatched':
                ctx.history[0]['message_uid'] = 'different-user'
            turn = TurnRunner(runner, ctx)
            cached = case in ('cached', 'cached_dangling')
            agent = None
            if cached:
                live = reopened.load_transcript(sid, repair_alternation=False)
                if case == 'cached':
                    live.append({'role': 'tool', 'tool_call_id': 'call_write', 'content': 'saved'})
                else:
                    # The store never got this round; the replay pairs the trailing write with an
                    # orphan-recovery result, which is not a result of its own.
                    live += [{'role': 'assistant', 'content': '', 'tool_calls': calls[:1]},
                             {'role': 'tool', 'tool_call_id': 'call_read', 'content': 'read data'},
                             {'role': 'assistant', 'content': '', 'tool_calls': calls[1:]}]
                agent = MagicMock(session_id=sid, _session_messages=live)
            history, _, _ = turn._load_turn_history(agent, cached)
            # Rows the Telegram observer (or a newer addressed request) appends between the load and the note.
            if case == 'late_addressed':
                reopened.append_to_transcript(sid, {'role': 'user', 'content': 'now search'})
                reopened.append_to_transcript(sid, {'role': 'assistant', 'content': '', 'tool_calls': [
                    {'id': 'call_late', 'type': 'function', 'function': {'name': 'search_files', 'arguments': '{}'}}]})
            if case in ('late_chatter', 'late_addressed'):
                reopened.append_to_transcript(sid, {'role': 'user', 'content': 'side chatter', 'observed': True})
            if case == 'read_failure':
                from gateway.session_transcript import TranscriptReadError
                with caplog.at_level(logging.WARNING, logger='gateway.run_resume_evidence'), \
                        patch.object(reopened, 'load_transcript', side_effect=TranscriptReadError(sid)) as read:
                    persist, _ = turn._prepare_turn_message(history)
                read.assert_called_once_with(sid, repair_alternation=False)
                assert any(r.levelno == logging.WARNING and sid in r.getMessage() for r in caplog.records)
            else:
                persist, _ = turn._prepare_turn_message(history)
            assert ctx.message is not None and 'UNKNOWN effect' in ctx.message
            for call_id in ('call_read', 'call_write'):
                assert (f'call id {call_id})' in ctx.message) == (call_id in named)
            assert ('write_file' in ctx.message and 'target.txt' in ctx.message) == ('call_write' in named)
            assert ctx.message.count('(call id ') == len(named)
            for call_id in ('call_read', 'call_write'):
                marked = f'call id {call_id}) — dispatch recorded' in ctx.message
                assert marked == (call_id == started and call_id in named)
            assert ('outcome UNKNOWN' in ctx.message) == bool(named)
            assert ('could not be read back' in ctx.message) == (case == 'read_failure')
            assert [m['content'] for m in history if m['role'] == 'tool'] == shown
            assert persist == (text or ctx.message)
        finally:
            reopened.close_all_db_handles()

    def test_unreadable_dispatch_evidence_still_names_the_call_and_is_logged(self, caplog):
        """Evidence that could not be read leaves the call named as UNKNOWN, unmarked, and says so in the log."""
        from types import SimpleNamespace
        from gateway.run_resume_evidence import resume_evidence_history, unanswered_tool_calls_record

        user = {'role': 'user', 'content': 'read it', 'message_uid': 'u1'}
        request = {'role': 'assistant', 'content': '', 'message_uid': 'a1', '_tool_call_uids': {'call_read': 'cu1'},
                   'tool_calls': [{'id': 'call_read', 'type': 'function', 'function': {'name': 'read_file', 'arguments': '{}'}}]}
        store = MagicMock()
        store.load_transcript.return_value = [user, request]
        store.tool_attempt_counts.side_effect = OSError('disk I/O error')
        ctx = SimpleNamespace(history=[user], session_id='s1')
        with caplog.at_level(logging.WARNING, logger='gateway.run_resume_evidence'):
            found = resume_evidence_history(store, SimpleNamespace(session_id='s1'), ctx, [user], separate_observed=False)
        record = unanswered_tool_calls_record(found, [user])
        assert 'call id call_read)' in record and 'dispatch recorded' not in record
        assert any('dispatch evidence' in r.getMessage() for r in caplog.records)

    def test_folded_list_tool_call_uids_preserve_dispatch_recorded_marker(self):
        """Folded assistant rows map a repeated provider call id to a list of occurrence uids;
        unanswered_tool_calls_record must resolve each occurrence via ordered_tool_call_uids."""
        from gateway.run_resume_evidence import ResumeEvidence, unanswered_tool_calls_record

        user = {'role': 'user', 'content': 'run both', 'message_uid': 'u1'}
        request = {
            'role': 'assistant', 'content': '', 'message_uid': 'a1',
            '_tool_call_uids': {'call_0': ['cu1', 'cu2']},
            'tool_calls': [
                {'id': 'call_0', 'type': 'function', 'function': {'name': 'read_file', 'arguments': '{"path":"a"}'}},
                {'id': 'call_0', 'type': 'function', 'function': {'name': 'write_file', 'arguments': '{"path":"b"}'}},
            ],
        }
        record = unanswered_tool_calls_record(ResumeEvidence([user, request], dispatched=frozenset({'cu2'})), [user])
        lines = [line for line in record.splitlines() if line.startswith('- ')]
        assert len(lines) == 2
        assert 'read_file' in lines[0] and 'dispatch recorded' not in lines[0]
        assert 'write_file' in lines[1] and 'dispatch recorded; may have run, completion unconfirmed' in lines[1]

    def test_dispatch_evidence_with_no_store_to_read_is_a_read_failure(self, tmp_path):
        """No persistence behind the session must read as "could not read" (the note's WARNING path), never as
        "nothing was recorded"."""
        from gateway.session_transcript import TranscriptReadError
        store = _make_store(tmp_path)
        with patch.object(store, '_persistence_for_session_id', return_value=None), pytest.raises(TranscriptReadError):
            store.tool_attempt_counts('s1', 'a1')

    def test_webhook_event_never_selects_ask_the_user(self):
        """A non-interactive adapter's event carries text too; nobody is there to answer."""
        from gateway.platforms.webhook import WebhookAdapter
        note = build_resume_recovery_note(
            "restart_timeout", "event: order.created", interactive=WebhookAdapter.interactive_resume)
        assert "ask the user" not in note
        assert "report that step as unverified" in note



    def test_resume_note_is_persisted_instead_of_original_empty_message(self):
        """The auto-resume note must not leave an empty row in state.db."""
        message, persisted = _prepare_resume_pending_message(
            "restart_timeout", ""
        )

        assert message
        assert persisted == message
        assert persisted != ""

    def test_whitespace_only_message_also_persists_the_note(self):
        """A whitespace-only startup event is as blank as an empty one —
        persisting it verbatim would recreate the sanitizer loop (#86580)."""
        message, persisted = _prepare_resume_pending_message(
            "shutdown_timeout", "   "
        )

        assert persisted == message
        assert persisted.strip()

    def test_real_user_text_persists_clean_not_the_scaffolded_note(self):
        """When the user typed real text while resume was pending, the durable
        transcript keeps their clean words; only the MODEL sees the wrapped
        recovery note (transcript stays scaffold-free)."""
        message, persisted = _prepare_resume_pending_message(
            "restart_timeout", "what were we doing?"
        )

        assert persisted == "what were we doing?"
        assert "[System note:" not in persisted
        assert message != persisted
        assert "what were we doing?" in message
        assert "[System note:" in message


# ---------------------------------------------------------------------------
# Freshness helpers
# ---------------------------------------------------------------------------


class TestFreshnessHelpers:


    def test_coerce_iso_string(self):
        iso = "2026-04-18T12:00:00+00:00"
        expected = datetime.fromisoformat(iso).timestamp()
        assert _coerce_gateway_timestamp(iso) == pytest.approx(expected, abs=1e-3)


    def test_coerce_rejects_garbage(self):
        assert _coerce_gateway_timestamp(None) is None
        assert _coerce_gateway_timestamp("") is None
        assert _coerce_gateway_timestamp("not-a-timestamp") is None
        assert _coerce_gateway_timestamp(True) is None  # bool rejected
        assert _coerce_gateway_timestamp(False) is None
        assert _coerce_gateway_timestamp([1, 2, 3]) is None


    def test_is_fresh_window_bounds(self):
        now = 1_700_000_000.0
        # 1h window, 30min old → fresh
        assert _is_fresh_gateway_interruption(
            now - 1800, now=now, window_secs=3600,
        ) is True
        # 1h window, 2h old → stale
        assert _is_fresh_gateway_interruption(
            now - 7200, now=now, window_secs=3600,
        ) is False
        # 1h window, exactly at boundary → fresh (<=)
        assert _is_fresh_gateway_interruption(
            now - 3600, now=now, window_secs=3600,
        ) is True
        # A zero window disables the gate; a row without a timestamp counts as fresh.
        assert _is_fresh_gateway_interruption(now - 86400, now=now, window_secs=0) is True
        assert _is_fresh_gateway_interruption(None, now=now, window_secs=3600) is True


    def test_last_transcript_timestamp_skips_meta(self):
        history = [
            {"role": "user", "content": "hi", "timestamp": 100.0},
            {"role": "assistant", "content": "hey", "timestamp": 200.0},
            {"role": "session_meta", "content": "tools:{}", "timestamp": 999.0},
            {"role": "system", "content": "ignore", "timestamp": 999.0},
        ]
        assert _last_transcript_timestamp(history) == 200.0


    def test_auto_continue_freshness_window_reads_env(self, monkeypatch):
        monkeypatch.setenv("HERMES_AUTO_CONTINUE_FRESHNESS", "7200")
        assert _auto_continue_freshness_window() == 7200.0



# ---------------------------------------------------------------------------
# Drain-timeout path marks sessions resume_pending
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_drain_timeout_marks_resume_pending():
    """End-to-end: a drain timeout during gateway stop should flag every
    active session as resume_pending BEFORE the interrupt fires, so the
    next startup auto-resumes them."""
    runner, adapter = make_restart_runner()
    adapter.disconnect = AsyncMock()
    runner._restart_drain_timeout = 0.05

    running_agent = MagicMock()
    session_key_one = "agent:main:telegram:dm:A"
    session_key_two = "agent:main:telegram:dm:B"
    runner._running_agents = {
        session_key_one: running_agent,
        session_key_two: MagicMock(),
    }

    # Plug a mock session_store that records marks.
    session_store = MagicMock()
    session_store.mark_resume_pending = MagicMock(return_value=True)
    runner.session_store = session_store

    with patch("gateway.status.remove_pid_file"), patch(
        "gateway.status.publish_runtime_status"
    ):
        await runner.stop()

    # Both active sessions were marked with the shutdown_timeout reason.
    calls = session_store.mark_resume_pending.call_args_list
    marked = {args[0][0] for args in calls}
    assert marked == {session_key_one, session_key_two}
    for args in calls:
        assert args[0][1] == "shutdown_timeout"


# ---------------------------------------------------------------------------
# Gateway startup auto-resume
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_startup_auto_resume_skips_unauthorized_owner():
    """A resume-pending session whose owner is no longer authorized under the
    current allowlist must not receive a synthesized agent turn on restart.

    Auto-resume dispatches a full agent turn without going through the normal
    inbound-message auth gate, so it re-checks _is_user_authorized here
    (issue #23778).  An unauthorized owner is skipped WITHOUT claiming a
    _running_agents slot or persisting one — the slot claim happens only
    after this gate passes.
    """
    runner, adapter = make_restart_runner()
    runner._is_user_authorized = lambda _source: False
    runner._persist_active_agents = MagicMock()
    source = make_restart_source(chat_id="revoked-chat")
    pending_entry = SessionEntry(
        session_key="agent:main:telegram:dm:revoked-chat",
        session_id="sid",
        created_at=datetime.now(),
        updated_at=datetime.now(),
        origin=source,
        platform=Platform.TELEGRAM,
        chat_type="dm",
        resume_pending=True,
        resume_reason="restart_timeout",
        last_resume_marked_at=datetime.now(),
    )
    runner.session_store._entries = {pending_entry.session_key: pending_entry}
    adapter.handle_message = AsyncMock()

    scheduled = runner._schedule_resume_pending_sessions()
    await asyncio.sleep(0)

    assert scheduled == 0
    adapter.handle_message.assert_not_called()
    # No slot was claimed and nothing was persisted for the skipped session.
    assert pending_entry.session_key not in runner._running_agents
    runner._persist_active_agents.assert_not_called()


def _interrupted_result(cause):
    """The retained result a turn settles with when the owner's stop interrupted it (``owner_stop_notice`` reads it)."""
    return {'result': {'interrupted': True, 'interrupt_message': cause}, 'usage': {}}


def _auto_resume_entry(session_key, chat_id, session_id="s"):
    source = make_restart_source(chat_id=chat_id)
    return SessionEntry(
        session_key=session_key,
        session_id=session_id,
        created_at=datetime.now(),
        updated_at=datetime.now(),
        origin=source,
        platform=Platform.TELEGRAM,
        chat_type="dm",
        resume_pending=True,
        resume_reason="restart_interrupted",
        last_resume_marked_at=datetime.now(),
    )


def _restart_authority(tmp_path, monkeypatch):
    from tests.gateway.test_session_authority_cancel_settlement import _authority
    db, authority = _authority(tmp_path, monkeypatch)
    monkeypatch.setattr(authority, '_schedule', lambda ref: None)
    return db, authority


def _settle_queued_head(db, authority, outcome, result=None):
    """Claim the session's queued head and settle it through the real ``settle_session_input`` path
    (started claim, owner epoch, generation). A cancelled head goes through ``cancel_session_input``."""
    from hermes_state_runtime import cancel_session_input, claim_session_input, list_session_admissions, settle_session_input
    if outcome == 'cancelled':
        [queued] = list_session_admissions(db, session_id='s')
        cancel_session_input(db, epoch=authority.epoch, admission_id=queued['admission_id'])
        return
    row = claim_session_input(db, epoch=authority.epoch, session_id='s')
    settle_session_input(db, epoch=authority.epoch, admission_id=row['admission_id'],
                         generation=row['generation'], outcome=outcome, result=result)


async def _startup_auto_resume(authority, entry):
    """Run the startup auto-resume pass once for *entry*; returns (scheduled, adapter)."""
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    adapter.handle_message = AsyncMock()
    scheduled = runner._schedule_resume_pending_sessions()
    await asyncio.sleep(0)
    return scheduled, adapter


@pytest.mark.asyncio
async def test_stale_restart_marker_keeps_admission_fenced(tmp_path, monkeypatch):
    from datetime import timedelta
    from hermes_state_runtime import begin_runtime_epoch, claim_session_input, get_session_admission, recover_session_inputs
    from tests.gateway.test_session_authority_cancel_settlement import _submit

    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry('agent:main:telegram:dm:stale', 'stale')
    entry.last_resume_marked_at = datetime.now() - timedelta(hours=5)
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    with db:
        await _submit(authority, 'lost')
        lost = claim_session_input(db, epoch=authority.epoch, session_id='s')
        authority.restart_fenced_admissions = {lost['admission_id']}
        authority.epoch = begin_runtime_epoch(db, instance_id='restart')
        recover_session_inputs(db, epoch=authority.epoch)
        assert await runner._schedule_resume_pending_sessions_async() == 0
        assert get_session_admission(db, admission_id=lost['admission_id'])['status'] == 'unknown'
        assert 's' not in getattr(authority, 'restart_resume_holds', set())


@pytest.mark.asyncio
async def test_second_compression_keeps_started_admission_unknown(tmp_path, monkeypatch):
    from gateway.session_authority import _restart_fenced_admissions
    from hermes_state_runtime import begin_runtime_epoch, claim_session_input, get_session_admission, recover_session_inputs
    from tests.gateway.test_session_authority_cancel_settlement import _submit

    db, authority = _restart_authority(tmp_path, monkeypatch)
    with db:
        db.publish_compression_child(parent_session_id='s', child_session_id='c1', source='test',
                                     messages=[{'role': 'assistant', 'content': 'summary'}],
                                     require_compression_lease=False)
        await _submit(authority, 'lost')
        lost = claim_session_input(db, epoch=authority.epoch, session_id='s')
        db.publish_compression_child(parent_session_id='c1', child_session_id='c2', source='test',
                                     messages=[{'role': 'assistant', 'content': 'summary'}],
                                     require_compression_lease=False)
        import json
        row = db._read_one('SELECT lineage_json FROM session_admissions WHERE admission_id=?', (lost['admission_id'],))
        assert json.loads(row['lineage_json']) == ['s', 'c2']
        authority.epoch = begin_runtime_epoch(db, instance_id='restart')
        assert lost['admission_id'] not in _restart_fenced_admissions(db, authority.epoch)
        recover_session_inputs(db, epoch=authority.epoch)
        assert get_session_admission(db, admission_id=lost['admission_id'])['status'] == 'unknown'


@pytest.mark.asyncio
@pytest.mark.parametrize('prior', ['reset', 'compression'])
async def test_worker_after_prior_boundary_auto_resumes_after_crash(tmp_path, monkeypatch, prior):
    import subprocess
    import sys
    from gateway.session_authority import _restart_fenced_admissions
    from gateway.session_worker_reservation import reserve_admission_worker
    from hermes_state_runtime import admit_session_input, begin_runtime_epoch, claim_session_input, get_session_admission, recover_session_inputs
    from tests.gateway.test_worker_admission_reservation import hello
    from tests.hermes_state.test_target_advance_fence import _local_session, _mutate

    db, authority = _restart_authority(tmp_path, monkeypatch)
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    adapter.handle_message = AsyncMock()
    process = subprocess.Popen([sys.executable, '-c', 'import sys; sys.stdin.read()'], stdin=subprocess.PIPE,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        with db:
            sid = _local_session(db, authority.epoch, tmp_path)
            authority.sessions[sid] = authority.sessions['s']
            if prior == 'reset':
                target = _mutate(db, authority.epoch, sid, 'reset')['target_session_id']
                assert db.get_session(sid)['end_reason'] == 'session_reset'
            else:
                target = 'compressed'
                db.publish_compression_child(parent_session_id=sid, child_session_id=target, source='test',
                                             messages=[{'role': 'assistant', 'content': 'summary'}],
                                             require_compression_lease=False)
            entry = _auto_resume_entry('agent:main:telegram:dm:boundary-worker', 'boundary-worker', session_id=target)
            runner.session_store._entries = {entry.session_key: entry}
            admitted = admit_session_input(db, epoch=authority.epoch, principal_id='human', session_id=sid,
                                           request_id='lost', payload={'text': 'lost'})
            lost = claim_session_input(db, epoch=authority.epoch, session_id=sid)
            scope = reserve_admission_worker(authority, admission_id=lost['admission_id'], process=process,
                                             principal_id='human', hello=hello(process))
            assert scope['session_id'] == target
            authority.epoch = begin_runtime_epoch(db, instance_id='restart')
            authority.restart_fenced_admissions = _restart_fenced_admissions(db, authority.epoch)
            assert admitted['admission_id'] in authority.restart_fenced_admissions
            recover_session_inputs(db, epoch=authority.epoch)
            assert await runner._schedule_resume_pending_sessions_async() == 1
            await asyncio.gather(*list(runner._background_tasks))
            assert get_session_admission(db, admission_id=lost['admission_id'])['outcome'] == 'interrupted'
            adapter.handle_message.assert_awaited_once()
    finally:
        process.stdin.close()
        process.wait(timeout=5)


@pytest.mark.asyncio
async def test_old_epoch_started_admission_is_settled_and_resumed(tmp_path, monkeypatch):
    from hermes_state_runtime import begin_runtime_epoch, claim_session_input, get_session_admission, recover_session_inputs
    from tests.gateway.test_session_authority_cancel_settlement import _submit

    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry('agent:main:telegram:dm:restart', 'restart')
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    runner.session_store._named_profile_for_key.return_value = None
    runner.session_store._entry_locked.return_value = entry
    authority.runner = runner
    db._execute_write(lambda conn: conn.execute(
        "UPDATE sessions SET source='telegram', session_key=?, chat_id=? WHERE id='s'",
        (entry.session_key, 'restart')))
    resumed = asyncio.Event()
    adapter.handle_message = AsyncMock(side_effect=lambda event: resumed.set())
    runner._served_home_channel_transports = lambda: [('p', 'platform', None, 'home', 'transport')]
    runner._send_home_channel_message = AsyncMock(return_value=True)
    with db:
        await _submit(authority, 'lost-original')
        lost = claim_session_input(db, epoch=authority.epoch, session_id='s')
        authority.restart_fenced_admissions = {lost['admission_id']}
        authority.epoch = begin_runtime_epoch(db, instance_id='restarted')
        recover_session_inputs(db, epoch=authority.epoch)
        authority.sessions.clear()  # cold boot: the persisted route has not mounted yet
        scheduled = await runner._schedule_resume_pending_sessions_async()
        row = get_session_admission(db, admission_id=lost['admission_id'])
    assert (row['status'], row['outcome']) == ('terminal', 'interrupted')
    assert scheduled == 1
    await asyncio.wait_for(resumed.wait(), 5)
    adapter.handle_message.assert_awaited_once()
    assert adapter.handle_message.await_args.args[0].text == ''
    assert adapter.handle_message.await_args.args[0].internal
    runner._send_home_channel_message.assert_not_awaited()

@pytest.mark.asyncio
async def test_cold_unmountable_resume_releases_marker(tmp_path, monkeypatch):
    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry('agent:main:telegram:dm:unmountable', 'unmountable')
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    authority.runner = runner
    authority.sessions.clear()
    adapter.handle_message = AsyncMock()
    with db:
        db._execute_write(lambda conn: conn.execute(
            "INSERT INTO state_meta(key,value) VALUES('restart_resume:lost','s')"))
        assert await runner._schedule_resume_pending_sessions_async() == 0
        assert db._read_one("SELECT value FROM state_meta WHERE key='restart_resume:lost'") is None
        assert 's' not in authority.restart_resume_holds
    adapter.handle_message.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize("settled_by", ["boot-recovery", "restart-cause"])
async def test_unattended_interrupted_turn_holds_its_session(tmp_path, monkeypatch, settled_by):
    """An unknown automation is interrupted and must not trigger a human session resume."""
    from gateway.session_unattended_unknown import settle_recovered_unattended
    from hermes_state_keys import CRON_PRINCIPAL_ID
    from hermes_state_runtime import (admit_session_input, begin_runtime_epoch, claim_session_input,
                                      get_session_admission, recover_session_inputs)
    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry("agent:main:telegram:dm:automation-chat", "automation-chat")
    with db:
        row = admit_session_input(db, epoch=authority.epoch, principal_id=CRON_PRINCIPAL_ID, session_id='s',
                                  request_id='cron:job:1', payload={'text': 'nightly'})
        if settled_by == 'boot-recovery':
            claim_session_input(db, epoch=authority.epoch, session_id='s')
            boot = begin_runtime_epoch(db, instance_id='restart')
            recover_session_inputs(db, epoch=boot)
            assert settle_recovered_unattended(db, boot) == 1
        else:
            _settle_queued_head(db, authority, 'interrupted', _interrupted_result(GATEWAY_RESTART_CAUSE))
        scheduled, adapter = await _startup_auto_resume(authority, entry)
        settled = get_session_admission(db, admission_id=row['admission_id'])

    assert (settled['status'], settled['outcome']) == ('terminal', 'interrupted')
    assert scheduled == 0
    adapter.handle_message.assert_not_called()


@pytest.mark.asyncio
async def test_unmarked_crash_resumes_only_its_fenced_admission(tmp_path, monkeypatch):
    from hermes_state_runtime import (admit_session_input, begin_runtime_epoch, claim_session_input,
                                      get_session_admission, recover_session_inputs)
    from tests.gateway.test_session_authority_cancel_settlement import _submit

    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry('agent:main:telegram:dm:crashed', 'crashed')
    entry.resume_pending = False
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    resumed = asyncio.Event()
    adapter.handle_message = AsyncMock(side_effect=lambda event: resumed.set())
    async def mark(key, reason):
        entry.resume_pending = True
        entry.resume_reason = reason
        return True
    runner.async_session_store.mark_resume_pending = AsyncMock(side_effect=mark)
    with db:
        await _submit(authority, 'lost-original')
        lost = claim_session_input(db, epoch=authority.epoch, session_id='s')
        db.create_session('other', source='test')
        other = admit_session_input(db, epoch=authority.epoch, principal_id='human', session_id='other',
                                    request_id='other', payload={'text': 'other'})
        claim_session_input(db, epoch=authority.epoch, session_id='other')
        authority.restart_fenced_admissions = {lost['admission_id'], other['admission_id']}
        authority.epoch = begin_runtime_epoch(db, instance_id='restarted')
        recover_session_inputs(db, epoch=authority.epoch)
        scheduled = await runner._schedule_resume_pending_sessions_async()
        await resumed.wait()
        row = get_session_admission(db, admission_id=lost['admission_id'])
        untouched = get_session_admission(db, admission_id=other['admission_id'])
    assert (row['status'], row['outcome']) == ('terminal', 'interrupted')
    assert untouched['status'] == 'unknown'
    assert scheduled == 1
    assert entry.resume_reason == 'restart_interrupted'
    assert adapter.sent == []
    assert adapter.handle_message.await_args.args[0].text == ''

@pytest.mark.asyncio
async def test_resume_precedes_queued_follower(tmp_path, monkeypatch):
    from hermes_state_runtime import begin_runtime_epoch, claim_session_input, recover_session_inputs
    from tests.gateway.test_session_authority_cancel_settlement import _submit

    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry('agent:main:telegram:dm:ordered', 'ordered')
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    events = []
    from gateway.session_authority import SessionAuthority
    gate = asyncio.Event()
    resume_started = asyncio.Event()
    follower_done = asyncio.Event()
    async def resume(event):
        events.append('resume')
        resume_started.set()
        await gate.wait()
    async def drain(ref):
        events.append('follower')
        follower_done.set()
    adapter.handle_message = AsyncMock(side_effect=resume)
    monkeypatch.setattr(authority, '_drain', drain)
    with db:
        await _submit(authority, 'lost')
        lost = claim_session_input(db, epoch=authority.epoch, session_id='s')
        await _submit(authority, 'follower')
        events.clear()
        authority.restart_fenced_admissions = {lost['admission_id']}
        monkeypatch.setattr(authority, '_schedule', SessionAuthority._schedule.__get__(authority))
        authority.epoch = begin_runtime_epoch(db, instance_id='restart')
        recover_session_inputs(db, epoch=authority.epoch)
        assert await runner._schedule_resume_pending_sessions_async() == 1
        await resume_started.wait()
        assert events == ['resume']
        gate.set()
        await follower_done.wait()
    assert events == ['resume', 'follower']

@pytest.mark.asyncio
@pytest.mark.parametrize('stopping', [False, True], ids=['user-stop', 'shutdown'])
async def test_cancelled_resume_releases_hold_unless_stopping(tmp_path, monkeypatch, stopping):
    from gateway.session_authority import SessionAuthority
    from tests.gateway.test_session_authority_cancel_settlement import _submit

    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry('agent:main:telegram:dm:cancel', 'cancel')
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    authority.restart_resume_holds = {'s'}
    started = asyncio.Event()
    follower_done = asyncio.Event()
    async def resume():
        started.set()
        await asyncio.Event().wait()
    async def drain(ref):
        follower_done.set()
    async def dispatch(event):
        adapter._session_tasks[entry.session_key] = asyncio.create_task(resume())
    adapter.handle_message = AsyncMock(side_effect=dispatch)
    monkeypatch.setattr(authority, '_drain', drain)
    with db:
        await _submit(authority, 'follower')
        db._execute_write(lambda conn: conn.execute(
            "INSERT INTO state_meta(key,value) VALUES('restart_resume:lost','s')"))
        monkeypatch.setattr(authority, '_schedule', SessionAuthority._schedule.__get__(authority))
        task = asyncio.create_task(runner._run_startup_resume_event(adapter, None, entry.session_key))
        await started.wait()
        if stopping:
            runner._draining = True
            task.cancel()
            adapter._session_tasks[entry.session_key].cancel()
        else:
            await adapter.cancel_session_processing(entry.session_key)
        with pytest.raises(asyncio.CancelledError):
            await task
        marker = db._read_one("SELECT value FROM state_meta WHERE key='restart_resume:lost'")
        assert (marker is not None) == stopping
        assert ('s' in authority.restart_resume_holds) == stopping
        if stopping:
            assert not follower_done.is_set()
        else:
            await follower_done.wait()


@pytest.mark.asyncio
async def test_failed_resume_releases_marker_and_follower(tmp_path, monkeypatch):
    from gateway.session_authority import SessionAuthority
    from tests.gateway.test_session_authority_cancel_settlement import _submit

    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry('agent:main:telegram:dm:failed', 'failed')
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    authority.restart_resume_holds = {'s'}
    follower_done = asyncio.Event()
    async def drain(ref):
        follower_done.set()
    monkeypatch.setattr(authority, '_drain', drain)
    adapter.handle_message = AsyncMock(side_effect=RuntimeError('resume failed'))
    with db:
        await _submit(authority, 'follower')
        db._execute_write(lambda conn: conn.execute(
            "INSERT INTO state_meta(key,value) VALUES('restart_resume:lost','s')"))
        monkeypatch.setattr(authority, '_schedule', SessionAuthority._schedule.__get__(authority))
        with pytest.raises(RuntimeError, match='resume failed'):
            await runner._run_startup_resume_event(adapter, None, entry.session_key)
        assert db._read_one("SELECT value FROM state_meta WHERE key='restart_resume:lost'") is None
        assert 's' not in authority.restart_resume_holds
        await follower_done.wait()


@pytest.mark.asyncio
async def test_cancelled_newest_admission_releases_restart_hold(tmp_path, monkeypatch):
    from hermes_state_runtime import cancel_session_input, claim_session_input
    from tests.gateway.test_session_authority_cancel_settlement import _submit

    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry('agent:main:telegram:dm:cancelled-newest', 'cancelled-newest')
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    adapter.handle_message = AsyncMock()
    with db:
        await _submit(authority, 'follower')
        follower = claim_session_input(db, epoch=authority.epoch, session_id='s')
        from hermes_state_runtime import settle_session_input
        settle_session_input(db, epoch=authority.epoch, admission_id=follower['admission_id'],
                             generation=follower['generation'], outcome='completed', result={})
        await _submit(authority, 'newest')
        newest = db._read_one("SELECT admission_id FROM session_admissions ORDER BY seq DESC LIMIT 1")
        cancel_session_input(db, epoch=authority.epoch, admission_id=newest['admission_id'])
        db._execute_write(lambda conn: conn.execute(
            "INSERT INTO state_meta(key,value) VALUES('restart_resume:lost','s')"))
        authority.restart_resume_holds = {'s'}
        assert await runner._schedule_resume_pending_sessions_async() == 0
        assert 's' not in authority.restart_resume_holds
        assert db._read_one("SELECT value FROM state_meta WHERE key='restart_resume:lost'") is None
        adapter.handle_message.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize('skip', ['adapter', 'running'])
async def test_temporary_skip_keeps_restart_hold(tmp_path, monkeypatch, skip):
    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry('agent:main:telegram:dm:temporary', 'temporary')
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    authority.restart_resume_holds = {'s'}
    adapter.handle_message = AsyncMock()
    if skip == 'adapter':
        monkeypatch.setattr(runner, '_delivery_adapter_for', lambda source: None)
    else:
        runner._session_state(entry.session_key).turn.agent = object()
    with db:
        db._execute_write(lambda conn: conn.execute(
            "INSERT INTO state_meta(key,value) VALUES('restart_resume:lost','s')"))
        assert await runner._schedule_resume_pending_sessions_async() == 0
        assert db._read_one("SELECT value FROM state_meta WHERE key='restart_resume:lost'") is not None
        assert 's' in authority.restart_resume_holds
        adapter.handle_message.assert_not_awaited()


@pytest.mark.asyncio
async def test_marker_delete_retry_loop_releases_hold(tmp_path, monkeypatch):
    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry('agent:main:telegram:dm:delete-failure', 'delete-failure')
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    authority.restart_resume_holds = {'s'}
    adapter.handle_message = AsyncMock()
    with db:
        db._execute_write(lambda conn: conn.execute(
            "INSERT INTO state_meta(key,value) VALUES('restart_resume:lost','s')"))
        write = db._execute_write
        def fail_delete(operation):
            raise OSError('marker delete failed')
        monkeypatch.setattr(db, '_execute_write', fail_delete)
        await runner._run_startup_resume_event(adapter, None, entry.session_key)
        assert 's' in authority.restart_resume_holds
        assert db._read_one("SELECT value FROM state_meta WHERE key='restart_resume:lost'") is not None
        monkeypatch.setattr(db, '_execute_write', write)
        await asyncio.wait_for(runner._restart_hold_retry_task, 10)
        assert 's' not in authority.restart_resume_holds
        assert db._read_one("SELECT value FROM state_meta WHERE key='restart_resume:lost'") is None


@pytest.mark.asyncio
async def test_second_restart_after_resolution_still_resumes(tmp_path, monkeypatch):
    import gateway.run_runtime as runtime
    import gateway.shutdown_flush as flush
    from hermes_state_runtime import begin_runtime_epoch, claim_session_input, recover_session_inputs
    from tests.gateway.test_session_authority_cancel_settlement import _submit

    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry('agent:main:telegram:dm:second', 'second')
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    from gateway.session_authority import SessionAuthority
    from gateway.session_contract import SessionRef
    events = []
    gate = asyncio.Event()
    resume_started = asyncio.Event()
    follower_done = asyncio.Event()
    async def resume(event):
        events.append('resume')
        resume_started.set()
        await gate.wait()
    async def drain(ref):
        events.append('follower')
        follower_done.set()
    adapter.handle_message = AsyncMock(side_effect=resume)
    monkeypatch.setattr(authority, '_drain', drain)
    with db:
        await _submit(authority, 'lost')
        lost = claim_session_input(db, epoch=authority.epoch, session_id='s')
        await _submit(authority, 'follower')
        authority.restart_fenced_admissions = {lost['admission_id']}
        authority.epoch = begin_runtime_epoch(db, instance_id='restart')
        recover_session_inputs(db, epoch=authority.epoch)
        await authority.resolve_unknown_as_owner(SessionRef(authority.profile_id, 's'),
                                                 lost['admission_id'], lost['generation'], restart_resume=True)
        authority.epoch = begin_runtime_epoch(db, instance_id='second-restart')
        authority.restart_fenced_admissions = set()
        authority.restart_resume_holds = set()
        monkeypatch.setattr(authority, '_schedule', SessionAuthority._schedule.__get__(authority))
        runner._start_post_connect_services = AsyncMock()
        runner._await_startup_boot_sends = AsyncMock()
        async def finish_restore():
            await resume_started.wait()
            assert events == ['resume']
            gate.set()
            await follower_done.wait()
        async def recover_native(_runner):
            authority._schedule(SessionRef(authority.profile_id, 's'))
            raise StopAsyncIteration
        runner._finish_startup_restore = finish_restore
        monkeypatch.setattr(flush, 'recover_gateway_pending', lambda runner: None)
        monkeypatch.setattr(runtime, 'recover_gateway_native_sessions', recover_native)
        with pytest.raises(StopAsyncIteration):
            await runner._start_finish_wiring(0)
        assert events == ['resume', 'follower']



@pytest.mark.asyncio
@pytest.mark.parametrize("cause", [GATEWAY_RESTART_CAUSE, GATEWAY_SHUTDOWN_CAUSE])
async def test_turn_interrupted_by_restart_or_shutdown_resumes(tmp_path, monkeypatch, cause):
    """(a) A canonical turn the gateway restart or shutdown interrupted settles terminal/interrupted,
    and its session auto-resumes (RIG-10319)."""
    from tests.gateway.test_session_authority_cancel_settlement import _submit
    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry("agent:main:telegram:dm:interrupted-chat", "interrupted-chat")
    with db:
        await _submit(authority, 'interrupted-turn')
        _settle_queued_head(db, authority, 'interrupted', _interrupted_result(cause))
        scheduled, adapter = await _startup_auto_resume(authority, entry)

    assert scheduled == 1
    adapter.handle_message.assert_awaited_once()


@pytest.mark.asyncio
@pytest.mark.parametrize(("outcome", "result"), [
    ("completed", {'result': {'final_response': 'done', 'completed': True}, 'usage': {}}),
    ("failed", {'result': {'final_response': '', 'failed': True, 'error': 'boom'}, 'usage': {}}),
    ("interrupted", _interrupted_result(None)),  # a user Stop: no restart cause recorded
    ("cancelled", None),
])
async def test_settled_turn_that_did_not_restart_holds_its_session(tmp_path, monkeypatch, outcome, result):
    """(b) Completed, failed, user-stopped and cancelled turns hold the session: the restart did not
    interrupt them, so re-running the session would answer a finished turn twice (M3, RIG-10319)."""
    from tests.gateway.test_session_authority_cancel_settlement import _submit
    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry("agent:main:telegram:dm:settled-chat", "settled-chat")
    with db:
        await _submit(authority, 'settled-turn')
        _settle_queued_head(db, authority, outcome, result)
        scheduled, adapter = await _startup_auto_resume(authority, entry)

    assert scheduled == 0
    adapter.handle_message.assert_not_called()



@pytest.mark.asyncio
async def test_settled_session_releases_restart_hold_when_resume_is_not_started(tmp_path, monkeypatch):
    """A session that stops awaiting resume during the held-set read is not resumed, and its restart
    marker and hold are still released so queued followers can run (RIG-21301)."""
    from gateway.session_contract import SessionRef
    from tests.gateway.test_session_authority_cancel_settlement import _submit

    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry("agent:main:telegram:dm:settled-resume", "settled-resume")
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    authority.runner = runner
    adapter.handle_message = AsyncMock()
    real_held = runner._held_resume_sessions
    reads = []

    def held_then_clear_pending(*args, **kwargs):
        held = real_held(*args, **kwargs)
        reads.append((held, set(authority.restart_resume_holds)))
        with runner.session_store._lock:
            entry.resume_pending = False
            entry.resume_reason = None
            entry.last_resume_marked_at = None
        return held

    monkeypatch.setattr(runner, '_held_resume_sessions', held_then_clear_pending)
    with db:
        receipt = await _submit(authority, 'interrupted-turn')
        _settle_queued_head(db, authority, 'interrupted', _interrupted_result(GATEWAY_RESTART_CAUSE))
        marker_key = 'restart_resume:' + receipt.admission_id
        db._execute_write(lambda conn: conn.execute(
            'INSERT INTO state_meta(key,value) VALUES(?,?)', (marker_key, 's')))
        # Installed after the submission, which schedules the session itself.
        schedule = MagicMock()
        monkeypatch.setattr(authority, '_schedule', schedule)

        assert await runner._schedule_resume_pending_sessions_async() == 0
        marker = db._read_one('SELECT value FROM state_meta WHERE key=?', (marker_key,))

    # The session was eligible, on restart hold, and not held by its admission: only the live flag stopped it.
    assert reads == [(set(), {'s'})]
    assert marker is None
    assert 's' not in authority.restart_resume_holds
    schedule.assert_called_once_with(SessionRef(authority.profile_id, 's'))
    adapter.handle_message.assert_not_awaited()




@pytest.mark.asyncio
async def test_compression_child_recovers_owner_marker(tmp_path, monkeypatch):
    from hermes_state_runtime import begin_runtime_epoch, claim_session_input, recover_session_inputs
    from gateway.session_contract import SessionRef
    from tests.gateway.test_session_authority_cancel_settlement import _submit
    db, authority = _restart_authority(tmp_path, monkeypatch)
    runner, adapter = make_restart_runner()
    entry = _auto_resume_entry('agent:main:telegram:dm:child-marker', 'child-marker', session_id='child')
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    started, release = asyncio.Event(), asyncio.Event()
    async def resume(event):
        started.set()
        await release.wait()
    adapter.handle_message = AsyncMock(side_effect=resume)
    with db:
        await _submit(authority, 'lost')
        lost = claim_session_input(db, epoch=authority.epoch, session_id='s')
        authority.restart_fenced_admissions = {lost['admission_id']}
        authority.epoch = begin_runtime_epoch(db, instance_id='first-restart')
        recover_session_inputs(db, epoch=authority.epoch)
        await authority.resolve_unknown_as_owner(SessionRef(authority.profile_id, 's'),
                                                 lost['admission_id'], lost['generation'], restart_resume=True)
        db.publish_compression_child(parent_session_id='s', child_session_id='child', source='test',
                                     messages=[{'role': 'assistant', 'content': 'summary'}],
                                     require_compression_lease=False)
        authority.epoch = begin_runtime_epoch(db, instance_id='second-restart')
        authority.restart_resume_holds = set()
        assert await runner._schedule_resume_pending_sessions_async() == 1
        await started.wait()
        assert authority.restart_resume_holds == {'s'}
        release.set()
        tasks = list(runner._background_tasks)
        await asyncio.gather(*tasks)
        assert db._read_one("SELECT value FROM state_meta WHERE key=?", ('restart_resume:' + lost['admission_id'],)) is None


@pytest.mark.asyncio
@pytest.mark.parametrize(("outcome", "result", "resumes"), [
    ("interrupted", _interrupted_result(GATEWAY_RESTART_CAUSE), 1),
    ("completed", {'result': {'final_response': 'done', 'completed': True}, 'usage': {}}, 0),
])
async def test_compression_child_follows_its_root_admission(tmp_path, monkeypatch, outcome, result, resumes):
    """(d) The admission's ``target_session_id`` is the compression root while the resume entry names
    the child tip. The root's latest admission decides for the child (RIG-10319)."""
    from tests.gateway.test_session_authority_cancel_settlement import _submit
    db, authority = _restart_authority(tmp_path, monkeypatch)
    with db:
        await _submit(authority, 'root-turn')
        _settle_queued_head(db, authority, outcome, result)
        db.publish_compression_child(parent_session_id='s', child_session_id='child', source='test',
                                     messages=[{'role': 'assistant', 'content': 'summary'}],
                                     require_compression_lease=False)
        entry = _auto_resume_entry('agent:main:telegram:dm:child-chat', 'child-chat', session_id='child')
        scheduled, adapter = await _startup_auto_resume(authority, entry)

    assert scheduled == resumes
    assert adapter.handle_message.await_count == resumes


@pytest.mark.asyncio
@pytest.mark.parametrize("head_outcome", ["interrupted", "completed"])
async def test_steer_transfer_does_not_decide_the_session_latest_admission(tmp_path, monkeypatch, head_outcome):
    """A later input steered into the running head settles with it: the restart rewrites it to
    ``terminal/interrupted`` with no retained result, so it is the latest row by ``seq`` but is not a
    turn of its own. The head decides: an interrupted head resumes, a completed head holds (RIG-10319)."""
    from hermes_state_runtime import (admit_session_input, begin_runtime_epoch, claim_session_input,
                                      recover_session_inputs, settle_session_input, steer_session_input)
    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry("agent:main:telegram:dm:steered-chat", "steered-chat")
    with db:
        admit_session_input(db, epoch=authority.epoch, principal_id='person', session_id='s',
                            request_id='head-turn', payload={'text': 'head'})
        head = claim_session_input(db, epoch=authority.epoch, session_id='s')
        follower = admit_session_input(db, epoch=authority.epoch, principal_id='person', session_id='s',
                                       request_id='steered-follow', payload={'text': 'also this'})
        steer_session_input(db, epoch=authority.epoch, admission_id=follower['admission_id'],
                            generation=head['generation'])
        # The owner settles the head once, with its own result envelope, then the restart fences what is
        # still bound to the claim.
        if head_outcome == 'interrupted':
            settle_session_input(db, epoch=authority.epoch, admission_id=head['admission_id'],
                                 generation=head['generation'], outcome='interrupted',
                                 result=_interrupted_result(GATEWAY_RESTART_CAUSE))
        else:
            settle_session_input(db, epoch=authority.epoch, admission_id=head['admission_id'],
                                 generation=head['generation'], outcome='completed',
                                 result={'final_response': 'done', 'completed': True})
        boot = begin_runtime_epoch(db, instance_id='restart')
        recover_session_inputs(db, epoch=boot)
        scheduled, adapter = await _startup_auto_resume(authority, entry)

    assert scheduled == (1 if head_outcome == 'interrupted' else 0)
    assert adapter.handle_message.await_count == (1 if head_outcome == 'interrupted' else 0)



def test_restart_and_shutdown_notices_say_the_turn_continues():
    """(e) The notice must match the resume: the interrupted turn is not sent again, its session is
    (RIG-10319)."""
    from gateway.session_settlement_recovery import RESTART_INTERRUPT_NOTICE, SHUTDOWN_INTERRUPT_NOTICE
    for notice in (RESTART_INTERRUPT_NOTICE, SHUTDOWN_INTERRUPT_NOTICE):
        assert 'will not be run again' not in notice
        assert 'will continue automatically' in notice




@pytest.mark.asyncio
@pytest.mark.parametrize("held_status", ["queued", "started", "unknown"])
async def test_startup_auto_resume_skips_session_with_a_pending_admission(tmp_path, monkeypatch, held_status):
    """A pending admission (queued, started or unknown) belongs to the canonical FIFO, which owns the
    restart decision, so the legacy synthetic resume must not race it."""
    from tests.gateway.test_session_authority_cancel_settlement import _authority, _submit
    db, authority = _authority(tmp_path, monkeypatch)
    monkeypatch.setattr(authority, '_schedule', lambda ref: None)
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    source = make_restart_source(chat_id="pending-chat")
    entry = SessionEntry(
        session_key="agent:main:telegram:dm:pending-chat",
        session_id="s",
        created_at=datetime.now(),
        updated_at=datetime.now(),
        origin=source,
        platform=Platform.TELEGRAM,
        chat_type="dm",
        resume_pending=True,
        resume_reason="restart_interrupted",
        last_resume_marked_at=datetime.now(),
    )
    runner.session_store._entries = {entry.session_key: entry}
    adapter.handle_message = AsyncMock()
    with db:
        await _submit(authority, 'pending-turn')
        claim = (authority.epoch, 1) if held_status == 'started' else (None, None)
        db._execute_write(lambda conn: conn.execute(
            "UPDATE session_admissions SET status=?, owner_epoch=?, generation=? WHERE request_id='pending-turn'",
            (held_status, *claim)))
        scheduled = runner._schedule_resume_pending_sessions()
        await asyncio.sleep(0)

    assert scheduled == 0
    adapter.handle_message.assert_not_called()


@pytest.mark.asyncio
async def test_startup_auto_resume_resolves_fenced_unknown_without_replaying_input(tmp_path, monkeypatch):
    from hermes_state_runtime import (claim_session_input, begin_runtime_epoch, get_session_admission,
                                      recover_session_inputs)
    from tests.gateway.test_session_authority_cancel_settlement import _submit

    db, authority = _restart_authority(tmp_path, monkeypatch)
    entry = _auto_resume_entry("agent:main:telegram:dm:restart-chat", "restart-chat")
    runner, adapter = make_restart_runner()
    runner.session_authority = authority
    runner.session_store._entries = {entry.session_key: entry}
    resumed = asyncio.Event()
    adapter.handle_message = AsyncMock(side_effect=lambda event: resumed.set())
    with db:
        receipt = await _submit(authority, 'lost-turn', 'original payload')
        claim_session_input(db, epoch=authority.epoch, session_id='s')
        authority.restart_fenced_admissions = {receipt.admission_id}
        authority.epoch = begin_runtime_epoch(db, instance_id='restart')
        recover_session_inputs(db, epoch=authority.epoch)
        authority.resolve_unknown = AsyncMock(side_effect=AssertionError("manual discard used"))

        scheduled = await runner._schedule_resume_pending_sessions_async()
        await resumed.wait()

        admission = get_session_admission(db, admission_id=receipt.admission_id)
        assert (admission['status'], admission['outcome']) == ('terminal', 'interrupted')

    assert scheduled == 1
    adapter.handle_message.assert_awaited_once()
    event = adapter.handle_message.await_args.args[0]
    assert event.text == ''
    assert event.internal
    assert event.text != 'original payload'
    authority.resolve_unknown.assert_not_called()



@pytest.mark.asyncio
async def test_reconnect_reschedule_is_platform_scoped():
    """The platform filter limits the pass to that platform's sessions, so
    reconnecting one platform never resumes another's pending session."""
    runner, adapter = make_restart_runner()
    tg_source = make_restart_source(chat_id="tg-chat")
    discord_source = SessionSource(
        platform=Platform.DISCORD, chat_id="dc-chat", chat_type="dm", user_id="u1"
    )
    tg_entry = SessionEntry(
        session_key="agent:main:telegram:dm:tg-chat",
        session_id="sid-tg",
        created_at=datetime.now(),
        updated_at=datetime.now(),
        origin=tg_source,
        platform=Platform.TELEGRAM,
        chat_type="dm",
        resume_pending=True,
        resume_reason="restart_interrupted",
        last_resume_marked_at=datetime.now(),
    )
    discord_entry = SessionEntry(
        session_key="agent:main:discord:dm:dc-chat",
        session_id="sid-dc",
        created_at=datetime.now(),
        updated_at=datetime.now(),
        origin=discord_source,
        platform=Platform.DISCORD,
        chat_type="dm",
        resume_pending=True,
        resume_reason="restart_interrupted",
        last_resume_marked_at=datetime.now(),
    )
    runner.session_store._entries = {
        tg_entry.session_key: tg_entry,
        discord_entry.session_key: discord_entry,
    }
    adapter.handle_message = AsyncMock()
    runner.adapters = {Platform.TELEGRAM: adapter}

    scheduled = runner._schedule_resume_pending_sessions(platform=Platform.TELEGRAM)
    await asyncio.sleep(0)

    # Only the telegram session is resumed; the discord session waits for its
    # own reconnect.
    assert scheduled == 1
    adapter.handle_message.assert_awaited_once()
    event = adapter.handle_message.await_args.args[0]
    assert event.source == tg_source


@pytest.mark.asyncio
@pytest.mark.skipif(not hasattr(time, "tzset"), reason="needs a POSIX process timezone switch")
@pytest.mark.parametrize("aware_marker", [False, True], ids=["naive-local", "aware-utc"])
async def test_startup_auto_resume_freshness_survives_spring_forward(monkeypatch, aware_marker):
    """A session marked 20 minutes before boot is inside a 60-minute window even when a DST
    spring-forward falls between the two (naive wall-clock subtraction read it as 80 minutes)."""
    runner, adapter = make_restart_runner()
    source = make_restart_source(chat_id="dst-chat")
    monkeypatch.setenv("HERMES_AUTO_CONTINUE_FRESHNESS", "3600")
    original_tz = os.environ.get("TZ")
    try:
        os.environ["TZ"] = "EST5EDT,M3.2.0,M11.1.0"  # POSIX rule: zone names need tzdata
        time.tzset()
        # 2026-03-08: clocks jump 02:00 -> 03:00, so 01:50 -> 03:10 is 20 real minutes.
        marked = datetime(2026, 3, 8, 1, 50)
        now = datetime(2026, 3, 8, 3, 10)
        if aware_marker:
            marked = datetime.fromtimestamp(marked.timestamp(), tz=UTC)

        class _FrozenDatetime(datetime):
            @classmethod
            def now(cls, tz=None):
                return now if tz is None else datetime.fromtimestamp(now.timestamp(), tz=tz)

        # Freeze both wall clocks the startup path could read.
        monkeypatch.setattr("gateway.run_startup.datetime", _FrozenDatetime, raising=False)
        monkeypatch.setattr(time, "time", lambda: now.timestamp())
        entry = SessionEntry(
            session_key="agent:main:telegram:dm:dst-chat",
            session_id="sid-dst",
            created_at=marked,
            updated_at=marked,
            origin=source,
            platform=Platform.TELEGRAM,
            chat_type="dm",
            resume_pending=True,
            resume_reason="restart_interrupted",
            last_resume_marked_at=marked,
        )
        runner.session_store._entries = {entry.session_key: entry}
        adapter.handle_message = AsyncMock()

        scheduled = runner._schedule_resume_pending_sessions()
    finally:
        if original_tz is None:
            os.environ.pop("TZ", None)
        else:
            os.environ["TZ"] = original_tz
        time.tzset()
    await asyncio.sleep(0)

    assert scheduled == 1
    adapter.handle_message.assert_awaited_once()


@pytest.mark.asyncio
async def test_served_profile_reconnect_resumes_what_boot_deferred():
    """A served profile's session whose own bot is offline at boot is deferred (never answered from the
    default bot) "for the reconnect watcher" -- which must then resume it through that profile's bot."""
    runner, primary = make_restart_runner()
    runner.config.multiplex_profiles = True
    runner._primary_profile_name = "default"
    runner._profile_adapters = {"coder": {}}
    runner._profile_failed_platforms = {}
    source = SessionSource(
        platform=Platform.TELEGRAM, chat_id="c1", chat_type="dm", user_id="u1", profile="coder"
    )
    entry = SessionEntry(
        session_key="agent:coder:telegram:dm:c1",
        session_id="sid-c",
        created_at=datetime.now(),
        updated_at=datetime.now(),
        origin=source,
        platform=Platform.TELEGRAM,
        chat_type="dm",
        resume_pending=True,
        resume_reason="restart_interrupted",
        last_resume_marked_at=datetime.now(),
        transport_profile="coder",
    )
    runner.session_store._entries = {entry.session_key: entry}
    primary.handle_message = AsyncMock()
    assert runner._schedule_resume_pending_sessions() == 0  # boot: coder's bot is down

    coder = RestartTestAdapter()
    coder.handle_message = AsyncMock()
    runner._sync_voice_mode_state_to_adapter = MagicMock()
    runner._redeliver_failed_obligations_for_platform = AsyncMock(return_value=0)
    runner._secondary_reconnect_attempt = AsyncMock(return_value=(coder, True))
    await runner._run_secondary_profile_reconnect("coder", Platform.TELEGRAM)
    for _ in range(50):
        await asyncio.sleep(0)

    primary.handle_message.assert_not_called()
    coder.handle_message.assert_awaited_once()
    assert coder.handle_message.await_args.args[0].source.profile == "coder"


@pytest.mark.asyncio
async def test_startup_restore_waits_for_resume_before_draining_inbound():
    """Queued inbound turns replay only after startup resume tasks finish."""
    runner, adapter = make_restart_runner()
    runner._startup_restore_in_progress = True
    runner._startup_restore_queue = []
    runner._startup_restore_tasks = []

    source = make_restart_source(chat_id="restore-chat")
    pending_entry = SessionEntry(
        session_key="agent:main:telegram:dm:restore-chat",
        session_id="sid",
        created_at=datetime.now(),
        updated_at=datetime.now(),
        origin=source,
        platform=Platform.TELEGRAM,
        chat_type="dm",
        resume_pending=True,
        resume_reason="restart_interrupted",
        last_resume_marked_at=datetime.now(),
    )
    runner.session_store._entries = {pending_entry.session_key: pending_entry}

    resume_done = asyncio.Event()
    seen: list[str] = []

    async def fake_handle_message(event: MessageEvent) -> None:
        if event.internal:
            seen.append("resume-start")
            task = asyncio.create_task(resume_done.wait())
            adapter._session_tasks[pending_entry.session_key] = task
            return
        seen.append(f"inbound:{event.text}")

    adapter.handle_message = fake_handle_message

    scheduled = runner._schedule_resume_pending_sessions()
    await asyncio.sleep(0)

    inbound = MessageEvent(
        text="hello",
        message_type=MessageType.TEXT,
        source=source,
    )
    assert await runner._handle_message(inbound) is None
    assert scheduled == 1
    assert seen == ["resume-start"]
    assert runner._startup_restore_queue == [inbound]

    finish_task = asyncio.create_task(runner._finish_startup_restore())
    await asyncio.sleep(0)
    assert seen == ["resume-start"]

    resume_done.set()
    await finish_task

    assert seen == ["resume-start", "inbound:hello"]
    assert runner._startup_restore_queue == []
    assert runner._startup_restore_in_progress is False


@pytest.mark.asyncio
async def test_one_raising_replay_neither_wedges_gate_nor_eats_queue(monkeypatch):
    """A replay whose adapter handle_message raises must not strand the inbound
    gate closed, must not abort the drain, and must not lose the remaining queue."""
    runner, adapter = make_restart_runner()
    runner._startup_restore_in_progress = True
    runner._startup_restore_queue = []
    runner._startup_restore_tasks = []
    monkeypatch.setenv("HERMES_STARTUP_WARMUP_TIMEOUT", "0")
    runner._start_startup_warmup()

    handled: list[str] = []

    async def fake_handle_message(event: MessageEvent) -> None:
        if event.source.chat_id == "bad-chat":
            raise RuntimeError("adapter exploded mid-drain")
        handled.append(event.text)

    adapter.handle_message = fake_handle_message

    bad_source = make_restart_source(chat_id="bad-chat")
    good_source = make_restart_source(chat_id="good-chat")
    runner._queue_startup_restore_event(
        MessageEvent(text="first", message_type=MessageType.TEXT, source=bad_source))
    runner._queue_startup_restore_event(
        MessageEvent(text="second", message_type=MessageType.TEXT, source=good_source))

    await asyncio.wait_for(runner._finish_startup_restore(), timeout=5)

    assert runner._startup_restore_in_progress is False
    assert handled == ["second"]
    assert runner._startup_restore_queue == []


@pytest.mark.asyncio
async def test_post_drain_inbound_processes_instead_of_queueing(monkeypatch):
    """After a contained replay failure the gate is open, so the next inbound
    event dispatches instead of queueing into the (drained) restore queue."""
    runner, adapter = make_restart_runner()
    runner._startup_restore_in_progress = True
    runner._startup_restore_queue = []
    runner._startup_restore_tasks = []
    monkeypatch.setenv("HERMES_STARTUP_WARMUP_TIMEOUT", "0")
    runner._start_startup_warmup()

    async def exploding_handle_message(event: MessageEvent) -> None:
        raise RuntimeError("boom")

    adapter.handle_message = exploding_handle_message
    runner._queue_startup_restore_event(
        MessageEvent(text="doomed", message_type=MessageType.TEXT,
                     source=make_restart_source(chat_id="bad-chat")))

    await asyncio.wait_for(runner._finish_startup_restore(), timeout=5)
    assert runner._startup_restore_in_progress is False

    # The next inbound event reads the flag at run_inbound's gate; with the gate
    # open it proceeds past the queueing branch rather than appending.
    late = MessageEvent(text="late", message_type=MessageType.TEXT,
                        source=make_restart_source(chat_id="late-chat"))
    await runner._handle_message(late)
    assert runner._startup_restore_queue == []


# ---------------------------------------------------------------------------
# Fresh-boot turn-machinery warm-up gate (#99373)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_fresh_boot_gate_stays_closed_until_warmup_completes(monkeypatch):
    """#99373 regression: on a fresh boot (no resume_pending sessions) the
    inbound gate must NOT open while the turn-machinery warm-up is still
    running — a message in that window used to be served with a skeleton
    system prompt (no context tier, no tool schemas). Only the gate waits: the
    start goes on to READY, so Desktop and CLI can attach (#173309)."""
    runner, adapter = make_restart_runner()
    runner._startup_restore_in_progress = True
    runner._startup_restore_queue = []
    runner._startup_restore_tasks = []  # fresh boot: nothing to resume

    monkeypatch.setenv("HERMES_STARTUP_WARMUP_TIMEOUT", "5")

    warmup_done = asyncio.Event()
    runner._startup_warmup_task = asyncio.create_task(warmup_done.wait())

    handled: list[str] = []

    async def fake_handle_message(event: MessageEvent) -> None:
        handled.append(event.text)

    adapter.handle_message = fake_handle_message

    source = make_restart_source(chat_id="fresh-boot-chat")
    inbound = MessageEvent(
        text="early-bird", message_type=MessageType.TEXT, source=source
    )
    # Inbound during the warm-up window queues instead of dispatching.
    assert await runner._handle_message(inbound) is None
    assert runner._startup_restore_queue == [inbound]

    await asyncio.wait_for(runner._finish_startup_restore(), timeout=3)
    for _ in range(5):
        await asyncio.sleep(0)
    # Warm-up still running -> the start went on, gate still closed, nothing dispatched.
    assert not runner._startup_warmup_task.done()
    assert runner._startup_restore_in_progress is True
    assert handled == []

    warmup_done.set()
    await asyncio.wait_for(asyncio.gather(*runner._background_tasks), timeout=5)

    # Gate opened only after warm-up; the queued message replayed.
    assert runner._startup_restore_in_progress is False
    assert handled == ["early-bird"]
    assert runner._startup_restore_queue == []


@pytest.mark.asyncio
async def test_wedged_warmup_cannot_hold_gate_shut_past_timeout(monkeypatch):
    """Availability bound (#99373 / #98473 premise): a wedged warm-up must
    not make the gateway permanently unavailable — the gate opens after the
    bounded wait and the warm-up continues in the background."""
    runner, _adapter = make_restart_runner()
    runner._startup_restore_in_progress = True
    runner._startup_restore_queue = []
    runner._startup_restore_tasks = []

    monkeypatch.setenv("HERMES_STARTUP_WARMUP_TIMEOUT", "0.1")

    never = asyncio.Event()
    wedged = asyncio.create_task(never.wait())
    runner._startup_warmup_task = wedged

    await asyncio.wait_for(runner._finish_startup_restore(), timeout=5)
    await asyncio.wait_for(asyncio.gather(*runner._background_tasks), timeout=5)

    assert runner._startup_restore_in_progress is False
    assert not wedged.done()  # warm-up not cancelled, continues in background
    wedged.cancel()


@pytest.mark.asyncio
async def test_warmup_disabled_by_nonpositive_timeout(monkeypatch):
    """gateway_startup_warmup_timeout <= 0 restores historical lazy init."""
    runner, _adapter = make_restart_runner()
    runner._startup_restore_in_progress = True
    runner._startup_restore_queue = []
    runner._startup_restore_tasks = []

    monkeypatch.setenv("HERMES_STARTUP_WARMUP_TIMEOUT", "0")
    runner._start_startup_warmup()
    assert runner._startup_warmup_task is None

    await asyncio.wait_for(runner._finish_startup_restore(), timeout=5)
    assert runner._startup_restore_in_progress is False


# ---------------------------------------------------------------------------
# Shutdown banner wording
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_restart_notifies_home_channel_even_without_active_sessions():
    runner, adapter = make_restart_runner()
    runner._restart_requested = True
    runner.config.platforms[Platform.TELEGRAM].home_channel = HomeChannel(
        platform=Platform.TELEGRAM,
        chat_id="home-42",
        name="Ops Home",
    )

    await runner._notify_active_sessions_of_shutdown()

    assert len(adapter.sent) == 1
    assert "restarting" in adapter.sent[0] and "Send any message" in adapter.sent[0]


@pytest.mark.asyncio
async def test_restart_home_channel_notification_not_deduped_across_threads():
    runner, adapter = make_restart_runner()
    runner._restart_requested = True
    session_key = "agent:main:telegram:group:999"
    runner.session_store._entries[session_key] = MagicMock(
        origin=SessionSource(
            platform=Platform.TELEGRAM,
            chat_id="999",
            chat_type="group",
            user_id="u1",
            thread_id="topic-7",
        )
    )
    runner._running_agents[session_key] = MagicMock()
    runner.config.platforms[Platform.TELEGRAM].home_channel = HomeChannel(
        platform=Platform.TELEGRAM,
        chat_id="999",
        name="Ops Home",
    )

    await runner._notify_active_sessions_of_shutdown()

    assert len(adapter.sent) == 2
    assert adapter.sent_calls[0][2] == {"thread_id": "topic-7", "_interim_send": True}
    assert adapter.sent_calls[1][2] == {"_interim_send": True}


# ---------------------------------------------------------------------------
# Stuck-loop escalation integration
# ---------------------------------------------------------------------------


class TestStuckLoopEscalation:
    """The existing .restart_failure_counts counter (PR #7536) remains the
    single source of terminal escalation — no parallel counter on
    SessionEntry was added.  After the configured threshold, the startup
    path flips suspended=True which overrides resume_pending."""

    def test_escalation_via_stuck_loop_counter_overrides_resume_pending(
        self, tmp_path, monkeypatch
    ):
        """Simulate a session that keeps getting restart-interrupted and
        hits the stuck-loop threshold: next startup should force it to
        fresh-session despite resume_pending being set."""
        import json

        from gateway.run import GatewayRunner

        store = _make_store(tmp_path)
        source = _make_source()
        entry = store.get_or_create_session(source)
        store.mark_resume_pending(entry.session_key, reason="restart_timeout")

        # Simulate counter already at threshold (3 consecutive interrupted
        # restarts).  _suspend_stuck_loop_sessions will flip suspended=True.
        counts_file = tmp_path / ".restart_failure_counts"
        counts_file.write_text(json.dumps({entry.session_key: 3}))

        monkeypatch.setattr("gateway.run._hermes_home", tmp_path)
        runner = object.__new__(GatewayRunner)
        runner.session_store = store

        suspended_count = GatewayRunner._suspend_stuck_loop_sessions(runner)
        assert suspended_count == 1
        assert store._entries[entry.session_key].suspended is True
        # resume_pending is still set on the entry, but suspended wins in
        # get_or_create_session so the next message still gets a new sid.
        second = store.get_or_create_session(source)
        assert second.session_id != entry.session_id
        assert second.auto_reset_reason == "suspended"


@pytest.mark.asyncio
async def test_auto_resume_sets_sentinel_before_task_execution():
    """Auto-resume must claim the session slot before the task starts.

    Regression for #45456: between ``asyncio.create_task()`` and the task's
    first await (where ``_process_message_background`` sets the real
    sentinel), an inbound message could arrive and spin up a duplicate
    AIAgent.  The fix pre-claims the slot so the inbound path sees it as
    occupied.
    """
    runner, adapter = make_restart_runner()
    source = make_restart_source(chat_id="race-chat")
    pending_entry = SessionEntry(
        session_key="agent:main:telegram:dm:race-chat",
        session_id="sid",
        created_at=datetime.now(),
        updated_at=datetime.now(),
        origin=source,
        platform=Platform.TELEGRAM,
        chat_type="dm",
        resume_pending=True,
        resume_reason="restart_interrupted",
        last_resume_marked_at=datetime.now(),
    )
    runner.session_store._entries = {pending_entry.session_key: pending_entry}

    # Slow mock: hold the task open so we can inspect _running_agents
    # while it's in-flight.
    gate = asyncio.Event()

    async def _slow_handle(event):
        await gate.wait()

    adapter.handle_message = _slow_handle

    scheduled = runner._schedule_resume_pending_sessions()

    assert scheduled == 1
    # The sentinel must be set immediately — before the task starts executing.
    assert pending_entry.session_key in runner._running_agents
    assert runner._running_agents[pending_entry.session_key] is _AGENT_PENDING_SENTINEL
    assert runner._session_state(pending_entry.session_key).turn.started_ts

    # Release the task and let it complete.
    gate.set()
    await asyncio.sleep(0.05)

    # After the task completes, the sentinel should be cleaned up.
    assert pending_entry.session_key not in runner._running_agents


@pytest.mark.asyncio
@pytest.mark.parametrize('shutdown', [False, True], ids=['completion', 'shutdown'])
async def test_resume_owns_slot_until_real_turn_finishes(tmp_path, monkeypatch, shutdown):
    from gateway.session_authority import SessionAuthority
    from tests.gateway.test_session_authority_cancel_settlement import _submit

    db, authority = _restart_authority(tmp_path, monkeypatch)
    runner, adapter = make_restart_runner()
    source = make_restart_source(chat_id='full-path-chat')
    session_key = runner._session_key_for_source(source)
<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
    entry = _auto_resume_entry(session_key, 'full-path-chat')
    runner.session_authority = authority
    runner.session_store._entries = {session_key: entry}
    authority.restart_resume_holds = {'s'}
    lease = MagicMock()
    acquire = MagicMock(return_value=(lease, None))
    monkeypatch.setattr('hermes_cli.active_sessions.try_acquire_active_session', acquire)
=======
    pending_entry = SessionEntry(
        session_key=session_key,
        session_id="sid",
        created_at=datetime.now(),
        updated_at=datetime.now(),
        origin=source,
        platform=Platform.TELEGRAM,
        chat_type="dm",
        resume_pending=True,
        resume_reason="restart_interrupted",
        last_resume_marked_at=datetime.now(),
    )
    runner.session_store._entries = {session_key: pending_entry}

    # Wire the REAL runner pipeline that _handle_message depends on.
    from gateway.run import GatewayRunner

    runner._handle_message = GatewayRunner._handle_message.__get__(
        runner, GatewayRunner
    )
    runner._release_running_agent_state = (
        GatewayRunner._release_running_agent_state.__get__(runner, GatewayRunner)
    )
    runner._check_slash_access = lambda *a, **k: None
    runner._begin_session_run_generation = lambda session_key: 1
    runner._is_session_run_current = lambda session_key, generation: True
    runner._invalidate_session_run_generation = lambda *a, **k: 0
    runner._claim_active_session_slot = lambda session_key, source: (object(), None)
    runner._post_turn_goal_continuation = AsyncMock()
    runner.session_store.get_or_create_session.return_value = None

    # Count how many times an actual agent run is started for this session.
    agent_runs: list[str] = []

    async def _fake_run(event, source, _quick_key, run_generation):
        agent_runs.append(_quick_key)
        return "RESUMED OK"

    runner._handle_message_with_agent = _fake_run

    # Route the adapter's real background pipeline at the real handler,
    # and stub the leaf send/typing calls so delivery is a no-op.
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
    adapter.set_message_handler(runner._handle_message)
    entered = asyncio.Event()
    release = asyncio.Event()
    follower_done = asyncio.Event()
    calls = []

    async def turn(event, source, key, generation):
        calls.append(event.text or 'resume')
        entered.set()
        await release.wait()
        return None

    async def drain(ref):
        calls.append('follower')
        follower_done.set()

    runner._handle_message_with_agent = turn
    monkeypatch.setattr(authority, '_drain', drain)
    with db:
        await _submit(authority, 'follower')
        db._execute_write(lambda conn: conn.execute(
            "INSERT INTO state_meta(key,value) VALUES('restart_resume:lost','s')"))
        monkeypatch.setattr(authority, '_schedule', SessionAuthority._schedule.__get__(authority))
        assert runner._schedule_resume_pending_sessions(candidates=[entry], held=set()) == 1
        resume_task = runner._startup_resume_tasks_by_session[session_key]
        await entered.wait()
        assert calls == ['resume']
        acquire.assert_called_once()
        assert acquire.call_args.kwargs['session_id'] == session_key
        assert runner._session_state(session_key).turn.lease is lease
        assert 's' in authority.restart_resume_holds
        assert db._read_one("SELECT value FROM state_meta WHERE key='restart_resume:lost'") is not None
        assert not follower_done.is_set()
        if shutdown:
            runner._draining = True
            resume_task.cancel()
            adapter._session_tasks[session_key].cancel()
            with pytest.raises(asyncio.CancelledError):
                await resume_task
            assert 's' in authority.restart_resume_holds
            assert db._read_one("SELECT value FROM state_meta WHERE key='restart_resume:lost'") is not None
            assert not follower_done.is_set()
        else:
            release.set()
            await resume_task
            await follower_done.wait()
            assert calls == ['resume', 'follower']
            assert 's' not in authority.restart_resume_holds
            assert db._read_one("SELECT value FROM state_meta WHERE key='restart_resume:lost'") is None


@pytest.mark.asyncio
async def test_resume_session_limit_releases_slot_and_hold(tmp_path, monkeypatch):
    db, authority = _restart_authority(tmp_path, monkeypatch)
    runner, adapter = make_restart_runner()
    source = make_restart_source(chat_id='limit-chat')
    session_key = runner._session_key_for_source(source)
    entry = _auto_resume_entry(session_key, 'limit-chat')
    runner.session_authority = authority
    runner.session_store._entries = {session_key: entry}
    authority.restart_resume_holds = {'s'}
    acquire = MagicMock(return_value=(None, 'session limit reached'))
    monkeypatch.setattr('hermes_cli.active_sessions.try_acquire_active_session', acquire)
    runner._handle_message_with_agent = AsyncMock()
    adapter.set_message_handler(runner._handle_message)
    with db:
        db._execute_write(lambda conn: conn.execute(
            "INSERT INTO state_meta(key,value) VALUES('restart_resume:lost','s')"))
        assert runner._schedule_resume_pending_sessions(candidates=[entry], held=set()) == 1
        await runner._startup_resume_tasks_by_session[session_key]
        acquire.assert_called_once()
        assert acquire.call_args.kwargs['session_id'] == session_key
        runner._handle_message_with_agent.assert_not_awaited()
        assert not runner._is_session_running(session_key)
        assert 's' not in authority.restart_resume_holds
        assert db._read_one("SELECT value FROM state_meta WHERE key='restart_resume:lost'") is None


@pytest.mark.asyncio
async def test_user_message_waits_for_pending_resume(tmp_path, monkeypatch):
    runner, adapter = make_restart_runner()
    source = make_restart_source(chat_id='full-path-user')
    session_key = runner._session_key_for_source(source)
    entry = _auto_resume_entry(session_key, 'full-path-user')
    runner.session_store._entries = {session_key: entry}
    monkeypatch.setattr('hermes_cli.active_sessions.try_acquire_active_session',
                        lambda **kwargs: (MagicMock(), None))
    runner._busy_input_mode = 'queue'
    adapter.set_message_handler(runner._handle_message)
    entered = asyncio.Event()
    release = asyncio.Event()
    user_done = asyncio.Event()
    calls = []

    async def turn(event, source, key, generation):
        calls.append(event.text or 'resume')
        if event.internal:
            entered.set()
            await release.wait()
        else:
            user_done.set()
        return None

    runner._handle_message_with_agent = turn
    assert runner._schedule_resume_pending_sessions(candidates=[entry], held=set()) == 1
    resume_task = runner._startup_resume_tasks_by_session[session_key]
    await entered.wait()
    await adapter.handle_message(MessageEvent(text='hello', source=source))
    assert calls == ['resume']
    release.set()
    await resume_task
    await user_done.wait()
    assert calls == ['resume', 'hello']


# ---------------------------------------------------------------------------
# Startup-restore inbound gate must be BOUNDED
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_startup_restore_gate_releases_when_resume_turn_outlives_timeout(
    monkeypatch,
):
    """A single slow boot-resume turn must not hold the inbound gate shut.

    While ``_startup_restore_in_progress`` is set, every inbound message is
    QUEUED instead of answered.  The gate is opened by
    ``_finish_startup_restore``, which waits on the synthetic boot
    auto-resume turns.  Without a bound, one pathologically long resumed
    turn holds the gate — and therefore every channel's inbound queue —
    for the entire duration of that turn.
    """
    monkeypatch.setenv("HERMES_STARTUP_RESTORE_DRAIN_TIMEOUT", "0.05")

    runner, adapter = make_restart_runner()
    runner._startup_restore_in_progress = True
    runner._startup_restore_queue = []
    runner._background_tasks = set()

    seen: list[str] = []
    never_finishes = asyncio.Event()

    async def slow_resume_turn() -> None:
        await never_finishes.wait()

    async def fake_handle_message(event: MessageEvent) -> None:
        seen.append(f"inbound:{event.text}")

    adapter.handle_message = fake_handle_message

    slow_task = asyncio.create_task(slow_resume_turn())
    runner._startup_restore_tasks = [slow_task]

    inbound = MessageEvent(
        text="hello",
        message_type=MessageType.TEXT,
        source=make_restart_source(chat_id="restore-chat"),
    )
    assert await runner._handle_message(inbound) is None
    assert runner._startup_restore_queue == [inbound]

    # The gate must release on the bound even though the resume turn is
    # still running.
    await asyncio.wait_for(runner._finish_startup_restore(), timeout=5)

    assert seen == ["inbound:hello"], (
        "startup-restore gate never released: queued inbound was not drained "
        "while a slow boot-resume turn was still running"
    )
    assert runner._startup_restore_queue == []
    assert runner._startup_restore_in_progress is False
    # The slow turn is NOT cancelled — it finishes in the background.
    assert not slow_task.done()

    never_finishes.set()
    await slow_task


@pytest.mark.asyncio
async def test_startup_restore_gate_releases_when_boot_path_send_hangs(
    monkeypatch,
):
    """A hung restart notification / obligation redelivery must not freeze inbound.

    Those sends used to run *before* ``_finish_startup_restore`` released the
    gate. A Telegram flood-control sleep on either call queued inbound on
    every platform for the full ``retry_after``.
    """
    monkeypatch.setenv("HERMES_STARTUP_RESTORE_DRAIN_TIMEOUT", "0.05")

    runner, adapter = make_restart_runner()
    runner._startup_restore_in_progress = True
    runner._startup_restore_queue = []
    runner._startup_restore_tasks = []
    runner._background_tasks = set()

    hung = asyncio.Event()

    async def never_returns(*_args, **_kwargs):
        await hung.wait()

    runner._send_restart_notification = never_returns
    runner._claim_pending_obligations = AsyncMock(return_value=[])
    runner._redeliver_claimed_obligations = AsyncMock(return_value=0)

    seen: list[str] = []

    async def fake_handle_message(event: MessageEvent) -> None:
        seen.append(f"inbound:{event.text}")

    adapter.handle_message = fake_handle_message

    inbound = MessageEvent(
        text="hello",
        message_type=MessageType.TEXT,
        source=make_restart_source(chat_id="restore-chat"),
    )
    assert await runner._handle_message(inbound) is None
    assert runner._startup_restore_queue == [inbound]

    await asyncio.wait_for(
        runner._await_startup_boot_sends(
            planned_restart_notification_pending=False,
        ),
        timeout=5,
    )
    await asyncio.wait_for(runner._finish_startup_restore(), timeout=5)

    assert seen == ["inbound:hello"], (
        "startup-restore gate never released: queued inbound was not drained "
        "while a boot-path send was still sleeping"
    )
    assert runner._startup_restore_queue == []
    assert runner._startup_restore_in_progress is False
    # The DB half (claim + resume clear) runs inline BEFORE the abandonable
    # send task, so it must have completed even though the boot send hung;
    # the network half never ran because the hung notification precedes it.
    runner._claim_pending_obligations.assert_awaited_once()
    runner._redeliver_claimed_obligations.assert_not_awaited()

    hung.set()
    leftover = [t for t in list(runner._background_tasks) if not t.done()]
    if leftover:
        await asyncio.wait(leftover)


@pytest.mark.asyncio
async def test_startup_boot_sends_still_run_when_they_finish_quickly(monkeypatch):
    """The bound must not skip restart notification or redelivery on a fast path."""
    monkeypatch.setenv("HERMES_STARTUP_RESTORE_DRAIN_TIMEOUT", "2")

    runner, _adapter = make_restart_runner()
    runner._background_tasks = set()
    runner._send_restart_notification = AsyncMock(return_value=None)
    runner._claim_pending_obligations = AsyncMock(return_value=[])
    runner._redeliver_claimed_obligations = AsyncMock(return_value=0)

    await runner._await_startup_boot_sends(
        planned_restart_notification_pending=False,
    )

    runner._send_restart_notification.assert_awaited_once()
    runner._claim_pending_obligations.assert_awaited_once()
    runner._redeliver_claimed_obligations.assert_awaited_once()
<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3


@pytest.mark.asyncio
async def test_startup_scan_warns_only_remaining_unknown_after_recovery(tmp_path, monkeypatch):
    from hermes_state_runtime import (admit_session_input, begin_runtime_epoch, claim_session_input,
                                      recover_session_inputs, get_session_admission)
    from hermes_state_keys import CRON_PRINCIPAL_ID

    db, authority = _restart_authority(tmp_path, monkeypatch)
    runner, _adapter = make_restart_runner()
    runner.session_authority = authority
    authority.runner = runner
    runner.session_store._entries = {}
    transports = []
    runner._served_home_channel_transports = lambda: transports
    runner._send_home_channel_message = AsyncMock(side_effect=[False, True])
    authority._unknown_alerted = set()
    with db:
        row = admit_session_input(db, epoch=authority.epoch, principal_id=CRON_PRINCIPAL_ID,
                                  session_id='s', request_id='cron:lost', payload={'text': 'nightly'})
        claim_session_input(db, epoch=authority.epoch, session_id='s')
        authority.epoch = begin_runtime_epoch(db, instance_id='restart')
        recover_session_inputs(db, epoch=authority.epoch)
        from gateway.session_unattended_unknown import settle_recovered_unattended
        assert settle_recovered_unattended(db, authority.epoch) == 1
        await runner._schedule_resume_pending_sessions_async()
        assert runner._send_home_channel_message.await_count == 0
        person = admit_session_input(db, epoch=authority.epoch, principal_id='human', session_id='s',
                                     request_id='human:lost', payload={'text': 'hello'})
        db._execute_write(lambda conn: conn.execute(
            "UPDATE session_admissions SET status='unknown' WHERE admission_id=?", (person['admission_id'],)))
        transports.append(('p', 'platform', None, 'home', 'transport'))
        await runner._schedule_resume_pending_sessions_async()
        await runner._schedule_resume_pending_sessions_async()
        assert runner._send_home_channel_message.await_count == 2
        assert f"hermes sessions discard s --admission {person['admission_id']}" in (
            runner._send_home_channel_message.await_args.args[3])
        assert get_session_admission(db, admission_id=person['admission_id'])['status'] == 'unknown'


@pytest.mark.asyncio
async def test_startup_scan_warns_unknown_without_resume_candidate_and_retries(tmp_path, monkeypatch):
    from hermes_state_runtime import admit_session_input, begin_runtime_epoch, claim_session_input, recover_session_inputs, get_session_admission

    db, authority = _restart_authority(tmp_path, monkeypatch)
    runner, _adapter = make_restart_runner()
    runner.session_authority = authority
    authority.runner = runner
    runner.session_store._entries = {}
    transports = []
    runner._served_home_channel_transports = lambda: transports
    runner._send_home_channel_message = AsyncMock(side_effect=[False, True])
    with db:
        row = admit_session_input(db, epoch=authority.epoch, principal_id='human',
                                  session_id='s', request_id='human:lost', payload={'text': 'hello'})
        claim_session_input(db, epoch=authority.epoch, session_id='s')
        authority.epoch = begin_runtime_epoch(db, instance_id='restart')
        recover_session_inputs(db, epoch=authority.epoch)
        await runner._schedule_resume_pending_sessions_async()
        transports.append(('p', 'platform', None, 'home', 'transport'))
        await runner._schedule_resume_pending_sessions_async()
        await runner._schedule_resume_pending_sessions_async()
        await runner._schedule_resume_pending_sessions_async()
        assert runner._send_home_channel_message.await_count == 2
        assert f"hermes sessions discard s --admission {row['admission_id']}" in (
            runner._send_home_channel_message.await_args.args[3])
        assert get_session_admission(db, admission_id=row['admission_id'])['status'] == 'unknown'


=======
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
