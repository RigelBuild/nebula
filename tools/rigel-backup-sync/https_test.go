// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"encoding/base64"
	"encoding/pem"
	"maps"
	"net/http"
	"net/http/cgi"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

const testToken = "rigel_sa_test-secret-0123456789"

// gitBackend serves the repositories under root at /git/<name>.
func gitBackend(t *testing.T, root string) http.Handler {
	t.Helper()
	gitPath, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	return &cgi.Handler{
		Path: gitPath,
		Args: []string{"http-backend"},
		Root: "/git",
		Env: []string{
			"GIT_PROJECT_ROOT=" + root,
			"GIT_HTTP_EXPORT_ALL=1",
			"GIT_CONFIG_NOSYSTEM=1",
			"GIT_CONFIG_GLOBAL=/dev/null",
		},
	}
}

func requireToken(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, password, ok := r.BasicAuth()
		if !ok || password != testToken {
			w.Header().Set("WWW-Authenticate", "Basic")
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// newTLSUpstream starts an HTTPS server and makes Git trust its certificate.
// All httptest TLS servers share that certificate.
func newTLSUpstream(t *testing.T, handler http.Handler) *httptest.Server {
	t.Helper()
	server := httptest.NewTLSServer(handler)
	t.Cleanup(server.Close)
	ca := filepath.Join(t.TempDir(), "ca.pem")
	block := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: server.Certificate().Raw})
	if err := os.WriteFile(ca, block, 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("GIT_SSL_CAINFO", ca)
	return server
}

func writeTestFile(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "file")
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

type commandRun struct {
	code   int
	stdout string
	stderr string
}

func runTool(t *testing.T, env map[string]string) commandRun {
	t.Helper()
	var stdout, stderr strings.Builder
	code := run(t.Context(), func(name string) string { return env[name] }, &stdout, &stderr)
	return commandRun{code: code, stdout: stdout.String(), stderr: stderr.String()}
}

func tokenEnvironment(t *testing.T, fixture backupFixture, upstream, token string) map[string]string {
	t.Helper()
	return map[string]string{
		"RIGEL_BACKUP_TOKEN_FILE": writeTestFile(t, token+"\n"),
		"RIGEL_BACKUP_MIRROR":     fixture.mirror,
		"RIGEL_BACKUP_UPSTREAM":   upstream,
	}
}

func assertNoToken(t *testing.T, result commandRun, token string) {
	t.Helper()
	encoded := base64.StdEncoding.EncodeToString([]byte("rigel:" + token))
	for _, secret := range []string{token, encoded} {
		if strings.Contains(result.stdout, secret) || strings.Contains(result.stderr, secret) {
			t.Errorf("output leaks the token: stdout %q, stderr %q", result.stdout, result.stderr)
		}
	}
}

func syncedMirror(t *testing.T) (backupFixture, map[string]string, string, string) {
	t.Helper()
	fixture := newBackupFixture(t)
	base := fixture.commit(t, "one", "")
	head := fixture.commit(t, "two", "")
	server := newTLSUpstream(t, requireToken(gitBackend(t, fixture.root)))
	env := tokenEnvironment(t, fixture, server.URL+"/git/factory.git", testToken)
	result := runTool(t, env)
	if want := successPrefix + " main=" + head + "\n"; result.code != 0 || result.stdout != want {
		t.Fatalf("initial run = %+v, want %q", result, want)
	}
	assertNoToken(t, result, testToken)
	return fixture, env, base, head
}

func TestSyncHTTPSBringsNewCommit(t *testing.T) {
	fixture, env, _, _ := syncedMirror(t)
	head := fixture.commit(t, "three", "")
	result := runTool(t, env)
	if result.code != 0 || result.stdout != successPrefix+" main="+head+"\n" {
		t.Fatalf("run = %+v, want success for %s", result, head)
	}
	if got := fixture.mirrorMain(t); got != head {
		t.Errorf("mirror main = %q, want %q", got, head)
	}
	config, err := os.ReadFile(filepath.Join(fixture.mirror, "config"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(config), testToken) {
		t.Error("mirror Git config holds the token")
	}
}

func TestSyncHTTPSRefusesRewoundUpstream(t *testing.T) {
	fixture, env, base, head := syncedMirror(t)
	runGit(t, fixture.root, "--git-dir", fixture.upstream, "update-ref", "refs/heads/main", base)
	result := runTool(t, env)
	if result.code != 1 || !strings.Contains(result.stderr, "is not an ancestor of upstream main") {
		t.Fatalf("run = %+v, want non-fast-forward refusal", result)
	}
	if got := fixture.mirrorMain(t); got != head {
		t.Errorf("mirror main = %q, want %q", got, head)
	}
}

func TestSyncHTTPSFailsWhenMainDeleted(t *testing.T) {
	fixture, env, _, head := syncedMirror(t)
	runGit(t, fixture.root, "--git-dir", fixture.upstream, "update-ref", "-d", "refs/heads/main")
	result := runTool(t, env)
	if result.code != 1 || !strings.Contains(result.stderr, "fetch failed") {
		t.Fatalf("run = %+v, want fetch failure", result)
	}
	if got := fixture.mirrorMain(t); got != head {
		t.Errorf("mirror main = %q, want %q", got, head)
	}
}

func TestSyncHTTPSLeavesBreakglassAlone(t *testing.T) {
	fixture, env, base, head := syncedMirror(t)
	runGit(t, fixture.root, "--git-dir", fixture.mirror, "update-ref", "refs/heads/breakglass", head)
	runGit(t, fixture.root, "--git-dir", fixture.upstream, "update-ref", "refs/heads/breakglass", base)
	next := fixture.commit(t, "three", "")
	if result := runTool(t, env); result.code != 0 {
		t.Fatalf("run = %+v, want success", result)
	}
	if got := fixture.mirrorMain(t); got != next {
		t.Errorf("mirror main = %q, want %q", got, next)
	}
	if got := runGit(t, fixture.root, "--git-dir", fixture.mirror, "rev-parse", "refs/heads/breakglass"); got != head {
		t.Errorf("breakglass = %q, want %q", got, head)
	}
}

type configErrorCase struct {
	name     string
	env      map[string]string
	wantText []string
}

func assertConfigErrors(t *testing.T, cases []configErrorCase) {
	t.Helper()
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			env := map[string]string{
				"RIGEL_BACKUP_MIRROR": "/srv/mirror.git",
				upstreamVariable:      "https://example.com/git/x",
			}
			maps.Copy(env, test.env)
			result := runTool(t, env)
			if result.code != 2 {
				t.Errorf("exit code = %d, want 2", result.code)
			}
			for _, want := range test.wantText {
				if !strings.Contains(result.stderr, want) {
					t.Errorf("stderr = %q, want %q", result.stderr, want)
				}
			}
			if strings.Contains(result.stderr, "hunter2") {
				t.Errorf("stderr leaks URL user info: %q", result.stderr)
			}
		})
	}
}

func TestSyncHTTPSLoginSelectionErrors(t *testing.T) {
	const (
		token = loginFileVariable
		key   = keyFileVariable
		hosts = knownHostsVariable
	)
	login := []string{token, key, hosts}
	assertConfigErrors(t, []configErrorCase{
		{name: "no login", wantText: login},
		{name: "token and SSH pair", env: map[string]string{token: "t", key: "k", hosts: "h"}, wantText: login},
		{name: "token and key file", env: map[string]string{token: "t", key: "k"}, wantText: login},
		{name: "token and known hosts", env: map[string]string{token: "t", hosts: "h"}, wantText: login},
		{name: "key file only", env: map[string]string{key: "k"}, wantText: login},
		{name: "known hosts only", env: map[string]string{hosts: "h"}, wantText: login},
	})
}

func TestSyncHTTPSUpstreamErrors(t *testing.T) {
	var cases []configErrorCase
	for name, upstream := range map[string]string{
		"plain HTTP":      "http://example.com/git/x",
		"SSH URL":         "git@example.com:x/y.git",
		"local path":      "/srv/x.git",
		"no host":         "https:///git/x",
		"user in URL":     "https://hunter2@example.com/git/x",
		"password in URL": "https://u" + ":" + "hunter2" + "@example.com/git/x",
		"unparsable URL":  "https://u" + ":" + "hunter2" + "@exa mple.com/%zz",
		"equals in path":  "https://example.com/git/a.b=c",
		"query":           "https://example.com/git/x?ref",
		"empty query":     "https://example.com/git/x?",
		"fragment":        "https://example.com/git/x#part",
	} {
		cases = append(cases, configErrorCase{
			name:     name,
			env:      map[string]string{loginFileVariable: "t", upstreamVariable: upstream},
			wantText: []string{upstreamVariable},
		})
	}
	assertConfigErrors(t, cases)
}
