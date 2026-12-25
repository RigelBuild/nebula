"""A gateway approval wait that ends without a user answer must not be reported as a user deny.

Teardown paths (a parent's ``delegate_task`` finishing, ``unregister_gateway_notify`` at turn
end, a ``/stop``) end the wait fail-closed, but the tool result carries ``outcome="cancelled"``
and the cause instead of "denied by user" (#112026, #22992).
"""
import threading
import time

import pytest

from approval import gate as mod
from approval import context as approval_context
from tools.context import set_interrupt

SESSION_KEY = "test-cancelled-attribution"


@pytest.fixture
def gateway_session(monkeypatch):
    mod._gateway_queues.clear()
    mod._gateway_notify_cbs.clear()
    mod._session_approved.clear()
    for k in ("HERMES_CRON_SESSION", "HERMES_YOLO_MODE", "HERMES_INTERACTIVE"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("HERMES_GATEWAY_SESSION", "1")
    monkeypatch.setenv("HERMES_SESSION_KEY", SESSION_KEY)
    # ``--yolo`` is frozen at import from HERMES_YOLO_MODE; a host shell running yolo must not
    # auto-approve the gate under test.
    monkeypatch.setattr(mod, "_YOLO_MODE_FROZEN", False)
    monkeypatch.setattr(approval_context, "_get_approval_config", lambda: {"mode": "manual", "timeout": 60})
    hooks = []
    original = approval_context._fire_approval_hook
    monkeypatch.setattr(approval_context, "_fire_approval_hook",
                        lambda name, **kw: (hooks.append((name, kw)), original(name, **kw)))
    yield hooks
    mod._gateway_queues.clear()
    mod._gateway_notify_cbs.clear()


def _run_gate_until_pending():
    """Start the real command gate on a worker thread and return (thread, tid, result_holder)
    once the prompt has been handed to the gateway notifier."""
    notified = threading.Event()
    mod.register_gateway_notify(SESSION_KEY, lambda _data: notified.set())
    holder = {}

    def worker():
        holder["tid"] = threading.get_ident()
        holder["result"] = mod.check_all_command_guards("rm -rf .git", "local")

    thread = threading.Thread(target=worker)
    thread.start()
    assert notified.wait(timeout=10), "approval was never enqueued"
    return thread, holder


def _assert_withdrawn(result, cause):
    assert result["approved"] is False
    assert result.get("user_consent") is False
    assert result["outcome"] == "cancelled"
    assert "denied by user" not in result["message"].lower()
    assert cause in result["message"]
    assert "NOT consented" in result["message"]  # still fail-closed for the model


def test_teardown_interrupt_reports_cause_not_user_deny(gateway_session):
    """A delegation teardown raises the child's interrupt bit with a fixed cause; the approval
    result relays that cause and does not claim the user denied the command."""
    thread, holder = _run_gate_until_pending()
    set_interrupt(True, holder["tid"], reason="parent delegation ended")
    try:
        thread.join(timeout=10)
    finally:
        set_interrupt(False, holder["tid"])
    assert not thread.is_alive()
    _assert_withdrawn(holder["result"], "parent delegation ended")
    posts = [kw for name, kw in gateway_session if name == "post_approval_response"]
    assert posts[-1]["choice"] == "cancelled"
    assert not mod.has_blocking_approval(SESSION_KEY)


def test_turn_end_unregister_reports_withdrawn_prompt(gateway_session):
    """``unregister_gateway_notify`` at turn end wakes the wait with no decision: the result is
    a withdrawn prompt, while an explicit /deny on the same gate still reads as a user deny."""
    thread, holder = _run_gate_until_pending()
    mod.unregister_gateway_notify(SESSION_KEY)
    thread.join(timeout=10)
    assert not thread.is_alive()
    _assert_withdrawn(holder["result"], "the turn ended before the prompt was answered")

    thread, holder = _run_gate_until_pending()
    mod.resolve_gateway_approval(SESSION_KEY, "deny")
    thread.join(timeout=10)
    denied = holder["result"]
    assert denied["outcome"] == "denied"
    assert "denied by user" in denied["message"]


def test_session_boundary_teardown_reports_withdrawn_prompt(gateway_session):
    """``clear_session`` (/new, /reset, auto-reset) wakes the wait with no decision: the result
    is a withdrawn prompt, not a user deny."""
    thread, holder = _run_gate_until_pending()
    mod.clear_session(SESSION_KEY)
    thread.join(timeout=10)
    assert not thread.is_alive()
    _assert_withdrawn(holder["result"], "the session ended before the prompt was answered")


def test_coalesced_follower_inherits_the_leaders_cancellation(gateway_session):
    """A follower coalesced onto an interrupted leader wakes with the leader's cause, not a deny."""
    leader_thread, leader = _run_gate_until_pending()
    follower = {}
    follower_thread = threading.Thread(
        target=lambda: follower.__setitem__("result", mod.check_all_command_guards("rm -rf .git", "local")))
    follower_thread.start()  # identical command → coalesces onto the leader, no second prompt
    deadline = time.monotonic() + 10
    while not any(n == "pre_approval_request" and kw.get("coalesced") for n, kw in gateway_session):
        assert time.monotonic() < deadline, "follower never coalesced onto the leader"
        time.sleep(0.05)
    set_interrupt(True, leader["tid"], reason="parent delegation ended")
    try:
        leader_thread.join(timeout=10)
        follower_thread.join(timeout=10)
    finally:
        set_interrupt(False, leader["tid"])
    assert not leader_thread.is_alive() and not follower_thread.is_alive()
    _assert_withdrawn(leader["result"], "parent delegation ended")
    _assert_withdrawn(follower["result"], "parent delegation ended")


def test_prompt_no_surface_showed_is_named_when_stop_withdraws_it(gateway_session):
    """A prompt whose card and text fallback both failed was never shown to Matt. A /stop that
    withdraws it must say so, not read as a withdrawal the user made, and must book no denial."""
    mod._denial_tally.pop(SESSION_KEY, None)
    notified = threading.Event()
    holder = {}

    def notify_undelivered(data):
        with mod._lock:
            entry = next(e for e in mod._gateway_queues[SESSION_KEY] if e.data["request_id"] == data["request_id"])
            entry.undelivered = "send_path_degraded"
        notified.set()

    mod.register_gateway_notify(SESSION_KEY, notify_undelivered)

    def worker():
        holder["tid"] = threading.get_ident()
        holder["result"] = mod.check_all_command_guards("rm -rf .git", "local")

    thread = threading.Thread(target=worker)
    thread.start()
    assert notified.wait(timeout=10), "approval was never enqueued"
    set_interrupt(True, holder["tid"], reason="Stop requested")
    try:
        thread.join(timeout=10)
    finally:
        set_interrupt(False, holder["tid"])
    assert not thread.is_alive()
    result = holder["result"]
    assert result["approved"] is False
    assert result["outcome"] == "cancelled"
    assert result["user_consent"] is False
    assert ("BLOCKED: Command approval was never shown to Matt (delivery failed: send_path_degraded); "
            "withdrawn (Stop requested).") in result["message"]
    assert "withdrawn before the user answered" not in result["message"]
    assert SESSION_KEY not in mod._denial_tally


def test_delivered_prompt_withdrawn_by_stop_keeps_withdrawal_text(gateway_session):
    """A prompt that reached a surface and is then withdrawn by /stop keeps the withdrawal text."""
    thread, holder = _run_gate_until_pending()
    set_interrupt(True, holder["tid"], reason="Stop requested")
    try:
        thread.join(timeout=10)
    finally:
        set_interrupt(False, holder["tid"])
    assert not thread.is_alive()
    _assert_withdrawn(holder["result"], "Stop requested")
    assert "never shown" not in holder["result"]["message"]


def test_mark_then_clear_withdraws_as_a_plain_stop(gateway_session):
    """A card that failed and was then shown by a repost: the never-shown mark is set, then cleared. A /stop
    must name the withdrawal, not a failed delivery."""
    notified = threading.Event()

    def notify(data):
        mod.mark_gateway_approval_undelivered(SESSION_KEY, data["request_id"], "send_path_degraded")
        mod.clear_gateway_approval_undelivered(SESSION_KEY, data["request_id"])
        notified.set()

    mod.register_gateway_notify(SESSION_KEY, notify)
    holder = {}

    def worker():
        holder["tid"] = threading.get_ident()
        holder["result"] = mod.check_all_command_guards("rm -rf .git", "local")

    thread = threading.Thread(target=worker)
    thread.start()
    assert notified.wait(timeout=10), "approval was never enqueued"
    set_interrupt(True, holder["tid"], reason="Stop requested")
    try:
        thread.join(timeout=10)
    finally:
        set_interrupt(False, holder["tid"])
    assert not thread.is_alive()
    _assert_withdrawn(holder["result"], "Stop requested")
    assert "never shown" not in holder["result"]["message"]



@pytest.fixture
def cli_session(monkeypatch):
    mod._session_approved.clear()
    for k in ("HERMES_CRON_SESSION", "HERMES_YOLO_MODE", "HERMES_GATEWAY_SESSION", "HERMES_EXEC_ASK"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("HERMES_INTERACTIVE", "1")
    monkeypatch.setattr(mod, "_YOLO_MODE_FROZEN", False)
    monkeypatch.setattr(approval_context, "_get_approval_config", lambda: {"mode": "manual", "timeout": 60})
    hooks = []
    monkeypatch.setattr(approval_context, "_fire_approval_hook", lambda name, **kw: hooks.append((name, kw)))
    return hooks


def test_cli_callback_failure_reports_undelivered_prompt_not_user_deny(cli_session):
    """The CLI residual of #22992: a prompt that never reached a human (the approval callback
    raised) is 'cancelled' with its cause, not 'User denied this command'."""
    def broken_callback(command, description, **kwargs):
        raise TypeError("callback signature mismatch")

    result = mod.check_all_command_guards("rm -rf .git", "local", approval_callback=broken_callback)
    _assert_withdrawn(result, "the approval callback failed: TypeError")
    assert "user denied" not in result["message"].lower()
    posts = [kw for name, kw in cli_session if name == "post_approval_response"]
    assert posts[-1]["choice"] == "cancelled"


def test_withdrawn_reason_names_a_plain_cause_as_a_withdrawal_not_a_refusal():
    """A cause with no delivery failure reads as a withdrawal the user did not answer."""
    from tools.approval_gateway_wait import withdrawn_reason

    assert withdrawn_reason("Stop requested") == "approval was withdrawn before the user answered (Stop requested)"


def test_withdrawn_reason_returns_the_never_shown_text_unchanged():
    """A never-shown cause already names its delivery failure, so it passes through untouched."""
    from tools.approval_gateway_wait import withdrawn_reason

    never_shown = "approval was never shown to Matt (delivery failed: send_path_degraded); withdrawn (Stop requested)"
    assert withdrawn_reason(never_shown) == never_shown
