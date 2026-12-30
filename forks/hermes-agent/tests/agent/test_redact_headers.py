"""Header redaction must preserve the syntax consumed by diagnostic tools."""

import json
import shlex
import time

import pytest

from agent.redact import redact_sensitive_text


def test_json_headers_remain_parseable_without_exposing_credentials():
    for name in ("x-api-key", "X-Goog-Api-Key", "apikey", "Cookie", "Set-Cookie"):
        for value in ('abcd="opaque-session-secret-1234567890"; Path=/',
                      's=short"value', "opaque\\session\\credential1234567890"):
            payload = {"headers": {name: value}, "model": "example", "messages": []}
            serialized = json.dumps(payload)
            redacted = redact_sensitive_text(serialized, force=True)
            restored = json.loads(redacted)
            assert restored["headers"][name] != value
            assert "opaque-session-secret" not in restored["headers"][name]
            assert restored["model"] == payload["model"]
            assert restored["messages"] == payload["messages"]
            file_redacted = json.loads(redact_sensitive_text(serialized, force=True, file_read=True, secret_file=True))
            assert file_redacted["headers"][name].startswith("«redacted")
            assert redact_sensitive_text(serialized, force=True, code_file=True) == serialized
        if "cookie" not in name.lower():  # a slash-led opaque key is a credential, not a path
            slash_key = json.dumps({name: "/abcdef0123456789abcdef0123456789"})
            assert "0123456789abcdef0123" not in redact_sensitive_text(slash_key, force=True)
        vendor_key = json.dumps({name: "ghp_" + "A1b2C3d4" * 5})
        assert "«redacted:ghp_" in redact_sensitive_text(vendor_key, force=True, file_read=True, secret_file=True)


def test_raw_headers_mask_all_values_without_consuming_shell_or_next_line():
    value = "sid=opaque-session-secret-1234567890; second=another-credential"
    for name in ("Cookie", "sEt-CoOkIe", "x-api-key"):
        raw = f"{name}: {value}\nX-Trace: unchanged"
        assert redact_sensitive_text(raw, force=True) == f"{name}: ***\nX-Trace: unchanged"
        for flag in ("-H", "--header"):
            for quote in ("'", '"'):
                command = f"curl {flag} {quote}{name}: {value}{quote} https://example.com/path"
                output = redact_sensitive_text(command, force=True)
                assert shlex.split(output) == ["curl", flag, f"{name}: ***", "https://example.com/path"]
    for benign in ("the cookie: is a browser feature", 'Cookie.set("name", value)'):
        assert redact_sensitive_text(benign, force=True) == benign


<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
def test_curl_cookie_options_and_csrf_headers_are_masked():
    for command in (
        "curl -b 'a=opaque-cookie-secret' https://example.com",
        "curl --cookie 'a=opaque-cookie-secret' https://example.com",
        "curl --cookie='a=opaque-cookie-secret' https://example.com",
        'curl -b "a=opaque-cookie-secret" https://example.com',
        'curl --cookie="a=opaque-cookie-secret" https://example.com',
        "curl -b a=opaque-cookie-secret https://example.com",
        "curl --cookie=a=opaque-cookie-secret https://example.com",
        "curl -bsession=opaque-cookie-secret https://example.com",
        'curl -b "a\\"opaque-cookie-secret" https://example.com',
        "/usr/bin/curl -b a=opaque-cookie-secret https://example.com",
        "curl \\\n  -b a=opaque-cookie-secret https://example.com",
        "`curl -b a=opaque-cookie-secret https://example.com`",
        "curl -sb a=opaque-cookie-secret https://example.com",
        "curl -Lba=opaque-cookie-secret https://example.com",
        "curl -Lb a=opaque-cookie-secret https://example.com",
        "curl -sba=opaque-cookie-secret https://example.com",
    ):
        redacted = redact_sensitive_text(command, force=True, code_file=True)
        assert "opaque-cookie-secret" not in redacted
    for name in ("X-CSRF-Token", "X-XSRF-TOKEN", "X-CSRFToken"):
        text = f'{name}: opaque-csrf-secret\nX-Trace: unchanged'
        assert redact_sensitive_text(text, force=True) == f'{name}: ***\nX-Trace: unchanged'
        command = f'curl -H "{name}: opaque-csrf-secret" https://example.com'
        assert "opaque-csrf-secret" not in redact_sensitive_text(command, force=True)


def test_har_cookie_values_and_csrf_headers_are_masked_in_code_output():
    payload = {
        "request": {
            "cookies": [{"name": "session", "value": "opaque-har-cookie-secret"}],
            "headers": [{"name": "X-CSRF-Token", "value": "opaque-har-csrf-secret"}],
        },
        "response": {
            "cookies": [{"name": "session", "value": "opaque-har-set-cookie-secret"}],
            "headers": [{"name": "Set-Cookie", "value": "session=opaque-har-cookie-header-secret"}],
        },
    }
    redacted = json.loads(redact_sensitive_text(json.dumps(payload), force=True, code_file=True))
    assert redacted["request"]["cookies"][0] == {"name": "session", "value": "***"}
    assert redacted["response"]["cookies"][0] == {"name": "session", "value": "***"}
    assert redacted["request"]["headers"][0]["value"] == "***"
    assert redacted["response"]["headers"][0]["value"] == "***"


def test_cookie_options_do_not_mask_other_commands_or_cookie_jars():
    for command in (
        "git checkout -b feature/x", "grep -B 3", "tar -b 20", "cut -b 1-5",
        "[ -b /dev/sda ]", "curl -b cookies.txt", "curl https://x; git checkout -b feature/x",
    ):
        assert redact_sensitive_text(command, force=True, code_file=True) == command


def test_har_cookie_arrays_handle_nesting_and_truncation_in_linear_time():
    text = '{"cookies":[{"value":"secret-one","tags":[1]},{"value":"secret-two"}],"items":[{"value":"neutral"}]}'
    result = redact_sensitive_text(text, force=True, code_file=True)
    assert "secret-one" not in result and "secret-two" not in result
    assert '"value":"neutral"' in result
    truncated = '"cookies":[' + '"a"' * 5000 + '{"value":"secret"}'
    start = time.monotonic()
    result = redact_sensitive_text(truncated, force=True, code_file=True)
    assert time.monotonic() - start < 1
    assert '"value":"***"' in result
=======
def test_egress_bearer_sweep_folds_scheme_case():
    # #108807 sibling: the bearer sweep's regex is IGNORECASE, so its fast-path gate must be too.
    from agent.redact import redact_for_egress

    token = "Opaque" + "Credential" + "9" * 20
    for scheme in ("Bearer", "BEARER", "bEaReR"):
        out = redact_for_egress(f"token: {scheme} {token}")
        assert token not in out, out
<<<<<<< 4f4786a15d0cfe0d0309dc96495783bd480fb328
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
=======


@pytest.mark.parametrize("scheme", ["Bearer ", "Token ", "Basic ", 'Digest username="al\\ice", response="', ""])
def test_quoted_authorization_is_masked_at_every_depth_and_field_order(scheme):
    secret = "9f8e7d6c5b4a39281706f5e4d3c2b1a0"
    value = scheme + secret + ('"' if scheme.startswith("Digest") else "")
    dump = {"headersObj": {"Authorization": value}, "model": "example", "headers": [
        {"name": "Host", "value": "api.example.com"}, {"name": "Authorization", "value": value},
        {"value": value, "comment": "a } b", "name": "proxy-authorization"},
        {"key": "Authorization", "description": {"name": "x"}, "value": value}],
        "vary": ["Authorization"], "multiValueHeaders": [{"name": "Authorization", "value": value}, {"Authorization": [value, value]}]}
    text = json.dumps(dump)
    for depth in range(3):
        masked = redact_sensitive_text(text, force=True, code_file=True)
        assert secret not in masked and redact_sensitive_text(masked, force=True, code_file=True) == masked
        for _ in range(depth):
            masked = json.loads(masked)["output"]
        restored = json.loads(masked)
        assert restored["headersObj"]["Authorization"].startswith(scheme.split(" ")[0])
        assert restored["headers"][0] == dump["headers"][0] and restored["model"] == "example"
        text = json.dumps({"output": text})


@pytest.mark.parametrize("text", [
    '{"Authorization": "Bearer ${API_TOKEN}"}', '{"Authorization": "Bearer YOUR_API_KEY"}', '{"authorization": "required"}',
    '{"Authorization": "Bearer token required for v2 endpoints"}', '{"authorization": "https://auth.example.com/v2/Login"}',
    '{"name": "Authorization", "description": "Send 9f8e7d6c5b4a39281706f5e4d3c2b1a0"}',
    '{"authorization": "oauth2ClientCredentials"}', '{"Authorization": "Bearer test-token-123"}',
    '{"Authorization": "AWS4-HMAC-SHA256 Credential=<KEY>/20260101/us-east-1, SignedHeaders=host, Signature=<SIG>"}',
    '{"name": "Host", "value": "9f8e7d6c5b4a39281706f5e4d3c2b1a0"}, {"name": "Authorization"}'])
def test_ordinary_authorization_text_is_unchanged(text):
    assert redact_sensitive_text(text, force=True, code_file=True) == text


@pytest.mark.parametrize("value", [
    "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20260101/us-east-1/s3, SignedHeaders=host, Signature=9f8e7d6c5b4a39281706f5e4d3c2b1a0",
    r"Basic Ym9iOnBhc3M\/", r"Bearer abc123\/def456", r"abc123def456\u003dghi789jkl012"])
def test_no_part_of_a_credential_survives_a_masked_neighbour_or_a_json_escape(value):
    masked = redact_sensitive_text(f'{{"Authorization": "{value}"}}', force=True)
    assert json.loads(masked)["Authorization"].endswith("***") and value.split()[-1] not in masked


@pytest.mark.parametrize("name", [
    "OpenIDConnect", "OpenIdConnect", "OAuth2PasswordBearer", "OAuth2AuthorizationCodeBearer", "HTTPAuthorizationCredentials",
    "HTTPBearerAuth", "APIKeyHeader", "ApiKeyAuth", "JWTBearerToken", "SAML2BearerAssertion", "AWS4SignerType", "mutualTLSAuthentication",
    "HmacSHA256Signature", "X509CertificateAuthentication", "com.example.security.OAuth2BearerTokenFilter"])
def test_scheme_and_class_names_are_not_credentials(name):
    for text in (f'{{"Authorization": "{name}", "version": 1}}', f'{{"name": "Authorization", "value": "{name}"}}',
                 f'Authorization: "{name}"'):
        assert redact_sensitive_text(text, force=True, file_read=True) == text


@pytest.mark.parametrize("reference", [
    "${{ secrets.GITHUB_TOKEN }}", "${{secrets.DOCKERHUB2_TOKEN}}", "${{ steps.app-token.outputs.token }}",
    "${{ secrets['DEPLOY_TOKEN'] }}", "${{ secrets.DEPLOY_TOKEN || github.token }}"])
@pytest.mark.parametrize("line", ['{{"Authorization": "Bearer {}"}}', 'Authorization: "token {}"', "Authorization: Bearer {}",
                                  'curl -H "Authorization: Bearer {}" https://api.example.com', "x-api-key: {}"])
def test_workflow_expressions_are_references(line, reference):
    text = line.format(reference)
    assert redact_sensitive_text(text, force=True, file_read=True) == text


@pytest.mark.parametrize("value", [
    "AKIAIOSFODNNEXAMPLEQ7", "ABCDEFGHIJKLMNOPQRSTUVWX", "OpenIDConnect9f8e7d6c5b4a", "aBcDeFgHiJkLmNoPqRsT", "HTTPkeYJxqZbW4tRvUx",
    "${{ '9f8e7d6c5b4a39281706f5e4' }}", "${{ secrets.TOKEN }}9f8e7d6c5b4a39281706"])
def test_values_shaped_like_names_or_expressions_stay_masked(value):
    masked = redact_sensitive_text(f'{{"Authorization": "Bearer {value}"}}', force=True, file_read=True)
    assert value not in masked


def test_many_header_pairs_without_an_object_are_read_once():
    from unittest.mock import patch

    from agent.redaction import quoted_authorization
    secret = "9f8e7d6c5b4a39281706f5e4d3c2b1a0"
    text = '"name": "Authorization", ' * 500 + f'"value": "Token {secret}"'
    with patch.object(quoted_authorization, "_object_strings", wraps=quoted_authorization._object_strings) as walk:
        assert secret not in quoted_authorization.redact_quoted_authorization(
            text, lambda _value: "***", lambda _value: False, lambda _word: True)
    assert walk.call_count == 1


_NAME, _VALUE = '"name":"Authorization"', '"value":"Token 9f8e7d6c5b4a39281706f5e4d3c2b1a0"'
_COMMENTS = ['"comment":"Send Authorization header"', r'"comment":"say \"Authorization\" or {Authorization} now"',
             r'"comment":"a \"name\":\"Authorization\" pair"', '"comment":{"text":"Authorization } {"}']


@pytest.mark.parametrize("comment", _COMMENTS)
@pytest.mark.parametrize("layout", [
    "{{{c},{n},{v}}}", "{{{n},{c},{v}}}", "{{{n},{v},{c}}}", "{{{v},{c},{n}}}", "{{{c},{v},{c},{n},{c}}}",
    "[{{{c}}},{{{n},{v}}}]", '{{"x":{{{c}}},{n},{v}}}'])
def test_a_mention_of_the_name_does_not_expose_the_header(comment, layout):
    import json
    text = layout.format(c=comment, n=_NAME, v=_VALUE)
    for shown in (text, json.dumps(json.loads(text), indent=2), json.dumps({"body": text})):
        masked = redact_sensitive_text(shown, force=True, file_read=True)
        assert masked == shown.replace("9f8e7d6c5b4a39281706f5e4d3c2b1a0", "9f8e7d...b1a0")


def test_a_mention_does_not_expose_a_header_whose_object_starts_before_the_text():
    text = f"{_COMMENTS[0]},{_NAME},{_VALUE}}}"
    assert "9f8e7d6c5b4a39281706f5e4d3c2b1a0" not in redact_sensitive_text(text, force=True, file_read=True)


def test_an_object_start_is_found_across_read_steps():
    """The scan reads backwards in steps; a quote behind backslashes on a step's edge still counts once."""
    for size in range(80):
        text = '{"comment":"Authorization ' + "x" * size + '\\\\\\"' + "y" * 20 + f'",{_NAME},{_VALUE}}}'
        assert "9f8e7d6c5b4a39281706f5e4d3c2b1a0" not in redact_sensitive_text(text, force=True, file_read=True)
>>>>>>> b6b3aa6cb732ea369f8a52d625c0ba93f9c5c910
