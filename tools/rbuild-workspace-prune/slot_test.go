package main

import (
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

const slotRevision = "0123456789012345678901234567890123456789"

func slotWrite(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func ageSlotTree(t *testing.T, path string) {
	t.Helper()
	old := testNow.Add(-48 * time.Hour)
	if err := filepath.WalkDir(path, func(name string, _ fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		return os.Chtimes(name, old, old)
	}); err != nil {
		t.Fatal(err)
	}
}

func makeSlot(t *testing.T, candidate, name string) string {
	t.Helper()
	slot := filepath.Join(candidate, name)
	if err := os.MkdirAll(slot, 0o755); err != nil {
		t.Fatal(err)
	}
	fixtureGit(t, slot, "init", "-b", "rbuild")
	slotWrite(t, filepath.Join(slot, ".rbuild-revision"), slotRevision+"\n")
	slotWrite(t, filepath.Join(slot, "file"), "base\n")
	fixtureGit(t, slot, "add", ".")
	fixtureGit(t, slot, "commit", "--author=rbuild <rbuild@localhost>", "-m", "rbuild base")
	fixtureGit(t, slot, "branch", "rbuild-base")
	slotWrite(t, filepath.Join(slot, "file"), "head "+name+"\n")
	fixtureGit(t, slot, "commit", "--author=rbuild <rbuild@localhost>", "-am", "rbuild head")
	return slot
}

type slotFixture struct {
	root, candidate, patches string
	opts                     options
}

func newSlotFixture(t *testing.T) slotFixture {
	t.Helper()
	parent := t.TempDir()
	root := filepath.Join(parent, "root")
	candidate := setWorkspace(t, root, "lane", "base", testNow.Add(-48*time.Hour))
	patches := filepath.Join(parent, "patches")
	if err := os.Mkdir(patches, 0o700); err != nil {
		t.Fatal(err)
	}
	return slotFixture{root: root, candidate: candidate, patches: patches, opts: options{
		root: resolvedRoot(t, root), maxIdle: 24 * time.Hour, procDir: makeProcTable(t),
		readCwd: os.Readlink, patchDir: patches,
	}}
}

func pruneSlotFixture(t *testing.T, f slotFixture) string {
	t.Helper()
	ageSlotTree(t, f.candidate)
	var out strings.Builder
	if err := prune(f.opts, testNow, &out); err != nil {
		t.Fatal(err)
	}
	return out.String()
}

func requireSlotKept(t *testing.T, path, output, reason string) {
	t.Helper()
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("candidate not kept: %v; %s", err, output)
	}
	if !strings.Contains(output, reason) {
		t.Fatalf("output %q lacks %q", output, reason)
	}
}

func TestPruneKeepsSlotsWithHiddenIndexEdits(t *testing.T) {
	for _, flag := range []string{"--assume-unchanged", "--skip-worktree"} {
		t.Run(flag, func(t *testing.T) {
			f := newSlotFixture(t)
			slot := makeSlot(t, f.candidate, "s1")
			fixtureGit(t, slot, "update-index", flag, "file")
			slotWrite(t, filepath.Join(slot, "file"), "hidden edit\n")
			out := pruneSlotFixture(t, f)
			requireSlotKept(t, f.candidate, out, "unsafe index flags")
		})
	}
}

func TestPruneKeepsSlotReflogCommits(t *testing.T) {
	for _, mode := range []string{"detached", "reset"} {
		t.Run(mode, func(t *testing.T) {
			f := newSlotFixture(t)
			slot := makeSlot(t, f.candidate, "s1")
			if mode == "detached" {
				fixtureGit(t, slot, "checkout", "--detach")
			}
			fixtureGit(t, slot, "commit", "--allow-empty", "-m", "unpublished")
			if mode == "detached" {
				fixtureGit(t, slot, "checkout", "rbuild")
			} else {
				fixtureGit(t, slot, "reset", "--hard", "HEAD^")
			}
			out := pruneSlotFixture(t, f)
			requireSlotKept(t, f.candidate, out, "unexpected reflog commits")
		})
	}
}

func TestPruneSavesBothSlotPatches(t *testing.T) {
	f := newSlotFixture(t)
	for _, name := range []string{"s1", "s2"} {
		makeSlot(t, f.candidate, name)
	}
	out := pruneSlotFixture(t, f)
	if _, err := os.Stat(f.candidate); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("candidate remains: %v; %s", err, out)
	}
	for _, name := range []string{"s1", "s2"} {
		path := filepath.Join(f.patches, patchFileName(filepath.Join(f.candidate, name), slotRevision))
		patch, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(patch), "slot-path: "+filepath.Join(f.candidate, name)+"\nrevision: "+slotRevision+"\n") {
			t.Fatalf("missing metadata: %s", patch)
		}
		base := t.TempDir()
		slotWrite(t, filepath.Join(base, "file"), "base\n")
		cmd := exec.Command("git", "apply", "--unsafe-paths", path)
		cmd.Dir = base
		if data, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("apply %s: %v: %s", name, err, data)
		}
		data, err := os.ReadFile(filepath.Join(base, "file"))
		if err != nil || string(data) != "head "+name+"\n" {
			t.Fatalf("applied %s: %q %v", name, data, err)
		}
	}
}

func snapshotSlotFiles(t *testing.T, root string) map[string]string {
	t.Helper()
	files := map[string]string{}
	err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			if entry.Name() == ".git" {
				return filepath.SkipDir
			}
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		files[rel] = string(data)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return files
}

func TestPruneFullPatchRoundTrip(t *testing.T) {
	f := newSlotFixture(t)
	slot := filepath.Join(f.candidate, "s1")
	base := t.TempDir()
	for name, content := range map[string]string{
		".rbuild-revision": slotRevision + "\n", "file": "base\n",
		"binary": "\x00base\xff\n", "rename-from": "renamed content\n", "deleted": "gone\n",
	} {
		slotWrite(t, filepath.Join(slot, name), content)
		slotWrite(t, filepath.Join(base, name), content)
	}
	fixtureGit(t, slot, "init", "-b", "rbuild")
	fixtureGit(t, slot, "add", ".")
	fixtureGit(t, slot, "commit", "--author=rbuild <rbuild@localhost>", "-m", "rbuild base")
	fixtureGit(t, slot, "branch", "rbuild-base")
	slotWrite(t, filepath.Join(slot, "file"), "head\n")
	slotWrite(t, filepath.Join(slot, "binary"), "\x00head\xfe\n")
	fixtureGit(t, slot, "mv", "rename-from", "rename-to")
	fixtureGit(t, slot, "rm", "deleted")
	fixtureGit(t, slot, "add", ".")
	fixtureGit(t, slot, "commit", "--author=rbuild <rbuild@localhost>", "-m", "rbuild head")
	want := snapshotSlotFiles(t, slot)
	out := pruneSlotFixture(t, f)
	if _, err := os.Stat(f.candidate); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("candidate remains: %v; %s", err, out)
	}
	patch := filepath.Join(f.patches, patchFileName(slot, slotRevision))
	cmd := exec.Command("git", "apply", patch)
	cmd.Dir = base
	if data, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("apply: %v: %s", err, data)
	}
	got := snapshotSlotFiles(t, base)
	if !maps.Equal(got, want) {
		t.Fatalf("applied tree = %q; want %q", got, want)
	}
	for _, name := range []string{"rename-from", "deleted"} {
		if _, ok := got[name]; ok {
			t.Fatalf("%s remains after patch", name)
		}
	}
}

func TestPruneKeepsUnsafeSlots(t *testing.T) {
	cases := []struct {
		name, reason string
		change       func(*testing.T, string)
	}{
		{name: "extra commit", reason: "unexpected head commit", change: func(t *testing.T, s string) { fixtureGit(t, s, "commit", "--allow-empty", "-m", "extra") }},
		{name: "extra branch", reason: "unexpected refs", change: func(t *testing.T, s string) { fixtureGit(t, s, "branch", "extra") }},
		{name: "tag", reason: "unexpected refs", change: func(t *testing.T, s string) { fixtureGit(t, s, "tag", "extra") }},
		{name: "stash", reason: "unexpected refs", change: func(t *testing.T, s string) {
			slotWrite(t, filepath.Join(s, "file"), "stash\n")
			fixtureGit(t, s, "stash", "push")
		}},
		{name: "remote", reason: "configured remote", change: func(t *testing.T, s string) {
			fixtureGit(t, s, "remote", "add", "origin", "https://example.invalid/repo")
		}},
		{name: "edit", reason: "dirty slot", change: func(t *testing.T, s string) { slotWrite(t, filepath.Join(s, "file"), "edit\n") }},
		{name: "untracked", reason: "dirty slot", change: func(t *testing.T, s string) { slotWrite(t, filepath.Join(s, "new"), "new\n") }},
		{name: "no patch dir", reason: "patch directory not configured"},
		{name: "rjc-hook", reason: "rjc-hook protected"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newSlotFixture(t)
			if tc.name == "rjc-hook" {
				f.root = filepath.Join(t.TempDir(), "rjc-hook")
				f.candidate = setWorkspace(t, f.root, "lane", "base", testNow.Add(-48*time.Hour))
				f.opts.root = resolvedRoot(t, f.root)
			}
			slot := makeSlot(t, f.candidate, "s1")
			if tc.change != nil {
				tc.change(t, slot)
			}
			if tc.name == "no patch dir" {
				f.opts.patchDir = ""
			}
			out := pruneSlotFixture(t, f)
			requireSlotKept(t, f.candidate, out, tc.reason)
		})
	}
}

func TestPruneAllowsIgnoredAndCacheTag(t *testing.T) {
	f := newSlotFixture(t)
	slot := makeSlot(t, f.candidate, "s1")
	slotWrite(t, filepath.Join(slot, ".git", "info", "exclude"), "ignored\n")
	slotWrite(t, filepath.Join(slot, "ignored"), "ignored\n")
	slotWrite(t, filepath.Join(slot, ".moon", "cache", "CACHEDIR.TAG"), "cache\n")
	fixtureGit(t, slot, "add", ".moon/cache/CACHEDIR.TAG")
	fixtureGit(t, slot, "commit", "--amend", "--no-edit", "--author=rbuild <rbuild@localhost>")
	fixtureGit(t, slot, "reflog", "expire", "--expire=now", "--expire-unreachable=now", "--all")
	if err := os.Remove(filepath.Join(slot, ".moon", "cache", "CACHEDIR.TAG")); err != nil {
		t.Fatal(err)
	}
	out := pruneSlotFixture(t, f)
	if _, err := os.Stat(f.candidate); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("candidate kept: %v; %s", err, out)
	}
}

func TestPruneKeepsSlotOnPatchFailure(t *testing.T) {
	for _, tc := range []struct {
		name, reason string
		setup        func(*testing.T, *slotFixture)
	}{
		{name: "write failure", reason: "patch write failed", setup: func(t *testing.T, f *slotFixture) {
			p := filepath.Join(f.patches, patchFileName(filepath.Join(f.candidate, "s1"), slotRevision))
			if err := os.Mkdir(p, 0o700); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "patch limit", reason: "patch exceeds limit", setup: func(_ *testing.T, f *slotFixture) { f.opts.patchLimits.perPatch = 1 }},
		{name: "folder full", reason: "patch directory full", setup: func(_ *testing.T, f *slotFixture) { f.opts.patchLimits.total = 1 }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newSlotFixture(t)
			makeSlot(t, f.candidate, "s1")
			tc.setup(t, &f)
			out := pruneSlotFixture(t, f)
			requireSlotKept(t, f.candidate, out, tc.reason)
		})
	}
}

func TestPrunePatchExpiryAndDryRun(t *testing.T) {
	for _, dry := range []bool{false, true} {
		t.Run(map[bool]string{false: "prune", true: "dry run"}[dry], func(t *testing.T) {
			f := newSlotFixture(t)
			makeSlot(t, f.candidate, "s1")
			f.opts.dryRun = dry
			old := filepath.Join(f.patches, patchFilePrefix+"old.patch")
			slotWrite(t, old, "old")
			when := testNow.Add(-patchMaxAge - time.Hour)
			if err := os.Chtimes(old, when, when); err != nil {
				t.Fatal(err)
			}
			out := pruneSlotFixture(t, f)
			_, err := os.Stat(old)
			if dry {
				requireSlotKept(t, f.candidate, out, "would remove")
				var size int64
				prefix := "slot " + filepath.Join(f.candidate, "s1") + ": patch bytes "
				for _, line := range strings.Split(out, "\n") {
					if strings.HasPrefix(line, prefix) {
						if _, err := fmt.Sscanf(strings.TrimPrefix(line, prefix), "%d", &size); err != nil {
							t.Fatal(err)
						}
					}
				}
				if size <= 0 {
					t.Fatalf("missing non-zero slot patch size: %q", out)
				}
				if err != nil {
					t.Fatal(err)
				}
			} else if !errors.Is(err, fs.ErrNotExist) {
				t.Fatalf("old patch remains: %v", err)
			}
			entries, err := os.ReadDir(f.patches)
			if err != nil || len(entries) != 1 {
				t.Fatalf("patches: %v %v", entries, err)
			}
		})
	}
}

func TestPrunePatchRetry(t *testing.T) {
	for _, different := range []bool{false, true} {
		t.Run(map[bool]string{false: "identical", true: "different"}[different], func(t *testing.T) {
			f := newSlotFixture(t)
			makeSlot(t, f.candidate, "s1")
			f.opts.dryRun = true
			pruneSlotFixture(t, f)
			f.opts.dryRun = false
			// Force a later slot failure after saving the first patch.
			makeSlot(t, f.candidate, "s2")
			second := filepath.Join(f.patches, patchFileName(filepath.Join(f.candidate, "s2"), slotRevision))
			if err := os.Mkdir(second, 0o700); err != nil {
				t.Fatal(err)
			}
			out := pruneSlotFixture(t, f)
			requireSlotKept(t, f.candidate, out, "patch write failed")
			if err := os.Remove(second); err != nil {
				t.Fatal(err)
			}
			first := filepath.Join(f.patches, patchFileName(filepath.Join(f.candidate, "s1"), slotRevision))
			if different {
				slotWrite(t, first, "different")
			}
			out = pruneSlotFixture(t, f)
			if different {
				requireSlotKept(t, f.candidate, out, "patch write failed")
				return
			}
			if _, err := os.Stat(f.candidate); !errors.Is(err, fs.ErrNotExist) {
				t.Fatalf("retry failed: %v; %s", err, out)
			}
		})
	}
}

func TestRunChecksEveryRootBeforePruning(t *testing.T) {
	parent := t.TempDir()
	root1 := filepath.Join(parent, "one")
	root2 := filepath.Join(parent, "two")
	one := setWorkspace(t, root1, "lane", "base", time.Now().Add(-48*time.Hour))
	two := setWorkspace(t, root2, "lane", "base", time.Now().Add(-48*time.Hour))
	patches := filepath.Join(root2, "patches")
	if err := os.Mkdir(patches, 0o700); err != nil {
		t.Fatal(err)
	}
	var out, stderr strings.Builder
	err := run([]string{"--root", root1, "--root", root2, "--patch-dir", patches, "--proc", makeProcTable(t)}, &out, &stderr)
	if err == nil || !strings.Contains(err.Error(), "outside every prune root") {
		t.Fatalf("error = %v", err)
	}
	for _, p := range []string{one, two} {
		if _, err := os.Stat(p); err != nil {
			t.Fatalf("candidate removed: %s: %v", p, err)
		}
	}
}

func TestPruneSlotEditedAfterStage(t *testing.T) {
	for _, recreate := range []bool{false, true} {
		t.Run(map[bool]string{false: "restore", true: "recreated"}[recreate], func(t *testing.T) {
			f := newSlotFixture(t)
			makeSlot(t, f.candidate, "s1")
			f.opts.procDir = makeProcTable(t, "100")
			staged := filepath.Join(f.opts.root, stagedName(filepath.Join("lane", "base")))
			calls := 0
			f.opts.readCwd = func(path string) (string, error) {
				calls++
				if calls == 2 {
					file := filepath.Join(staged, "s1", "file")
					slotWrite(t, file, "late edit\n")
					old := testNow.Add(-48 * time.Hour)
					for _, p := range []string{file, filepath.Dir(file)} {
						if err := os.Chtimes(p, old, old); err != nil {
							t.Fatal(err)
						}
					}
					if recreate {
						slotWrite(t, filepath.Join(f.candidate, "marker"), "new")
					}
				}
				return "", &fs.PathError{Op: "readlink", Path: path, Err: syscall.ENOENT}
			}
			ageSlotTree(t, f.candidate)
			var out strings.Builder
			err := prune(f.opts, testNow, &out)
			if calls != 2 {
				t.Fatalf("scan calls = %d", calls)
			}
			if recreate {
				if err == nil {
					t.Fatal("expected restore error")
				}
				requireSlotKept(t, staged, out.String(), "staged copy remains at")
				if _, err := os.Stat(filepath.Join(f.candidate, "marker")); err != nil {
					t.Fatal(err)
				}
				if !strings.Contains(out.String(), "lane/base") {
					t.Fatalf("original path missing: %s", out.String())
				}
			} else {
				if err != nil {
					t.Fatal(err)
				}
				requireSlotKept(t, f.candidate, out.String(), "dirty slot")
			}
			if !strings.Contains(out.String(), "dirty slot") {
				t.Fatalf("staged inspection not reached: %s", out.String())
			}
		})
	}
}
