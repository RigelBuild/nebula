package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestMissingRepoPointerReportedAndSweepContinues checks a workspace with a .jj dir and no .jj/repo is reported as
// broken and does not fail the run. An idle orphaned workspace beside it must still be swept and named.
func TestMissingRepoPointerReportedAndSweepContinues(t *testing.T) {
	isolateHome(t)
	root, orphan, _ := orphanFixture(t, "ws-orphan")
	broken := filepath.Join(root, "ws-broken")
	mustMkdir(t, filepath.Join(broken, jjDir))
	mustWrite(t, filepath.Join(broken, "README.md"), "x\n")
	cotal, argsFile := recordingCotal(t)
	var stdout, stderr bytes.Buffer
	code := runIsolated(t, []string{"-apply", "-root", root, "-cotal", cotal, "-to", testRecipient}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("exit = %d, want 0 with a broken workspace; stdout %q stderr %q", code, stdout.String(), stderr.String())
	}
	if !strings.Contains(stdout.String(), "workspace "+broken+": skipped: broken: no repo pointer") {
		t.Fatalf("broken workspace not reported as broken: stdout %q", stdout.String())
	}
	if !strings.Contains(stdout.String(), "workspace "+orphan+": skipped: orphaned-store") {
		t.Fatalf("sweep stopped before the orphaned workspace: stdout %q", stdout.String())
	}
	sent, err := os.ReadFile(argsFile)
	if err != nil {
		t.Fatalf("broken workspace not sent to the report recipient: %v; stdout %q", err, stdout.String())
	}
	if !strings.Contains(string(sent), broken+": not inspected (broken: no repo pointer)") {
		t.Fatalf("report %q does not name the broken workspace and its reason", sent)
	}
}
