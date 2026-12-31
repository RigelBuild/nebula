package main

import (
	"bytes"
	"encoding/binary"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// TestForgottenWorkspaceNotInspectFailure checks a forgotten workspace is reported, not skipped.
func TestForgottenWorkspaceNotInspectFailure(t *testing.T) {
	f := newJJFixture(t)
	dir := f.secondary("forgot")
	f.jj(f.primary, "workspace", "forget", "forgot")
	backdate(t, dir, time.Now().Add(-100*time.Hour))
	var stdout bytes.Buffer
	kept, err := cleanWorkspaces(t.Context(), sweepConfig(f, false), nil, &printer{w: &stdout})
	if err != nil {
		t.Fatalf("sweep error: %v\nstdout:\n%s", err, stdout.String())
	}
	if strings.Contains(stdout.String(), "jj inspect failed") {
		t.Fatalf("forgotten workspace counted as an inspect failure:\n%s", stdout.String())
	}
	if !strings.Contains(stdout.String(), dir+": forgotten\n") {
		t.Fatalf("forgotten workspace not named as forgotten:\n%s", stdout.String())
	}
	if !strings.Contains(stdout.String(), "report forgotten: 1 workspace(s)") || strings.Contains(stdout.String(), "skip forgotten") {
		t.Fatalf("forgotten workspace not counted as a report, or counted as a skip:\n%s", stdout.String())
	}
	if !keptFor(kept, dir) {
		t.Fatalf("forgotten workspace not kept for the report: %+v", kept)
	}
	if _, err := os.Stat(filepath.Join(dir, "README.md")); err != nil {
		t.Fatalf("forgotten workspace was touched: %v", err)
	}
}

// forgotten adds a workspace, runs setup in it, then makes the store forget it.
func (f *jjFixture) forgotten(name string, setup func(dir string)) string {
	f.t.Helper()
	dir := f.secondary(name)
	if setup != nil {
		setup(dir)
	}
	f.jj(f.primary, "workspace", "forget", name)
	return dir
}

// landedWork commits a plain file, an executable and a symlink in dir, squash-merges them into main, and leaves
// an empty working-copy commit on top, so only an ancestor check can see the work.
func (f *jjFixture) landedWork(dir string) {
	f.t.Helper()
	mustWrite(f.t, filepath.Join(dir, "work.txt"), "landed work\n")
	mustWrite(f.t, filepath.Join(dir, "bin", "run.sh"), "#!/bin/sh\n")
	if err := os.Chmod(filepath.Join(dir, "bin", "run.sh"), 0o700); err != nil {
		f.t.Fatal(err)
	}
	if err := os.Symlink("work.txt", filepath.Join(dir, "link")); err != nil {
		f.t.Fatal(err)
	}
	f.jj(dir, "describe", "-m", "feat: landed")
	feature := f.jj(dir, "log", "--no-graph", "-r", "@", "-T", "commit_id")
	f.jj(dir, "new")
	f.jj(f.primary, "new", "main")
	f.jj(f.primary, "restore", "--from", feature, "--", "work.txt", "bin/run.sh", "link")
	f.jj(f.primary, "describe", "-m", "squash feature")
	f.jj(f.primary, "bookmark", "move", "main", "--to", "@")
	f.jj(f.primary, "git", "push", "--bookmark", "main")
	f.jj(f.primary, "new", "main")
}

// writeCheckout replaces the recorded operation of dir with one the store does not hold.
func writeCheckout(t *testing.T, dir, name string) {
	t.Helper()
	operation := bytes.Repeat([]byte{0xab}, 64)
	raw := binary.AppendUvarint([]byte{2<<3 | 2}, uint64(len(operation)))
	raw = append(raw, operation...)
	raw = binary.AppendUvarint(append(raw, 3<<3|2), uint64(len(name)))
	mustWrite(t, filepath.Join(dir, jjDir, "working_copy", "checkout"), string(append(raw, name...)))
}

// backdateLinks backdates dir including its symlinks. backdate follows a symlink, so it fails on a dangling one.
func backdateLinks(t *testing.T, dir string, at time.Time) {
	t.Helper()
	runIn(t, dir, "find", dir, "-exec", "touch", "-h", "-d", at.UTC().Format("2006-01-02T15:04:05Z"), "{}", "+")
}

// TestForgottenWorkspaceDeletedOnlyWhenProvenLanded runs a dry sweep and then an apply sweep over one root. Only a
// workspace whose every file is proven to be in trunk may be listed by the first and removed by the second.
func TestForgottenWorkspaceDeletedOnlyWhenProvenLanded(t *testing.T) {
	week := reclaimAge + 24*time.Hour
	f := newJJFixture(t)
	cases := []struct {
		name     string
		age      time.Duration
		setup    func(name string) string
		wantGone bool
	}{
		{name: "landed-empty", wantGone: true, setup: func(name string) string { return f.forgotten(name, nil) }},
		{name: "landed-squash", wantGone: true, setup: func(name string) string { return f.forgotten(name, f.landedWork) }},
		{name: "unlanded", setup: func(name string) string {
			return f.forgotten(name, func(dir string) {
				mustWrite(t, filepath.Join(dir, "local.txt"), "local only\n")
				f.jj(dir, "describe", "-m", "feat: local only")
				f.jj(dir, "new")
			})
		}},
		{name: "changed", setup: func(name string) string {
			dir := f.forgotten(name, nil)
			mustWrite(t, filepath.Join(dir, "README.md"), "edited!\n")
			return dir
		}},
		{name: "exec-bit", setup: func(name string) string {
			dir := f.forgotten(name, nil)
			if err := os.Chmod(filepath.Join(dir, "README.md"), 0o700); err != nil {
				t.Fatal(err)
			}
			return dir
		}},
		{name: "file-type", setup: func(name string) string {
			dir := f.forgotten(name, nil)
			path := filepath.Join(dir, "README.md")
			if err := os.Remove(path); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink("initial\n", path); err != nil {
				t.Fatal(err)
			}
			return dir
		}},
		{name: "removed-file", setup: func(name string) string {
			dir := f.forgotten(name, nil)
			if err := os.Remove(filepath.Join(dir, "README.md")); err != nil {
				t.Fatal(err)
			}
			return dir
		}},
		{name: "untracked", setup: func(name string) string {
			dir := f.forgotten(name, nil)
			mustWrite(t, filepath.Join(dir, "new.txt"), "new\n")
			return dir
		}},
		{name: "ignored", setup: func(name string) string {
			dir := f.forgotten(name, nil)
			mustWrite(t, filepath.Join(dir, "secret.env"), "TOKEN=1\n")
			return dir
		}},
		{name: "unignored-build-dir", setup: func(name string) string {
			dir := f.forgotten(name, nil)
			mustWrite(t, filepath.Join(dir, "dist", "notes.txt"), "not ignored\n")
			return dir
		}},
		{name: "missing-operation", setup: func(name string) string {
			dir := f.forgotten(name, nil)
			writeCheckout(t, dir, name)
			return dir
		}},
		{name: "unreadable-checkout", setup: func(name string) string {
			dir := f.forgotten(name, nil)
			mustWrite(t, filepath.Join(dir, jjDir, "working_copy", "checkout"), "\xff")
			return dir
		}},
		{name: "young", age: 100 * time.Hour, setup: func(name string) string { return f.forgotten(name, nil) }},
		{name: "store-gone", setup: func(name string) string {
			dir := f.forgotten(name, nil)
			mustWrite(t, filepath.Join(dir, jjDir, "repo"), filepath.Join(f.root, "gone-primary", jjDir, "repo"))
			return dir
		}},
		{name: "name-reused", wantGone: true, setup: func(name string) string {
			dir := f.forgotten(name, nil)
			mustMkdir(t, filepath.Join(f.root, "group"))
			// The new workspace of the same name is recent, so the sweep leaves it alone.
			f.jj(f.primary, "workspace", "add", filepath.Join(f.root, "group", name), "--name", name, "-r", "main")
			return dir
		}},
	}
	dirs := make([]string, len(cases))
	for i, tc := range cases {
		dirs[i] = tc.setup(tc.name)
	}
	for i, tc := range cases {
		age := tc.age
		if age == 0 {
			age = week
		}
		backdateLinks(t, dirs[i], time.Now().Add(-age))
	}

	var dry bytes.Buffer
	if _, err := cleanWorkspaces(t.Context(), sweepConfig(f, false), nil, &printer{w: &dry}); err != nil {
		t.Fatalf("dry sweep error: %v\nstdout:\n%s", err, dry.String())
	}
	for i, tc := range cases {
		t.Run("dry/"+tc.name, func(t *testing.T) {
			if _, err := os.Lstat(dirs[i]); err != nil {
				t.Fatalf("dry run removed the workspace: %v\nstdout:\n%s", err, dry.String())
			}
			listed := strings.Contains(dry.String(), "workspace "+dirs[i]+": would forget and delete (dry run)\n")
			if listed != tc.wantGone {
				t.Fatalf("listed for deletion = %t, want %t\nstdout:\n%s", listed, tc.wantGone, dry.String())
			}
		})
	}

	verdicts := sweep(t, sweepConfig(f, true), nil)
	for i, tc := range cases {
		t.Run("apply/"+tc.name, func(t *testing.T) {
			_, err := os.Lstat(dirs[i])
			if gone := os.IsNotExist(err); gone != tc.wantGone {
				t.Fatalf("workspace gone = %t, want %t (stat: %v)\nverdicts:\n%s", gone, tc.wantGone, err, lastSweepLog)
			}
			if reported := keptFor(verdicts, dirs[i]); reported == tc.wantGone {
				t.Fatalf("reported = %t, want %t: %+v", reported, !tc.wantGone, verdicts)
			}
		})
	}
	if names := f.jj(f.primary, "workspace", "list", "-T", `name ++ "\n"`); !strings.Contains(names, "name-reused\n") {
		t.Fatalf("the workspace that reused a forgotten name was forgotten: %q", names)
	}
}

// TestForgottenWorkspaceJudgedWithoutMergingOperations checks a store with divergent operations is left as it is,
// and the workspace stays.
func TestForgottenWorkspaceJudgedWithoutMergingOperations(t *testing.T) {
	f := newJJFixture(t)
	dir := f.forgotten("diverged", nil)
	before := f.jj(f.primary, "op", "log", "--no-graph", "-n", "1", "-T", "id")
	f.jj(f.primary, "describe", "-m", "one side")
	f.jj(f.primary, "--at-op", before, "describe", "-m", "other side")
	backdate(t, dir, time.Now().Add(-reclaimAge-time.Hour))
	heads := func() []string {
		entries, err := os.ReadDir(filepath.Join(f.primary, jjDir, "repo", "op_heads", "heads"))
		if err != nil {
			t.Fatal(err)
		}
		var names []string
		for _, entry := range entries {
			names = append(names, entry.Name())
		}
		return names
	}
	want := heads()
	if len(want) != 2 {
		t.Fatalf("setup made %d operation heads, want 2", len(want))
	}
	kept := sweep(t, sweepConfig(f, true), nil)
	if got := heads(); !slices.Equal(got, want) {
		t.Fatalf("operation heads changed: %v -> %v", want, got)
	}
	if _, err := os.Stat(dir); err != nil || !keptFor(kept, dir) {
		t.Fatalf("workspace of a diverged store not kept: stat %v, kept %+v", err, kept)
	}
}

// TestForgottenDeletionInterruptedBeforeMoveIsProvenAgain checks a marker left by a run that stopped before moving
// a forgotten workspace aside does not delete it without a new proof.
func TestForgottenDeletionInterruptedBeforeMoveIsProvenAgain(t *testing.T) {
	f := newJJFixture(t)
	dir := f.forgotten("interrupted", nil)
	mustWrite(t, filepath.Join(dir, "new.txt"), "new\n")
	mustWrite(t, filepath.Join(dir, workspaceMarker), f.primary+"\t\n")
	backdate(t, dir, time.Now().Add(-reclaimAge-time.Hour))
	kept := sweep(t, sweepConfig(f, true), nil)
	if _, err := os.Stat(filepath.Join(dir, "new.txt")); err != nil || !keptFor(kept, dir) {
		t.Fatalf("workspace deleted without a proof: stat %v, kept %+v\nverdicts:\n%s", err, kept, lastSweepLog)
	}
}
