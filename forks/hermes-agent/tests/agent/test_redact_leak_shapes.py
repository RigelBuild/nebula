"""Credential shapes that leaked past agent.redact (#53741, #125680, #134475, #141283, #147240).

Each class pins one family: the leak is masked in both the default (head/tail) mask and the
non-reusable ``file_read`` + ``secret_file`` sentinel, and the look-alike identifiers or docs
samples next to it stay byte-identical.
"""

import itertools
import json

import pytest

from agent.redact import redact_sensitive_text, redact_terminal_output

V = "q7Zr4Lm9Xc2Vb5Nw8Kd3Hf6J"
SK = "sk-" + "q7Zr4Lm9Xc2Vb5Nw8Kd3Hf6Jt1Pa0Sg7Ye4Uo2"
GH = "ghp_" + "Ab3dE5gH7jK9mN1pQ3sT5vX7zB9dF1hJ3kL5"


@pytest.fixture(autouse=True)
def _ensure_redaction_enabled(monkeypatch):
    monkeypatch.delenv("HERMES_REDACT_SECRETS", raising=False)
    monkeypatch.setattr("agent.redact._REDACT_ENABLED", True)


def _both_modes(text: str) -> list[str]:
    return [redact_sensitive_text(text, force=True),
            redact_sensitive_text(text, force=True, file_read=True, secret_file=True)]


def _assert_masked(text: str, secret: str) -> None:
    for out in _both_modes(text):
        assert secret not in out, out


def _assert_unchanged(text: str) -> None:
    assert _both_modes(text) == [text, text]


@pytest.mark.parametrize("flag", ["-u ", "-u", "--user ", "--user=", "-su ", "-U ", "-U", "--proxy-user ", "--proxy-user="])
@pytest.mark.parametrize("quote", ["", "'", '"'])
def test_curl_command_password(flag, quote):
    text = f"sudo /usr/bin/curl {flag}{quote}user:secret123{quote} https://example.test"
    assert redact_sensitive_text(text, force=True) == f"sudo /usr/bin/curl {flag}{quote}user:***{quote} https://example.test"


@pytest.mark.parametrize("client", ["mysql", "mysqldump", "mysqladmin", "mariadb", "mariadb-dump"])
@pytest.mark.parametrize("quote", ["", "'", '"'])
def test_mysql_command_password(client, quote):
    text = f"{client} -u root -p{quote}secret123{quote} db"
    assert redact_sensitive_text(text, force=True) == f"{client} -u root -p{quote}***{quote} db"


@pytest.mark.parametrize(("text", "expected"), [
    ("cat q.sql | mysql -uroot -psecret123 db | tee out.txt", "cat q.sql | mysql -uroot -p*** db | tee out.txt"),
    ("echo hi && curl -u user:secret123 https://example.test | jq .", "echo hi && curl -u user:*** https://example.test | jq ."),
    ("mysql --password=secret123 db", "mysql --password=*** db"),
    ("curl -u user https://example.test", "curl -u user https://example.test"),
    ('curl -u "$USER:$PASS"', 'curl -u "$USER:$PASS"'),
])
def test_command_password_boundaries(text, expected):
    assert redact_sensitive_text(text, force=True) == expected


@pytest.mark.parametrize("text", [
    "mysql -p", "mysql -u root -p mydb", "mysql -P 3306", "docker run -p 80:80 img",
    "docker run -p8080:80 img", "ssh -p 22 host", "ssh -p8080 host", "nc -p 3306 host",
    "mkdir -p dir", "sort -u f", "git push -u origin x", "python -u x:y",
    "mysql -p | ssh -p8080 host", "ssh -p8080 host | mysql -p",
])
def test_unrelated_command_options_unchanged(text):
    assert redact_sensitive_text(text, force=True) == text


@pytest.mark.parametrize(("text", "expected"), [
    ("curl -u user:secret123 https://example.test", "curl -u user:*** https://example.test"),
    ("timeout 10 curl -u user:secret123 https://example.test", "timeout 10 curl -u user:*** https://example.test"),
    ("sudo -n curl -u user:secret123 https://example.test", "sudo -n curl -u user:*** https://example.test"),
    ("ssh host curl -u user:secret123 https://example.test", "ssh host curl -u user:*** https://example.test"),
    ("ssh host 'mysql -psecret123 db'", "ssh host 'mysql -p*** db'"),
    ('bash -c "curl -u user:secret123 https://example.test"', 'bash -c "curl -u user:*** https://example.test"'),
    ("out=$(curl -u user:secret123 https://example.test)", "out=$(curl -u user:*** https://example.test)"),
    ("(mysql -psecret123 db)", "(mysql -p*** db)"),
    ("if curl -u user:secret123 https://example.test; then echo ok; fi", "if curl -u user:*** https://example.test; then echo ok; fi"),
    ("docker exec db mysql -psecret123 app", "docker exec db mysql -p*** app"),
    ("The command runs curl -u user:secret123 against prod", "The command runs curl -u user:*** against prod"),
    ("It runs `mysql -psecret123 db` on the host", "It runs `mysql -p*** db` on the host"),
    ('{"command": "curl -u user:secret123 https://example.test"}', '{"command": "curl -u user:*** https://example.test"}'),
    ("curl \\\n  -u user:secret123 https://example.test", "curl \\\n  -u user:*** https://example.test"),
    ("curl -u 'user':'secret123' https://example.test", "curl -u 'user':'***' https://example.test"),
    ('curl -H "a; b" -u user:secret123', 'curl -H "a; b" -u user:***'),
    (r'{"command":"curl -u \"user:secret123\""}', r'{"command":"curl -u \"user:***\""}'),
    ("curl -u user:secret123 -U proxy:secret456", "curl -u user:*** -U proxy:***"),
    ("docker run --name mysql -p8080:80 img", "docker run --name mysql -p8080:80 img"),
])
def test_embedded_client_commands(text, expected):
    assert redact_sensitive_text(text, force=True) == expected


@pytest.mark.parametrize("text", [
    r'{"command": "curl -u \"user:hunter2pw\" https://example.test"}',
    r'{"command": "mysql -p\"hunter2pw\" db"}',
    'ssh h "curl https://a.test" && curl -u user:hunter2pw https://b.test',
    "ssh h 'curl https://a.test'; mysql -phunter2pw db",
    'bash -c "curl -u user:hunter2pw https://a.test" && mysql -phunter2pw db',
    "It ran `curl https://a.test`, that's fine, then curl -u user:hunter2pw https://b.test",
    "curl docs say it's fine to use -u user:hunter2pw here",
    "curl -u 'user:hunter2pw' https://a.test -H 'X: y'",
])
def test_embedded_client_quote_boundaries(text):
    expected = text.replace("hunter2pw", "***")
    assert redact_sensitive_text(text, force=True) == expected


@pytest.mark.parametrize(("text", "expected"), [
    ('curl -u user:"AAAAZZZZ" TAIL', 'curl -u user:"***" TAIL'),
    ("curl -u user:'AAAAZZZZ' TAIL", "curl -u user:'***' TAIL"),
    ("curl -u $USER:'AAAAZZZZ' TAIL", "curl -u $USER:'***' TAIL"),
    ("curl -u user:AAAA,ZZZZ TAIL", "curl -u user:*** TAIL"),
    ("curl -u user:AAAA}ZZZZ TAIL", "curl -u user:*** TAIL"),
    (r"curl -u user:AAAA\$ZZZZ TAIL", r"curl -u user:AAAA\$ZZZZ TAIL"),
    (r"curl -u user:AAAA\&ZZZZ TAIL", r"curl -u user:AAAA\&ZZZZ TAIL"),
    ("curl -u user:AAAA'ZZZZ' TAIL", "curl -u user:AAAA'ZZZZ' TAIL"),
    ('curl -u "user:AAAA\'ZZZZ" TAIL', 'curl -u "user:AAAA\'ZZZZ" TAIL'),
    (r'curl -u "user:AAAA\"ZZZZ" TAIL', r'curl -u "user:AAAA\"ZZZZ" TAIL'),
    ("mysql -pAAAA,ZZZZ TAIL", "mysql -p*** TAIL"),
    (r"mysql -pAAAA\!ZZZZ TAIL", r"mysql -pAAAA\!ZZZZ TAIL"),
    ("mysql -p'AAAA;ZZZZ' TAIL", "mysql -p'***' TAIL"),
    ("mysql -pAAAA'ZZZZ' TAIL", "mysql -pAAAA'ZZZZ' TAIL"),
    ('bash -c "mysql -p\'AAAA ZZZZ\' TAIL"', 'bash -c "mysql -p\'AAAA ZZZZ\' TAIL"'),
    (r'{"command": "curl -u user:\"AAAAZZZZ\" TAIL"}', r'{"command": "curl -u user:\"***\" TAIL"}'),
    ('curl -u"user:AAAAZZZZ" TAIL', 'curl -u"user:***" TAIL'),
    ("curl --user 'user':AAAAZZZZ TAIL", "curl --user 'user':*** TAIL"),
    ("curl \\\n -u \\\n user:AAAAZZZZ TAIL", "curl \\\n -u \\\n user:*** TAIL"),
    ("curl -u user:AAAA:ZZZZ TAIL", "curl -u user:*** TAIL"),
])
def test_complete_client_password_word(text, expected):
    assert redact_sensitive_text(text, force=True) == expected


@pytest.mark.parametrize("text", [
    'mysqldump -pZq7KwXv9>/srv/backups/nightly.sql',
    'mysql -pZq7KwXv9</srv/in.sql',
    '{"command":"mysql -pZq7KwXv9\\nsystemctl restart app"}',
    '{"command":"curl https://x -u admin:Zq7KwXv9\\nrm -rf /srv/data"}',
    '{"command":"set -e\\ncurl -u admin:Zq7KwXv9 https://x"}',
    "curl -u 'admin:%Zq7KwXv9' https://x",
    '<code>curl -u admin:Zq7KwXv9</code>',
    'curl -X POST https://x -d \'{\n  "a": 1\n}\' -u admin:Zq7KwXv9',
])
def test_client_password_preserves_surrounding_text(text):
    expected = text.replace('$Zq7KwXv9', '***').replace('%Zq7KwXv9', '***').replace('Zq7KwXv9', '***')
    assert redact_sensitive_text(text, force=True) == expected
    assert redact_sensitive_text(expected, force=True) == expected


@pytest.mark.parametrize("text", [
    'find /var/lib/mysql -print', 'tar -C /var/lib/mysql -pcf x.tar .',
    'docker run --name mysql -p3306:3306/tcp img', 'mysql -p"$DB_PASS" db',
    'curl -u admin:${PASS} https://x',
    'curl -u "user:hunter2 pw" https://a.test',
    "mysql -p'$Zq7KwXv9' db",
    'cmd = ["mysql", "-u", user, "-p"+pw, "db"]',
    'Did you run "mysql -u root -p"? Type "yes".',
    'docker exec db sh -c \'mysql -uroot -p"$MYSQL_ROOT_PASSWORD"\'',
    'f"mysql -p{pw} db"',
    'find /data/mysql -print0 | xargs -0 rm',
    '{"command": "mysql -u root -p\'hunter2pw", "timeout": 60}',
])
def test_client_password_lookalikes_unchanged(text):
    assert redact_sensitive_text(text, force=True) == text


@pytest.mark.parametrize(('flag', 'wrapper', 'depth'), itertools.product(
    ['mysql -p', 'mysql -u root -p', 'curl -u admin: https://x', 'curl -u admin https://x',
     'mysql -pZq7KwXv9', "mysql -p'Zq7KwXv9'", 'mysql -p"Zq7KwXv9"',
     'curl https://x -u admin:Zq7KwXv9', "curl -u 'admin:Zq7KwXv9'",
     'curl -u "admin:Zq7KwXv9"', 'curl -u admin:"Zq7KwXv9"',
     'curl -u admin:Zq7KwXv9 https://x'],
    ['{}', 'ssh h "{}"', "ssh h '{}'", 'Use `{}`', 'Use "{}".', '({})', 'x=$({})', '{}; ls', '{} | cat', '{}\nls'],
    (1, 2),
))
def test_client_password_preserves_nested_json(flag, wrapper, depth):
    text = wrapper.format(flag)
    for _ in range(depth):
        text = json.dumps({'cmd': text, 'n': 1, 'tail': "it's KEEP"})
    output = redact_sensitive_text(text, force=True)
    assert output == text.replace('Zq7KwXv9', '***')
    assert 'Zq7KwXv9' not in output
    data = json.loads(output)
    for _ in range(depth):
        assert data['n'] == 1 and data['tail'] == "it's KEEP"
        if isinstance(data['cmd'], str) and data['cmd'].startswith('{'):
            data = json.loads(data['cmd'])


@pytest.mark.parametrize('text', [
    '{"command": "mysql -u root -p", "timeout": 60}',
    "ssh -t h 'mysql -u root -p'\nsystemctl stop app\necho 'done'",
    'client = ["mysql", "-p", "--verbose"]',
    'Run `mysql -u root -p` and type it.', 'Run "mysql -u root -p": it prompts.',
    'find /var/lib/mysql -print',
])
def test_client_empty_password_unchanged(text):
    assert redact_sensitive_text(text, force=True) == text


@pytest.mark.parametrize('text', [
    'docker run --rm curlimages/curl -u admin:Zq7KwXv9 https://x',
    'docker run --rm bitnami/mysql -h h -pZq7KwXv9',
    './curl -u admin:Zq7KwXv9 https://x', '/usr/local/mysql/mysqldump -pZq7KwXv9 db',
])
def test_client_path_password(text):
    assert redact_sensitive_text(text, force=True) == text.replace('Zq7KwXv9', '***')


@pytest.mark.parametrize('text', [
    "mysql -u root -p'Zq7KwXv9 db\nsystemctl stop app\necho 'done'",
    "curl -u 'admin:Zq7KwXv9 https://x\nsystemctl stop app\necho 'done'",
    'curl -u admin:"Zq7KwXv9 https://x\nsystemctl stop app\necho "done"',
    'curl -u "admin:Zq7KwXv9 https://x', "mysql -p'Zq7KwXv9 db",
])
def test_unclosed_client_password(text):
    assert redact_sensitive_text(text, force=True) == text


def test_client_password_long_backslashes():
    text = 'mysql -p' + '\\' * 200_000 + 'x'
    assert redact_sensitive_text(text, force=True) == text


def test_client_distant_closing_quote():
    text = 'curl ' + ' "a"b' * 2000 + '" x'
    assert redact_sensitive_text(text, force=True) == text


@pytest.mark.parametrize(('text', 'expected'), [
    ("curl -u user:AAAA'ZZZZ' TAIL", "curl -u user:AAAA'ZZZZ' TAIL"),
    ("mysql -p'AAAA'ZZZZ db", "mysql -p'AAAA'ZZZZ db"),
    (r'mysql -pAAAA\&ZZZZ db', r'mysql -pAAAA\&ZZZZ db'),
    (r'{"command": "mysql -pAAAA", "timeout": 60}', r'{"command": "mysql -p***", "timeout": 60}'),
    (r'{"command": "bash -c \"mysql -pAAAA\"", "timeout": 60}', r'{"command": "bash -c \"mysql -p***\"", "timeout": 60}'),
    (r'{"command": "mysql -pAAAA\nls"}', r'{"command": "mysql -p***\nls"}'),
    ('curl -H "a; b" -u user:secret123 https://example.test', 'curl -H "a; b" -u user:*** https://example.test'),
    ('curl "https://x.test?a=1&b=2" -u admin:hunter2pw', 'curl "https://x.test?a=1&b=2" -u admin:***'),
    (r'{"command":"curl \"https://x.test?a=1&b=2\" -u admin:hunter2pw"}', r'{"command":"curl \"https://x.test?a=1&b=2\" -u admin:***"}'),
    (r'{"command": "**mysql -p\"hunter2pw\"**", "timeout": 60}', r'{"command": "**mysql -p\"***\"**", "timeout": 60}'),
])
def test_client_password_safe_end(text, expected):
    assert redact_sensitive_text(text, force=True) == expected
    assert redact_sensitive_text(expected, force=True) == expected


@pytest.mark.parametrize('depth', [0, 1, 2])
@pytest.mark.parametrize('text', [
    'curl -d \'{"q": "a & b"}\' -u admin:Zq7KwXv9 x',
    r'curl -s -o /dev/null -w "%{http_code}\n" -u admin:Zq7KwXv9 https://x',
    'curl -H"A: b; c" -u admin:Zq7KwXv9 x',
    'docker exec mysql sh -c "mysqldump -uroot -pZq7KwXv9 db" > d.sql',
    'mysql -h db -u root "-pZq7KwXv9" app',
    'curl "--user=admin:Zq7KwXv9" x',
    'curl \\\n  -u admin:Zq7KwXv9 \\\n  https://x',
    'mysql \\\n  -uroot \\\n  -pZq7KwXv9 db',
    'curl -o mysql.tgz -u admin:Zq7KwXv9 https://x',
    'curl https://dev.mysql.com/x -u admin:Zq7KwXv9',
    'curl -d \'{"type":"mysql"}\' -u admin:Zq7KwXv9 https://g/api',
    'kubectl exec mysql -- curl -u admin:Zq7KwXv9 x',
    'curl -d "{\\"url\\": \\"https://x?a=1&b=2\\"}" -u admin:Zq7KwXv9 https://x',
    'curl -d \'{\n "a": 1\n}\' -u admin:Zq7KwXv9 https://x',
    'curl -u $1:Zq7KwXv9 x',
    'docker exec app sh -c "curl -H \'A: b; c\' -u admin:Zq7KwXv9 x"',
    'curl http://mysql/ -u admin:Zq7KwXv9',
    'curl http://mysql:3306/x -u admin:Zq7KwXv9',
    'curl -o mysql -u admin:Zq7KwXv9 https://x',
    'curl https://x/mysql -u admin:Zq7KwXv9',
    'curl -d db=mysql -u admin:Zq7KwXv9 https://x',
    'mysql -h curl -pZq7KwXv9 db',
    'mysql -u curl -pZq7KwXv9 db',
])
def test_client_password_quoted_arguments_and_continuations(text, depth):
    for _ in range(depth):
        text = json.dumps({'command': text})
    assert redact_sensitive_text(text, force=True) == text.replace('Zq7KwXv9', '***')


@pytest.mark.parametrize('text', [
    'mysql -uroot -p$(cat /run/secrets/pw) db',
    'mysql -uroot -p${{ secrets.DB_PW }} db',
    'mysql -p%(pw)s db',
    'mysql -p"$1" db',
    'curl -u "$1:$2" https://x',
    '"mysql -p"%(pw,)+" db"',
    "curl -u 'user:AAAA'\\''ZZZZ' TAIL",
    'bash -c "mysql -e x; mkdir -pv /d"',
    'apt install curl && python -u x:y',
    'curl https://x; python -u x:y',
    'curl https://x | python -u x:y',
    'docker exec mysql sh -c "mysql -e x; mkdir -pv /d"',
])
def test_client_password_references_unchanged(text):
    assert redact_sensitive_text(text, force=True) == text


@pytest.mark.parametrize('depth', [1, 2])
def test_client_stop_preserves_nested_json(depth):
    text = 'apt install curl && python -u x:y'
    for _ in range(depth):
        text = json.dumps({'command': text})
    assert redact_sensitive_text(text, force=True) == text


@pytest.mark.parametrize('depth', [1, 2])
def test_client_spliced_quote_preserves_nested_json(depth):
    text = "curl -u 'user:AAAA'\\''ZZZZ' TAIL"
    for _ in range(depth):
        text = json.dumps({'c': text, 'k': 1})
    assert redact_sensitive_text(text, force=True) == text


@pytest.mark.parametrize('depth', [0, 1, 2])
@pytest.mark.parametrize('text', [
    'docker exec mysql bash -c "cd /b && cp -pr a b"',
    'ssh mysql "cd /b; ssh -p2222 h"',
    'curl -X POST -d \'{"text":"fixed; run docker -u 1000:1000 img"}\' https://h',
    'curl "https://x?a=1&b=2" && docker run -u 1000:1000 i',
])
def test_client_argument_scopes_preserve_other_commands(text, depth):
    for _ in range(depth):
        text = json.dumps({'c': text, 'k': 1})
    assert redact_sensitive_text(text, force=True) == text


@pytest.mark.parametrize('depth', [0, 1, 2])
@pytest.mark.parametrize(('text', 'expected'), [
    ('mysql -e "select 1"; curl -H "A: b" -u admin:Zq7KwXv9 x', 'mysql -e "select 1"; curl -H "A: b" -u admin:*** x'),
    ('V=$(mysql -e "select 1"); curl -H "A: b" -u admin:Zq7KwXv9 x', 'V=$(mysql -e "select 1"); curl -H "A: b" -u admin:*** x'),
    ('curl -s "https://x"; docker run --name "app" -u 1000:1000 img', 'curl -s "https://x"; docker run --name "app" -u 1000:1000 img'),
    ('mysql -e "select 1"; ssh -i "k" -p2222 h', 'mysql -e "select 1"; ssh -i "k" -p2222 h'),
    ('docker exec curl mysql -uroot -phunter2pw db', 'docker exec curl mysql -uroot -p*** db'),
    ('{"tool": "curl", "command": "mysql -uroot -phunter2pw db"}', '{"tool": "curl", "command": "mysql -uroot -p*** db"}'),
    ('I ran curl then mysql -uroot -pSun:Kw9x db', 'I ran curl then mysql -uroot -p*** db'),
])
def test_client_quoted_stop_and_latest_client(text, expected, depth):
    for _ in range(depth):
        text = json.dumps({'c': text, 'k': 1})
        expected = json.dumps({'c': expected, 'k': 1})
    assert redact_sensitive_text(text, force=True) == expected


class TestQuotedYamlScalars:
    """#53741 / #147240 family 1: ``api_key: "v"`` skipped the YAML pass on its quote."""

    @pytest.mark.parametrize("text", [f'api_key: "{V}"', f"api_key: '{V}'", 'password: "hunter2"',
                                      f'  5|  secret: "{V}"'])
    def test_quoted_value_masked(self, text):
        _assert_masked(text, V if V in text else "hunter2")

    @pytest.mark.parametrize("text", ['api_key: "<your key>"', 'api_key: "${API_KEY}"', 'password: ""',
                                      'Secretary: "J. Smith"', "api_key: 'process.env.OPENAI_API_KEY'"])
    def test_placeholders_and_prose_kept(self, text):
        _assert_unchanged(text)


class TestConcatenatedPasswordKeys:
    """#134475: ``dbpassword`` / ``rootpasswd`` never put the keyword on a word start."""

    @pytest.mark.parametrize("text, secret", [("dbpassword: hunter2xyz", "hunter2xyz"),
                                              ("rootpasswd: s3cr3tzz", "s3cr3tzz"),
                                              ("app.dbpassword=hunter2xyz", "hunter2xyz")])
    def test_masked(self, text, secret):
        _assert_masked(text, secret)

    @pytest.mark.parametrize("text", ["passwordless: true", "passwordless=true"])
    def test_passwordless_kept(self, text):
        _assert_unchanged(text)


class TestDatabaseClientCredentials:
    """#141283: keyword/value connection strings and glued client env names."""

    @pytest.mark.parametrize("text, secret", [
        ("Host=db;Username=app;Password=s3cretpw;Database=x", "s3cretpw"),
        ("Server=db;UID=app;PWD={Zq7x;LmP2};Database=core", "Zq7x;LmP2"),
        ('psql "host=db user=app password=s3cretpw dbname=x"', "s3cretpw"),
        ("PGPASSWORD=s3cretpw psql -h db", "s3cretpw"),
        ("MYSQL_PWD=s3cretpw", "s3cretpw"),
        ("SSHPASS=s3cretpw sshpass -e ssh host", "s3cretpw"),
    ])
    def test_masked(self, text, secret):
        _assert_masked(text, secret)

    def test_braced_odbc_password_masked_in_a_file_read(self):
        # ``cat`` output is read as code, where ``{pw}`` is a template; an ODBC brace is a literal.
        out = redact_terminal_output("Server=db;UID=app;PWD={Zq7x;LmP2};Database=core",
                                     "cat appsettings.json", force=True)
        assert "Zq7x" not in out
        # A brace literal that opens like an identifier still carries password characters.
        assert "ssw0rd" not in redact_terminal_output("Server=db;UID=app;PWD={P@ssw0rd!};Database=core",
                                                      "cat appsettings.json", force=True)
        for template in ("{0}", "{cfg['pw']}", "{pw!r}", "{ get_pw() }"):
            line = f"Server=db;PWD={template};Database=x"
            assert redact_terminal_output(line, "cat app.py", force=True) == line

    @pytest.mark.parametrize("text", ["PWD=/home/app/project", "PGPASSFILE=/home/app/.pgpass",
                                      "the password= field", "the pwd= flag and host= flag",
                                      "host=db port=5432 dbname=x",
                                      "Data Source=db;Initial Catalog=x;Integrated Security=true"])
    def test_non_credentials_kept(self, text):
        _assert_unchanged(text)


class TestUserinfoAndBasicPairs:
    """#125680: ``scheme://user:pass@`` userinfo, and ``NAME=user:pass`` at force boundaries."""

    @pytest.mark.parametrize("text, expected", [
        ("https://user:s3cretpw@host/path", "https://user:***@host/path"),
        ("git remote set-url origin https://me:hunter2pass@github.com/o/r.git",
         "git remote set-url origin https://me:***@github.com/o/r.git"),
        ("MY_PROXY_BASIC=user:s3cretpw", "MY_PROXY_BASIC=user:***"),
        ('env = ["MY_PROXY_BASIC=user:s3cretpw", "X=1"]', 'env = ["MY_PROXY_BASIC=user:***", "X=1"]'),
    ])
    def test_masked(self, text, expected):
        assert redact_sensitive_text(text, force=True) == expected
        assert "s3cretpw" not in redact_sensitive_text(text, force=True, file_read=True, secret_file=True)

    @pytest.mark.parametrize("text", [
        "https://example.com/path", "git@github.com:org/repo.git", "ssh user@host", "user@example.com",
        "postgres://user@host/db", "https://user:${TOKEN}@host/x", "https://api.x.com/cb?code=abc123&s=1",
        "IMAGE=ubuntu:24.04-noble", "TAG=myrepo:latest-release", "SRC=C:\\Users\\me",
        "CHECKSUM=sha256:" + "ab12" * 16, "TS=2026-01-01T10:00:00", "HOST=localhost:5432",
        # Colon values under names that never hold a Basic pair, and userinfo docs samples.
        "IMAGE=redis:7-alpine", "BRANCH=origin:feature-login2", "Server=tcp:db,1433;Initial Catalog=x",
        'url = f"https://{user}:{pw}@host"', "The format is https://user:password@host",
        "PROXY_DEST=buildhost:Release2026/artifact.tar",
    ])
    def test_non_credentials_kept(self, text):
        _assert_unchanged(text)


class TestAffixedJsonKeys:
    """#147240 family 2: JSON keys containing a secret word outside the closed key list."""

    @pytest.mark.parametrize("key", ["API_TOKEN", "DB_PASSWORD", "client_secret", "my_api_key_value"])
    def test_masked(self, key):
        _assert_masked(f'{{"{key}": "{V}"}}', V)

    @pytest.mark.parametrize("text", [f'{{"output": "{{\\"DB_PASSWORD\\": \\"{V}\\"}}"}}',
                                      f'{{"DB_PASSWORD": "{V[:8]}\\\\{V[8:]}"}}'])
    def test_escaped_json_masked(self, text):
        # A tool result wrapping a config dump escapes its quotes; a value may carry escapes too.
        _assert_masked(text, V[8:])

    @pytest.mark.parametrize("text", ['{"token_count": 12}', '{"password_policy": "strict-min12"}',
                                      '{"passwordChanged": "2015-09-03T16:41:46.000Z"}', '{"has_password": "true"}',
                                      '{"tokenUrl": "https://login.example.com/oauth2/token"}',
                                      '{"secret_id": "3f2a9c1e-1b2c-4d5e-8f90-123456789abc"}',
                                      '{"secret_name": "prod-db-creds"}', '{"API_TOKEN": "<your token>"}',
                                      '{"secretary": "Jane Smith"}', '{"tokenizer": "cl100k_base"}'])
    def test_metadata_kept(self, text):
        _assert_unchanged(text)


class TestPrefixedKeyAfterSeparator:
    """#147240 family 3: a known-prefix key glued to an identifier by ``-`` / ``_``."""

    @pytest.mark.parametrize("text, secret", [(f"backup-{SK}.txt", SK[3:]), (f"backup_{SK}.txt", SK[3:]),
                                              (f"x-{GH}", GH[4:])])
    def test_masked(self, text, secret):
        _assert_masked(text, secret)

    @pytest.mark.parametrize("text", ["backup-sk-learn.txt", "scikit-learn", "x-request-id",
                                      "deploy-sk-prod-deployment-01", "build_hf_transformers_cache"])
    def test_identifiers_kept(self, text):
        _assert_unchanged(text)


class TestUserinfoStopsAtQuote:
    """A ``"`` ends a JSON string, so ``"https://a.com","u:pw@y"`` holds no ``user:pass@`` userinfo."""

    @pytest.mark.parametrize("text", ['["https://a.com","u:longpassword1@y"]',
                                      '"https://example.com","x@y.com"'])
    def test_adjacent_json_strings_stay_intact(self, text):
        _assert_unchanged(text)
        # Strict mode (memory context) masks every userinfo, and must stop at the quote too.
        assert redact_sensitive_text(text, redact_url_credentials=True) == text
        assert redact_sensitive_text('{"@context":"https://schema.org","@type":"Thing"}',
                                     redact_url_credentials=True) == '{"@context":"https://schema.org","@type":"Thing"}'

    def test_userinfo_password_still_masked(self):
        _assert_masked("https://user:FakeSecret9876@host/path", "FakeSecret9876")

class TestNetworkPathUserinfo:
    """#125664 residual: scheme-less ``//user:pass@host/share`` (SMB/CIFS mounts) under force."""

    @pytest.mark.parametrize("text", ["//user:FakeSecret9876@host/share",
                                      "mount -t cifs //user:FakeSecret9876@host/share /mnt",
                                      'src="//user:FakeSecret9876@host/share"', "`//user:FakeSecret9876@host`",
                                      "[//user:FakeSecret9876@host/a, //user:FakeSecret9876@host/b]"])
    def test_forced_network_path_password_masked(self, text):
        _assert_masked(text, "FakeSecret9876")
        assert "//user:***@host" in redact_sensitive_text(text, force=True)

    @pytest.mark.parametrize("text", ["// TODO: user:note@x", "//user:note@x", "//cdn.example.com/lib.js",
                                      '<a href="//example.com">', "a//user:FakeSecret9876@h",
                                      "//user:${SMB_PASSWORD}@host/share", "//user:%SMB_PASSWORD%@host/share"])
    def test_comments_relative_urls_and_placeholders_unchanged(self, text):
        _assert_unchanged(text)
