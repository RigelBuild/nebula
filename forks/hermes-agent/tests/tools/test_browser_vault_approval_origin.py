import contextlib
import json
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from tools import browser_vault_approval as approval
from tools import browser_vault_tool as vault


@pytest.fixture
def page(monkeypatch):
    state = SimpleNamespace(origin="https://x.accounts.rigel.build", resolved=[])
    meta = SimpleNamespace(id="login", kind="login", allowed_origins=["https://accounts.rigel.build"],
                           origin="https://accounts.rigel.build", label="Login")
    backend = MagicMock(needs_unlock=False)
    backend.get_meta.return_value = meta
    monkeypatch.setattr("agent.vault_backends.backend_for_handle", lambda handle: backend)
    monkeypatch.setattr(vault, "_current_page_origin", lambda task: state.origin)
    monkeypatch.setattr(vault, "_bound_page_origin", lambda task, item, kind: state.origin)
    monkeypatch.setattr(vault, "snapshot_refusal", lambda *args: None)
    monkeypatch.setattr(vault, "_fill_bound_page", lambda *args: state.resolved.append(True) or '{"success": true}')
    monkeypatch.setattr(vault, "_fenced_page_op", lambda task, fn: fn())
    return state


def fill(call_id):
    return json.loads(vault._handle_vault({"action": "fill", "handle": "login"}, task_id="task", tool_call_id=call_id))


def _tool_result_json(result):
    prefix = '<untrusted_tool_result source="browser_vault">'
    if result.startswith(prefix):
        result = result.split("\n\n", 1)[1].removesuffix("\n</untrusted_tool_result>")
    return json.loads(result)


APPROVAL_PATHS = ["sequential", "concurrent", "invoke", "direct"]


def _run_path(path, args, call_id):
    if path == "direct":
        import model_tools
        return model_tools.handle_function_call("browser_vault", args, "task", tool_call_id=call_id)
    from agent import agent_runtime_helpers
    from tests.agent.test_tool_call_guardrail_runtime import _make_agent, _mock_tool_call

    agent = _make_agent("browser_vault")
    if path == "invoke":
        return agent_runtime_helpers.invoke_tool(agent, "browser_vault", args, "task", tool_call_id=call_id,
                                                 skip_tool_execution_middleware=True)
    call = _mock_tool_call("browser_vault", json.dumps(args), call_id)
    messages = []
    getattr(agent, "_execute_tool_calls_" + path)(SimpleNamespace(content="", tool_calls=[call]), messages, "task")
    return messages[-1]["content"]


@pytest.fixture
def approval_hook(monkeypatch):
    """Records each hook call and whether its approval record existed at that moment."""
    from tools import browser_session

    state = SimpleNamespace(block=None, args=[], recorded=[])

    def hook(name, args, **kwargs):
        state.args.append(dict(args))
        state.recorded.append((kwargs["tool_call_id"], kwargs["task_id"]) in approval._records)
        return state.block, None

    monkeypatch.setattr(browser_session, "run_fenced", lambda session, fn: fn())
    monkeypatch.setattr("hermes_cli.plugins._dispatch_pre_tool_call_hooks", hook)
    return state


def test_record_is_single_use(page):
    approval.record("one", "task", page.origin, handle="login")
    assert fill("one")["success"]
    assert not fill("one")["success"]
    assert len(page.resolved) == 1


@pytest.mark.parametrize("call_id,origin", [(None, "https://x.accounts.rigel.build"), ("missing", None),
                                           ("no-tab", None)])
def test_missing_binding_refuses(page, call_id, origin):
    if call_id == "no-tab":
        approval.record(call_id, "task", origin, handle="login")
    assert fill(call_id)["error_type"] == "approval_origin_missing"
    assert not page.resolved


def test_changed_subdomain_refuses_before_resolution(page):
    approval.record("changed", "task", page.origin, handle="login")
    page.origin = "https://y.accounts.rigel.build"
    assert not fill("changed")["success"]
    assert not page.resolved


def test_discard_allows_reused_call_id():
    approval.discard("cancelled", "task")
    approval.record("cancelled", "task", "https://example.test")
    assert approval.take("cancelled", "task") == ("https://example.test", "browser", "")


def test_preview_subdomain_refuses_before_resolution(page):
    approval.record("preview", "task", page.origin, "preview", "login")
    result = json.loads(vault._browser_vault_fill_from_tool("login", "task", "preview", target="preview"))
    assert not result["success"]
    assert not page.resolved


def test_direct_dispatch_navigation_and_skip_hook(page, monkeypatch):
    import model_tools
    from tools import browser_session

    monkeypatch.setattr(browser_session, "run_fenced", lambda session, fn: fn())
    monkeypatch.setattr("hermes_cli.plugins._dispatch_pre_tool_call_hooks",
                        lambda *args, **kwargs: (setattr(page, "origin", "https://y.accounts.rigel.build") or None, None))
    args = {"action": "fill", "handle": "login"}
    result = json.loads(model_tools.handle_function_call("browser_vault", args, "task", tool_call_id="direct"))
    assert not result["success"]
    assert not page.resolved
    approval.record("skip", "task", "https://x.accounts.rigel.build", handle="login")
    result = json.loads(model_tools.handle_function_call("browser_vault", args, "task", tool_call_id="skip",
                                                         skip_pre_tool_call_hook=True))
    assert not result["success"]
    assert not page.resolved


def test_bridge_dispatch_uses_underlying_fill(page, monkeypatch):
    from tests.agent.test_tool_call_guardrail_runtime import _make_agent, _mock_tool_call
    from tools import browser_session

    page.origin = "https://accounts.rigel.build"
    agent = _make_agent("browser_vault", "tool_call")
    monkeypatch.setattr("agent.tool_executor._tool_search_scoped_names", lambda _agent: frozenset({"browser_vault"}))
    seen = []
    monkeypatch.setattr(browser_session, "run_fenced", lambda session, fn: fn())
    monkeypatch.setattr("hermes_cli.plugins._dispatch_pre_tool_call_hooks",
                        lambda name, args, **kwargs: (seen.append((name, dict(args))) or None, None))
    call = _mock_tool_call("tool_call", json.dumps({"name": "browser_vault", "arguments": {
        "action": "fill", "handle": "login"}}), "bridge")
    messages = []
    agent._execute_tool_calls_sequential(SimpleNamespace(content="", tool_calls=[call]), messages, "task")
    assert seen == [("browser_vault", {"action": "fill", "handle": "login", "target": "browser"})]
    assert _tool_result_json(messages[-1]["content"])["success"]
    assert len(page.resolved) == 1


def test_blocked_and_unfinished_discard_records(page, monkeypatch):
    from agent import tool_executor as executor

    agent = SimpleNamespace(_interrupt_requested=False)
    monkeypatch.setattr(executor, "_emit_terminal_post_tool_call", lambda *args, **kwargs: None)
    ref = executor._ToolCallRef("browser_vault", {"action": "fill"}, "task", "blocked", [])
    approval.record("blocked", "task", page.origin)
    executor._blocked_tool_result(agent, ref, block_body={"error": "denied"},
                                  block_error_type="plugin_block", guardrail_decision=None)
    assert approval.take("blocked", "task") is None
    approval.record("timeout", "task", page.origin)
    ref.call_id = "timeout"
    executor._unfinished_tool_result(agent, ref, timed_out=True, timeout_s=1)
    assert approval.take("timeout", "task") is None


def test_record_stays_out_of_hook_args_schema_and_logs(page, monkeypatch, caplog):
    import model_tools
    from tools import browser_session
    import logging
    caplog.set_level(logging.DEBUG)

    seen = []
    monkeypatch.setattr(browser_session, "run_fenced", lambda session, fn: fn())
    monkeypatch.setattr("hermes_cli.plugins._dispatch_pre_tool_call_hooks",
                        lambda name, args, **kwargs: (seen.append(dict(args)) or None, None))
    args = {"action": "fill", "handle": "login"}
    model_tools.handle_function_call("browser_vault", args, "task", tool_call_id="private")
    assert seen == [{**args, "target": "browser"}]
    assert page.origin not in json.dumps(vault.BROWSER_VAULT_SCHEMA)
    assert page.origin not in caplog.text


@pytest.mark.parametrize("preview_origin,managed_origin,expected", [
    ("https://wrong.example", "https://accounts.rigel.build", False),
    ("https://accounts.rigel.build", "https://wrong.example", True),
    ("https://x.accounts.rigel.build", "https://accounts.rigel.build", False),
])
def test_preview_uses_its_own_origin(monkeypatch, preview_origin, managed_origin, expected):
    from tests.tools.test_browser_vault_preview import PreviewWindow
    from tests.tools.conftest import dispatch_vault

    window = PreviewWindow(preview_origin)
    meta = SimpleNamespace(id="login", kind="login", allowed_origins=["https://accounts.rigel.build"],
                           origin="https://accounts.rigel.build", label="Login")
    backend = MagicMock(needs_unlock=False)
    backend.get_meta.return_value = meta
    resolved = []
    monkeypatch.setattr("agent.vault_backends.backend_for_handle", lambda handle: backend)
    monkeypatch.setattr(vault, "_ensure_supervisor", lambda task: SimpleNamespace(
        evaluate_runtime=lambda expr: {"ok": True, "result": managed_origin}))
    monkeypatch.setattr(vault, "snapshot_refusal", lambda *args: None)
    monkeypatch.setattr(vault, "_fill_bound_page", lambda *args: resolved.append(True) or '{"success": true}')
    result = json.loads(dispatch_vault({"action": "fill", "handle": "login", "target": "preview"},
                                       task_id="preview-test", preview_callback=window))
    assert result["success"] is expected
    assert bool(resolved) is expected
    if preview_origin.startswith("https://x."):
        assert result["error"] == ("The Desktop preview browser only fills logins on the exact saved site. "
                                   "This page is on a subdomain. Open it in the managed browser and fill it there. "
                                   "Nothing was written.")


@pytest.mark.parametrize("path", ["sequential", "concurrent", "invoke"])
@pytest.mark.parametrize("move", [False, True])
def test_default_preview_target_is_seen_by_hook(monkeypatch, path, move):
    from tests.agent.test_tool_call_guardrail_runtime import _make_agent, _mock_tool_call
    from tests.tools.test_browser_vault_preview import PreviewWindow
    from agent import agent_runtime_helpers

    agent = _make_agent("browser_vault", "drive_preview")
    window = PreviewWindow("https://accounts.rigel.build")
    agent.drive_preview_callback = window
    meta = SimpleNamespace(id="login", kind="login", allowed_origins=["https://accounts.rigel.build"],
                           origin="https://accounts.rigel.build", label="Login")
    backend = MagicMock(needs_unlock=False)
    backend.get_meta.return_value = meta
    resolved, seen = [], []
    monkeypatch.setattr("agent.vault_backends.backend_for_handle", lambda handle: backend)
    monkeypatch.setattr("agent.inline_tool_executors._preview_is_default_vault_target", lambda *args: True)
    monkeypatch.setattr(vault, "snapshot_refusal", lambda *args: None)
    monkeypatch.setattr(vault, "_fill_bound_page", lambda *args: resolved.append(True) or '{"success": true}')

    def hook(name, args, **kwargs):
        seen.append(dict(args))
        if move:
            window.origin = "https://elsewhere.example"
        return None, None

    monkeypatch.setattr("hermes_cli.plugins._dispatch_pre_tool_call_hooks", hook)
    args = {"action": "fill", "handle": "login"}
    if path == "invoke":
        result = agent_runtime_helpers.invoke_tool(agent, "browser_vault", args, "preview-task",
                                                   tool_call_id="preview-invoke", skip_tool_execution_middleware=True)
    else:
        call = _mock_tool_call("browser_vault", json.dumps(args), "preview-" + path)
        message = SimpleNamespace(content="", tool_calls=[call])
        messages = []
        execute = getattr(agent, "_execute_tool_calls_" + path)
        execute(message, messages, "preview-task")
        result = messages[-1]["content"]
    assert seen[0]["target"] == "preview"
    result = _tool_result_json(result)
    assert result["success"] is not move
    if move:
        assert result["error_type"] == "origin_mismatch"
    assert bool(resolved) is not move


@pytest.mark.parametrize("grant", ["session", "permanent"])
def test_fresh_rule_key_is_not_covered_by_saved_origin_grant(page, monkeypatch, tmp_path, grant):
    import model_tools
    from tools import approval as gate, approval_context, browser_session
    from hermes_constants import set_hermes_home_override, reset_hermes_home_override

    token = set_hermes_home_override(tmp_path)
    monkeypatch.setattr(gate, "_permanent_approved", set(gate._permanent_approved))
    monkeypatch.setattr(gate, "_permanent_approved_by_home",
                        {key: set(value) for key, value in gate._permanent_approved_by_home.items()})
    monkeypatch.setattr(gate, "_permanent_baseline_by_home",
                        {key: set(value) for key, value in gate._permanent_baseline_by_home.items()})
    session = "origin-approval-test-" + grant
    key = "plugin_rule:nemo-secret:browser-origin:https://accounts.rigel.build"
    seen = []
    try:
        monkeypatch.setattr(browser_session, "run_fenced", lambda session, fn: fn())
        monkeypatch.setattr(gate, "get_current_session_key", lambda default="default": session)
        monkeypatch.setattr(gate, "_yolo_active", lambda: False)
        monkeypatch.setattr(approval_context, "_get_approval_mode", lambda: "manual")
        monkeypatch.setattr(gate, "_presence", lambda cb=None: (None, False, True, False))
        monkeypatch.setattr(gate, "_present_with_selected_transport", lambda **kwargs: None)
        monkeypatch.setattr(gate, "_gateway_notify_cb", lambda key: lambda *args: None)
        monkeypatch.setattr(gate, "_await_gateway_decision", lambda *args, **kwargs:
                            seen.append(kwargs) or {"choice": "always", "resolved": True})
        if grant == "session":
            gate.approve_session(session, key)
        else:
            gate.approve_permanent(key)

        def hook(name, args, **kwargs):
            from uuid import uuid4
            result = gate.request_tool_approval(name, "subdomain", rule_key=uuid4().hex, args=args)
            return (None if result["approved"] else "denied"), None

        monkeypatch.setattr("hermes_cli.plugins._dispatch_pre_tool_call_hooks", hook)
        args = {"action": "fill", "handle": "login"}
        for call_id in ("gate-one", "gate-two"):
            result = json.loads(model_tools.handle_function_call("browser_vault", args, "task", tool_call_id=call_id))
            assert result["success"]
        assert len(seen) == 2
    finally:
        gate.clear_session(session)
        reset_hermes_home_override(token)


@pytest.mark.parametrize("initial,changed", [("browser", "preview"), ("preview", "browser")])
def test_hook_cannot_change_browser_target(monkeypatch, initial, changed):
    from agent import agent_runtime_helpers
    from tests.agent.test_tool_call_guardrail_runtime import _make_agent
    from tests.tools.test_browser_vault_preview import PreviewWindow
    from tools import browser_session

    agent = _make_agent("browser_vault", "drive_preview")
    agent.drive_preview_callback = PreviewWindow("https://accounts.rigel.build")
    meta = SimpleNamespace(id="login", kind="login", allowed_origins=["https://accounts.rigel.build"],
                           origin="https://accounts.rigel.build", label="Login")
    backend = MagicMock(needs_unlock=False)
    backend.get_meta.return_value = meta
    resolved = []
    monkeypatch.setattr("agent.vault_backends.backend_for_handle", lambda handle: backend)
    monkeypatch.setattr(browser_session, "run_fenced", lambda session, fn: fn())
    monkeypatch.setattr(vault, "_fenced_page_op", lambda task, fn: fn())
    monkeypatch.setattr(vault, "_focus_bound_origin", lambda *args: None)
    monkeypatch.setattr(vault, "_eval_js", lambda task, expr: {"success": True, "result": "https://accounts.rigel.build"}
                        if vault._page_backend(task) is None else
                        vault._page_eval(vault._page_backend(task), task, expr, secret=False))
    monkeypatch.setattr(vault, "_fill_bound_page", lambda *args: resolved.append(True))
    monkeypatch.setattr("hermes_cli.plugins._dispatch_pre_tool_call_hooks",
                        lambda name, args, **kwargs: (None, {**args, "target": changed}))
    result = json.loads(agent_runtime_helpers.invoke_tool(
        agent, "browser_vault", {"action": "fill", "handle": "login", "target": initial}, "target-task",
        tool_call_id="swap-" + initial, skip_tool_execution_middleware=True))
    assert result["error_type"] == "approval_target_mismatch"
    assert not resolved


def test_unknown_target_refuses(page, monkeypatch):
    import model_tools
    from tools import browser_session

    monkeypatch.setattr(browser_session, "run_fenced", lambda session, fn: fn())
    monkeypatch.setattr("hermes_cli.plugins._dispatch_pre_tool_call_hooks", lambda *args, **kwargs: (None, None))
    result = json.loads(model_tools.handle_function_call("browser_vault", {
        "action": "fill", "handle": "login", "target": "unknown"}, "task", tool_call_id="unknown"))
    assert result["error_type"] == "invalid_target"
    assert not page.resolved


def test_hook_changed_handle_rechecks_saved_origin(page, monkeypatch):
    import model_tools
    from tools import browser_session

    original = vault._bound_page_origin

    def bound(task, meta, kind):
        if meta.id == "other":
            return {"success": False, "error_type": "origin_mismatch"}
        return original(task, meta, kind)

    other = SimpleNamespace(id="other", kind="login", allowed_origins=["https://other.example"],
                            origin="https://other.example", label="Other")
    backend = MagicMock(needs_unlock=False)
    backend.get_meta.side_effect = lambda handle: other if handle == "other" else SimpleNamespace(
        id="login", kind="login", allowed_origins=["https://accounts.rigel.build"],
        origin="https://accounts.rigel.build", label="Login")
    monkeypatch.setattr("agent.vault_backends.backend_for_handle", lambda handle: backend)
    monkeypatch.setattr(vault, "_bound_page_origin", bound)
    monkeypatch.setattr(browser_session, "run_fenced", lambda session, fn: fn())
    monkeypatch.setattr("hermes_cli.plugins._dispatch_pre_tool_call_hooks",
                        lambda name, args, **kwargs: (None, {**args, "handle": "other"}))
    result = json.loads(model_tools.handle_function_call("browser_vault", {"action": "fill", "handle": "login"},
                                                         "task", tool_call_id="changed-handle-real"))
    assert result["error_type"] == "approval_item_mismatch"
    assert not page.resolved


def test_two_saved_sites_cannot_switch_from_preview_to_managed(monkeypatch):
    from agent import agent_runtime_helpers
    from tests.agent.test_tool_call_guardrail_runtime import _make_agent
    from tests.tools.test_browser_vault_preview import PreviewWindow
    from tools import browser_session

    agent = _make_agent("browser_vault", "drive_preview")
    agent.drive_preview_callback = PreviewWindow("https://second.example")
    meta = SimpleNamespace(id="login", kind="login", allowed_origins=["https://first.example", "https://second.example"],
                           origin="https://first.example", label="Login")
    backend = MagicMock(needs_unlock=False)
    backend.get_meta.return_value = meta
    resolved, observed = [], []
    monkeypatch.setattr("agent.vault_backends.backend_for_handle", lambda handle: backend)
    monkeypatch.setattr(browser_session, "run_fenced", lambda session, fn: fn())
    monkeypatch.setattr(vault, "_fenced_page_op", lambda task, fn: fn())
    monkeypatch.setattr(vault, "_ensure_supervisor", lambda task: SimpleNamespace(
        evaluate_runtime=lambda expr: {"ok": True, "result": "https://first.example"}))
    monkeypatch.setattr(vault, "_fill_bound_page", lambda *args: resolved.append(True))

    def hook(name, args, **kwargs):
        with approval._lock:
            observed.append(approval._records.get((kwargs["tool_call_id"], kwargs["task_id"])))
        return None, {**args, "target": "browser"}

    monkeypatch.setattr("hermes_cli.plugins._dispatch_pre_tool_call_hooks", hook)
    result = json.loads(agent_runtime_helpers.invoke_tool(
        agent, "browser_vault", {"action": "fill", "handle": "login", "target": "preview"}, "two-sites",
        tool_call_id="two-sites", skip_tool_execution_middleware=True))
    assert observed == [("https://second.example", "preview", "login")]
    assert result["error_type"] == "approval_target_mismatch"
    assert not resolved


@pytest.mark.parametrize("path", ["sequential", "concurrent"])
def test_managed_exact_origin_with_allowing_hook(page, monkeypatch, path):
    from tests.agent.test_tool_call_guardrail_runtime import _make_agent, _mock_tool_call
    from tools import browser_session

    page.origin = "https://accounts.rigel.build"
    agent = _make_agent("browser_vault")
    seen = []
    monkeypatch.setattr(browser_session, "run_fenced", lambda session, fn: fn())
    monkeypatch.setattr("hermes_cli.plugins._dispatch_pre_tool_call_hooks",
                        lambda name, args, **kwargs: (seen.append(dict(args)) or None, None))
    call = _mock_tool_call("browser_vault", json.dumps({"action": "fill", "handle": "login"}), "managed-" + path)
    messages = []
    getattr(agent, "_execute_tool_calls_" + path)(SimpleNamespace(content="", tool_calls=[call]), messages, "task")
    assert json.loads(messages[-1]["content"])["success"]
    assert seen[0]["target"] == "browser"
    assert len(page.resolved) == 1


@pytest.mark.parametrize("path", ["sequential", "concurrent", "invoke"])
def test_managed_default_target_reaches_hook(page, monkeypatch, path):
    from tests.agent.test_tool_call_guardrail_runtime import _make_agent, _mock_tool_call
    from agent import agent_runtime_helpers
    from tools import browser_session

    page.origin = "https://accounts.rigel.build"
    agent = _make_agent("browser_vault")
    seen = []
    monkeypatch.setattr(browser_session, "run_fenced", lambda session, fn: fn())
    monkeypatch.setattr("hermes_cli.plugins._dispatch_pre_tool_call_hooks",
                        lambda name, args, **kwargs: (seen.append(dict(args)) or None, None))
    args = {"action": "fill", "handle": "login"}
    if path == "invoke":
        raw = agent_runtime_helpers.invoke_tool(agent, "browser_vault", args, "task",
                                                 tool_call_id="managed-invoke", skip_tool_execution_middleware=True)
    else:
        call = _mock_tool_call("browser_vault", json.dumps(args), "managed-target-" + path)
        messages = []
        getattr(agent, "_execute_tool_calls_" + path)(SimpleNamespace(content="", tool_calls=[call]), messages, "task")
        raw = messages[-1]["content"]
    assert seen[0]["target"] == "browser"
    assert json.loads(raw)["success"]


def test_locked_backend_requires_explicit_unlock(page, monkeypatch):
    backend = MagicMock(needs_unlock=True)
    backend.is_unlocked.return_value = False
    monkeypatch.setattr("agent.vault_backends.backend_for_handle", lambda handle: backend)
    prompt = MagicMock()
    monkeypatch.setattr(vault, "browser_vault_unlock", prompt)
    approval.record("locked", "task", page.origin, handle="login")
    result = fill("locked")
    assert result["error_type"] == "unlock_required"
    assert approval.take("locked", "task") is None
    prompt.assert_not_called()
    backend.resolve_password.assert_not_called()
    backend.resolve_secret.assert_not_called()


def test_hook_changed_handle_on_same_site_refuses(page, monkeypatch):
    import model_tools
    from tools import browser_session

    monkeypatch.setattr(browser_session, "run_fenced", lambda session, fn: fn())
    monkeypatch.setattr("hermes_cli.plugins._dispatch_pre_tool_call_hooks",
                        lambda name, args, **kwargs: (None, {**args, "handle": "other"}))
    result = json.loads(model_tools.handle_function_call("browser_vault", {"action": "fill", "handle": "login"},
                                                         "task", tool_call_id="same-site-swap"))
    assert result["error_type"] == "approval_item_mismatch"
    assert not page.resolved


@pytest.mark.parametrize("target", [None, ""])
def test_blank_target_reaches_direct_hook_as_browser(page, monkeypatch, target):
    import model_tools
    from tools import browser_session

    seen = []
    monkeypatch.setattr(browser_session, "run_fenced", lambda session, fn: fn())
    monkeypatch.setattr("hermes_cli.plugins._dispatch_pre_tool_call_hooks",
                        lambda name, args, **kwargs: (seen.append(dict(args)) or None, None))
    result = json.loads(model_tools.handle_function_call("browser_vault", {
        "action": "fill", "handle": "login", "target": target}, "task", tool_call_id="blank-target"))
    assert seen[0]["target"] == "browser"
    assert result["success"]


@pytest.mark.parametrize("path", ["sequential", "concurrent", "invoke"])
@pytest.mark.parametrize("target", [None, ""])
def test_blank_target_reaches_agent_hook_as_browser(page, approval_hook, path, target):
    result = _tool_result_json(_run_path(path, {"action": "fill", "handle": "login", "target": target},
                                         f"blank-{path}"))
    assert [args["target"] for args in approval_hook.args] == ["browser"]
    assert result["success"]


@pytest.mark.parametrize("path", APPROVAL_PATHS)
def test_locked_vault_refuses_before_hook(page, monkeypatch, approval_hook, path):
    backend = MagicMock(needs_unlock=True)
    backend.name = "bitwarden"
    backend.is_unlocked.return_value = False
    monkeypatch.setattr("agent.vault_backends.backend_for_handle", lambda handle: backend)
    prompt = MagicMock()
    monkeypatch.setattr(vault, "browser_vault_unlock", prompt)
    call_id = f"locked-{path}"
    result = _tool_result_json(_run_path(path, {"action": "fill", "handle": "login"}, call_id))
    assert result["error_type"] == "unlock_required"
    assert "backend=bitwarden" in result["error"]
    assert approval_hook.args == []
    assert (call_id, "task") not in approval._records
    prompt.assert_not_called()
    backend.get_meta.assert_not_called()


@pytest.mark.parametrize("path", APPROVAL_PATHS)
@pytest.mark.parametrize("action,unlocked", [("fill", True), ("unlock", False)])
def test_unlocked_fill_and_other_actions_still_reach_hook(page, monkeypatch, approval_hook, path, action, unlocked):
    backend = MagicMock(needs_unlock=True)
    backend.is_unlocked.return_value = unlocked
    monkeypatch.setattr("agent.vault_backends.backend_for_handle", lambda handle: backend)
    approval_hook.block = "denied"
    result = _tool_result_json(_run_path(path, {"action": action, "handle": "login"}, f"{action}-{path}"))
    assert result["error"] == "denied"
    assert len(approval_hook.args) == 1


@pytest.mark.parametrize("path", APPROVAL_PATHS)
@pytest.mark.parametrize("refusal", ["hook", "target"])
def test_refusal_leaves_no_record(page, approval_hook, path, refusal):
    approval_hook.block = "denied" if refusal == "hook" else None
    args = {"action": "fill", "handle": "login", "target": "browser" if refusal == "hook" else "unknown"}
    call_id = f"refused-{refusal}-{path}"
    result = _tool_result_json(_run_path(path, args, call_id))
    assert result["error"]
    assert approval_hook.recorded == [True]
    assert (call_id, "task") not in approval._records
    assert not page.resolved


@pytest.mark.parametrize("path", APPROVAL_PATHS)
def test_exception_leaves_no_record(page, monkeypatch, approval_hook, path):
    failing = MagicMock(side_effect=RuntimeError("fill crashed"))
    monkeypatch.setattr(vault, "_browser_vault_fill_from_tool", failing)
    call_id = f"raised-{path}"
    with contextlib.suppress(RuntimeError):
        _run_path(path, {"action": "fill", "handle": "login"}, call_id)
    failing.assert_called_once()
    assert approval_hook.recorded == [True]
    assert (call_id, "task") not in approval._records


@pytest.mark.parametrize("path", APPROVAL_PATHS)
def test_successful_fill_consumes_record_once(page, monkeypatch, approval_hook, path):
    take, taken = approval.take, []
    monkeypatch.setattr(approval, "take", lambda *key: taken.append(take(*key)) or taken[-1])
    call_id = f"consumed-{path}"
    assert _tool_result_json(_run_path(path, {"action": "fill", "handle": "login"}, call_id))["success"]
    assert taken == [(page.origin, "browser", "login")]
    assert (call_id, "task") not in approval._records
    assert len(page.resolved) == 1


def test_abandoned_sequential_call_discards_record(page, monkeypatch):
    from agent import tool_executor as executor

    monkeypatch.setattr(executor, "_emit_terminal_post_tool_call", lambda *args, **kwargs: None)
    ref = executor._ToolCallRef("browser_vault", {"action": "fill"}, "task", "abandoned", [])
    approval.record("abandoned", "task", page.origin)
    executor._abandoned_sequential_result(SimpleNamespace(), ref, "timed out", executor._ToolTimeoutResult,
                                          status="timeout", error_type="tool_timeout", error_message="timed out")
    assert ("abandoned", "task") not in approval._records


def test_peek_leaves_record_for_take():
    approval.record("peeked", "task", "https://example.test", "preview", "login")
    expected = ("https://example.test", "preview", "login")
    assert approval.peek("peeked", "task") == expected
    assert approval.peek("peeked", "task") == expected
    assert approval.take("peeked", "task") == expected
    assert approval.peek("peeked", "task") is None


@pytest.mark.parametrize("call_id", [None, "never-recorded", "peek-no-tab"])
def test_peek_without_recorded_origin_returns_none(call_id):
    if call_id == "peek-no-tab":
        approval.record(call_id, "task", None)
    assert approval.peek(call_id, "task") is None
    approval.discard(call_id, "task")


@pytest.mark.parametrize("path", APPROVAL_PATHS)
def test_pre_tool_call_hook_can_peek_recorded_origin(page, monkeypatch, path):
    from hermes_cli import plugins
    from tools import browser_session

    seen = []

    def guard(*, tool_name, tool_call_id, task_id, **kwargs):
        seen.append((tool_name, tool_call_id, approval.peek(tool_call_id, task_id)))

    # The real dispatcher runs, so this covers the IDs a plugin callback actually receives.
    manager = plugins.PluginManager()
    manager._discovered = True
    manager._hooks["pre_tool_call"] = [guard]
    monkeypatch.setattr(plugins, "_plugin_manager", manager)
    monkeypatch.setattr(browser_session, "run_fenced", lambda session, fn: fn())
    call_id = f"peek-{path}"
    result = _tool_result_json(_run_path(path, {"action": "fill", "handle": "login"}, call_id))
    assert seen == [("browser_vault", call_id, (page.origin, "browser", "login"))]
    assert result["success"]
    assert len(page.resolved) == 1


def test_approved_fill_refuses_subdomain_navigation_before_inspection(monkeypatch):
    import shutil
    import subprocess

    assert shutil.which("node"), "node is required to run the generated fill script"

    state = SimpleNamespace(origin="https://accounts.rigel.build", writes=[])
    meta = SimpleNamespace(id="login", kind="login", allowed_origins=[state.origin],
                           origin=state.origin, label="Login", identifier="")
    backend = MagicMock(needs_unlock=False)
    backend.get_meta.return_value = meta
    backend.resolve_password.return_value = "synthetic-password"
    monkeypatch.setattr("agent.vault_backends.backend_for_handle", lambda handle: backend)
    monkeypatch.setattr(vault, "snapshot_refusal", lambda *args: None)
    monkeypatch.setattr(vault, "_focus_bound_origin", lambda *args: None)
    monkeypatch.setattr(vault, "_fenced_page_op", lambda task, fn: fn())

    def inspect(task, expression):
        if expression == "window.location.href":
            return {"success": True, "result": state.origin}
        state.origin = "https://x.accounts.rigel.build"
        return {"success": True, "result": json.dumps([
            {"index": 0, "formIndex": 0, "type": "password", "autocomplete": "current-password"}])}

    def execute(task, expression):
        script = """
let writes = 0;
globalThis.window = {location: {origin: 'https://x.accounts.rigel.build'}};
globalThis.document = {querySelectorAll: () => [{type: 'password', tagName: 'INPUT', focus() {}, dispatchEvent() {}, removeAttribute() {}}]};
globalThis.HTMLInputElement = function() {};
Object.defineProperty(HTMLInputElement.prototype, 'value', {set() { writes++; }});
globalThis.InputEvent = function() {};
globalThis.Event = function() {};
const result = eval(process.argv[1]);
console.log(JSON.stringify({result, writes}));
"""
        completed = subprocess.run(["node", "-e", script, expression], capture_output=True, text=True, check=True, timeout=10)
        outcome = json.loads(completed.stdout)
        state.writes.append(outcome["writes"])
        return {"success": True, "result": outcome["result"]}

    monkeypatch.setattr(vault, "_eval_js", inspect)
    monkeypatch.setattr(vault, "_eval_js_secret", execute)
    approval.record("inspection-navigation", "task", state.origin, handle="login")
    result = fill("inspection-navigation")
    assert state.writes == [0]
    assert result["error_type"] == "origin_changed"
