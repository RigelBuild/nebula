// SPDX-License-Identifier: MIT OR Apache-2.0

package cli

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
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
	raiseBase := raiseAckRow(11, baseReason)
	raiseHead := raiseAckRow(12, ruledReason)
	gate := func(path string) map[string]string {
		return map[string]string{"GATE_BASE": "HEAD", "GATE_PR_BODY_FILE": path}
	}
	t.Run("matching single line passes", func(t *testing.T) {
		path := raiseAckBodyFile(t, "Allowlist-raise: wide 12 RIG-16250")
		code, stdout, stderr := raiseAckRun(t, raiseBase, raiseHead, gate(path))
		if code != 0 || stdout != "" {
			t.Fatalf("code=%d stdout=%q stderr=%q want=0", code, stdout, stderr)
		}
	})
	t.Run("raise without a line fails", func(t *testing.T) {
		path := raiseAckBodyFile(t, "No acknowledgement in this body.")
		code, stdout, stderr := raiseAckRun(t, raiseBase, raiseHead, gate(path))
		if code != 1 || !strings.Contains(stdout, "wide dirs value=12 limit=10") {
			t.Fatalf("code=%d stdout=%q stderr=%q want=1", code, stdout, stderr)
		}
	})
	t.Run("count that differs from head fails", func(t *testing.T) {
		path := raiseAckBodyFile(t, "Allowlist-raise: wide 11 RIG-16250")
		code, stdout, stderr := raiseAckRun(t, raiseBase, raiseHead, gate(path))
		if code != 1 || !strings.Contains(stdout, "wide dirs value=12 limit=10") {
			t.Fatalf("code=%d stdout=%q stderr=%q want=1", code, stdout, stderr)
		}
	})
	t.Run("ruling key that differs from the row fails", func(t *testing.T) {
		path := raiseAckBodyFile(t, "Allowlist-raise: wide 12 RIG-1")
		code, stdout, stderr := raiseAckRun(t, raiseBase, raiseHead, gate(path))
		if code != 1 || !strings.Contains(stdout, "wide dirs value=12 limit=10") {
			t.Fatalf("code=%d stdout=%q stderr=%q want=1", code, stdout, stderr)
		}
	})
	t.Run("two matching lines fail", func(t *testing.T) {
		path := raiseAckBodyFile(t, "Allowlist-raise: wide 12 RIG-16250", "Allowlist-raise: wide 12 RIG-16250")
		code, stdout, stderr := raiseAckRun(t, raiseBase, raiseHead, gate(path))
		if code != 1 || !strings.Contains(stdout, "wide dirs value=12 limit=10") {
			t.Fatalf("code=%d stdout=%q stderr=%q want=1", code, stdout, stderr)
		}
	})
	t.Run("reason without a ruling key fails despite a matching line", func(t *testing.T) {
		path := raiseAckBodyFile(t, "Allowlist-raise: wide 12 RIG-16250")
		code, stdout, stderr := raiseAckRun(t, raiseBase, raiseAckRow(12, baseReason), gate(path))
		if code != 1 || !strings.Contains(stdout, "wide dirs value=12 limit=10") {
			t.Fatalf("code=%d stdout=%q stderr=%q want=1", code, stdout, stderr)
		}
	})
	t.Run("reason reusing the base ruling key fails despite a matching line", func(t *testing.T) {
		path := raiseAckBodyFile(t, "Allowlist-raise: wide 12 RIG-16250")
		code, stdout, stderr := raiseAckRun(t, raiseAckRow(11, ruledReason), raiseAckRow(12, ruledReason), gate(path))
		if code != 1 || !strings.Contains(stdout, "wide dirs value=12 limit=10") {
			t.Fatalf("code=%d stdout=%q stderr=%q want=1", code, stdout, stderr)
		}
	})
	t.Run("unreadable body file fails closed", func(t *testing.T) {
		path := filepath.Join(t.TempDir(), "missing.md")
		code, _, stderr := raiseAckRun(t, raiseBase, raiseHead, gate(path))
		if code != 2 || !strings.Contains(stderr, "PR body") {
			t.Fatalf("code=%d stderr=%q want=2", code, stderr)
		}
	})
}
