package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// inspectLater judges dir as if the idle window had passed, so no test has to backdate (which bumps ctime).
func inspectLater(t *testing.T, dir, procRoot string) workspaceReport {
	t.Helper()
	r := reporter{idle: 48 * time.Hour, now: time.Now().Add(100 * time.Hour), procs: scanProcs(procRoot), patches: make(patchCache)}
	return r.inspect(t.Context(), dir)
}

func wantStates(t *testing.T, rep workspaceReport, clean, landed, unused answer) {
	t.Helper()
	if rep.Clean.State != clean || rep.Landed.State != landed || rep.Unused.State != unused {
		t.Fatalf("clean %+v landed %+v unused %+v, want %s/%s/%s", rep.Clean, rep.Landed, rep.Unused, clean, landed, unused)
	}
	if want := clean == answerYes && landed == answerYes && unused == answerYes; rep.Safe != want {
		t.Fatalf("safe = %t, want %t", rep.Safe, want)
	}
}

// denyFDs makes one fake process's fd directory unreadable.
func denyFDs(t *testing.T, proc, pid string) {
	t.Helper()
	if os.Getuid() == 0 {
		t.Skip("root reads every directory")
	}
	fd := filepath.Join(proc, pid, "fd")
	if err := os.Chmod(fd, 0); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := os.Chmod(fd, 0o700); err != nil {
			t.Error(err)
		}
	})
}

// fakeProc builds a /proc with one process holding the given cwd and open file.
func fakeProc(t *testing.T, cwd, open string) string {
	t.Helper()
	root := t.TempDir()
	mustMkdir(t, filepath.Join(root, "7", "fd"))
	for link, target := range map[string]string{"cwd": cwd, "fd/3": open} {
		if err := os.Symlink(target, filepath.Join(root, "7", link)); err != nil {
			t.Fatal(err)
		}
	}
	return root
}

func TestReportWorkspaceFindings(t *testing.T) {
	f := newJJFixture(t)
	idle := t.TempDir()

	t.Run("all pass is safe", func(t *testing.T) {
		wantStates(t, inspectLater(t, f.secondary("ok"), idle), answerYes, answerYes, answerYes)
	})
	t.Run("dirty", func(t *testing.T) {
		dir := f.secondary("dirty")
		mustWrite(t, filepath.Join(dir, "README.md"), "edit\n")
		f.jj(dir, "status")
		wantStates(t, inspectLater(t, dir, idle), answerNo, answerNo, answerYes)
	})
	t.Run("ignored file is dirty", func(t *testing.T) {
		dir := f.secondary("ignored")
		mustWrite(t, filepath.Join(dir, "secret.env"), "x\n")
		wantStates(t, inspectLater(t, dir, idle), answerNo, answerYes, answerYes)
	})
	t.Run("unsnapshotted edit is unknown", func(t *testing.T) {
		dir := f.secondary("unsnapshotted")
		mustWrite(t, filepath.Join(dir, "README.md"), "edit\n")
		old := time.Now().Add(-time.Hour)
		if err := os.Chtimes(filepath.Join(dir, jjDir, "working_copy", "tree_state"), old, old); err != nil {
			t.Fatal(err)
		}
		wantStates(t, inspectLater(t, dir, idle), answerUnknown, answerYes, answerYes)
	})
	t.Run("unlanded", func(t *testing.T) {
		dir := f.secondary("unlanded")
		mustWrite(t, filepath.Join(dir, "new.txt"), "work\n")
		f.jj(dir, "describe", "-m", "feat: work")
		f.jj(dir, "new")
		rep := inspectLater(t, dir, idle)
		wantStates(t, rep, answerYes, answerNo, answerYes)
		if len(rep.Unlanded) != 1 || !strings.Contains(rep.Unlanded[0], "feat: work") {
			t.Fatalf("unlanded = %q", rep.Unlanded)
		}
	})
	t.Run("live cwd", func(t *testing.T) {
		dir := f.secondary("cwd")
		wantStates(t, inspectLater(t, dir, fakeProc(t, dir, "/dev/null")), answerYes, answerYes, answerNo)
	})
	t.Run("open file without cwd", func(t *testing.T) {
		dir := f.secondary("open")
		wantStates(t, inspectLater(t, dir, fakeProc(t, "/", filepath.Join(dir, "README.md"))), answerYes, answerYes, answerNo)
	})
	t.Run("denied process is counted, not blocking", func(t *testing.T) {
		proc := fakeProc(t, "/", "/dev/null")
		denyFDs(t, proc, "7")
		rep := inspectLater(t, f.secondary("denied"), proc)
		wantStates(t, rep, answerYes, answerYes, answerYes)
		want := "idle; no readable process inside; 1 processes could not be read"
		if rep.UnreadableProcesses != 1 || rep.Unused.Reason != want {
			t.Fatalf("count %d reason %q, want 1 and %q", rep.UnreadableProcesses, rep.Unused.Reason, want)
		}
	})
	t.Run("denied process does not hide another live cwd", func(t *testing.T) {
		dir := f.secondary("denied-other")
		proc := fakeProc(t, "/", "/dev/null")
		denyFDs(t, proc, "7")
		mustMkdir(t, filepath.Join(proc, "9", "fd"))
		if err := os.Symlink(dir, filepath.Join(proc, "9", "cwd")); err != nil {
			t.Fatal(err)
		}
		wantStates(t, inspectLater(t, dir, proc), answerYes, answerYes, answerNo)
	})
	t.Run("readable cwd counts when fds are denied", func(t *testing.T) {
		dir := f.secondary("denied-own")
		proc := fakeProc(t, dir, "/dev/null")
		denyFDs(t, proc, "7")
		wantStates(t, inspectLater(t, dir, proc), answerYes, answerYes, answerNo)
	})
	t.Run("other process error is unknown", func(t *testing.T) {
		proc := t.TempDir()
		// A regular file where the cwd link belongs makes readlink fail with EINVAL.
		mustWrite(t, filepath.Join(proc, "7", "cwd"), "")
		mustMkdir(t, filepath.Join(proc, "7", "fd"))
		wantStates(t, inspectLater(t, f.secondary("broken-proc"), proc), answerYes, answerYes, answerUnknown)
	})
	t.Run("exited process is ignored", func(t *testing.T) {
		proc := t.TempDir()
		mustMkdir(t, filepath.Join(proc, "8"))
		wantStates(t, inspectLater(t, f.secondary("exited"), proc), answerYes, answerYes, answerYes)
	})
	t.Run("stale", func(t *testing.T) {
		dir := f.secondary("stale")
		mustWrite(t, filepath.Join(dir, "README.md"), "unsaved edit\n")
		f.jj(f.primary, "rebase", "-r", "stale@", "-d", "root()")
		rep := inspectLater(t, dir, idle)
		if rep.Clean.State != answerUnknown || rep.Safe {
			t.Fatalf("stale report = %+v", rep)
		}
	})
	t.Run("forgotten", func(t *testing.T) {
		dir := f.secondary("forgot")
		f.jj(f.primary, "workspace", "forget", "forgot")
		wantStates(t, inspectLater(t, dir, idle), answerUnknown, answerUnknown, answerYes)
	})
	t.Run("orphaned store", func(t *testing.T) {
		dir := f.secondary("orphan")
		mustWrite(t, filepath.Join(dir, jjDir, "repo"), filepath.Join(t.TempDir(), "gone")+"\n")
		wantStates(t, inspectLater(t, dir, idle), answerUnknown, answerUnknown, answerYes)
	})
	t.Run("executable inside", func(t *testing.T) {
		dir := f.secondary("exe")
		proc := fakeProc(t, "/", "/dev/null")
		if err := os.Symlink(filepath.Join(dir, "tool")+" (deleted)", filepath.Join(proc, "7", "exe")); err != nil {
			t.Fatal(err)
		}
		wantStates(t, inspectLater(t, dir, proc), answerYes, answerYes, answerNo)
	})
	t.Run("mapped file inside", func(t *testing.T) {
		dir := f.secondary("mapped")
		proc := fakeProc(t, "/", "/dev/null")
		mapping := "7f00-7f01 r-xp 00000000 08:01 42    " + filepath.Join(dir, "lib so") + " (deleted)\n"
		mustWrite(t, filepath.Join(proc, "7", "maps"), "7ffd-7ffe rw-p 00000000 00:00 0    [stack]\n"+mapping)
		wantStates(t, inspectLater(t, dir, proc), answerYes, answerYes, answerNo)
	})
	t.Run("unsnapshotted file in nested dist is not safe", func(t *testing.T) {
		dir := f.secondary("nested-dist")
		mustWrite(t, filepath.Join(dir, "foo", "dist", "notes.md"), "work\n")
		rep := inspectLater(t, dir, idle)
		wantStates(t, rep, answerUnknown, answerYes, answerYes)
		if !strings.Contains(rep.Clean.Reason, "foo/dist") {
			t.Fatalf("reason does not name the tree: %q", rep.Clean.Reason)
		}
	})
	t.Run("ignored build output is listed", func(t *testing.T) {
		dir := f.secondary("ignored-output")
		// Each file ignores everything beside it, itself included.
		for _, tree := range []string{"target", "foo/dist"} {
			mustWrite(t, filepath.Join(dir, tree, ".gitignore"), "*\n")
			mustWrite(t, filepath.Join(dir, tree, "out"), "build\n")
		}
		rep := inspectLater(t, dir, idle)
		wantStates(t, rep, answerYes, answerYes, answerYes)
		if want := []string{"foo/dist", "target"}; !slices.Equal(rep.IgnoredTrees, want) {
			t.Fatalf("ignored trees = %q, want %q", rep.IgnoredTrees, want)
		}
	})
	t.Run("repository inside ignored output is not safe", func(t *testing.T) {
		dir := f.secondary("nested-repo")
		mustWrite(t, filepath.Join(dir, "target", ".gitignore"), "*\n")
		mustMkdir(t, filepath.Join(dir, "target", "clone", jjDir))
		rep := inspectLater(t, dir, idle)
		wantStates(t, rep, answerUnknown, answerYes, answerYes)
		if !strings.Contains(rep.Clean.Reason, "target/clone/.jj") {
			t.Fatalf("reason does not name the repository: %q", rep.Clean.Reason)
		}
	})
}

func TestReportLeavesDivergentOperationsUnmerged(t *testing.T) {
	f := newJJFixture(t)
	f.secondary("ws")
	base := strings.TrimSpace(f.jj(f.primary, "op", "log", "--no-graph", "-n", "1", "-T", "id"))
	f.jj(f.primary, "describe", "-m", "one")
	f.jj(f.primary, "--at-op="+base, "describe", "-m", "two")
	heads := func() string {
		entries, err := os.ReadDir(filepath.Join(f.primary, jjDir, "repo", "op_heads", "heads"))
		if err != nil {
			t.Fatal(err)
		}
		names := make([]string, len(entries))
		for i, entry := range entries {
			names[i] = entry.Name()
		}
		return strings.Join(names, " ")
	}
	before := heads()
	if len(strings.Fields(before)) != 2 {
		t.Fatalf("want 2 divergent operation heads, got %q", before)
	}

	var stdout, stderr bytes.Buffer
	if code := runIsolated(t, []string{"-report", "-root", f.root}, &stdout, &stderr); code != 0 {
		t.Fatalf("exit = %d; stderr %q", code, stderr.String())
	}
	if after := heads(); after != before {
		t.Fatalf("operation heads changed: %q, was %q", after, before)
	}
	// The primary checkout is unknown anyway, so only the secondary shows the jj error is not read as a verdict.
	for _, line := range nonEmptyLines(stdout.String()) {
		var rep workspaceReport
		if err := json.Unmarshal([]byte(line), &rep); err != nil {
			t.Fatalf("line %q: %v", line, err)
		}
		if rep.Clean.State != answerUnknown || rep.Landed.State != answerUnknown || rep.Safe {
			t.Fatalf("divergent repo judged: %q", line)
		}
	}
}

func TestReportRefusesApply(t *testing.T) {
	isolateHome(t)
	var stdout, stderr bytes.Buffer
	if code := runIsolated(t, []string{"-report", "-apply"}, &stdout, &stderr); code != 2 {
		t.Fatalf("exit = %d, want 2; stderr %q", code, stderr.String())
	}
	if stdout.Len() != 0 {
		t.Fatalf("refused run printed %q", stdout.String())
	}
}

// treeState fingerprints every entry under root by path, mode, mtime and content. It leaves out
// the mtime of .jj/working_copy itself: a file made and removed there changes only that.
func treeState(t *testing.T, root string) map[string]string {
	t.Helper()
	state := make(map[string]string)
	err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		var sum [32]byte
		if info.Mode().IsRegular() {
			body, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			sum = sha256.Sum256(body)
		}
		modTime := info.ModTime().String()
		if path == filepath.Join(root, ".jj", "working_copy") {
			modTime = "ignored"
		}
		state[path] = fmt.Sprintf("%v %v %x", info.Mode(), modTime, sum)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return state
}

func TestReportRunChangesNothing(t *testing.T) {
	f := newJJFixture(t)
	dir := f.secondary("ws")
	mustWrite(t, filepath.Join(dir, "README.md"), "unsnapshotted\n")
	mustWrite(t, filepath.Join(dir, "target", "out"), "build\n")
	opLog := func() string {
		return f.jj(f.primary, "--ignore-working-copy", "op", "log", "--no-graph", "-T", `id ++ "\n"`)
	}
	ops, files := opLog(), treeState(t, dir)

	var stdout, stderr bytes.Buffer
	if code := runIsolated(t, []string{"-report", "-root", f.root}, &stdout, &stderr); code != 0 {
		t.Fatalf("exit = %d; stderr %q", code, stderr.String())
	}
	lines := nonEmptyLines(stdout.String())
	if len(lines) != 2 {
		t.Fatalf("want one line for each of 2 workspaces, got %q", stdout.String())
	}
	for _, line := range lines {
		var rep workspaceReport
		if err := json.Unmarshal([]byte(line), &rep); err != nil {
			t.Fatalf("line %q: %v", line, err)
		}
		if rep.Safe {
			t.Fatalf("active workspace reported safe: %q", line)
		}
	}
	if got := opLog(); got != ops {
		t.Fatalf("operation log changed:\n%s\nwas:\n%s", got, ops)
	}
	if got := treeState(t, dir); fmt.Sprint(got) != fmt.Sprint(files) {
		t.Fatalf("workspace changed:\n%v\nwas:\n%v", got, files)
	}
}
