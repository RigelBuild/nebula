// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
)

func assertTokenFileRefused(t *testing.T, path, want string, secrets ...string) {
	t.Helper()
	result := runTool(t, map[string]string{
		loginFileVariable:     path,
		"RIGEL_BACKUP_MIRROR": "/srv/mirror.git",
		upstreamVariable:      "https://example.com/git/x",
	})
	if result.code != 1 || !strings.Contains(result.stderr, want) {
		t.Errorf("run = %+v, want exit 1 with %q", result, want)
	}
	if !strings.Contains(result.stderr, loginFileVariable) || strings.Contains(result.stderr, path) {
		t.Errorf("stderr = %q, want %s and not the path", result.stderr, loginFileVariable)
	}
	for _, secret := range secrets {
		assertNoToken(t, result, secret)
	}
}

func TestSyncHTTPSRefusesBadTokenContent(t *testing.T) {
	const first, second = "rigel_sa_old-secret-1111111111", "rigel_sa_new-secret-2222222222"
	const malformed = "without whitespace or control characters"
	for _, test := range []struct{ name, content, want string }{
		{name: "empty", want: "is empty"},
		{name: "newline only", content: "\n", want: "is empty"},
		{name: "two lines", content: first + "\n" + second, want: malformed},
		{name: "inner space", content: first + " " + second, want: malformed},
		{name: "tab", content: first + "\t" + second, want: malformed},
		{name: "control character", content: first + "\x01" + second, want: malformed},
	} {
		t.Run(test.name, func(t *testing.T) {
			assertTokenFileRefused(t, writeTestFile(t, test.content), test.want, first, second)
		})
	}
}

func TestSyncHTTPSRefusesMissingTokenFile(t *testing.T) {
	assertTokenFileRefused(t, filepath.Join(t.TempDir(), "absent"), "cannot read token file")
}

func TestSyncHTTPSRefusesOpenTokenFile(t *testing.T) {
	path := writeTestFile(t, testToken+"\n")
	// Chmod, because the umask can narrow the mode given at creation.
	if err := os.Chmod(path, 0o644); err != nil { //nolint:gosec // G302: the open mode is under test.
		t.Fatal(err)
	}
	assertTokenFileRefused(t, path, "mode 0644", testToken)
}

func TestSyncHTTPSIgnoresConfiguredCredentialHelpers(t *testing.T) {
	marker := filepath.Join(t.TempDir(), "called")
	helper := "!f() { : > '" + marker + "'; echo username=x; echo password=wrong; }; f"
	t.Setenv("GIT_CONFIG_GLOBAL", writeTestFile(t, "[credential]\n\thelper = \""+helper+"\"\n"))
	syncedMirror(t)
	if _, err := os.Stat(marker); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("configured credential helper ran: %v", err)
	}
}

func TestSyncHTTPSDoesNotPrintWrongToken(t *testing.T) {
	const wrong = "rigel_sa_wrong-secret-9876543210"
	fixture := newBackupFixture(t)
	fixture.commit(t, "one", "")
	server := newTLSUpstream(t, requireToken(gitBackend(t, fixture.root)))
	result := runTool(t, tokenEnvironment(t, fixture, server.URL+"/git/factory.git", wrong))
	if result.code != 1 || !strings.Contains(result.stderr, "fetch failed") {
		t.Fatalf("run = %+v, want fetch failure", result)
	}
	assertNoToken(t, result, wrong)
}

func TestSyncHTTPSRedactsEchoedTokenWhileTracing(t *testing.T) {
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
}

func TestSyncHTTPSKeepsTokenOutOfInheritedTraceFile(t *testing.T) {
	trace := filepath.Join(t.TempDir(), "curl.trace")
	t.Setenv("GIT_TRACE_CURL", trace)
	t.Setenv("GIT_TRACE_REDACT", "0")
	syncedMirror(t)
	content, err := os.ReadFile(trace)
	if errors.Is(err, os.ErrNotExist) {
		return
	}
	if err != nil {
		t.Fatal(err)
	}
	assertNoToken(t, commandRun{stdout: string(content)}, testToken)
}

func TestSyncHTTPSDoesNotSendTokenToRedirectTarget(t *testing.T) {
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
}

func TestSyncHTTPSVerifiesTLSDespiteInheritedSettings(t *testing.T) {
	fixture := newBackupFixture(t)
	t.Setenv("GIT_SSL_CAINFO", "")
	var received atomic.Int32
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		received.Add(1)
		w.WriteHeader(http.StatusUnauthorized)
	}))
	t.Cleanup(server.Close)
	t.Setenv("GIT_SSL_NO_VERIFY", "1")
	t.Setenv("GIT_CONFIG_GLOBAL", writeTestFile(t, "[http]\n\tsslVerify = false\n"))
	result := runTool(t, tokenEnvironment(t, fixture, server.URL+"/git/factory.git", testToken))
	if result.code != 1 || !strings.Contains(result.stderr, "fetch failed") {
		t.Fatalf("run = %+v, want fetch failure", result)
	}
	if got := received.Load(); got != 0 {
		t.Errorf("untrusted server received %d requests", got)
	}
}

type gitRecord struct {
	args             string
	fetchAskpass     string
	maintenanceLogin string
}

// Git arguments must be recorded before Git starts its real command.
func recordGit(t *testing.T) gitRecord {
	t.Helper()
	gitPath, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	record := gitRecord{
		args:             filepath.Join(dir, "args"),
		fetchAskpass:     filepath.Join(dir, "askpass"),
		maintenanceLogin: filepath.Join(dir, "login"),
	}
	script := "#!/bin/sh\n" +
		`printf '%s\n' "$@" >> '` + record.args + "'\n" +
		`case " $* " in` + "\n" +
		`*" fetch "*) printf '%s' "${GIT_ASKPASS-unset}" > '` + record.fetchAskpass + "' ;;\n" +
		`*" maintenance "*) printf '%s' "${` + helperVariable + `-unset}" > '` + record.maintenanceLogin + "' ;;\n" +
		"esac\n" +
		"exec '" + gitPath + `' "$@"` + "\n"
	if err := os.WriteFile(filepath.Join(dir, "git"), []byte(script), 0o700); err != nil { //nolint:gosec // G306: it must execute.
		t.Fatal(err)
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	return record
}

func readRecord(t *testing.T, path string) string {
	t.Helper()
	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(content)
}

func recordedRun(t *testing.T) gitRecord {
	t.Helper()
	fixture := newBackupFixture(t)
	fixture.commit(t, "one", "")
	server := newTLSUpstream(t, requireToken(gitBackend(t, fixture.root)))
	env := tokenEnvironment(t, fixture, server.URL+"/git/factory.git", testToken)
	record := recordGit(t)
	if result := runTool(t, env); result.code != 0 {
		t.Fatalf("run = %+v, want success", result)
	}
	return record
}

func TestSyncHTTPSKeepsTokenOutOfGitArguments(t *testing.T) {
	args := readRecord(t, recordedRun(t).args)
	if !slices.Contains(strings.Split(args, "\n"), "fetch") {
		t.Fatalf("no fetch recorded: %q", args)
	}
	assertNoToken(t, commandRun{stdout: args}, testToken)
}

func TestSyncHTTPSRunsMaintenanceWithoutLogin(t *testing.T) {
	t.Setenv(helperVariable, testToken)
	record := recordedRun(t)
	args := strings.Split(readRecord(t, record.args), "\n")
	for _, want := range []string{"--no-auto-maintenance", "core.hooksPath=/dev/null"} {
		if !slices.Contains(args, want) {
			t.Errorf("Git arguments lack %q", want)
		}
	}
	if got := readRecord(t, record.maintenanceLogin); got != "unset" {
		t.Error("maintenance inherited the login variable")
	}
}

func TestSyncHTTPSFetchHasEmptyAskpass(t *testing.T) {
	t.Setenv("GIT_ASKPASS", "/nonexistent/prompt")
	if got := readRecord(t, recordedRun(t).fetchAskpass); got != "" {
		t.Errorf("GIT_ASKPASS = %q, want empty", got)
	}
}
