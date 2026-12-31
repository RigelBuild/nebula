"""Partial and wrapped private keys in tool output (RIG-23146). All key material is fake."""

import base64
import json
import random
import time

import pytest

from agent.redact import redact_sensitive_text, redact_terminal_output

MARK = "[REDACTED PRIVATE KEY]"
DASH = "-" * 5
# (PEM label, body bytes, wrap column)
SHAPES = {
    "ed25519": ("OPENSSH PRIVATE KEY", 299, 70),
    "rsa": ("RSA PRIVATE KEY", 1190, 64),
}
SURFACES = {
    "text": lambda t: redact_sensitive_text(t, force=True),
    "code": lambda t: redact_sensitive_text(t, force=True, code_file=True),
    "terminal": lambda t: redact_terminal_output(t, "cat notes.txt", force=True),
}


def _marker(kind, label):
    return f"{DASH}{kind} {label}{DASH}"


def _wrap(data, width):
    return [data[i : i + width] for i in range(0, len(data), width)]


def _fake(shape):
    label, size, width = SHAPES[shape]
    body = _wrap(base64.b64encode(random.Random(7).randbytes(size)).decode(), width)
    return label, body


def _leaks(out, lines):
    """Count of secret lines still visible, so a failure never prints them."""
    return sum(line in out for line in lines)


def _assert_masked(out, body):
    leaked = _leaks(out, body)
    assert leaked == 0, f"visible key lines: {leaked}"
    assert MARK in out


@pytest.mark.parametrize("surface", SURFACES)
@pytest.mark.parametrize("side", ["head", "tail"])
def test_gAAAA_inside_cut_key_does_not_expose_the_rest(surface, side):
    label, body = _fake("rsa")
    body[1] = "gAAAA" + "A" * 30 + body[1][35:]
    if side == "head":
        text = "\n".join([_marker("BEGIN", label), *body])
    else:
        text = "\n".join([*body, _marker("END", label)])
    _assert_masked(SURFACES[surface](text), body)


@pytest.mark.parametrize("surface", SURFACES)
@pytest.mark.parametrize("width", [57, 64, 70, 75, 76])
def test_wrapped_base64_key_masks_non_quad_widths(surface, width):
    label, body = _fake("rsa")
    pem = "\n".join([_marker("BEGIN", label), *body, _marker("END", label), ""])
    blob = _wrap(base64.b64encode(pem.encode()).decode(), width)
    out = SURFACES[surface]("\n".join(blob))
    _assert_masked(out, blob)


@pytest.mark.parametrize("surface", SURFACES)
def test_fixed_seed_random_key_bodies_have_no_visible_lines(surface):
    for seed in range(20):
        label = "RSA PRIVATE KEY"
        body = _wrap(
            base64.b64encode(random.Random(seed).randbytes(512 + seed)).decode(), 64
        )
        body[1] = "gAAAA" + "A" * 30 + body[1][35:]
        for text in (
            "\n".join([_marker("BEGIN", label), *body]),
            "\n".join([*body, _marker("END", label)]),
        ):
            _assert_masked(SURFACES[surface](text), body)


def _render(lines, style):
    if style == "lf":
        return "\n".join(lines)
    if style == "crlf":
        return "\r\n".join(lines)
    if style == "json":
        return json.dumps({"output": "\n".join(lines)})
    if style == "json-crlf":
        return json.dumps({"output": "\r\n".join(lines)})
    number = {
        "read_file": "{:>2}|{}",
        "grep": "{}:{}",
        "context": "{}-{}",
        "cat-n": "{:>6}\t{}",
    }[style]
    return "\n".join(number.format(i, line) for i, line in enumerate(lines, 1))


STYLES = ["lf", "crlf", "json", "json-crlf", "read_file", "grep", "context", "cat-n"]


@pytest.mark.parametrize("surface", SURFACES)
@pytest.mark.parametrize("style", STYLES)
@pytest.mark.parametrize("shape", SHAPES)
def test_head_without_end_line_is_masked(shape, style, surface):
    label, body = _fake(shape)
    for kept in (body[:2], body):
        out = SURFACES[surface](
            _render(["before", _marker("BEGIN", label), *kept, "after: ok"], style)
        )
        assert _leaks(out, kept) == 0
        assert MARK in out and "before" in out and "after: ok" in out


@pytest.mark.parametrize("surface", SURFACES)
@pytest.mark.parametrize("style", STYLES)
@pytest.mark.parametrize("shape", SHAPES)
def test_tail_without_begin_line_is_masked(shape, style, surface):
    label, body = _fake(shape)
    for kept in (body[-1:], body[-3:], body):
        out = SURFACES[surface](
            _render(["before: ok", *kept, _marker("END", label), "after: ok"], style)
        )
        assert _leaks(out, kept) == 0
        assert MARK in out and "before: ok" in out and "after: ok" in out


@pytest.mark.parametrize("surface", SURFACES)
def test_encrypted_pem_headers_do_not_stop_the_mask(surface):
    label, body = _fake("rsa")
    headers = ["Proc-Type: 4,ENCRYPTED", "DEK-Info: AES-128-CBC," + "0F" * 16, ""]
    for lines in (
        [_marker("BEGIN", label), *headers, *body[:3]],
        [*headers, *body, _marker("END", label)],
    ):
        out = SURFACES[surface]("\n".join(lines))
        assert _leaks(out, [line for line in lines if line in body]) == 0
        assert MARK in out


@pytest.mark.parametrize("surface", SURFACES)
@pytest.mark.parametrize("style", STYLES)
@pytest.mark.parametrize("width", [64, 76])
@pytest.mark.parametrize("shape", SHAPES)
def test_wrapped_base64_key_is_masked_whole(shape, width, style, surface):
    label, body = _fake(shape)
    pem = "\n".join([_marker("BEGIN", label), *body, _marker("END", label), ""])
    blob = _wrap(base64.b64encode(pem.encode()).decode(), width)
    out = SURFACES[surface](_render([*blob, "after: ok"], style))
    assert _leaks(out, blob) == 0
    assert MARK in out and "after: ok" in out


@pytest.mark.parametrize("surface", SURFACES)
@pytest.mark.parametrize("shape", SHAPES)
def test_whole_key_keeps_the_single_marker(shape, surface):
    label, body = _fake(shape)
    text = "\n".join(
        ["before", _marker("BEGIN", label), *body, _marker("END", label), "after"]
    )
    assert SURFACES[surface](text) == f"before\n{MARK}\nafter"


@pytest.mark.parametrize("surface", SURFACES)
def test_line_after_a_one_line_base64_key_is_kept(surface):
    label, body = _fake("rsa")
    pem = "\n".join([_marker("BEGIN", label), *body, _marker("END", label), ""])
    blob = base64.b64encode(pem.encode()).decode()
    assert SURFACES[surface]("\n".join([blob, body[0]])) == f"{MARK}\n{body[0]}"


# (prefix, filler body), joined at run time so no token-shaped literal is committed.
TOKENS = {
    "plain": ("ghp_", "A" * 24),
    "underscore": ("github_pat_", "A_" * 12),
    "dash": ("glpat-", "A-" * 12),
    "dots": ("eyJ", ".".join(["A" * 24] * 3)),
    "slash": ("aws", "aB3/" * 10),
    "plus": ("b64", "aB3+" * 10),
    "equals": ("=", "aB3d" * 10),
}


@pytest.mark.parametrize("surface", ["text", "terminal"])
@pytest.mark.parametrize("kind", TOKENS)
@pytest.mark.parametrize("padding", [0, 1, 2])
def test_token_joined_to_one_line_base64_key_is_redacted(padding, kind, surface):
    label, body = _fake("rsa")
    pem = "\n".join([_marker("BEGIN", label), *body, _marker("END", label)])
    # Trailing newlines bring the byte count to the wanted base64 padding.
    pem += "\n" * ((-padding - len(pem)) % 3)
    key = base64.b64encode(pem.encode()).decode()
    assert len(key) - len(key.rstrip("=")) == padding
    prefix, filler = TOKENS[kind]

    out = SURFACES[surface](key + prefix + filler)

    leaked = _leaks(out, [key, filler, filler[-12:]])
    assert leaked == 0, f"visible secrets: {leaked}"
    assert MARK in out


def _unchanged_inputs():
    _, body = _fake("rsa")
    begin, end = _marker("BEGIN", "RSA PRIVATE KEY"), _marker("END", "RSA PRIVATE KEY")
    cert = ["CERTIFICATE", "PUBLIC KEY"]
    wrapped_cert = _wrap(
        base64.b64encode(
            "\n".join([_marker("BEGIN", cert[0]), *body]).encode()
        ).decode(),
        64,
    )
    return [
        *[
            "\n".join([_marker("BEGIN", kind), *body, _marker("END", kind)])
            for kind in cert
        ],
        "\n".join([_marker("BEGIN", cert[0]), *body[:3]]),
        "\n".join([*body[-3:], _marker("END", cert[0])]),
        "\n".join(wrapped_cert),
        "ssh-ed25519 " + body[0] + " user@host",
        "\n".join(body),
        f'if "{begin}" in data:\n    return True',
        f'HEADER = "{begin}\\n"\nFOOTER = "{end}\\n"'.split("\n")[0],
        f"A PEM file starts with {begin}\nand has a matching end line.",
        f"{begin}\n<your key here>",
        f"    {begin}\n    ...\n",
        f"grep -c '{end}' file",
    ]


@pytest.mark.parametrize("surface", SURFACES)
@pytest.mark.parametrize("index", range(len(_unchanged_inputs())))
def test_non_keys_and_mentions_are_unchanged(index, surface):
    text = _unchanged_inputs()[index]
    assert SURFACES[surface](text) == text


@pytest.mark.parametrize("kind", ["BEGIN", "END"])
def test_many_lone_marker_lines_stay_linear(kind):
    _, body = _fake("rsa")
    unit = f"{body[0]}\n{_marker(kind, 'RSA PRIVATE KEY')}\n"
    text = unit * (1_000_000 // len(unit) + 1)
    started = time.perf_counter()
    redact_sensitive_text(text, force=True, code_file=True)
    elapsed = time.perf_counter() - started
    print(f"{kind}-only {len(text)} bytes: {elapsed:.3f}s")
    assert elapsed < 5.0


@pytest.mark.parametrize("surface", ["text", "terminal"])
@pytest.mark.parametrize("separator", [" ", "\n"])
def test_ordinary_base64_before_text_is_unchanged(separator, surface):
    blob = base64.b64encode(b"ordinary text, not a key. " * 4).decode()
    text = f"{blob}{separator}and then normal text"
    assert SURFACES[surface](text) == text


@pytest.mark.parametrize("surface", ["text", "terminal"])
@pytest.mark.parametrize("start", ["", "LS0tLS1CRUdJTi"], ids=["plain", "key-prefix"])
def test_long_non_key_base64_line_is_unchanged_and_finishes(start, surface):
    text = start + "A" * (1_000_000 - len(start))
    started = time.perf_counter()
    out = SURFACES[surface](text)
    elapsed = time.perf_counter() - started
    print(f"long line {surface} prefix={bool(start)}: {elapsed:.3f}s")
    unchanged = out == text  # a bare assert would diff a million characters
    assert unchanged
    assert elapsed < 30.0  # loose: only catches a hang
