<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
"""RIG-11725: secret-word query params on DB and JDBC URLs are masked by default.

``jdbc:postgresql://db:5432/app?user=u&password=V`` and ``redis://h:6379/0?passwd=V`` carry the
credential in the query string. The web-URL pass-through (TestWebUrlsNotRedacted) must not reach
them, so this pass covers DB and JDBC schemes only. http, https, wss and ftp query params stay
opt-in via ``redact_url_credentials=True``.
"""

import time

import pytest

from agent.redact import _redact_db_url_query_params, redact_sensitive_text

SECRET = "Zq8xR2vT9pL4mN7k"

SECRET_WORD_KEYS = [
    "password",
    "passwd",
    "pwd",
    "secret",
    "token",
    "key",
    "apikey",
    "api_key",
    "access_token",
    "client_secret",
    "sig",
    "signature",
]
=======
"""DB connection URLs that carry the password as a query parameter."""

import pytest

from agent.redact import redact_sensitive_text
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5


@pytest.fixture(autouse=True)
def _ensure_redaction_enabled(monkeypatch):
    monkeypatch.delenv("HERMES_REDACT_SECRETS", raising=False)
    monkeypatch.setattr("agent.redact._REDACT_ENABLED", True)


<<<<<<< 8755e97d210da5ef7ea4c9b52abcf55e530ef5a3
class TestDbUrlSecretQueryParams:
    @pytest.mark.parametrize(
        ("text", "expected"),
        [
            (
                f"jdbc:postgresql://db:5432/app?user=u&password={SECRET}",
                "jdbc:postgresql://db:5432/app?user=u&password=***",
            ),
            (
                f"jdbc:postgresql://db:5432/app?user=u&Password={SECRET}",
                "jdbc:postgresql://db:5432/app?user=u&Password=***",
            ),
            (
                f"jdbc:mysql://db/app?client_secret={SECRET}",
                "jdbc:mysql://db/app?client_secret=***",
            ),
            (
                f"redis://h:6379/0?passwd={SECRET}",
                "redis://h:6379/0?passwd=***",
            ),
            (
                f"JDBC_URL=jdbc:postgresql://db:5432/app?sslmode=require&password={SECRET}",
                "JDBC_URL=jdbc:postgresql://db:5432/app?sslmode=require&password=***",
            ),
        ],
    )
    def test_secret_param_masked_key_kept(self, text, expected):
        result = redact_sensitive_text(text)
        assert SECRET not in result
        assert result == expected

    @pytest.mark.parametrize("key", SECRET_WORD_KEYS)
    def test_every_secret_word_key_is_masked(self, key):
        text = f"jdbc:postgresql://db/app?sslmode=require&{key}={SECRET}"
        assert (
            redact_sensitive_text(text)
            == f"jdbc:postgresql://db/app?sslmode=require&{key}=***"
        )

    @pytest.mark.parametrize(
        "key", ["Password", "PASSWORD", "Client_Secret", "API_KEY"]
    )
    def test_key_match_is_case_insensitive(self, key):
        text = f"jdbc:postgresql://db/app?{key}={SECRET}"
        assert redact_sensitive_text(text) == f"jdbc:postgresql://db/app?{key}=***"

    @pytest.mark.parametrize(
        "text",
        [
            "jdbc:postgresql://db/app?page=2&sort=asc",
            # Exact key match: ``token_type`` is not the secret word ``token``.
            "jdbc:postgresql://db/app?token_type=bearer",
            "jdbc:postgresql://db/app?keyspace=prod&monkey=1&passwordless=1",
            "jdbc:postgresql://db/app",
        ],
    )
    def test_non_secret_params_pass_through(self, text):
        assert redact_sensitive_text(text) == text

    def test_web_url_secret_param_passes_through_by_default(self):
        """Web URLs keep the pass-through contract (magic links, OAuth callbacks)."""
        text = f"https://idp/token?client_secret={SECRET}"
        assert redact_sensitive_text(text) == text
        assert redact_sensitive_text(text, redact_url_credentials=True) == (
            "https://idp/token?client_secret=***"
        )


class TestJdbcWithoutSchemeSeparator:
    """RIG-11725 M1: JDBC URLs have no ``://``; the query pass must still reach them."""

    @pytest.mark.parametrize(
        ("text", "expected"),
        [
            (
                f"jdbc:oracle:thin:@h:1521/svc?password={SECRET}",
                "jdbc:oracle:thin:@h:1521/svc?password=***",
            ),
            (
                f"jdbc:h2:tcp:h/db?password={SECRET}",
                "jdbc:h2:tcp:h/db?password=***",
            ),
            (
                f"jdbc:sqlite:/x.db?key={SECRET}",
                "jdbc:sqlite:/x.db?key=***",
            ),
            (
                f"conn jdbc:oracle:thin:@h:1521/svc?password={SECRET} and https://x/",
                "conn jdbc:oracle:thin:@h:1521/svc?password=*** and https://x/",
            ),
        ],
    )
    def test_jdbc_url_without_scheme_separator_masked(self, text, expected):
        assert redact_sensitive_text(text) == expected

    @pytest.mark.parametrize(
        "text",
        [
            "jdbc:oracle:thin:@h:1521/svc?oracle.jdbc.driverType=thin",
            "jdbc:sqlite:/x.db?mode=ro",
        ],
    )
    def test_jdbc_url_without_scheme_non_secret_kept(self, text):
        assert redact_sensitive_text(text) == text

    def test_query_pass_ignores_text_without_a_db_scheme(self):
        """Only DB and JDBC schemes are covered; prose is not."""
        text = f"see docs?password={SECRET}"
        assert _redact_db_url_query_params(text) == text


class TestEscapedQuerySeparators:
    """RIG-11725 M2: ``&amp;`` and JSON ``\\u0026`` also separate params."""

    @pytest.mark.parametrize(
        ("text", "expected"),
        [
            (
                '<property name="url" value="jdbc:mysql://h:3306/app?'
                f'useSSL=true&amp;password={SECRET}"/>',
                '<property name="url" value="jdbc:mysql://h:3306/app?'
                'useSSL=true&amp;password=***"/>',
            ),
            (
                r'{"value":"jdbc:postgresql://db:5432/app?sslmode=require\u0026'
                f'password={SECRET}"}}',
                r'{"value":"jdbc:postgresql://db:5432/app?sslmode=require\u0026'
                'password=***"}',
            ),
        ],
    )
    def test_escaped_separator_secret_masked(self, text, expected):
        assert redact_sensitive_text(text) == expected

    @pytest.mark.parametrize(
        "text",
        [
            f"https://idp/cb?user=a&amp;token={SECRET}",
            r"https://idp/cb?user=a\u0026token=" + SECRET,
        ],
    )
    def test_web_url_escaped_separator_passes_through_by_default(self, text):
        assert redact_sensitive_text(text) == text


class TestDbUrlQueryScaling:
    """The pass must stay linear: a 10x larger input may take at most 25x as long."""

    @staticmethod
    def _best_of(text: str) -> float:
        times = []
        for _ in range(3):
            t0 = time.perf_counter()
            _redact_db_url_query_params(text)
            times.append(time.perf_counter() - t0)
        return min(times)

    @pytest.mark.parametrize(
        "build",
        [
            # Many query params on one URL.
            lambda n: "jdbc:postgresql://db/app?" + "a=1&" * (n // 4),
            # One long token that repeats the scheme and ends in a query: the scheme
            # restarts must not rescan the token.
            lambda n: "postgresql://" * (n // 13) + "?password=" + SECRET,
        ],
    )
    def test_time_scales_linearly(self, build):
        small = self._best_of(build(100_000))
        large = self._best_of(build(1_000_000))
        assert large / small < 25, f"100 KB took {small:.4f}s, 1 MB took {large:.4f}s"
=======
@pytest.mark.parametrize("text, expected", [
    ("postgresql://db:5432/app?user=app&password=Zq7x9LmP2kk",
     "postgresql://db:5432/app?user=app&password=***"),
    ("jdbc:postgresql://db/app?password=Zq7x9LmP2kk&sslmode=require",
     "jdbc:postgresql://db/app?password=***&sslmode=require"),
    ("jdbc:mysql://db:3306/app?user=app&password=Zq7x9LmP2kk&useSSL=true",
     "jdbc:mysql://db:3306/app?user=app&password=***&useSSL=true"),
    ("url = 'jdbc:mariadb://db/app?user=app&PWD=Zq7x9LmP2kk'",
     "url = 'jdbc:mariadb://db/app?user=app&PWD=***'"),
    ("postgresql+psycopg2://db/app?user=app&password=Zq7x9LmP2kk",
     "postgresql+psycopg2://db/app?user=app&password=***"),
    ("mongodb+srv://cluster.example.net/app?password=Zq7x9LmP2kk",
     "mongodb+srv://cluster.example.net/app?password=***"),
    ("mysql://db/app?user=app&passwd=Zq7x9LmP2kk",
     "mysql://db/app?user=app&passwd=***"),
    ("postgresql://db/app?sslmode=verify-full&sslpassword=Zq7x9LmP2kk",
     "postgresql://db/app?sslmode=verify-full&sslpassword=***"),
    ("mysql://db/app?password=first1&password=second2",
     "mysql://db/app?password=***&password=***"),
    # ``'`` is legal in a query: an earlier value holding one must not end the scan.
    ("postgresql://db/app?application_name=O'Reilly&password=Zq7x9LmP2kk",
     "postgresql://db/app?application_name=O'Reilly&password=***"),
])
def test_query_password_is_masked(text, expected):
    assert redact_sensitive_text(text) == expected


@pytest.mark.parametrize("text", [
    "postgresql://db/app?user=app&password=${DB_PASSWORD}",
    "postgresql://db/app?user=app&password=",
    "postgresql://db/app?user=app&passwordless=1",
    "postgresql://db/app?sslmode=require",
    # Web-URL query params stay untouched (magic links, OAuth callbacks).
    "https://example.com/login?user=app&password=Zq7x9LmP2kk",
    # ...also when a DB URL with a query sits right before them in compact JSON or autolinks.
    '{"db":"postgresql://h/app?sslmode=require","login":"https://example.com/login?password=Zq7x9LmP2kk"}',
    "<postgresql://h/app?sslmode=require><https://example.com/login?password=Zq7x9LmP2kk>",
    # Templates a raw space or quote cuts short (Helm, GitHub Actions, f-strings).
    "postgresql://db/app?password={{ .Values.db.password }}",
    "postgres://localhost/test?password=${{ secrets.PG_PASSWORD }}",
    "f\"postgresql://h/app?password={cfg['pw']}\"",
])
def test_non_secrets_pass_through(text):
    assert redact_sensitive_text(text) == text


def test_semicolon_in_libpq_query_password_does_not_leak_suffix():
    # libpq separates URI query keys with '&', not ';'.
    url = "postgresql://db/app?password=Zq7x9;LmP2kk&sslmode=require"
    assert redact_sensitive_text(url) == "postgresql://db/app?password=***&sslmode=require"
    # A ``;k=v`` run inside the password is still password data; masking a trailing ``;sslmode=…`` with
    # it is the fail-closed side of the same rule.
    assert redact_sensitive_text(
        "postgresql://db/app?password=Zq7x9;a=LmP2kk&sslmode=require"
    ) == "postgresql://db/app?password=***&sslmode=require"
    assert redact_sensitive_text(
        "mysql://db/app?password=Zq7x9LmP2kk;sslmode=require"
    ) == "mysql://db/app?password=***"
    assert redact_sensitive_text(
        "postgresql://db/app?user=u;password=Zq7x9LmP2kk"
    ) == "postgresql://db/app?user=u;password=***"


_SCHEMES = ["postgresql://u@h/db", "postgres://h:5432/db", "mysql://h/db", "mariadb://h/db", "mongodb://h1,h2/db",
            "mongodb+srv://c.x.net/db", "redis://h:6379/0", "rediss://h/0", "amqps://h/vh",
            "postgresql+psycopg2://h/db", "jdbc:postgresql://h/db", "jdbc:mysql://h/db"]


@pytest.mark.parametrize("scheme", _SCHEMES)
@pytest.mark.parametrize("query, expected", [
    # A template first value ends at a ``;key=`` sibling, which is judged on its own.
    ("?password={x};password=Zq7x9LmP2kk", "?password={x};password=***"),
    ("?password=${PG};password=Zq7x9LmP2kk", "?password=${PG};password=***"),
    ("?pwd=${X};sslpassword=Zq7x9LmP2kk", "?pwd=${X};sslpassword=***"),
    # A placeholder word followed by ``;`` data is no template: the whole value is masked.
    ("?password=PASSWORD;Zq7x9LmP2kk", "?password=***"),
    ("?password={pw};Zq7x9LmP2kk", "?password=***"),
    ("?password=${PG};sslmode=require", "?password=${PG};sslmode=require"),
])
def test_template_value_does_not_hide_a_semicolon_sibling(scheme, query, expected):
    for text in (scheme + query, f'"url": "{scheme}{query}"'):
        assert redact_sensitive_text(text) == text.replace(query, expected)


def test_template_sibling_chain_scans_in_linear_time():
    import time

    text = "postgresql://h/db?password=" + "${PG};password=" * 30_000 + "Zq7x9LmP2kk"
    t0 = time.perf_counter()
    assert redact_sensitive_text(text, force=True).endswith(";password=***")
    assert time.perf_counter() - t0 < 2.0


def test_repeated_db_schemes_without_query_scan_in_linear_time():
    import time

    # 300k chars: about 10 s if the run stops crossing ``://``, so a 2 s bound still catches it.
    text = "postgresql://h/" * (300_000 // 15)
    t0 = time.perf_counter()
    redact_sensitive_text(text, force=True)
    assert time.perf_counter() - t0 < 2.0
>>>>>>> e5df6616938757c14d4646ff6aef194cc968fcc5
