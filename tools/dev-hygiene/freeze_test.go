package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// TestCleanLandedIdleDeletedUnderApply checks a clean, landed, idle workspace is reclaimed by an apply sweep.
func TestCleanLandedIdleDeletedUnderApply(t *testing.T) {
	f := newJJFixture(t)
	dir := f.secondary("frozen")
	backdate(t, dir, time.Now().Add(-100*time.Hour))
	var stdout bytes.Buffer
	kept, err := cleanWorkspaces(t.Context(), sweepConfig(f, true), nil, &printer{w: &stdout})
	if err != nil {
		t.Fatalf("sweep error: %v\nstdout:\n%s", err, stdout.String())
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatalf("clean workspace was not removed: %v\nstdout:\n%s", err, stdout.String())
	}
	if keptFor(kept, dir) {
		t.Fatalf("reclaimed workspace appears in kept: %+v\nstdout:\n%s", kept, stdout.String())
	}
	if !strings.Contains(stdout.String(), "reclaimed: 1 workspace(s),") {
		t.Fatalf("reclaimed summary missing: %q", stdout.String())
	}
	if names := f.jj(f.primary, "workspace", "list", "-T", `name ++ "\n"`); strings.Contains(names, "frozen") {
		t.Fatalf("reclaimed workspace remains registered: %q", names)
	}
}

// TestMarkedWorkspaceFinishedUnderApply completes a marker after its workspace was forgotten.
func TestMarkedWorkspaceFinishedUnderApply(t *testing.T) {
	f := newJJFixture(t)
	dir := f.secondary("marked")
	f.jj(f.primary, "workspace", "forget", "marked")
	mustWrite(t, filepath.Join(dir, workspaceMarker), f.primary+"\tmarked\n")
	var stdout bytes.Buffer
	kept, err := cleanWorkspaces(t.Context(), sweepConfig(f, true), nil, &printer{w: &stdout})
	if err != nil {
		t.Fatalf("sweep error: %v", err)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatalf("marked workspace remains: %v", err)
	}
	if keptFor(kept, dir) {
		t.Fatalf("finished workspace remains in kept: %+v", kept)
	}
}

// TestTrashWorkspaceFinishedUnderApply completes a leftover trash directory.
func TestTrashWorkspaceFinishedUnderApply(t *testing.T) {
	f := newJJFixture(t)
	dir := f.secondary("trashed")
	trash := filepath.Join(f.root, trashPrefix+"trashed")
	if err := os.Rename(dir, trash); err != nil {
		t.Fatal(err)
	}
	mustWrite(t, filepath.Join(trash, workspaceMarker), f.primary+"\ttrashed\n")
	backdate(t, trash, time.Now().Add(-100*time.Hour))
	var stdout bytes.Buffer
	kept, err := cleanWorkspaces(t.Context(), sweepConfig(f, true), nil, &printer{w: &stdout})
	if err != nil {
		t.Fatalf("sweep error: %v", err)
	}
	if _, err := os.Stat(trash); !os.IsNotExist(err) {
		t.Fatalf("trash workspace remains: %v", err)
	}
	if keptFor(kept, trash) {
		t.Fatalf("finished trash remains in kept: %+v", kept)
	}
}

// TestTrashWorkspaceNameReuseRemainsRegistered leaves a trash marker beside a new workspace with the same name.
func TestTrashWorkspaceNameReuseRemainsRegistered(t *testing.T) {
	f := newJJFixture(t)
	trash := filepath.Join(f.root, trashPrefix+"reuse")
	mustMkdir(t, trash)
	mustWrite(t, filepath.Join(trash, workspaceMarker), f.primary+"\treuse\n")

	live := filepath.Join(f.root, "group", "reuse")
	mustMkdir(t, filepath.Dir(live))
	f.jj(f.primary, "workspace", "add", live, "--name", "reuse", "-r", "main")
	backdate(t, trash, time.Now().Add(-100*time.Hour))

	var stdout bytes.Buffer
	if _, err := cleanWorkspaces(t.Context(), sweepConfig(f, true), nil, &printer{w: &stdout}); err != nil {
		t.Fatalf("sweep error: %v\nstdout:\n%s", err, stdout.String())
	}
	if _, err := os.Stat(trash); !os.IsNotExist(err) {
		t.Fatalf("trash workspace remains: %v\nstdout:\n%s", err, stdout.String())
	}
	if names := f.jj(f.primary, "workspace", "list", "-T", `name ++ "\n"`); !strings.Contains("\n"+names, "\nreuse\n") {
		t.Fatalf("reused workspace was forgotten: %q\nstdout:\n%s", names, stdout.String())
	}
}
