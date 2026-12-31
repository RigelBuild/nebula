package main

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/unix"
)

// newRbuildRoot returns a prune root named rbuild that holds an empty queue lock.
func newRbuildRoot(t *testing.T) string {
	t.Helper()
	root := filepath.Join(resolvedRoot(t, t.TempDir()), rbuildDirName)
	slotWrite(t, filepath.Join(root, lockDirName, queueLockName), "")
	return root
}

func rbuildOpts(t *testing.T, root string) options {
	t.Helper()
	return options{
		root: root, maxIdle: defaultMaxIdle, procDir: makeProcTable(t), readCwd: os.Readlink,
		mountPoints: func() ([]string, error) { return []string{}, nil },
	}
}

func holdSlot(t *testing.T, root, name string) {
	t.Helper()
	if err := os.Mkdir(filepath.Join(root, lockDirName, name), 0o755); err != nil {
		t.Fatal(err)
	}
}

// flockQueue takes the queue lock without waiting, as a second process would.
func flockQueue(t *testing.T, root string) (*os.File, error) {
	t.Helper()
	file, err := os.Open(filepath.Join(root, lockDirName, queueLockName))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = file.Close() }) // Closing drops the lock; an earlier close is expected.
	return file, unix.Flock(int(file.Fd()), unix.LOCK_EX|unix.LOCK_NB)
}

func requirePresent(t *testing.T, path, output string) {
	t.Helper()
	if _, err := os.Lstat(path); err != nil {
		t.Fatalf("%s missing: %v; %s", path, err, output)
	}
}

func requireGone(t *testing.T, path, output string) {
	t.Helper()
	if _, err := os.Lstat(path); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("%s still present: %v; %s", path, err, output)
	}
}

func TestPruneKeepsSlotTakenWhileWaitingForQueueLock(t *testing.T) {
	root := newRbuildRoot(t)
	slot := idleTree(t, root, "lane/repo/s0")
	lock, err := flockQueue(t, root)
	if err != nil {
		t.Fatal(err)
	}
	opts := rbuildOpts(t, root)
	// Slot history is out of scope here: an idle tree without Git stands in for s0.
	waited := false
	opts.onQueueLockWait = func() {
		waited = true
		holdSlot(t, root, "slot-0")
		if err := lock.Close(); err != nil {
			t.Fatal(err)
		}
	}
	out := pruneHome(t, opts)
	if !waited {
		t.Fatalf("cleaner never waited for the queue lock: %s", out)
	}
	requirePresent(t, slot, out)
	if !strings.Contains(out, "slot 0 is held") {
		t.Fatalf("output %q lacks the slot skip", out)
	}
}

func TestPruneKeepsTreeWhenQueueLockFileChanges(t *testing.T) {
	for _, recreate := range []bool{true, false} {
		t.Run(map[bool]string{true: "replaced", false: "removed"}[recreate], func(t *testing.T) {
			root := newRbuildRoot(t)
			tree := idleTree(t, root, "lane/repo")
			lock, err := flockQueue(t, root)
			if err != nil {
				t.Fatal(err)
			}
			opts := rbuildOpts(t, root)
			path := filepath.Join(root, lockDirName, queueLockName)
			opts.onQueueLockWait = func() {
				// Renaming keeps the old inode alive, so the new file cannot reuse it.
				if err := os.Rename(path, path+".old"); err != nil {
					t.Fatal(err)
				}
				if recreate {
					slotWrite(t, path, "")
				}
				if err := lock.Close(); err != nil {
					t.Fatal(err)
				}
			}
			out := pruneHome(t, opts)
			requirePresent(t, tree, out)
			if !strings.Contains(out, "skip lane/repo: queue lock: queue lock was replaced or removed") {
				t.Fatalf("output %q lacks the lock skip", out)
			}
		})
	}
}

func TestPruneKeepsSlotTakenAfterTheGuard(t *testing.T) {
	for _, rel := range []string{"lane/repo/s0", "lane/repo/.prune-s0-123"} {
		t.Run(filepath.Base(rel), func(t *testing.T) {
			root := newRbuildRoot(t)
			tree := idleTree(t, root, rel)
			opts := rbuildOpts(t, root)
			opts.pattern = "*/*/*"
			taken := false
			// The mount list is read after the guard has looked at held slots.
			opts.mountPoints = func() ([]string, error) {
				if !taken {
					taken = true
					holdSlot(t, root, "slot-0")
				}
				return []string{}, nil
			}
			out := pruneHome(t, opts)
			if !taken {
				t.Fatalf("guard never listed mounts: %s", out)
			}
			requirePresent(t, tree, out)
			if !strings.Contains(out, "slot 0 is held") {
				t.Fatalf("output %q lacks the slot skip", out)
			}
		})
	}
}

func TestPruneChecksWithoutTheQueueLock(t *testing.T) {
	skipRestoreUnsupported(t)
	root := newRbuildRoot(t)
	tree := idleTree(t, root, "lane/repo")
	opts := rbuildOpts(t, root)
	staged := filepath.Join(root, stagedName("lane/repo"))
	rebuilt := false
	opts.mountPoints = func() ([]string, error) {
		lock, err := flockQueue(t, root)
		if err != nil {
			t.Fatalf("queue lock held during a slow check: %v", err)
		}
		if err := lock.Close(); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Lstat(staged); err != nil {
			return []string{}, nil
		}
		// After the rename a build fills the path again, and the check says keep.
		rebuilt = true
		slotWrite(t, filepath.Join(tree, "new"), "")
		return []string{filepath.Join(staged, "mnt")}, nil
	}
	var out strings.Builder
	if err := prune(opts, testNow, &out); !errors.Is(err, unix.EEXIST) {
		t.Fatalf("prune error = %v, want EEXIST; %s", err, out.String())
	}
	if !rebuilt {
		t.Fatalf("staged tree was not rechecked: %s", out.String())
	}
	requirePresent(t, filepath.Join(tree, "new"), out.String())
	requirePresent(t, filepath.Join(staged, "data"), out.String())
}

func TestPruneFreesQueueLockBeforeDeleting(t *testing.T) {
	root := newRbuildRoot(t)
	tree := idleTree(t, root, "lane/repo")
	opts := rbuildOpts(t, root)
	checked := false
	opts.afterApproval = func(approved string) error {
		requirePresent(t, approved, "approved tree")
		if _, err := flockQueue(t, root); err != nil {
			t.Fatalf("queue lock still held at deletion: %v", err)
		}
		checked = true
		return nil
	}
	out := pruneHome(t, opts)
	if !checked {
		t.Fatalf("deletion never started: %s", out)
	}
	requireGone(t, tree, out)
}

func TestPruneFinishesInterruptedDeletion(t *testing.T) {
	for _, pattern := range []string{"", "*/*"} {
		t.Run("glob="+pattern, func(t *testing.T) {
			root := newRbuildRoot(t)
			tree := idleTree(t, root, "lane/repo")
			opts := rbuildOpts(t, root)
			opts.pattern = pattern
			interrupted := errors.New("interrupted")
			var approved string
			opts.afterApproval = func(path string) error {
				approved = path
				return interrupted
			}
			var out strings.Builder
			if err := prune(opts, testNow, &out); !errors.Is(err, interrupted) {
				t.Fatalf("prune error = %v, want interrupted; %s", err, out.String())
			}
			// A .git with only HEAD is a half-deleted repository: Git and idle checks both fail on it.
			slotWrite(t, filepath.Join(approved, ".git", "HEAD"), "ref: refs/heads/main\n")
			opts.afterApproval = nil
			opts.dryRun = true
			listed := pruneHome(t, opts)
			requirePresent(t, approved, listed)
			if !strings.Contains(listed, "would remove approved leftover") {
				t.Fatalf("output %q does not list the approved leftover", listed)
			}
			opts.dryRun = false
			removed := pruneHome(t, opts)
			requireGone(t, approved, removed)
			requireGone(t, tree, removed)
		})
	}
}

func TestPruneKeepsHeldSlotsOnly(t *testing.T) {
	cases := []struct {
		name, lock, tree, pattern string
		kept, dryRun              bool
	}{
		{name: "reclaim counts as held", lock: "slot-0.reclaim", tree: "lane/repo/s0", pattern: "*/*/*", kept: true},
		{name: "parent of held slot", lock: "slot-0", tree: "lane/repo/s0", kept: true},
		{name: "inside held slot", lock: "slot-0", tree: "lane/repo/s0/target", pattern: "*/*/*/*", kept: true},
		{name: "other slot", lock: "slot-1", tree: "lane/repo/s0", pattern: "*/*/*"},
		{name: "dry run", lock: "slot-0", tree: "lane/repo/s0", kept: true, dryRun: true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			root := newRbuildRoot(t)
			tree := idleTree(t, root, tc.tree)
			ageTestTree(t, filepath.Join(root, "lane"))
			holdSlot(t, root, tc.lock)
			opts := rbuildOpts(t, root)
			opts.pattern, opts.dryRun = tc.pattern, tc.dryRun
			out := pruneHome(t, opts)
			if !tc.kept {
				requireGone(t, tree, out)
				return
			}
			requirePresent(t, tree, out)
			if !strings.Contains(out, "slot 0 is held") {
				t.Fatalf("output %q lacks the slot skip", out)
			}
		})
	}
}

func TestPruneWithoutQueueLockSkipsAndCreatesNothing(t *testing.T) {
	for _, missing := range []string{lockDirName, filepath.Join(lockDirName, queueLockName)} {
		t.Run(missing, func(t *testing.T) {
			root := newRbuildRoot(t)
			tree := idleTree(t, root, "lane/repo")
			if err := os.RemoveAll(filepath.Join(root, missing)); err != nil {
				t.Fatal(err)
			}
			out := pruneHome(t, rbuildOpts(t, root))
			requirePresent(t, tree, out)
			requireGone(t, filepath.Join(root, missing), out)
			if !strings.Contains(out, "queue lock") {
				t.Fatalf("output %q lacks the lock skip", out)
			}
		})
	}
}

func TestPruneKeepsMarkedMountedAndBorrowedTrees(t *testing.T) {
	cases := []struct {
		name, reason string
		setup        func(t *testing.T, root, tree string, opts *options)
	}{
		{"keep marker", "keep marker", func(t *testing.T, _, tree string, _ *options) {
			slotWrite(t, filepath.Join(tree, keepMarkerName), "")
		}},
		{"mount", "mount at", func(_ *testing.T, _, tree string, opts *options) {
			opts.mountPoints = func() ([]string, error) { return []string{filepath.Join(tree, "mnt")}, nil }
		}},
		{"borrowed objects", "git objects borrowed by", func(t *testing.T, root, tree string, _ *options) {
			slotWrite(t, filepath.Join(root, "other", "clone", ".git", "objects", "info", "alternates"),
				filepath.Join(tree, "objects-store")+"\n")
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			root := newRbuildRoot(t)
			tree := idleTree(t, root, "lane/repo")
			opts := rbuildOpts(t, root)
			tc.setup(t, root, tree, &opts)
			ageTestTree(t, filepath.Join(root, "lane"))
			out := pruneHome(t, opts)
			requirePresent(t, tree, out)
			if !strings.Contains(out, tc.reason) {
				t.Fatalf("output %q lacks %q", out, tc.reason)
			}
		})
	}
}

func TestApprovedAndStagedNamesAreToldApart(t *testing.T) {
	staged := filepath.Base(stagedName("delete-me"))
	if isApprovedName(staged) {
		t.Fatalf("staged name %q of a delete-* folder reads as approved", staged)
	}
	if got := stagedOriginal(staged); got != "delete-me" {
		t.Fatalf("stagedOriginal(%q) = %q", staged, got)
	}
	if approved := approvedName(staged); !isApprovedName(approved) || !strings.HasPrefix(approved, pruneDeletePrefix) {
		t.Fatalf("approvedName(%q) = %q, not approved", staged, approved)
	}
}
