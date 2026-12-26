"""Tests for the operator-customizable smart-approval policy.

``approvals.smart_policy`` (config.yaml) lets operators append their own
rules to the smart-approval guardian's system prompt. Security invariants
under test:

  1. An empty/missing policy adds the no-policy escalation rule and nothing else.
  2. A non-empty policy appears in the SYSTEM message sent to call_llm
     (the trusted channel), under a clearly delimited section.
  3. The policy text NEVER appears in the user message — the user message
     carries the untrusted command text, and mixing trusted operator rules
     into that channel would dilute the guard's trust boundary.

Inspired by ChatGPT Work's customizable auto-review guardian policy.
"""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3:forks/hermes-agent/tests/tools/test_smart_approval_policy.py
from tools.approval_smart import _NO_POLICY_RULE, _get_smart_policy, _smart_approve
=======
from approval.smart import _get_smart_policy, _smart_approve
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5:forks/hermes-agent/tests/approval/test_smart_approval_policy.py

POLICY_TEXT = "Always ESCALATE commands that modify anything under /etc."


def _make_response(answer: str):
    """Build a mock LLM response with the given one-word answer."""
    mock_response = MagicMock()
    mock_response.choices = [MagicMock()]
    mock_response.choices[0].message.content = answer
    return mock_response


def _messages_from(mock_call_llm):
    """Extract the messages list passed to call_llm."""
    call_args = mock_call_llm.call_args
    return call_args.kwargs.get("messages") or call_args[1].get("messages", [])


class TestGetSmartPolicy(unittest.TestCase):
    """Unit tests for the config reader."""

    @patch("approval.context._get_approval_config")
    def test_policy_text_is_stripped(self, mock_cfg):
        mock_cfg.return_value = {"smart_policy": f"  {POLICY_TEXT}\n"}
        assert _get_smart_policy() == POLICY_TEXT


class TestSmartApprovePolicyInjection(unittest.TestCase):
    """Verify how the operator policy is (and is not) wired into the prompts.

    Follows the mocking pattern of test_smart_approval_injection.py:
    ``call_llm`` is patched at its source module (``agent.auxiliary_client``)
    because _smart_approve imports it lazily inside the function.  The
    config read is isolated by patching ``approval.context._get_approval_config``
    so tests never touch a real config.yaml.
    """

    @patch("approval.context._get_approval_config")
    @patch("agent.auxiliary_client.call_llm")
    def test_missing_and_empty_policy_give_the_same_prompts(self, mock_call_llm, mock_cfg):
        """Missing and empty keys produce byte-identical prompts, including the no-policy fallback."""
        mock_call_llm.return_value = _make_response("ESCALATE")

        mock_cfg.return_value = {}  # key missing entirely
        _smart_approve("rm -rf /tmp/x", "recursive delete")
        messages_missing = _messages_from(mock_call_llm)

        mock_cfg.return_value = {"smart_policy": ""}  # key present, empty
        _smart_approve("rm -rf /tmp/x", "recursive delete")
        messages_empty = _messages_from(mock_call_llm)

        import re

        def _unnonced(messages):
            return [{**m, "content": re.sub(r'nonce="[0-9a-f]+"', 'nonce="N"', m["content"])} for m in messages]

        assert messages_missing[0] == messages_empty[0], "the system prompt must stay byte-identical"
        assert _unnonced(messages_missing) == _unnonced(messages_empty)
        sys_content = messages_missing[0]["content"]
        assert "Additional policy rules from the operator" not in sys_content
        assert _NO_POLICY_RULE in messages_missing[0]["content"]
        assert _NO_POLICY_RULE not in messages_missing[1]["content"]


    @patch("tools.approval_context._get_approval_config")
    @patch("agent.auxiliary_client.call_llm")
    def test_no_policy_rule_is_system_only_for_missing_empty_or_whitespace_policy(
        self, mock_call_llm, mock_cfg
    ):
        """Every empty policy representation gets the fallback only in the trusted system channel."""
        mock_call_llm.return_value = _make_response("ESCALATE")

        with patch.dict("os.environ", {"HERMES_APPROVAL_POLICY_FILE": ""}):
            for config in ({}, {"smart_policy": ""}, {"smart_policy": " \n\t "}):
                mock_cfg.return_value = config
                _smart_approve("sudo echo hi", "sudo command")
                messages = _messages_from(mock_call_llm)
                assert _NO_POLICY_RULE in messages[0]["content"]
                assert _NO_POLICY_RULE not in messages[1]["content"]

    @patch("tools.approval_context._get_approval_config")
    @patch("agent.auxiliary_client.call_llm")
    def test_missing_policy_file_uses_no_policy_rule(self, mock_call_llm, mock_cfg):
        """A configured but missing policy file leaves the no-policy fallback in the system prompt."""
        mock_call_llm.return_value = _make_response("ESCALATE")
        mock_cfg.return_value = {"smart_policy": POLICY_TEXT}

        with tempfile.TemporaryDirectory() as temp_dir:
            missing_policy = Path(temp_dir) / "missing-policy.md"
            with (
                patch("tools.approval_review_context._writable_roots", return_value=()),
                patch("tools.approval_review_context._chain_problem", return_value=("", "")),
                patch.dict("os.environ", {"HERMES_APPROVAL_POLICY_FILE": str(missing_policy)}),
                patch("tools.approval_review_context.logger") as mock_logger,
            ):
                _smart_approve("sudo echo hi", "sudo command")

        messages = _messages_from(mock_call_llm)
        assert POLICY_TEXT in messages[0]["content"]
        assert _NO_POLICY_RULE in messages[0]["content"]
        assert _NO_POLICY_RULE not in messages[1]["content"]
        assert any("Approval policy file unreadable" in str(call) for call in mock_logger.warning.call_args_list)

    @patch("tools.approval_context._get_approval_config")
    @patch("agent.auxiliary_client.call_llm")
    def test_refused_policy_file_uses_no_policy_rule(self, mock_call_llm, mock_cfg):
        """A refused configured file adds the fallback while retaining smart-policy text."""
        mock_call_llm.return_value = _make_response("ESCALATE")
        mock_cfg.return_value = {"smart_policy": POLICY_TEXT}

        with patch("tools.approval_smart._configured_operator_policy_path", return_value="/refused.md"):
            with patch("tools.approval_review_context.approval_policy_path", return_value=""):
                _smart_approve("sudo echo hi", "sudo command")

        messages = _messages_from(mock_call_llm)
        assert POLICY_TEXT in messages[0]["content"]
        assert _NO_POLICY_RULE in messages[0]["content"]
        assert _NO_POLICY_RULE not in messages[1]["content"]

    @patch("tools.approval_context._get_approval_config")
    @patch("agent.auxiliary_client.call_llm")
    def test_loaded_policy_file_omits_no_policy_rule(self, mock_call_llm, mock_cfg):
        """A loaded policy file satisfies the policy requirement alongside smart-policy text."""
        mock_call_llm.return_value = _make_response("ESCALATE")
        mock_cfg.return_value = {"smart_policy": POLICY_TEXT}

        with (
            patch("tools.approval_smart._configured_operator_policy_path", return_value="/loaded.md"),
            patch("tools.approval_smart.load_operator_policy", return_value="File policy text"),
        ):
            _smart_approve("sudo echo hi", "sudo command")

        messages = _messages_from(mock_call_llm)
        assert POLICY_TEXT in messages[0]["content"]
        assert "File policy text" in messages[0]["content"]
        assert _NO_POLICY_RULE not in messages[0]["content"]

    @patch("tools.approval_context._get_approval_config")
    @patch("agent.auxiliary_client.call_llm")
    def test_configured_smart_policy_without_file_omits_no_policy_rule(self, mock_call_llm, mock_cfg):
        """Smart-policy text alone remains unchanged when no policy file is configured."""
        mock_call_llm.return_value = _make_response("ESCALATE")
        mock_cfg.return_value = {"smart_policy": POLICY_TEXT}

        with patch.dict("os.environ", {"HERMES_APPROVAL_POLICY_FILE": ""}):
            _smart_approve("echo hi", "flagged")

        messages = _messages_from(mock_call_llm)
        assert POLICY_TEXT in messages[0]["content"]
        assert _NO_POLICY_RULE not in messages[0]["content"]


    @patch("approval.context._get_approval_config")
    @patch("agent.auxiliary_client.call_llm")
    def test_policy_never_in_user_message(self, mock_call_llm, mock_cfg):
        """The policy is trusted; the user message carries untrusted command
        text.  They must never share a channel."""
        mock_call_llm.return_value = _make_response("ESCALATE")
        mock_cfg.return_value = {"smart_policy": POLICY_TEXT}

        _smart_approve("rm -rf /etc/nginx", "recursive delete")

        messages = _messages_from(mock_call_llm)
        assert messages[1]["role"] == "user"
        user_content = messages[1]["content"]
        assert POLICY_TEXT not in user_content
        assert "Additional policy rules from the operator" not in user_content
        # The command itself must still be there, XML-fenced
        assert "rm -rf /etc/nginx" in user_content
        assert "<command>" in user_content

    @patch("approval.context._get_approval_config")
    @patch("agent.auxiliary_client.call_llm")
    def test_config_read_failure_does_not_break_approval(self, mock_call_llm, mock_cfg):
        """If the config reader itself blows up, _smart_approve fails safe."""
        mock_call_llm.return_value = _make_response("APPROVE")
        mock_cfg.side_effect = RuntimeError("config unreadable")
        # _smart_approve's outer try/except catches this and reports the guardian unavailable
        assert _smart_approve("echo hi", "flagged") == "unavailable"


    @patch("approval.context._get_approval_config")
    @patch("agent.auxiliary_client.call_llm")
    def test_smart_approve_failure_logs_warning_and_is_unavailable(
        self, mock_call_llm, mock_cfg
    ):
        """A failed/blocked guardian call must surface as a WARNING with the
        elapsed time (not a silent DEBUG) — #82846's hang was invisible
        precisely because nothing logged at the failure point."""
        mock_call_llm.side_effect = TimeoutError("stalled provider")
        mock_cfg.return_value = {"mode": "smart"}

<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3:forks/hermes-agent/tests/tools/test_smart_approval_policy.py
        with patch("tools.approval_smart.logger") as mock_logger:
            assert _smart_approve("echo hi", "flagged") == "unavailable"
=======
        with patch("approval.smart.logger") as mock_logger:
            assert _smart_approve("echo hi", "flagged") == "escalate"
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5:forks/hermes-agent/tests/approval/test_smart_approval_policy.py

        assert mock_logger.warning.called
        args, _ = mock_logger.warning.call_args
        assert "Smart approvals: LLM call failed" in args[0]
        assert "TimeoutError" in str(args)


if __name__ == "__main__":
    unittest.main()
