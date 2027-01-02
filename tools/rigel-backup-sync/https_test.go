// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"encoding/base64"
	"encoding/pem"
	"errors"
	"io"
	"maps"
	"net/http"
	"net/http/cgi"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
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

func TestSyncHTTPS(t *testing.T) {
	// synced returns a mirror that already holds the second of two upstream commits.
	synced := func(t *testing.T) (backupFixture, map[string]string, string, string) {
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

	t.Run("brings a new upstream commit to the mirror", func(t *testing.T) {
		fixture, env, _, _ := synced(t)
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
	})

	t.Run("refuses a rewound upstream", func(t *testing.T) {
		fixture, env, base, head := synced(t)
		runGit(t, fixture.root, "--git-dir", fixture.upstream, "update-ref", "refs/heads/main", base)
		result := runTool(t, env)
		if result.code != 1 || !strings.Contains(result.stderr, "is not an ancestor of upstream main") {
			t.Fatalf("run = %+v, want non-fast-forward refusal", result)
		}
		if got := fixture.mirrorMain(t); got != head {
			t.Errorf("mirror main = %q, want %q", got, head)
		}
	})

	t.Run("fails when upstream main is deleted", func(t *testing.T) {
		fixture, env, _, head := synced(t)
		runGit(t, fixture.root, "--git-dir", fixture.upstream, "update-ref", "-d", "refs/heads/main")
		result := runTool(t, env)
		if result.code != 1 || !strings.Contains(result.stderr, "fetch failed") {
			t.Fatalf("run = %+v, want fetch failure", result)
		}
		if got := fixture.mirrorMain(t); got != head {
			t.Errorf("mirror main = %q, want %q", got, head)
		}
	})

	t.Run("leaves the breakglass branch alone", func(t *testing.T) {
		fixture, env, _, head := synced(t)
		runGit(t, fixture.root, "--git-dir", fixture.mirror, "update-ref", "refs/heads/breakglass", head)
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
	})

	t.Run("ignores configured credential helpers", func(t *testing.T) {
		marker := filepath.Join(t.TempDir(), "called")
		helper := "!f() { : > '" + marker + "'; echo username=x; echo password=wrong; }; f"
		t.Setenv("GIT_CONFIG_GLOBAL", writeTestFile(t, "[credential]\n\thelper = \""+helper+"\"\n"))
		synced(t)
		if _, err := os.Stat(marker); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("configured credential helper ran: %v", err)
		}
	})

	t.Run("does not print a wrong token", func(t *testing.T) {
		const wrong = "rigel_sa_wrong-secret-9876543210"
		fixture := newBackupFixture(t)
		fixture.commit(t, "one", "")
		server := newTLSUpstream(t, requireToken(gitBackend(t, fixture.root)))
		result := runTool(t, tokenEnvironment(t, fixture, server.URL+"/git/factory.git", wrong))
		if result.code != 1 || !strings.Contains(result.stderr, "fetch failed") {
			t.Fatalf("run = %+v, want fetch failure", result)
		}
		assertNoToken(t, result, wrong)
	})

	t.Run("does not print a token the server echoes while Git traces", func(t *testing.T) {
		fixture := newBackupFixture(t)
		server := newTLSUpstream(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, password, ok := r.BasicAuth()
			if !ok {
				w.Header().Set("WWW-Authenticate", "Basic")
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			w.Header().Set("Content-Type", "text/plain")
			w.WriteHeader(http.StatusForbidden)
			if _, err := io.WriteString(w, "denied "+password+" "+r.Header.Get("Authorization")); err != nil {
				t.Errorf("writing response: %v", err)
			}
		}))
		t.Setenv("GIT_TRACE", "1")
		t.Setenv("GIT_TRACE_CURL", "1")
		t.Setenv("GIT_CURL_VERBOSE", "1")
		t.Setenv("GIT_TRACE_REDACT", "0")
		result := runTool(t, tokenEnvironment(t, fixture, server.URL+"/git/factory.git", testToken))
		if result.code != 1 || !strings.Contains(result.stderr, "denied [redacted]") {
			t.Fatalf("run = %+v, want redacted refusal", result)
		}
		assertNoToken(t, result, testToken)
	})

	t.Run("refuses a token file with two lines without printing either", func(t *testing.T) {
		const oldToken, newToken = "rigel_sa_old-secret-1111111111", "rigel_sa_new-secret-2222222222"
		fixture := newBackupFixture(t)
		fixture.commit(t, "one", "")
		server := newTLSUpstream(t, requireToken(gitBackend(t, fixture.root)))
		env := tokenEnvironment(t, fixture, server.URL+"/git/factory.git", oldToken+"\n"+newToken)
		result := runTool(t, env)
		if result.code != 1 || !strings.Contains(result.stderr, "without whitespace or control characters") {
			t.Fatalf("run = %+v, want token refusal", result)
		}
		assertNoToken(t, result, oldToken)
		assertNoToken(t, result, newToken)
	})

	t.Run("does not write the token to an inherited trace file", func(t *testing.T) {
		trace := filepath.Join(t.TempDir(), "curl.trace")
		t.Setenv("GIT_TRACE_CURL", trace)
		t.Setenv("GIT_TRACE_REDACT", "0")
		synced(t)
		content, err := os.ReadFile(trace)
		if errors.Is(err, os.ErrNotExist) {
			return
		}
		if err != nil {
			t.Fatal(err)
		}
		assertNoToken(t, commandRun{stdout: string(content)}, testToken)
	})

	t.Run("does not send the token to a redirect target", func(t *testing.T) {
		fixture := newBackupFixture(t)
		fixture.commit(t, "one", "")
		var received atomic.Int32
		other := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			received.Add(1)
			w.Header().Set("WWW-Authenticate", "Basic")
			w.WriteHeader(http.StatusUnauthorized)
		}))
		t.Cleanup(other.Close)
		var authenticated atomic.Int32
		server := newTLSUpstream(t, requireToken(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			authenticated.Add(1)
			http.Redirect(w, r, other.URL+r.URL.RequestURI(), http.StatusFound)
		})))
		result := runTool(t, tokenEnvironment(t, fixture, server.URL+"/git/factory.git", testToken))
		if result.code != 1 {
			t.Fatalf("run = %+v, want fetch failure", result)
		}
		if authenticated.Load() == 0 {
			t.Error("upstream host never received the token")
		}
		if got := received.Load(); got != 0 {
			t.Errorf("redirect target received %d requests", got)
		}
		assertNoToken(t, result, testToken)
	})
}

func TestSyncHTTPSConfigurationErrors(t *testing.T) {
	const (
		keyFile    = "RIGEL_BACKUP_KEY_FILE"
		knownHosts = "RIGEL_BACKUP_KNOWN_HOSTS"
		tokenFile  = "RIGEL_BACKUP_TOKEN_FILE"
		upstream   = "RIGEL_BACKUP_UPSTREAM"
	)
	login := []string{tokenFile, keyFile, knownHosts}
	sshPair := map[string]string{tokenFile: "t", keyFile: "k", knownHosts: "h"}
	withUpstream := func(value string) map[string]string {
		return map[string]string{tokenFile: "t", upstream: value}
	}
	badUpstream := []string{upstream}
	for _, test := range []struct {
		name     string
		env      map[string]string
		wantText []string
	}{
		{name: "no login", wantText: login},
		{name: "token and SSH pair", env: sshPair, wantText: login},
		{name: "token and key file", env: map[string]string{tokenFile: "t", keyFile: "k"}, wantText: login},
		{name: "token and known hosts", env: map[string]string{tokenFile: "t", knownHosts: "h"}, wantText: login},
		{name: "key file only", env: map[string]string{keyFile: "k"}, wantText: login},
		{name: "known hosts only", env: map[string]string{knownHosts: "h"}, wantText: login},
		{name: "plain HTTP", env: withUpstream("http://example.com/git/x"), wantText: badUpstream},
		{name: "SSH URL", env: withUpstream("git@example.com:x/y.git"), wantText: badUpstream},
		{name: "local path", env: withUpstream("/srv/x.git"), wantText: badUpstream},
		{name: "no host", env: withUpstream("https:///git/x"), wantText: badUpstream},
		{name: "user in URL", env: withUpstream("https://hunter2@example.com/git/x"), wantText: badUpstream},
		{name: "password in URL", env: withUpstream("https://u:hunter2@example.com/git/x"), wantText: badUpstream},
		{name: "unparsable URL", env: withUpstream("https://u:hunter2@exa mple.com/%zz"), wantText: badUpstream},
	} {
		t.Run(test.name, func(t *testing.T) {
			env := map[string]string{"RIGEL_BACKUP_MIRROR": "/srv/mirror.git", upstream: "https://example.com/git/x"}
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

	for _, test := range []struct {
		name    string
		content string
		missing bool
		want    string
	}{
		{name: "empty token file", want: "is empty"},
		{name: "newline-only token file", content: "\n", want: "is empty"},
		{name: "missing token file", missing: true, want: "cannot read token file"},
	} {
		t.Run(test.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "absent")
			if !test.missing {
				path = writeTestFile(t, test.content)
			}
			result := runTool(t, map[string]string{
				tokenFile:             path,
				"RIGEL_BACKUP_MIRROR": "/srv/mirror.git",
				upstream:              "https://example.com/git/x",
			})
			if result.code != 1 || !strings.Contains(result.stderr, test.want) {
				t.Errorf("run = %+v, want exit 1 with %q", result, test.want)
			}
			if !strings.Contains(result.stderr, tokenFile) || strings.Contains(result.stderr, path) {
				t.Errorf("stderr = %q, want %s and not the path", result.stderr, tokenFile)
			}
		})
	}
}
