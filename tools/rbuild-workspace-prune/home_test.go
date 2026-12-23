package main

import (
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

// fleetMaxIdle is the idle age the fleet home prune removes at.
const fleetMaxIdle = 72 * time.Hour

// homeOld is an age past fleetMaxIdle.
var homeOld = testNow.Add(-5 * 24 * time.Hour)

// homeOpts returns home prune options with the real cwd reader and the given process table.
func homeOpts(t *testing.T, home, procDir string) options {
	t.Helper()
	return options{root: resolvedRoot(t, home), home: true, maxIdle: fleetMaxIdle, procDir: procDir, readCwd: os.Readlink}
}

// touchAt creates an empty file at path with the given mtime.
func touchAt(t *testing.T, path string, mtime time.Time) {
	t.Helper()
	if err := os.WriteFile(path, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	setMtime(t, path, mtime)
}

// setMtime sets path's mtime. Set it after a directory's children change, which bumps the directory's own mtime.
func setMtime(t *testing.T, path string, mtime time.Time) {
	t.Helper()
	if err := os.Chtimes(path, mtime, mtime); err != nil {
		t.Fatal(err)
	}
}

// idleTree creates home/rel with a file and every dir along the way set to homeOld.
func idleTree(t *testing.T, home, rel string) string {
	t.Helper()
	path := filepath.Join(home, rel)
	if err := os.MkdirAll(path, 0o755); err != nil {
		t.Fatal(err)
	}
	touchAt(t, filepath.Join(path, "data"), homeOld)
	for p := path; p != home; p = filepath.Dir(p) {
		setMtime(t, p, homeOld)
	}
	return path
}

func pruneHome(t *testing.T, opts options) string {
	t.Helper()
	var out strings.Builder
	if err := prune(opts, testNow, &out); err != nil {
		t.Fatal(err)
	}
	return out.String()
}

func TestHomePruneKeepsSharedInfrastructure(t *testing.T) {
	cases := []string{
		"rjc-hook/example/app.git",
		"rjc-hook/example/app",
		"rjc-hook/tools/hk-1.0.0-x86_64-linux",
		"rjc-hook/slots",
		"rjc-hook/queue",
		".cache/go-build",
		".cache/nix",
		".cache/golangci-lint",
		".cache/staticcheck",
		"rbuild/.locks",
		"rbuild/seat/ws",
		"go/pkg",
		"hermes/x",
		"agents/x",
		".config/x",
	}
	for _, rel := range cases {
		t.Run(rel, func(t *testing.T) {
			home := t.TempDir()
			path := idleTree(t, home, rel)
			pruneHome(t, homeOpts(t, home, makeProcTable(t)))
			if _, err := os.Stat(path); err != nil {
				t.Fatalf("%s removed: %v", rel, err)
			}
		})
	}
}

func TestHomePruneRemovesIdlePerJobDirs(t *testing.T) {
	cases := []string{
		"web-old",
		"harness/old-run",
		"rjc-hook/tmp/rjc-hook.abc123",
		".cache/10602.IF815A",
		"work/job",
		"tmp/job",
	}
	for _, rel := range cases {
		t.Run(rel, func(t *testing.T) {
			home := t.TempDir()
			path := idleTree(t, home, rel)
			pruneHome(t, homeOpts(t, home, makeProcTable(t)))
			if _, err := os.Stat(path); !errors.Is(err, fs.ErrNotExist) {
				t.Fatalf("%s survived the prune: %v", rel, err)
			}
		})
	}
}

// TestHomeIdleSeesFreshFileAnywhereInSubtree keeps a dir whose only fresh file is deep inside it.
func TestHomeIdleSeesFreshFileAnywhereInSubtree(t *testing.T) {
	cases := []struct {
		name string
		deep string
	}{
		{"direct", "out.log"},
		{"deep", "a/b/c/out.log"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			home := t.TempDir()
			job := idleTree(t, home, filepath.Join("harness", "job", filepath.Dir(tc.deep)))
			touchAt(t, filepath.Join(job, filepath.Base(tc.deep)), testNow.Add(-time.Hour))
			for p := job; p != home; p = filepath.Dir(p) {
				setMtime(t, p, homeOld)
			}
			pruneHome(t, homeOpts(t, home, makeProcTable(t)))
			if _, err := os.Stat(filepath.Join(home, "harness", "job")); err != nil {
				t.Fatalf("dir with a fresh %s file removed: %v", tc.name, err)
			}
		})
	}
}

// steppingClock returns a clock that moves one second forward on every read.
func steppingClock() func() time.Time {
	tick := testNow
	return func() time.Time {
		tick = tick.Add(time.Second)
		return tick
	}
}

// TestHomeIdleWalkBoundKeepsTree keeps trees whose walk exceeds its bounds.
func TestHomeIdleWalkBoundKeepsTree(t *testing.T) {
	deep := "harness/job"
	for range idleWalkMaxDepth + 1 {
		deep += "/d"
	}
	cases := []struct {
		name      string
		tree      string
		timeBound bool
		removed   bool
	}{
		{"time bound idle", "harness/job/a", true, false},
		{"depth bound idle", deep, false, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			home := t.TempDir()
			idleTree(t, home, tc.tree)
			job := filepath.Join(home, "harness", "job")
			opts := homeOpts(t, home, makeProcTable(t))
			if tc.timeBound {
				opts.walk = homeWalk{budget: time.Nanosecond, clock: steppingClock()}
			}
			out := pruneHome(t, opts)
			if !strings.Contains(out, "walk bound reached in harness/job") {
				t.Fatalf("output %q does not report the walk bound", out)
			}
			_, err := os.Stat(job)
			if gone := errors.Is(err, fs.ErrNotExist); gone != tc.removed {
				t.Fatalf("job removed = %v, want %v (stat err %v)", gone, tc.removed, err)
			}
		})
	}
}

func TestHomePruneDryRunRemovesNothing(t *testing.T) {
	home := t.TempDir()
	job := idleTree(t, home, "harness/old-run")
	top := idleTree(t, home, "web-old")
	leftover := idleTree(t, home, "harness/.prune-old-run-42")
	opts := homeOpts(t, home, makeProcTable(t))
	opts.dryRun = true
	out := pruneHome(t, opts)
	for _, path := range []string{job, top, leftover} {
		if _, err := os.Stat(path); err != nil {
			t.Fatalf("dry run removed %s: %v", path, err)
		}
	}
	if !strings.Contains(out, "would remove harness/old-run") {
		t.Fatalf("output %q does not report the dry-run candidate", out)
	}
}

func TestHomePruneKeepsDirWithBusyCwdOrOpenFile(t *testing.T) {
	home := t.TempDir()
	cwdBusy := setWorkspace(t, home, "", "work-cwd", homeOld)
	fdBusy := setWorkspace(t, home, "rjc-hook/tmp", "busy-fd", homeOld)
	idle := setWorkspace(t, home, "", "web-idle", homeOld)
	procDir := makeProcTable(t, "100", "200")
	linkCwd(t, procDir, "100", cwdBusy)
	// Pid 200 has no cwd link, so only its open file pins busy-fd.
	if err := os.Mkdir(filepath.Join(procDir, "200", "fd"), 0o755); err != nil {
		t.Fatal(err)
	}
	openFile := filepath.Join(resolvedRoot(t, home), "rjc-hook", "tmp", "busy-fd", "build.log")
	if err := os.Symlink(openFile, filepath.Join(procDir, "200", "fd", "3")); err != nil {
		t.Fatal(err)
	}

	out := pruneHome(t, homeOpts(t, home, procDir))
	for _, busy := range []string{cwdBusy, fdBusy} {
		if _, err := os.Stat(busy); err != nil {
			t.Fatalf("busy dir removed: %v", err)
		}
	}
	if _, err := os.Stat(idle); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("idle dir survived: %v", err)
	}
	if !strings.Contains(out, "skip busy rjc-hook/tmp/busy-fd") {
		t.Fatalf("output %q does not report the open-file skip", out)
	}
}

func TestHomePruneHandlesStagedLeftovers(t *testing.T) {
	home := t.TempDir()
	idleLeftover := setWorkspace(t, home, "harness", ".prune-old-run-42", homeOld)
	recentLeftover := setWorkspace(t, home, "harness", ".prune-new-run-7", testNow.Add(-time.Hour))
	pruneHome(t, homeOpts(t, home, makeProcTable(t)))
	if _, err := os.Stat(idleLeftover); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("idle leftover survived: %v", err)
	}
	if _, err := os.Stat(recentLeftover); err != nil {
		t.Fatalf("recent leftover removed: %v", err)
	}
}

func TestRunHomeRejectsPrunePrefixedKeepBeforePruning(t *testing.T) {
	home := t.TempDir()
	kept := idleTree(t, home, ".prune-custom-99")
	idle := idleTree(t, home, "ordinary")
	var stdout, stderr strings.Builder
	err := run([]string{"--home", home, "--proc", makeProcTable(t), "--keep-home", ".prune-custom-99"}, &stdout, &stderr)
	if err == nil {
		t.Fatal("run accepted a staged name as --keep-home")
	}
	for _, path := range []string{kept, idle} {
		_, err := os.Stat(filepath.Join(path, "data"))
		if err != nil {
			t.Fatalf("invalid flag allowed pruning of %s: %v", path, err)
		}
	}
}

func TestHomePruneKeepsStagedCopyOfKeptHome(t *testing.T) {
	home := t.TempDir()
	staged := idleTree(t, home, stagedName("custom"))
	opts := homeOpts(t, home, makeProcTable(t))
	opts.keepHome = []string{"custom"}

	out := pruneHome(t, opts)
	if !strings.Contains(out, "matches kept home custom") {
		t.Fatalf("output %q does not report the kept staged copy", out)
	}
	_, err := os.Stat(filepath.Join(staged, "data"))
	if err != nil {
		t.Fatalf("staged copy of explicitly kept home removed: %v", err)
	}
}

func TestHomePruneStagedKeepRequiresExactName(t *testing.T) {
	home := t.TempDir()
	kept := idleTree(t, home, ".prune-custom-123")
	other := idleTree(t, home, ".prune-custom-other-123")
	opts := homeOpts(t, home, makeProcTable(t))
	opts.keepHome = []string{"custom"}
	pruneHome(t, opts)
	_, err := os.Stat(filepath.Join(kept, "data"))
	if err != nil {
		t.Fatalf("kept staged copy removed: %v", err)
	}
	_, err = os.Stat(other)
	if !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("other staged copy survived: %v", err)
	}
}

func TestHomePruneKeptContainerStillPrunesChildren(t *testing.T) {
	home := t.TempDir()
	child := idleTree(t, home, filepath.Join("work", "job"))
	opts := homeOpts(t, home, makeProcTable(t))
	opts.keepHome = []string{"work"}
	pruneHome(t, opts)
	_, err := os.Stat(child)
	if !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("idle child of kept container survived: %v", err)
	}
	_, err = os.Stat(filepath.Join(home, "work"))
	if err != nil {
		t.Fatalf("kept container removed: %v", err)
	}
}

func TestHomePruneDoesNotFollowSymlinkedContainer(t *testing.T) {
	home := t.TempDir()
	kept := idleTree(t, home, filepath.Join("kept", "jobs", "old"))
	err := os.Symlink(filepath.Join("kept", "jobs"), filepath.Join(home, "harness"))
	if err != nil {
		t.Fatal(err)
	}
	opts := homeOpts(t, home, makeProcTable(t))
	opts.keepHome = []string{"kept"}
	out := pruneHome(t, opts)
	_, err = os.Stat(filepath.Join(kept, "data"))
	if err != nil {
		t.Fatalf("data behind symlinked container removed: %v", err)
	}
	if !strings.Contains(out, "symlink") {
		t.Fatalf("output %q does not explain why the container was kept", out)
	}
}

func TestHomePruneDoesNotFollowSymlinkedContainerOutsideHome(t *testing.T) {
	home := t.TempDir()
	outside := t.TempDir()
	outsideJob := idleTree(t, outside, "job")
	outsideData := filepath.Join(outsideJob, "data")
	wantData := []byte("outside idle data")
	if err := os.WriteFile(outsideData, wantData, 0o644); err != nil {
		t.Fatal(err)
	}
	setMtime(t, outsideData, homeOld)

	link := filepath.Join(home, "harness")
	if err := os.Symlink(outsideJob, link); err != nil {
		t.Fatal(err)
	}
	idle := idleTree(t, home, filepath.Join("work", "old"))
	var log strings.Builder
	// os.Chtimes follows links, so move the prune clock forward to make the link itself idle.
	if err := prune(homeOpts(t, home, makeProcTable(t)), time.Now().Add(2*fleetMaxIdle), &log); err != nil {
		t.Fatal(err)
	}
	out := log.String()

	linkInfo, err := os.Lstat(link)
	if err != nil {
		t.Fatalf("job symlink was removed: %v", err)
	}
	if linkInfo.Mode()&os.ModeSymlink == 0 {
		t.Fatalf("job path is no longer a symlink: %v", linkInfo.Mode())
	}
	gotTarget, err := os.Readlink(link)
	if err != nil {
		t.Fatal(err)
	}
	if gotTarget != outsideJob {
		t.Fatalf("job symlink target = %q, want %q", gotTarget, outsideJob)
	}

	gotData, err := os.ReadFile(outsideData)
	if err != nil {
		t.Fatalf("outside data was removed: %v", err)
	}
	if string(gotData) != string(wantData) {
		t.Fatalf("outside data = %q, want %q", gotData, wantData)
	}
	dataInfo, err := os.Stat(outsideData)
	if err != nil {
		t.Fatalf("stat outside data: %v", err)
	}
	if !dataInfo.ModTime().Equal(homeOld) {
		t.Fatalf("outside data mtime = %v, want %v", dataInfo.ModTime(), homeOld)
	}
	if count := strings.Count(out, "symlink at harness; keeping path"); count != 1 {
		t.Fatalf("job symlink reported %d times: %q", count, out)
	}
	if _, err := os.Stat(idle); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("idle home entry survived: %v", err)
	}
}

func TestHomePruneParentSymlinkSwap(t *testing.T) {
	for _, tc := range []struct {
		name   string
		parent string
		entry  string
		staged bool
	}{
		{name: "candidate", parent: "harness", entry: "old"},
		{name: "leftover", parent: "harness", entry: ".prune-old-123", staged: true},
		{name: "nested", parent: "rjc-hook/tmp", entry: "old"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			home := t.TempDir()
			rel := filepath.Join(tc.parent, tc.entry)
			idleTree(t, home, rel)
			top, nested, _ := strings.Cut(tc.parent, "/")
			kept := idleTree(t, home, filepath.Join("kept", "jobs", nested, tc.entry))
			opts := homeOpts(t, home, makeProcTable(t))
			opts.keepHome = []string{"kept"}
			root := openRootForTest(t, home)
			var out strings.Builder
			printer := &printer{w: &out}
			candidates, leftovers, err := selectCandidates(root, testNow, opts, printer)
			if err != nil {
				t.Fatal(err)
			}
			selected := candidates
			if tc.staged {
				selected = leftovers
			}
			if len(selected) != 1 || selected[0] != rel {
				t.Fatalf("selected = %v, want %s", selected, rel)
			}
			if err := os.RemoveAll(filepath.Join(home, top)); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(filepath.Join("kept", "jobs"), filepath.Join(home, top)); err != nil {
				t.Fatal(err)
			}
			if tc.staged {
				err = pruneStaged(root, rel, nil, opts, testNow, printer)
			} else {
				err = pruneCandidate(root, rel, nil, opts, testNow, printer)
			}
			if err == nil || !strings.Contains(err.Error(), rel) || !strings.Contains(err.Error(), "symlink") {
				t.Errorf("prune error = %v, want path and symlink reason", err)
			}
			if _, err := os.Stat(filepath.Join(kept, "data")); err != nil {
				t.Errorf("kept data removed: %v", err)
			}
			other := idleTree(t, home, filepath.Join("build", "other"))
			if err := pruneCandidate(root, filepath.Join("build", "other"), nil, opts, testNow, printer); err != nil {
				t.Errorf("prune next candidate: %v", err)
			}
			if _, err := os.Stat(other); !errors.Is(err, os.ErrNotExist) {
				t.Errorf("next candidate not removed: %v", err)
			}
		})
	}
}

func TestHomePruneParentMovedDuringRescan(t *testing.T) {
	for _, tc := range []struct {
		name   string
		parent string
		entry  string
		staged bool
		link   bool
	}{
		{name: "candidate renamed", parent: "harness", entry: "old"},
		{name: "leftover renamed", parent: "harness", entry: ".prune-old-123", staged: true},
		{name: "candidate symlink", parent: "harness", entry: "old", link: true},
		{name: "leftover symlink", parent: "harness", entry: ".prune-old-123", staged: true, link: true},
		{name: "nested symlink", parent: "rjc-hook/tmp", entry: "old", link: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if !tc.staged && runtime.GOOS != "linux" {
				t.Skip("restoring a staged candidate requires Linux renameat2")
			}
			home := t.TempDir()
			rel := filepath.Join(tc.parent, tc.entry)
			idleTree(t, home, rel)
			movedPart := strings.Split(tc.parent, "/")[0]
			nested := strings.TrimPrefix(tc.parent, movedPart)
			kept := idleTree(t, home, filepath.Join("kept", "jobs", strings.TrimPrefix(nested, "/"), tc.entry))
			opts := homeOpts(t, home, makeProcTable(t, "100"))
			opts.keepHome = []string{"kept"}
			root := openRootForTest(t, home)
			var out strings.Builder
			printer := &printer{w: &out}
			candidates, leftovers, err := selectCandidates(root, testNow, opts, printer)
			if err != nil {
				t.Fatal(err)
			}
			selected := candidates
			if tc.staged {
				selected = leftovers
			}
			if len(selected) != 1 || selected[0] != rel {
				t.Fatalf("selected = %v, want %s", selected, rel)
			}
			opts.readCwd = func(string) (string, error) {
				if err := os.Rename(filepath.Join(home, movedPart), filepath.Join(home, "moved")); err != nil {
					t.Fatal(err)
				}
				if tc.link {
					if err := os.Symlink(filepath.Join("kept", "jobs"), filepath.Join(home, movedPart)); err != nil {
						t.Fatal(err)
					}
				}
				name := tc.entry
				if !tc.staged {
					name = filepath.Base(stagedName(rel))
				}
				return filepath.Join(home, "moved", nested, name), nil
			}
			if tc.staged {
				err = pruneStaged(root, rel, nil, opts, testNow, printer)
			} else {
				err = pruneCandidate(root, rel, nil, opts, testNow, printer)
			}
			if err == nil || !strings.Contains(err.Error(), rel) {
				t.Errorf("prune error = %v, want error naming %s", err, rel)
			}
			if _, err := os.Stat(filepath.Join(home, "moved", nested, tc.entry, "data")); err != nil {
				t.Errorf("moved data missing: %v", err)
			}
			if _, err := os.Stat(filepath.Join(kept, "data")); err != nil {
				t.Errorf("kept data missing: %v", err)
			}
		})
	}
}

func TestHomePruneLeftoverBecomesFreshDuringScan(t *testing.T) {
	home := t.TempDir()
	rel := filepath.Join("harness", ".prune-old-123")
	path := idleTree(t, home, rel)
	opts := homeOpts(t, home, makeProcTable(t, "100"))
	opts.readCwd = func(string) (string, error) {
		setMtime(t, filepath.Join(path, "data"), testNow)
		return "", fs.ErrNotExist
	}
	var out strings.Builder
	err := pruneStaged(openRootForTest(t, home), rel, nil, opts, testNow, &printer{w: &out})
	if err != nil || !strings.Contains(out.String(), "skip non-idle leftover") {
		t.Fatalf("prune output = %q, error = %v; want non-idle skip", out.String(), err)
	}
	if _, err := os.Stat(filepath.Join(path, "data")); err != nil {
		t.Fatalf("fresh leftover missing: %v", err)
	}
}

func TestHomePruneLeftoverRecheckErrorKeepsData(t *testing.T) {
	home := t.TempDir()
	rel := filepath.Join("harness", ".prune-old-123")
	path := idleTree(t, home, rel)
	opts := homeOpts(t, home, makeProcTable(t))
	opts.walk.entryInfo = func(fs.DirEntry) (fs.FileInfo, error) { return nil, fs.ErrPermission }
	err := pruneStaged(openRootForTest(t, home), rel, nil, opts, testNow, &printer{w: io.Discard})
	if !errors.Is(err, fs.ErrPermission) {
		t.Fatalf("prune error = %v, want permission error", err)
	}
	if _, err := os.Stat(filepath.Join(path, "data")); err != nil {
		t.Fatalf("leftover data missing: %v", err)
	}
}

func TestHomePruneMissingLeftoverParent(t *testing.T) {
	home := t.TempDir()
	rel := filepath.Join("harness", ".prune-old-123")
	idleTree(t, home, rel)
	opts := homeOpts(t, home, makeProcTable(t))
	root := openRootForTest(t, home)
	var out strings.Builder
	printer := &printer{w: &out}
	_, leftovers, err := selectCandidates(root, testNow, opts, printer)
	if err != nil || len(leftovers) != 1 || leftovers[0] != rel {
		t.Fatalf("leftovers = %v, error = %v", leftovers, err)
	}
	if err := os.Rename(filepath.Join(home, "harness"), filepath.Join(home, "moved")); err != nil {
		t.Fatal(err)
	}
	if err := pruneStaged(root, rel, nil, opts, testNow, printer); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), "skip missing leftover "+rel) || strings.Contains(out.String(), "removed "+rel) {
		t.Fatalf("output = %q, want missing skip without removal", out.String())
	}
	if _, err := os.Stat(filepath.Join(home, "moved", filepath.Base(rel), "data")); err != nil {
		t.Fatalf("moved data missing: %v", err)
	}
}

func TestHomePruneReportsSymlinkedContainerOnce(t *testing.T) {
	home := t.TempDir()
	if err := os.Symlink("kept", filepath.Join(home, "harness")); err != nil {
		t.Fatal(err)
	}
	out := pruneHome(t, homeOpts(t, home, makeProcTable(t)))
	if count := strings.Count(out, "symlink at harness;"); count != 1 {
		t.Fatalf("symlink reported %d times: %q", count, out)
	}
}

func TestHomePruneDoesNotFollowSymlinkedCache(t *testing.T) {
	home := t.TempDir()
	kept := idleTree(t, home, filepath.Join("shared-cache", "job"))
	err := os.Symlink("shared-cache", filepath.Join(home, homeCache))
	if err != nil {
		t.Fatal(err)
	}
	opts := homeOpts(t, home, makeProcTable(t))
	opts.keepHome = []string{"shared-cache"}
	out := pruneHome(t, opts)
	_, err = os.Stat(filepath.Join(kept, "data"))
	if err != nil {
		t.Fatalf("data behind symlinked .cache removed: %v", err)
	}
	if !strings.Contains(out, "symlink") {
		t.Fatalf("output %q does not explain why .cache was kept", out)
	}
}

func TestHomePruneDoesNotFollowNestedSymlinkedContainer(t *testing.T) {
	home := t.TempDir()
	kept := idleTree(t, home, filepath.Join("kept", "tmp", "old"))
	err := os.Symlink("kept", filepath.Join(home, "rjc-hook"))
	if err != nil {
		t.Fatal(err)
	}
	opts := homeOpts(t, home, makeProcTable(t))
	opts.keepHome = []string{"kept"}
	out := pruneHome(t, opts)
	_, err = os.Stat(filepath.Join(kept, "data"))
	if err != nil {
		t.Fatalf("data behind nested symlinked container removed: %v", err)
	}
	if !strings.Contains(out, "symlink at rjc-hook") {
		t.Fatalf("output %q does not report the symlink", out)
	}
}

func TestRunHomeRemovesIdleTopLevelEntry(t *testing.T) {
	home := t.TempDir()
	idle := setWorkspace(t, home, "", "web-idle", homeOld)
	var stdout, stderr strings.Builder
	args := []string{"--home", home, "--max-idle", "72h", "--proc", makeProcTable(t)}
	if err := run(args, &stdout, &stderr); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(idle); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("run --home left the idle entry: %v", err)
	}
}

func TestRunHomeKeepsRepeatedAdditionalTopLevelNames(t *testing.T) {
	home := t.TempDir()
	kept := setWorkspace(t, home, "", "custom-one", homeOld)
	alsoKept := setWorkspace(t, home, "", "custom-two", homeOld)
	nested := setWorkspace(t, home, "harness", "custom-one", homeOld)
	cacheNested := setWorkspace(t, home, ".cache", "custom-one", homeOld)
	idle := setWorkspace(t, home, "", "ordinary-idle", homeOld)
	var stdout, stderr strings.Builder
	args := []string{
		"--home", home,
		"--max-idle", "72h",
		"--proc", makeProcTable(t),
		"--keep-home", "custom-one",
		"--keep-home", "custom-two",
	}
	err := run(args, &stdout, &stderr)
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{kept, alsoKept} {
		_, err := os.Stat(path)
		if err != nil {
			t.Errorf("kept home entry %q was removed: %v", path, err)
		}
	}
	_, err = os.Stat(idle)
	if !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("run --home left ordinary idle entry: %v", err)
	}
	_, err = os.Stat(nested)
	if !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("custom keep name protected nested entry: %v", err)
	}
	_, err = os.Stat(cacheNested)
	if !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("custom keep name protected nested cache entry: %v", err)
	}
}

func TestRunHomeRejectsInvalidKeepHomeBeforePruning(t *testing.T) {
	cases := []struct {
		name  string
		value string
	}{
		{name: "empty", value: ""},
		{name: "dot", value: "."},
		{name: "dot-dot", value: ".."},
		{name: "slash", value: "nested/name"},
	}
	for _, tt := range cases {
		t.Run(tt.name, func(t *testing.T) {
			home := t.TempDir()
			idle := setWorkspace(t, home, "", "ordinary-idle", homeOld)
			var stdout, stderr strings.Builder
			args := []string{"--home", home, "--proc", makeProcTable(t), "--keep-home", tt.value}
			err := run(args, &stdout, &stderr)
			if err == nil {
				t.Fatalf("run accepted invalid --keep-home value %q", tt.value)
			}
			_, err = os.Stat(idle)
			if err != nil {
				t.Fatalf("invalid --keep-home value %q allowed pruning: %v", tt.value, err)
			}
		})
	}
}

func TestRunRootAndHomeAreExclusive(t *testing.T) {
	var stdout, stderr strings.Builder
	if err := run([]string{"--root", t.TempDir(), "--home", t.TempDir()}, &stdout, &stderr); err == nil {
		t.Fatal("run accepted --root and --home together")
	}
}

func TestRunWithMissingHomeIsNoOp(t *testing.T) {
	var stdout, stderr strings.Builder
	missing := filepath.Join(t.TempDir(), "absent")
	if err := run([]string{"--home", missing}, &stdout, &stderr); err != nil {
		t.Fatalf("missing home: %v", err)
	}
}
