"""Private-key masking for ``agent.redact``: whole blocks, cut-off PEM keys and wrapped base64."""

import base64
import binascii
import re

_MARK = "[REDACTED PRIVATE KEY]"

_PRIVATE_KEY_RE = re.compile(
    r"-----BEGIN[A-Z ]*PRIVATE KEY-----[\s\S]*?-----END[A-Z ]*PRIVATE KEY-----"
)
# A base64-encoded PEM private key: kubeconfig's ``client-key-data`` and the ``*_b64``
# fields around it (``kubectl config view --raw``, cloud-init, CI secrets). The name is
# not reliable — kubeconfig writes ``client-key-data`` in YAML and JSON alike, and the
# terminal path deliberately skips the assignment passes on source-shaped output — so the
# rule keys on the payload: base64 that decodes to a ``BEGIN … PRIVATE KEY`` header.
_B64_PEM_PREFIX = "LS0tLS1CRUdJTi"
# Without padding nothing marks where the key ends, so a token joined to it is masked too.
_B64_PEM_RE = re.compile(_B64_PEM_PREFIX + r"[A-Za-z0-9+/]{60,}={0,2}[A-Za-z0-9_.\-]*")
# Private-key formats that are not PEM. All three reach the model on their own: PGP's
# armour carries a \` BLOCK\` suffix so the PEM pattern never matched it, PuTTY's .ppk is
# base64 under a \`Private-Lines:\` header (the usual SSH key format on Windows), and age
# writes a bech32 AGE-SECRET-KEY-1… string.
_PGP_PRIVATE_KEY_RE = re.compile(
    r"-----BEGIN PGP PRIVATE KEY BLOCK-----[\s\S]*?-----END PGP PRIVATE KEY BLOCK-----"
)
# Line ends may be CRLF (Windows writes .ppk that way) or a JSON-escaped ``\\n``.
_PPK_EOL = r"(?:\r?\n|\\r\\n|\\n)"
# Body lines may carry read_file's ``  4|`` line-number gutter.
_PPK_BODY_GUTTER = r"[ \t]*+(?:[0-9]++(?:[|:]|\t)[ \t]*+)?"
_PUTTY_PRIVATE_LINES_RE = re.compile(
    rf"(?<![\w-])(Private-Lines:[ \t]*+[0-9]++[ \t]*+(?P<eol>{_PPK_EOL}))"
    rf"(?:{_PPK_BODY_GUTTER}[A-Za-z0-9+/=]{{16,}}+[ \t]*+{_PPK_EOL}?)++"
)
_AGE_SECRET_KEY_RE = re.compile(r"AGE-SECRET-KEY-1[0-9A-Z]{20,}")

# Cut-off keys are matched line by line. Quotes split too, so a JSON or source string
# boundary ends a "line"; a run only ever continues across a real or escaped newline.
# Only a BEGIN/END marker or the base64 header anchors a run: middle-only lines and hex
# dumps carry no marker and are deliberately left alone.
_LINE_SPLIT_RE = re.compile(r"(\r?\n|\\r\\n|\\n|[\"'])")
_QUOTES = frozenset("\"'")
# read_file ``4|``, grep ``4:`` / ``4-`` and ``cat -n`` TAB gutters.
_GUTTER = r"[ \t]*+(?:[0-9]++(?:[|:\-]|\t|\\t)[ \t]*+)?"
_BEGIN_LINE_RE = re.compile(r"-----BEGIN[A-Z ]*PRIVATE KEY-----[ \t]*$")
_END_LINE_RE = re.compile(rf"{_GUTTER}(?P<mark>-----END[A-Z ]*PRIVATE KEY-----)")
_PEM_HEADER_RE = re.compile(rf"{_GUTTER}(?:(?:Proc-Type|DEK-Info):.*)?$")  # or blank
_BODY_RE = re.compile(rf"{_GUTTER}(?P<body>[A-Za-z0-9+/]{{16,}}+={{0,2}}+)[ \t]*+$")
# The last line of a body can be short; a plain word is not taken for one.
_SHORT_BODY_RE = re.compile(
    rf"{_GUTTER}(?P<body>(?![A-Za-z][a-z]*+[ \t]*+$)[A-Za-z0-9+/]{{1,15}}+={{0,2}}+)[ \t]*+$"
)
_B64_LINE_RE = re.compile(rf"{_GUTTER}(?P<body>[A-Za-z0-9+/]++={{0,2}}+)[ \t]*+$")
_B64_START_RE = re.compile(
    rf"(?<![A-Za-z0-9+/]){_B64_PEM_PREFIX}[A-Za-z0-9+/]*+={{0,2}}+(?=[ \t]*$)"
)


def _is_b64_pem_key(blob: str) -> bool:
    """True when ``blob`` starts with base64 of a PEM private-key header."""
    # Wrapped lines can end inside a base64 quantum. The header fits in the first 88 chars.
    prefix = blob[:88]
    prefix = prefix[: len(prefix) - len(prefix) % 4]
    try:
        decoded = base64.b64decode(prefix, validate=False)
    except (binascii.Error, ValueError):
        return False
    text = decoded[:64]
    return text.startswith(b"-----BEGIN") and b"PRIVATE KEY" in text


def _continues(parts: list[str], i: int) -> bool:
    """True if line ``i`` runs on to line ``i + 1`` across a newline, not a quote."""
    return 2 * i + 1 < len(parts) and parts[2 * i + 1] not in _QUOTES


def _mask_span(parts: list[str], first: int, start: int, last: int, end: int) -> None:
    """Replace from column ``start`` of line ``first`` to column ``end`` of line ``last``."""
    masked = parts[2 * first][:start] + _MARK + parts[2 * last][end:]
    parts[2 * first + 1 : 2 * last + 1] = [""] * (2 * (last - first))
    parts[2 * first] = masked


def _mask_head(parts: list[str], i: int, start: int) -> None:
    """A BEGIN line with no END: mask it and the key-body lines that follow."""
    j = i
    while _continues(parts, j) and _PEM_HEADER_RE.match(parts[2 * j + 2]):
        j += 1
    last = None
    while _continues(parts, j) and _BODY_RE.match(parts[2 * j + 2]):
        j += 1
        last = j
    if last is None:
        return
    if _continues(parts, last) and _SHORT_BODY_RE.match(parts[2 * last + 2]):
        last += 1
    _mask_span(parts, i, start, last, len(parts[2 * last]))


def _mask_tail(parts: list[str], i: int, end: int) -> None:
    """An END line with no BEGIN: mask the key-body lines before it."""
    first = start = None
    j = i
    while j and _continues(parts, j - 1):
        line = parts[2 * j - 2]
        body = _BODY_RE.match(line) or (j == i and _SHORT_BODY_RE.match(line))
        if body:
            first, start = j - 1, body.start("body")
        elif not _PEM_HEADER_RE.match(line):
            break
        j -= 1
    if first is not None:
        _mask_span(parts, first, start, i, end)


def _mask_wrapped_b64(parts: list[str], i: int, found: "re.Match[str]") -> None:
    """A base64 key wrapped at a fixed column: mask every line of the blob."""
    width = len(found.group(0))
    # Check before walking: only a key run is walked, and masking consumes it, which keeps
    # the pass linear. A first line over the MIME width of 76 is not a wrapped blob.
    if width > 76 or not _is_b64_pem_key(found.group(0)):
        return
    j = i
    total_size = width
    while _continues(parts, j):
        line = _B64_LINE_RE.match(parts[2 * j + 2])
        size = len(line.group("body")) if line else 0
        if not size or size > width:
            break
        if size < width and (total_size + size) % 4:
            break
        # A short last line must not be a plain word that merely follows the blob.
        if size < 16 and not _SHORT_BODY_RE.match(parts[2 * j + 2]):
            break
        j += 1
        total_size += size
        if size < width:
            break
    # A one-line blob is left to _B64_PEM_RE.
    if j > i:
        _mask_span(parts, i, found.start(), j, len(parts[2 * j]))


def _redact_cut_keys(text: str) -> str:
    """Mask PEM keys missing their BEGIN or END line, and wrapped base64 keys."""
    parts = _LINE_SPLIT_RE.split(text)
    for i in range(len(parts) // 2 + 1):
        line = parts[2 * i]
        if "PRIVATE KEY-----" in line:
            if found := _BEGIN_LINE_RE.search(line):
                _mask_head(parts, i, found.start())
            elif found := _END_LINE_RE.match(line):
                _mask_tail(parts, i, found.end("mark"))
        elif _B64_PEM_PREFIX in line and (found := _B64_START_RE.search(line)):
            _mask_wrapped_b64(parts, i, found)
    return "".join(parts)


def redact_private_key_blocks(text: str) -> str:
    """Private keys (PEM, base64 PEM, PGP, PuTTY, age). Runs before the flag and
    connection-string passes: those stop a value at whitespace, so masking
    ``AccountKey=-----BEGIN`` first would break the PEM header and leave the body visible."""
    if (
        "-----BEGIN" in text and "-----END" in text
    ):  # no END, no match: skip the quadratic scan
        text = _PRIVATE_KEY_RE.sub(_MARK, text)
    if "PRIVATE KEY-----" in text or _B64_PEM_PREFIX in text:
        text = _redact_cut_keys(text)
    if _B64_PEM_PREFIX in text:
        text = _B64_PEM_RE.sub(
            lambda m: _MARK if _is_b64_pem_key(m.group(0)) else m.group(0), text
        )
    if "END PGP PRIVATE KEY BLOCK" in text:  # no END, no match: skip the quadratic scan
        text = _PGP_PRIVATE_KEY_RE.sub(_MARK, text)
    if "Private-Lines:" in text:
        text = _PUTTY_PRIVATE_LINES_RE.sub(
            lambda m: m.group(1) + _MARK + m.group("eol"), text
        )
    if "AGE-SECRET-KEY-1" in text:
        text = _AGE_SECRET_KEY_RE.sub(_MARK, text)
    return text
