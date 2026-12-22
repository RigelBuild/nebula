package main

import (
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestHomePruneParentReplacedDuringRescan(t *testing.T) {
	home := t.TempDir()
	rel := filepath.Join("harness", "old")
	idleTree(t, home, rel)
	opts := homeOpts(t, home, makeProcTable(t, "100"))
	opts.readCwd = func(string) (string, error) {
		if err := os.Rename(filepath.Join(home, "harness"), filepath.Join(home, "moved")); err != nil {
			t.Fatal(err)
		}
		if err := os.Mkdir(filepath.Join(home, "harness"), 0o755); err != nil {
			t.Fatal(err)
		}
		return "", syscall.ENOENT
	}
	err := pruneCandidate(openRootForTest(t, home), rel, nil, opts, testNow, &printer{w: io.Discard})
	if err == nil || !strings.Contains(err.Error(), "was replaced") {
		t.Fatalf("prune error = %v, want replaced parent", err)
	}
	if _, err := os.Stat(filepath.Join(home, "moved", "old", "data")); err != nil {
		t.Fatalf("moved data missing: %v", err)
	}
}

func TestHomePruneRestorationKeepsRecreatedFile(t *testing.T) {
	home := t.TempDir()
	parent := filepath.Join(home, "harness")
	if err := os.Mkdir(parent, 0o755); err != nil {
		t.Fatal(err)
	}
	original := filepath.Join(parent, "old")
	if err := os.WriteFile(original, []byte("old"), 0o644); err != nil {
		t.Fatal(err)
	}
	opts := homeOpts(t, home, makeProcTable(t, "100"))
	opts.readCwd = func(string) (string, error) {
		if err := os.WriteFile(original, []byte("new"), 0o644); err != nil {
			t.Fatal(err)
		}
		return "", syscall.EACCES
	}
	rel := filepath.Join("harness", "old")
	err := pruneCandidate(openRootForTest(t, home), rel, nil, opts, testNow, &printer{w: io.Discard})
	if !errors.Is(err, syscall.EEXIST) || !strings.Contains(err.Error(), filepath.Base(stagedName(rel))) {
		t.Fatalf("prune error = %v, want EEXIST and staged path", err)
	}
	for path, want := range map[string]string{original: "new", filepath.Join(home, stagedName(rel)): "old"} {
		got, err := os.ReadFile(path)
		if err != nil || string(got) != want {
			t.Errorf("read %s = %q, %v; want %q", path, got, err, want)
		}
	}
}

func TestScanBusyFindsStagedOutsideRoot(t *testing.T) {
	for _, kind := range []string{"cwd", "open file"} {
		t.Run(kind, func(t *testing.T) {
			root := t.TempDir()
			outside := t.TempDir()
			proc := makeProcTable(t, "100")
			staged := filepath.Join("harness", ".prune-old-123")
			path := idleTree(t, root, staged)
			moved := filepath.Join(outside, "moved")
			if err := os.Rename(filepath.Dir(path), moved); err != nil {
				t.Fatal(err)
			}
			target := filepath.Join(moved, filepath.Base(staged), "data")
			opts := homeOpts(t, root, proc)
			if kind == "cwd" {
				linkCwd(t, proc, "100", filepath.Dir(target))
			} else {
				fdDir := filepath.Join(proc, "100", "fd")
				if err := os.Mkdir(fdDir, 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.Symlink(target, filepath.Join(fdDir, "3")); err != nil {
					t.Fatal(err)
				}
			}
			busy, err := scanBusy(opts, staged)
			if err != nil || !isBusy(staged, busy) {
				t.Fatalf("scanBusy = %v, %v; want staged busy", busy, err)
			}
		})
	}
}

func TestStagedBusyWholeComponent(t *testing.T) {
	staged := "parent/.prune-old-123"
	for _, tc := range []struct {
		target string
		want   bool
	}{
		{"/moved/.prune-old-123/data", true},
		{"/moved/.prune-old-123 (deleted)", true},
		{"/moved/.prune-old-1234/data", false},
	} {
		if got := isStagedBusy(staged, tc.target); got != tc.want {
			t.Errorf("isStagedBusy(%q) = %t, want %t", tc.target, got, tc.want)
		}
	}
}

func TestPruneKeepsBusyWhenParentMovesAwayAndBack(t *testing.T) {
	home := t.TempDir()
	rel := filepath.Join("harness", "old")
	idleTree(t, home, rel)
	proc := makeProcTable(t, "100", "200")
	opts := homeOpts(t, home, proc)
	parent, moved := filepath.Join(home, "harness"), filepath.Join(home, "moved")
	opts.readCwd = func(path string) (string, error) {
		if filepath.Base(filepath.Dir(path)) == "100" {
			if err := os.Rename(parent, moved); err != nil {
				t.Fatal(err)
			}
			return filepath.Join(moved, filepath.Base(stagedName(rel))), nil
		}
		if err := os.Rename(moved, parent); err != nil {
			t.Fatal(err)
		}
		return "", syscall.ENOENT
	}
	var out strings.Builder
	if err := pruneCandidate(openRootForTest(t, home), rel, nil, opts, testNow, &printer{w: &out}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(home, rel, "data")); err != nil {
		t.Fatalf("busy workspace missing: %v", err)
	}
}

func TestPruneParentMovesOutsideDuringScan(t *testing.T) {
	for _, kind := range []string{"cwd", "open file"} {
		t.Run(kind, func(t *testing.T) {
			home, outside := t.TempDir(), t.TempDir()
			rel := filepath.Join("harness", "old")
			idleTree(t, home, rel)
			proc := makeProcTable(t, "100", "200")
			opts := homeOpts(t, home, proc)
			moved := filepath.Join(outside, "moved")
			opts.readCwd = func(link string) (string, error) {
				if filepath.Base(filepath.Dir(link)) == "200" {
					if err := os.Rename(moved, filepath.Join(home, "harness")); err != nil {
						t.Fatal(err)
					}
					return "", syscall.ENOENT
				}
				if err := os.Rename(filepath.Join(home, "harness"), moved); err != nil {
					t.Fatal(err)
				}
				path := filepath.Join(moved, filepath.Base(stagedName(rel)))
				if kind == "cwd" {
					return path, nil
				}
				fdDir := filepath.Join(proc, "100", "fd")
				if err := os.Mkdir(fdDir, 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.Symlink(filepath.Join(path, "data"), filepath.Join(fdDir, "3")); err != nil {
					t.Fatal(err)
				}
				return "", syscall.ENOENT
			}
			var out strings.Builder
			err := pruneCandidate(openRootForTest(t, home), rel, nil, opts, testNow, &printer{w: &out})
			if err != nil || !strings.Contains(out.String(), "skip busy after stage") {
				t.Fatalf("prune output = %q, error = %v; want busy skip", out.String(), err)
			}
			if _, err := os.Stat(filepath.Join(home, rel, "data")); err != nil {
				t.Fatalf("workspace data missing: %v", err)
			}
		})
	}
}

func TestPruneParentMovesBeforeStaging(t *testing.T) {
	home := t.TempDir()
	rel := filepath.Join("harness", "old")
	idleTree(t, home, rel)
	opts := homeOpts(t, home, makeProcTable(t, "100", "200"))
	parent, moved := filepath.Join(home, "harness"), filepath.Join(home, "moved")
	opts.afterOpenParent = func() {
		if err := os.Rename(parent, moved); err != nil {
			t.Fatal(err)
		}
	}
	opts.readCwd = func(link string) (string, error) {
		if filepath.Base(filepath.Dir(link)) == "100" {
			return filepath.Join(moved, filepath.Base(stagedName(rel))), nil
		}
		if err := os.Rename(moved, parent); err != nil {
			t.Fatal(err)
		}
		return "", syscall.ENOENT
	}
	var out strings.Builder
	err := pruneCandidate(openRootForTest(t, home), rel, nil, opts, testNow, &printer{w: &out})
	if err != nil || !strings.Contains(out.String(), "skip busy after stage") {
		t.Fatalf("prune output = %q, error = %v; want busy skip", out.String(), err)
	}
	if _, err := os.Stat(filepath.Join(home, rel, "data")); err != nil {
		t.Fatalf("workspace data missing: %v", err)
	}
}

func TestOpenParentRejectsDirectoryReplacement(t *testing.T) {
	home := t.TempDir()
	rel := filepath.Join("harness", "old")
	idleTree(t, home, rel)
	afterStat := func() {
		if err := os.Rename(filepath.Join(home, "harness"), filepath.Join(home, "moved")); err != nil {
			t.Fatal(err)
		}
		if err := os.Mkdir(filepath.Join(home, "harness"), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	parent, err := openParent(openRootForTest(t, home), rel, afterStat)
	if parent != nil {
		if closeErr := parent.Close(); closeErr != nil {
			t.Fatal(closeErr)
		}
	}
	if err == nil || !strings.Contains(err.Error(), "parent \"harness\" was replaced") {
		t.Fatalf("prune error = %v, want replaced parent", err)
	}
	if _, err := os.Stat(filepath.Join(home, "moved", "old", "data")); err != nil {
		t.Fatalf("workspace data missing: %v", err)
	}
}

// TestPruneBusyAfterStageIsRenamedBack starts a process inside the workspace
// after it has been staged. The recheck must see it and restore the name.
func TestPruneBusyAfterStageIsRenamedBack(t *testing.T) {
	root := t.TempDir()
	idle := setWorkspace(t, root, "seat", "race", testNow.Add(-48*time.Hour))
	procDir := makeProcTable(t, "100")
	calls := 0
	readLink := func(path string) (string, error) {
		calls++
		// First scan sees nothing. The rescan sees a process inside the staged name.
		if calls == 1 {
			return "", &fs.PathError{Op: "readlink", Path: path, Err: syscall.ENOENT}
		}
		staged := filepath.Join(resolvedRoot(t, root), "seat", ".prune-race-"+strconvPID())
		return filepath.Join(staged, "work"), nil
	}

	r := openRootForTest(t, root)
	var out strings.Builder
	opts := options{
		root:     resolvedRoot(t, root),
		pattern:  "",
		maxIdle:  24 * time.Hour,
		procDir:  procDir,
		dryRun:   false,
		home:     false,
		keepHome: nil,
		walk:     homeWalk{budget: 0, clock: nil},
		readCwd:  readLink,
	}
	candidates, err := idleCandidates(r, testNow, opts.maxIdle, &printer{w: io.Discard})
	if err != nil {
		t.Fatal(err)
	}
	if len(candidates) != 1 {
		t.Fatalf("candidates = %v, want one", candidates)
	}
	busy, err := busyRelative(procDir, resolvedRoot(t, root), readLink)
	if err != nil {
		t.Fatal(err)
	}
	if err := pruneCandidate(r, candidates[0], busy, opts, testNow, &printer{w: &out}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(idle); err != nil {
		t.Fatalf("workspace not restored after busy recheck: %v", err)
	}
	if !strings.Contains(out.String(), "skip busy after stage seat/race") {
		t.Fatalf("output %q does not report the busy recheck", out.String())
	}
}

func TestPruneRestoresFreshDataAfterStaging(t *testing.T) {
	home := t.TempDir()
	rel := filepath.Join("harness", "old")
	path := idleTree(t, home, rel)
	opts := homeOpts(t, home, makeProcTable(t, "100"))
	opts.readCwd = func(string) (string, error) {
		staged := filepath.Join(home, stagedName(rel), "data")
		if err := os.Chtimes(staged, testNow, testNow); err != nil {
			t.Fatal(err)
		}
		return "", syscall.ENOENT
	}
	var out strings.Builder
	if err := pruneCandidate(openRootForTest(t, home), rel, nil, opts, testNow, &printer{w: &out}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(path, "data")); err != nil {
		t.Fatalf("fresh data missing: %v", err)
	}
	if !strings.Contains(out.String(), "skip non-idle after stage") {
		t.Fatalf("output = %q, want fresh skip", out.String())
	}
}

func TestPruneDoesNotOverwriteStagedFile(t *testing.T) {
	home := t.TempDir()
	rel := filepath.Join("harness", "old")
	path := filepath.Join(home, rel)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("candidate"), 0o644); err != nil {
		t.Fatal(err)
	}
	staged := filepath.Join(home, stagedName(rel))
	if err := os.WriteFile(staged, []byte("leftover"), 0o644); err != nil {
		t.Fatal(err)
	}
	opts := homeOpts(t, home, makeProcTable(t))
	err := pruneCandidate(openRootForTest(t, home), rel, nil, opts, testNow, &printer{w: io.Discard})
	if !errors.Is(err, syscall.EEXIST) {
		t.Fatalf("prune error = %v, want EEXIST", err)
	}
	data, err := os.ReadFile(staged)
	if err != nil || string(data) != "leftover" {
		t.Fatalf("staged file = %q, %v", data, err)
	}
	if data, err := os.ReadFile(path); err != nil || string(data) != "candidate" {
		t.Fatalf("workspace data = %q, %v", data, err)
	}
}

func TestCandidateRescanErrorRestores(t *testing.T) {
	root := t.TempDir()
	path := setWorkspace(t, root, "seat", "ws", homeOld)
	opts := homeOpts(t, root, makeProcTable(t, "100"))
	opts.readCwd = func(string) (string, error) { return "", syscall.EACCES }
	err := pruneCandidate(openRootForTest(t, root), filepath.Join("seat", "ws"), nil, opts, testNow, &printer{w: io.Discard})
	if !errors.Is(err, syscall.EACCES) {
		t.Fatalf("prune error = %v, want EACCES", err)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("workspace not restored: %v", err)
	}
}

func TestPruneLeftoverParentMovesOutsideDuringScan(t *testing.T) {
	home, outside := t.TempDir(), t.TempDir()
	rel := filepath.Join("harness", ".prune-old-123")
	idleTree(t, home, rel)
	opts := homeOpts(t, home, makeProcTable(t, "100", "200"))
	parent, moved := filepath.Join(home, "harness"), filepath.Join(outside, "moved")
	opts.readCwd = func(link string) (string, error) {
		if filepath.Base(filepath.Dir(link)) == "100" {
			if err := os.Rename(parent, moved); err != nil {
				t.Fatal(err)
			}
			return filepath.Join(moved, filepath.Base(rel)), nil
		}
		if err := os.Rename(moved, parent); err != nil {
			t.Fatal(err)
		}
		return "", syscall.ENOENT
	}
	var out strings.Builder
	err := pruneStaged(openRootForTest(t, home), rel, nil, opts, testNow, &printer{w: &out})
	if err != nil || !strings.Contains(out.String(), "skip busy leftover") {
		t.Fatalf("prune output = %q, error = %v; want busy skip", out.String(), err)
	}
	if _, err := os.Stat(filepath.Join(home, rel, "data")); err != nil {
		t.Fatalf("leftover data missing: %v", err)
	}
}

func TestCandidateRecheckErrorRestores(t *testing.T) {
	home := t.TempDir()
	rel := filepath.Join("harness", "old")
	idleTree(t, home, rel)
	opts := homeOpts(t, home, makeProcTable(t))
	opts.walk.entryInfo = func(fs.DirEntry) (fs.FileInfo, error) { return nil, syscall.EACCES }
	err := pruneCandidate(openRootForTest(t, home), rel, nil, opts, testNow, &printer{w: io.Discard})
	if !errors.Is(err, syscall.EACCES) || !strings.Contains(err.Error(), "recheck") {
		t.Fatalf("prune error = %v, want recheck EACCES", err)
	}
	if _, err := os.Stat(filepath.Join(home, rel, "data")); err != nil {
		t.Fatalf("workspace not restored: %v", err)
	}
}

func TestCandidateWalkBoundRestores(t *testing.T) {
	home := t.TempDir()
	rel := filepath.Join("harness", "old")
	idleTree(t, home, rel)
	opts := homeOpts(t, home, makeProcTable(t))
	opts.walk = homeWalk{budget: time.Nanosecond, clock: steppingClock()}
	var out strings.Builder
	err := pruneCandidate(openRootForTest(t, home), rel, nil, opts, testNow, &printer{w: &out})
	if err != nil || !strings.Contains(out.String(), "walk bound reached") {
		t.Fatalf("prune output = %q, error = %v; want walk bound", out.String(), err)
	}
	if !strings.Contains(out.String(), "skip non-idle after stage") {
		t.Fatalf("walk bound not reported as non-idle: %q", out.String())
	}
	if _, err := os.Stat(filepath.Join(home, rel, "data")); err != nil {
		t.Fatalf("workspace not restored: %v", err)
	}
}
