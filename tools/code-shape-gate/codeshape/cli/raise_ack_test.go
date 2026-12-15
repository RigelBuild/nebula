// SPDX-License-Identifier: MIT OR Apache-2.0

package cli

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/RigelBuild/nebula/tools/code-shape-gate/codeshape"
)

// raiseAckRow renders an allowlist that holds the wide directory at value with reason.
func raiseAckRow(value int, reason string) string {
	return fmt.Sprintf("files: {}\ndirs: \"wide\": {value: %d, reason: %q}\n", value, reason)
}

// raiseAckBodyFile writes a PR body with one line per argument and returns its path.
func raiseAckBodyFile(t *testing.T, lines ...string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "body.md")
	err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o600)
	if err != nil {
		t.Fatal(err)
	}
	return path
}

// raiseAckRun commits eleven files under wide with the base allowlist, then adds a twelfth file
// and writes the head allowlist. It runs the gate with env.
func raiseAckRun(t *testing.T, base, head string, env map[string]string) (int, string, string) {
	t.Helper()
	root := newFixtureRepo(t)
	writeConfigFiles(t, root, validConfig, base)
	for index := range 11 {
		trackedFile(t, root, fmt.Sprintf("wide/file-%02d.txt", index), "text\n")
	}
	commitFiles(t, root)
	writeConfigFiles(t, root, validConfig, head)
	trackedFile(t, root, "wide/file-11.txt", "text\n")
	command := exec.CommandContext(t.Context(), "git", "-C", root, "add", "--all")
	output, err := command.CombinedOutput()
	if err != nil {
		t.Fatalf("git add: %v: %s", err, output)
	}
	var stdout, stderr strings.Builder
	code := Main(t.Context(), []string{root}, func(key string) string { return env[key] }, &stdout, &stderr)
	return code, stdout.String(), stderr.String()
}

func TestGateBaseDirRaiseNeedsAckLine(t *testing.T) {
	const baseReason = "record decisions together"
	const ruledReason = "record decisions together (RIG-16250)"
	tests := []struct {
		name        string
		base        string
		head        string
		bodyLines   []string
		bodyUnset   bool
		bodyMarker  string
		wantCode    int
		wantSkipLog bool
	}{
		{
			name:        "body file takes precedence over skip marker",
			base:        raiseAckRow(11, baseReason),
			head:        raiseAckRow(12, ruledReason),
			bodyLines:   []string{"No acknowledgement in this body."},
			bodyUnset:   false,
			bodyMarker:  GATE_PR_BODY,
			wantCode:    1,
			wantSkipLog: false,
		},
		{
			name:        "ci skip marker skips acknowledgement check",
			base:        raiseAckRow(11, baseReason),
			head:        raiseAckRow(12, ruledReason),
			bodyLines:   nil,
			bodyUnset:   true,
			bodyMarker:  GATE_PR_BODY,
			wantCode:    0,
			wantSkipLog: true,
		},
		{
			name:        "neither body setting fails closed",
			base:        raiseAckRow(11, baseReason),
			head:        raiseAckRow(12, ruledReason),
			bodyLines:   nil,
			bodyUnset:   true,
			bodyMarker:  "",
			wantCode:    1,
			wantSkipLog: false,
		},
		{
			name:        "wrong body marker fails closed",
			base:        raiseAckRow(11, baseReason),
			head:        raiseAckRow(12, ruledReason),
			bodyLines:   nil,
			bodyUnset:   true,
			bodyMarker:  "ci-skip-extra",
			wantCode:    1,
			wantSkipLog: false,
		},
		{
			name:        "matching single line passes",
			base:        raiseAckRow(11, baseReason),
			head:        raiseAckRow(12, ruledReason),
			bodyLines:   []string{"Allowlist-raise: wide 12 RIG-16250"},
			bodyUnset:   false,
			bodyMarker:  "",
			wantCode:    0,
			wantSkipLog: false,
		},
		{
			name:        "raise without a line fails",
			base:        raiseAckRow(11, baseReason),
			head:        raiseAckRow(12, ruledReason),
			bodyLines:   []string{"No acknowledgement in this body."},
			bodyUnset:   false,
			bodyMarker:  "",
			wantCode:    1,
			wantSkipLog: false,
		},
		{
			name:        "raise without a ruling key fails",
			base:        raiseAckRow(11, baseReason),
			head:        raiseAckRow(12, baseReason),
			bodyLines:   []string{"Allowlist-raise: wide 12 RIG-16250"},
			bodyUnset:   false,
			bodyMarker:  "",
			wantCode:    1,
			wantSkipLog: false,
		},
		{
			name:        "acknowledgement key differing from row fails",
			base:        raiseAckRow(11, baseReason),
			head:        raiseAckRow(12, ruledReason),
			bodyLines:   []string{"Allowlist-raise: wide 12 RIG-1"},
			bodyUnset:   false,
			bodyMarker:  "",
			wantCode:    1,
			wantSkipLog: false,
		},
		{
			name:        "declared count differing from head fails",
			base:        raiseAckRow(11, baseReason),
			head:        raiseAckRow(12, ruledReason),
			bodyLines:   []string{"Allowlist-raise: wide 11 RIG-16250"},
			bodyUnset:   false,
			bodyMarker:  "",
			wantCode:    1,
			wantSkipLog: false,
		},
		{
			name:        "two matching lines fail",
			base:        raiseAckRow(11, baseReason),
			head:        raiseAckRow(12, ruledReason),
			bodyLines:   []string{"Allowlist-raise: wide 12 RIG-16250", "Allowlist-raise: wide 12 RIG-16250"},
			bodyUnset:   false,
			bodyMarker:  "",
			wantCode:    1,
			wantSkipLog: false,
		},
		{
			name:        "reusing base ruling key fails",
			base:        raiseAckRow(11, ruledReason),
			head:        raiseAckRow(12, ruledReason),
			bodyLines:   []string{"Allowlist-raise: wide 12 RIG-16250"},
			bodyUnset:   false,
			bodyMarker:  "",
			wantCode:    1,
			wantSkipLog: false,
		},
		{
			name:        "missing body file path keeps finding",
			base:        raiseAckRow(11, baseReason),
			head:        raiseAckRow(12, ruledReason),
			bodyLines:   nil,
			bodyUnset:   true,
			bodyMarker:  "",
			wantCode:    1,
			wantSkipLog: false,
		},
		{
			name:        "unreadable body file fails closed",
			base:        raiseAckRow(11, baseReason),
			head:        raiseAckRow(12, ruledReason),
			bodyLines:   nil,
			bodyUnset:   false,
			bodyMarker:  "",
			wantCode:    2,
			wantSkipLog: false,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			env := map[string]string{"GATE_BASE": "HEAD"}
			if tt.bodyMarker != "" {
				env[gatePRBodyEnv] = tt.bodyMarker
			}
			if !tt.bodyUnset {
				if tt.name == "unreadable body file fails closed" {
					env[gatePRBodyFileEnv] = filepath.Join(t.TempDir(), "missing.md")
				} else {
					env[gatePRBodyFileEnv] = raiseAckBodyFile(t, tt.bodyLines...)
				}
			}
			code, stdout, stderr := raiseAckRun(t, tt.base, tt.head, env)
			if tt.wantSkipLog && !strings.Contains(stdout, "skipped PR body acknowledgement check: GATE_PR_BODY=ci-skip") {
				t.Fatalf("stdout=%q want skip line", stdout)
			}
			if code != tt.wantCode {
				t.Fatalf("code=%d stdout=%q stderr=%q want=%d", code, stdout, stderr, tt.wantCode)
			}
			if tt.wantCode == 1 && !strings.Contains(stdout, "wide dirs value=12") {
				t.Fatalf("stdout=%q want directory finding", stdout)
			}
			if tt.wantCode == 2 && !strings.Contains(stderr, "PR body") {
				t.Fatalf("stderr=%q want PR body read error", stderr)
			}
		})
	}
}

func TestCitesNewRuling(t *testing.T) {
	tests := []struct {
		name     string
		ruling   string
		entry    string
		previous string
		exists   bool
		want     bool
	}{
		{
			name:     "new ruling cited by head",
			ruling:   "RIG-16250",
			entry:    "record decisions together (RIG-16250)",
			previous: "record decisions together",
			exists:   true,
			want:     true,
		},
		{
			name:     "ruling absent from head",
			ruling:   "RIG-16250",
			entry:    "record decisions together",
			previous: "record decisions together",
			exists:   true,
			want:     false,
		},
		{
			name:     "ruling already cited by base",
			ruling:   "RIG-16250",
			entry:    "record decisions together (RIG-16250)",
			previous: "prior raise (RIG-16250)",
			exists:   true,
			want:     false,
		},
		{
			name:     "new row with ruling",
			ruling:   "RIG-16250",
			entry:    "record decisions together (RIG-16250)",
			previous: "",
			exists:   false,
			want:     true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			entry := codeshape.Entry{ID: "", Value: 0, Reason: tt.entry}
			previous := codeshape.Entry{ID: "", Value: 0, Reason: tt.previous}
			if got := citesNewRuling(tt.ruling, entry, previous, tt.exists); got != tt.want {
				t.Fatalf("citesNewRuling() = %t, want %t", got, tt.want)
			}
		})
	}
}
