package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
)

func repositorySafe(root *os.Root, rel, label string, out *printer) bool {
	return repositorySlots(root, rel, label, out, false, nil)
}

func TestRepositorySafetyKeepsHiddenIndexEdits(t *testing.T) {
	for _, flag := range []string{"--assume-unchanged", "--skip-worktree"} {
		t.Run(flag, func(t *testing.T) {
			dir := t.TempDir()
			fixtureGit(t, dir, "init")
			slotWrite(t, filepath.Join(dir, "file"), "base\n")
			fixtureGit(t, dir, "add", "file")
			fixtureGit(t, dir, "commit", "-m", "initial")
			fixtureGit(t, dir, "update-ref", "refs/remotes/origin/main", "HEAD")
			fixtureGit(t, dir, "update-index", flag, "file")
			slotWrite(t, filepath.Join(dir, "file"), "hidden edit\n")
			var log bytes.Buffer
			if repositorySafe(openRootForTest(t, dir), ".", "candidate", &printer{w: &log}) {
				t.Fatal("accepted hidden edit")
			}
			if !strings.Contains(log.String(), "unsafe index flags") {
				t.Fatalf("log: %s", log.String())
			}
		})
	}
}

func TestRepositorySafety(t *testing.T) {
	for _, tc := range []struct {
		name      string
		marker    string
		directory bool
		wantSafe  bool
		wantJJ    bool
	}{
		{name: "empty", wantSafe: true},
		{name: "root jj directory", marker: ".jj", directory: true, wantJJ: true},
		{name: "nested jj file", marker: "nested/.jj", wantJJ: true},
		{name: "root jj file", marker: ".jj", wantJJ: true},
		{name: "nested jj directory", marker: "nested/.jj", directory: true, wantJJ: true},
		{name: "git marker", marker: ".git", directory: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			if tc.marker != "" {
				path := filepath.Join(dir, tc.marker)
				if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
					t.Fatal(err)
				}
				if tc.directory {
					if err := os.Mkdir(path, 0o755); err != nil {
						t.Fatal(err)
					}
				} else if err := os.WriteFile(path, []byte("work"), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			root := openRootForTest(t, dir)
			var log bytes.Buffer
			out := &printer{w: &log}
			if got := repositorySafe(root, ".", "candidate", out); got != tc.wantSafe {
				t.Fatalf("safe = %v, log %s", got, log.String())
			}
			if (out.jjSkips == 1) != tc.wantJJ {
				t.Fatalf("jj skips = %d", out.jjSkips)
			}
		})
	}
}

func TestRepositorySafetyKeepsBoundedAndMissingTrees(t *testing.T) {
	dir := t.TempDir()
	path := dir
	for range idleWalkMaxDepth + 2 {
		path = filepath.Join(path, "d")
		if err := os.Mkdir(path, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	root := openRootForTest(t, dir)
	for _, rel := range []string{".", "missing"} {
		var log bytes.Buffer
		if repositorySafe(root, rel, rel, &printer{w: &log}) {
			t.Fatalf("accepted %s", rel)
		}
		if !strings.Contains(log.String(), "skip safety inspection") {
			t.Fatalf("log: %s", log.String())
		}
	}
}

func fixtureGitCommand(dir string, args ...string) *exec.Cmd {
	cmd := exec.Command("git", append([]string{"-C", dir}, args...)...)
	cmd.Env = make([]string, 0, len(os.Environ())+11)
	for _, env := range os.Environ() {
		if !strings.HasPrefix(strings.ToUpper(env), "GIT_") {
			cmd.Env = append(cmd.Env, env)
		}
	}
	cmd.Env = append(cmd.Env, "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=/dev/null", "GIT_AUTHOR_NAME=Fixture", "GIT_AUTHOR_EMAIL=fixture@example.test", "GIT_COMMITTER_NAME=Fixture", "GIT_COMMITTER_EMAIL=fixture@example.test",
		"GIT_CONFIG_COUNT=2", "GIT_CONFIG_KEY_0=maintenance.auto", "GIT_CONFIG_VALUE_0=false", "GIT_CONFIG_KEY_1=gc.auto", "GIT_CONFIG_VALUE_1=0")
	return cmd
}

func fixtureGit(t *testing.T, dir string, args ...string) {
	t.Helper()
	cmd := fixtureGitCommand(dir, args...)
	if output, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("git %v: %v: %s", args, err, output)
	}
}

func TestFixtureGitDisablesAutomaticMaintenance(t *testing.T) {
	dir := t.TempDir()
	fixtureGit(t, dir, "init")
	fixtureGit(t, dir, "config", "maintenance.auto", "true")
	fixtureGit(t, dir, "config", "gc.auto", "1")
	fixtureGit(t, dir, "config", "maintenance.autoDetach", "false")
	for _, enabled := range []bool{true, false} {
		trace := filepath.Join(t.TempDir(), "trace.json")
		cmd := fixtureGitCommand(dir, "commit", "--allow-empty", "-m", "fixture")
		cmd.Env = append(cmd.Env, "GIT_TRACE2_EVENT="+trace)
		if enabled {
			cmd.Env = append(cmd.Env, "GIT_CONFIG_VALUE_0=true", "GIT_CONFIG_VALUE_1=1")
		}
		if output, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("commit: %v: %s", err, output)
		}
		data, err := os.ReadFile(trace)
		if err != nil {
			t.Fatal(err)
		}
		started := false
		for _, line := range bytes.Split(data, []byte("\n")) {
			if len(line) == 0 {
				continue
			}
			var event struct {
				Event string   `json:"event"`
				Argv  []string `json:"argv"`
			}
			if err := json.Unmarshal(line, &event); err != nil {
				t.Fatal(err)
			}
			if event.Event == "child_start" && strings.Contains(strings.Join(event.Argv, " "), "maintenance run --auto") {
				started = true
			}
		}
		if started != enabled {
			t.Fatalf("maintenance started = %v, want %v; trace: %s", started, enabled, data)
		}
	}
}

func TestRepositorySafetyGit(t *testing.T) {
	for _, tc := range []struct {
		name     string
		change   func(*testing.T, string)
		wantSafe bool
	}{
		{name: "clean published", wantSafe: true},
		{name: "dirty", change: func(t *testing.T, dir string) {
			if err := os.WriteFile(filepath.Join(dir, "file"), []byte("dirty"), 0o600); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "unpublished commit", change: func(t *testing.T, dir string) {
			fixtureGit(t, dir, "commit", "--allow-empty", "-m", "local")
		}},
		{name: "primary reflog only", change: func(t *testing.T, dir string) {
			fixtureGit(t, dir, "commit", "--allow-empty", "-m", "reflog only")
			fixtureGit(t, dir, "reset", "--hard", "refs/remotes/origin/main")
		}},
		{name: "paused autostash rebase", change: func(t *testing.T, dir string) {
			fixtureGit(t, dir, "commit", "--allow-empty", "-m", "published")
			fixtureGit(t, dir, "update-ref", "refs/remotes/origin/main", "HEAD")
			if err := os.WriteFile(filepath.Join(dir, "file"), []byte("autostashed"), 0o600); err != nil {
				t.Fatal(err)
			}
			cmd := fixtureGitCommand(dir, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "rebase", "-i", "--autostash", "HEAD~1")
			cmd.Env = append(cmd.Env, "GIT_SEQUENCE_EDITOR=sed -i s/^pick/edit/")
			if output, err := cmd.CombinedOutput(); err != nil {
				t.Fatalf("rebase: %v: %s", err, output)
			}
			if _, err := os.Stat(filepath.Join(dir, ".git", "rebase-merge", "autostash")); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "rebase apply marker", change: func(t *testing.T, dir string) {
			if err := os.Mkdir(filepath.Join(dir, ".git", "rebase-apply"), 0o700); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "merge autostash marker", change: func(t *testing.T, dir string) {
			if err := os.WriteFile(filepath.Join(dir, ".git", "MERGE_AUTOSTASH"), []byte("saved"), 0o600); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "rebase merge marker", change: func(t *testing.T, dir string) {
			if err := os.Mkdir(filepath.Join(dir, ".git", "rebase-merge"), 0o700); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "local tag", change: func(t *testing.T, dir string) { fixtureGit(t, dir, "tag", "local") }},
		{name: "stash", change: func(t *testing.T, dir string) {
			if err := os.WriteFile(filepath.Join(dir, "file"), []byte("stash"), 0o600); err != nil {
				t.Fatal(err)
			}
			fixtureGit(t, dir, "stash", "push")
		}},
		{name: "detached unpublished", change: func(t *testing.T, dir string) {
			fixtureGit(t, dir, "checkout", "--detach")
			fixtureGit(t, dir, "commit", "--allow-empty", "-m", "detached")
		}},
		{name: "no remote refs", change: func(t *testing.T, dir string) {
			fixtureGit(t, dir, "update-ref", "-d", "refs/remotes/origin/main")
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			fixtureGit(t, dir, "init")
			if err := os.WriteFile(filepath.Join(dir, "file"), []byte("clean"), 0o600); err != nil {
				t.Fatal(err)
			}
			fixtureGit(t, dir, "add", "file")
			fixtureGit(t, dir, "commit", "-m", "initial")
			fixtureGit(t, dir, "update-ref", "refs/remotes/origin/main", "HEAD")
			if tc.change != nil {
				tc.change(t, dir)
			}
			root := openRootForTest(t, dir)
			var log bytes.Buffer
			if got := repositorySafe(root, ".", "candidate", &printer{w: &log}); got != tc.wantSafe {
				t.Fatalf("safe = %v, log %s", got, log.String())
			}
			if tc.name == "local tag" && !strings.Contains(log.String(), "local tags or stash") {
				t.Fatalf("missing local tag reason: %s", log.String())
			}
			if strings.Contains(tc.name, "marker") || tc.name == "paused autostash rebase" {
				if !strings.Contains(log.String(), "git operation in progress") {
					t.Fatalf("missing operation reason: %s", log.String())
				}
			}
		})
	}
}

func TestRepositorySafetyReftableAutostash(t *testing.T) {
	parent := t.TempDir()
	repo := filepath.Join(parent, "repo")
	fixtureGit(t, parent, "init", "--ref-format=reftable", repo)
	fixtureGit(t, repo, "commit", "--allow-empty", "-m", "initial")
	fixtureGit(t, repo, "update-ref", "refs/remotes/origin/main", "HEAD")
	fixtureGit(t, repo, "update-ref", "MERGE_AUTOSTASH", "HEAD")
	fixtureGit(t, repo, "worktree", "add", "--detach", filepath.Join(parent, "worktree"), "HEAD")
	for _, name := range []string{"repo", "worktree"} {
		t.Run(name, func(t *testing.T) {
			var log bytes.Buffer
			if repositorySafe(openRootForTest(t, parent), name, "candidate", &printer{w: &log}) {
				t.Fatal("accepted reftable repository")
			}
			if !strings.Contains(log.String(), "reftable ref storage") {
				t.Fatalf("missing reftable reason: %s", log.String())
			}
		})
	}
}

func TestInspectGitUnreadableUntrackedDirectory(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root bypasses directory permissions")
	}
	dir := t.TempDir()
	fixtureGit(t, dir, "init")
	fixtureGit(t, dir, "commit", "--allow-empty", "-m", "initial")
	fixtureGit(t, dir, "update-ref", "refs/remotes/origin/main", "HEAD")
	path := filepath.Join(dir, "unreadable")
	if err := os.Mkdir(path, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(path, "file"), []byte("untracked"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(path, 0); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := os.Chmod(path, 0o700); err != nil {
			t.Error(err)
		}
	})
	root := openRootForTest(t, dir)
	err := inspectGit(root, ".git", false, nil)
	if err == nil || !strings.Contains(err.Error(), "could not open directory") {
		t.Fatalf("inspectGit error = %v, want git permission warning", err)
	}
}

func TestRepositorySafetyLinkedWorktree(t *testing.T) {
	for _, tc := range []struct {
		name     string
		change   func(*testing.T, string)
		wantSafe bool
	}{
		{name: "detached reachable", wantSafe: true},
		{name: "dirty", change: func(t *testing.T, dir string) {
			if err := os.WriteFile(filepath.Join(dir, "file"), []byte("dirty"), 0o600); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "unlanded", change: func(t *testing.T, dir string) {
			fixtureGit(t, dir, "commit", "--allow-empty", "-m", "unlanded")
		}},
		{name: "linked HEAD reflog only", change: func(t *testing.T, dir string) {
			fixtureGit(t, dir, "commit", "--allow-empty", "-m", "reflog only")
			fixtureGit(t, dir, "reset", "--hard", "refs/remotes/origin/main")
		}},
		{name: "linked rebase marker", change: func(t *testing.T, dir string) {
			marker, err := os.ReadFile(filepath.Join(dir, ".git"))
			if err != nil {
				t.Fatal(err)
			}
			gitdir := strings.TrimSpace(strings.TrimPrefix(string(marker), "gitdir: "))
			if err := os.Mkdir(filepath.Join(gitdir, "rebase-apply"), 0o700); err != nil {
				t.Fatal(err)
			}
		}},
		{name: "shared reflog only", wantSafe: true, change: func(t *testing.T, dir string) {
			repo := filepath.Join(filepath.Dir(dir), "repo")
			fixtureGit(t, repo, "commit", "--allow-empty", "-m", "shared reflog")
			fixtureGit(t, repo, "reset", "--hard", "refs/remotes/origin/main")
		}},
		{name: "outside common directory", change: func(t *testing.T, dir string) {
			marker, err := os.ReadFile(filepath.Join(dir, ".git"))
			if err != nil {
				t.Fatal(err)
			}
			gitdir := strings.TrimSpace(strings.TrimPrefix(string(marker), "gitdir: "))
			if err := os.WriteFile(filepath.Join(gitdir, "commondir"), []byte(t.TempDir()+"\n"), 0o600); err != nil {
				t.Fatal(err)
			}
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			parent := t.TempDir()
			repo := filepath.Join(parent, "repo")
			if err := os.Mkdir(repo, 0o755); err != nil {
				t.Fatal(err)
			}
			fixtureGit(t, repo, "init")
			if err := os.WriteFile(filepath.Join(repo, "file"), []byte("clean"), 0o600); err != nil {
				t.Fatal(err)
			}
			fixtureGit(t, repo, "add", "file")
			fixtureGit(t, repo, "commit", "-m", "initial")
			fixtureGit(t, repo, "update-ref", "refs/remotes/origin/main", "HEAD")
			worktree := filepath.Join(parent, "worktree")
			fixtureGit(t, repo, "worktree", "add", "--detach", worktree, "HEAD")
			if tc.change != nil {
				tc.change(t, worktree)
			}
			root := openRootForTest(t, parent)
			var log bytes.Buffer
			if got := repositorySafe(root, "worktree", "candidate", &printer{w: &log}); got != tc.wantSafe {
				t.Fatalf("safe = %v, log %s", got, log.String())
			}
			if tc.name == "linked rebase marker" && !strings.Contains(log.String(), "git operation in progress") {
				t.Fatalf("missing operation reason: %s", log.String())
			}
		})
	}
}

func TestRepositorySafetyInvisibleWorktreeRegistrations(t *testing.T) {
	for _, tc := range []struct {
		name      string
		writeFile bool
	}{
		{name: "empty gitdir", writeFile: true},
		{name: "missing gitdir"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			fixtureGit(t, dir, "init")
			fixtureGit(t, dir, "commit", "--allow-empty", "-m", "initial")
			fixtureGit(t, dir, "update-ref", "refs/remotes/origin/main", "HEAD")
			registration := filepath.Join(dir, ".git", "worktrees", "invisible")
			if err := os.MkdirAll(registration, 0o755); err != nil {
				t.Fatal(err)
			}
			if tc.writeFile {
				if err := os.WriteFile(filepath.Join(registration, "gitdir"), nil, 0o600); err != nil {
					t.Fatal(err)
				}
			}
			var log bytes.Buffer
			out := &printer{w: &log}
			if repositorySafe(openRootForTest(t, dir), ".", "candidate", out) {
				t.Fatal("accepted primary with invisible worktree registration")
			}
			if out.worktreeSkips != 1 || !strings.Contains(log.String(), "worktree registrations found") {
				t.Fatalf("missing registration failure: %s", log.String())
			}
		})
	}
}

func TestRepositorySafetyLockedWorktree(t *testing.T) {
	parent := t.TempDir()
	repo := filepath.Join(parent, "primary")
	if err := os.Mkdir(repo, 0o755); err != nil {
		t.Fatal(err)
	}
	fixtureGit(t, repo, "init")
	fixtureGit(t, repo, "commit", "--allow-empty", "-m", "initial")
	fixtureGit(t, repo, "update-ref", "refs/remotes/origin/main", "HEAD")
	linked := filepath.Join(parent, "linked")
	fixtureGit(t, repo, "worktree", "add", "--detach", linked, "HEAD")
	fixtureGit(t, repo, "worktree", "lock", linked)
	var log bytes.Buffer
	out := &printer{w: &log}
	if repositorySafe(openRootForTest(t, parent), "primary", "primary", out) {
		t.Fatal("accepted primary with locked worktree")
	}
	if out.worktreeSkips != 1 || !strings.Contains(log.String(), "linked git worktrees found") {
		t.Fatalf("missing locked worktree failure: %s", log.String())
	}
}

func TestRepositorySafetyPrimaryWithLinkedWorktree(t *testing.T) {
	for _, stale := range []bool{false, true} {
		name := "linked"
		if stale {
			name = "missing linked path"
		}
		t.Run(name, func(t *testing.T) {
			parent := t.TempDir()
			repo := filepath.Join(parent, "candidate")
			if err := os.Mkdir(repo, 0o755); err != nil {
				t.Fatal(err)
			}
			fixtureGit(t, repo, "init")
			fixtureGit(t, repo, "commit", "--allow-empty", "-m", "initial")
			fixtureGit(t, repo, "update-ref", "refs/remotes/origin/main", "HEAD")
			linked := filepath.Join(parent, "linked")
			fixtureGit(t, repo, "worktree", "add", "--detach", linked, "HEAD")
			if stale {
				if err := os.RemoveAll(linked); err != nil {
					t.Fatal(err)
				}
			}
			var log bytes.Buffer
			out := &printer{w: &log}
			if repositorySafe(openRootForTest(t, parent), "candidate", "candidate", out) {
				t.Fatal("accepted primary with linked worktree")
			}
			if !strings.Contains(log.String(), "linked git worktrees found") || out.worktreeSkips != 1 || out.worktreeBytes == 0 {
				t.Fatalf("missing worktree skip: %s", log.String())
			}
			if stale && !strings.Contains(log.String(), "stale worktree entry") {
				t.Fatalf("missing stale reason: %s", log.String())
			}
			if _, err := os.Stat(repo); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestRepositorySafetyWorktreeListFailures(t *testing.T) {
	for _, tc := range []struct {
		name, response, reason string
	}{
		{name: "malformed output", response: "printf malformed", reason: "malformed worktree list"},
		{name: "command failure", response: "exit 1", reason: "list git worktrees"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			parent := t.TempDir()
			candidate := filepath.Join(parent, "candidate")
			if err := os.MkdirAll(filepath.Join(candidate, ".git"), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(candidate, "file"), []byte("candidate contents"), 0o600); err != nil {
				t.Fatal(err)
			}
			bin := filepath.Join(parent, "bin")
			if err := os.Mkdir(bin, 0o755); err != nil {
				t.Fatal(err)
			}
			script := "#!/bin/sh\ncase \"$*\" in\n  *'rev-parse --show-toplevel') cd \"$5\" && pwd -P ;;\n  *'rev-parse --absolute-git-dir'|*'rev-parse --path-format=absolute --git-common-dir') cd \"$5\" && printf '%s/.git\\n' \"$(pwd -P)\" ;;\n  *'worktree list --porcelain -z') " + tc.response + " ;;\n  *) exit 2 ;;\nesac\n"
			if err := os.WriteFile(filepath.Join(bin, "git"), []byte(script), 0o755); err != nil {
				t.Fatal(err)
			}
			t.Setenv("PATH", bin)
			var log bytes.Buffer
			out := &printer{w: &log}
			if repositorySafe(openRootForTest(t, parent), "candidate", candidate, out) {
				t.Fatal("accepted failed worktree check")
			}
			if out.worktreeSkips != 1 || out.worktreeBytes <= 0 || out.jjSkips != 0 || out.jjBytes != 0 {
				t.Fatalf("worktree skips = %d, bytes = %d; jj skips = %d, bytes = %d", out.worktreeSkips, out.worktreeBytes, out.jjSkips, out.jjBytes)
			}
			for _, want := range []string{candidate, tc.reason, fmt.Sprintf("bytes %d", out.worktreeBytes)} {
				if !strings.Contains(log.String(), want) {
					t.Fatalf("log missing %q: %s", want, log.String())
				}
			}
			if _, err := os.Stat(candidate); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestRepositorySafetyNestedPrimaryWithLinkedWorktree(t *testing.T) {
	parent := t.TempDir()
	candidate := filepath.Join(parent, "candidate")
	repo := filepath.Join(candidate, "nested")
	if err := os.MkdirAll(repo, 0o755); err != nil {
		t.Fatal(err)
	}
	fixtureGit(t, repo, "init")
	fixtureGit(t, repo, "commit", "--allow-empty", "-m", "initial")
	fixtureGit(t, repo, "worktree", "add", "--detach", filepath.Join(parent, "linked"), "HEAD")
	var log bytes.Buffer
	if repositorySafe(openRootForTest(t, parent), "candidate", "candidate", &printer{w: &log}) {
		t.Fatal("accepted nested repository")
	}
	if !strings.Contains(log.String(), "nested or bare") {
		t.Fatalf("missing reason: %s", log.String())
	}
	if _, err := os.Stat(repo); err != nil {
		t.Fatal(err)
	}
}

func TestInspectWorktreeList(t *testing.T) {
	for _, tc := range []struct {
		name, input string
		want        string
	}{
		{"valid", "worktree /repo\x00HEAD abc\x00branch refs/heads/main\x00\x00", ""},
		{"truncated", "worktree /repo\x00HEAD abc\x00branch refs/heads/main\x00", "malformed"},
		{"missing state", "worktree /repo\x00HEAD abc\x00\x00", "malformed"},
		{"unknown field", "worktree /repo\x00HEAD abc\x00detached\x00other\x00\x00", "malformed"},
		{"wrong path", "worktree /other\x00HEAD abc\x00detached\x00\x00", "malformed"},
		{"multiple without candidate", "worktree /other\x00HEAD abc\x00detached\x00\x00worktree /missing\x00HEAD abc\x00detached\x00\x00", "malformed"},
		{"duplicate candidate", "worktree /repo\x00HEAD abc\x00detached\x00\x00worktree /repo\x00HEAD abc\x00detached\x00\x00", "malformed"},
		{"locked linked", "worktree /repo\x00HEAD abc\x00detached\x00\x00worktree /other\x00HEAD abc\x00detached\x00locked reason\x00\x00", "linked git worktrees found"},
		{"stale linked", "worktree /repo\x00HEAD abc\x00detached\x00\x00worktree /missing\x00HEAD abc\x00detached\x00prunable missing\x00\x00", "linked git worktrees found"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := inspectWorktreeList(tc.input, "/repo")
			if tc.want == "" && err != nil {
				t.Fatal(err)
			}
			if tc.want != "" && (err == nil || !strings.Contains(err.Error(), tc.want)) {
				t.Fatalf("error = %v, want %s", err, tc.want)
			}
		})
	}
}

func TestRepositorySafetyLinkedCandidateWithNestedPrimary(t *testing.T) {
	parent := t.TempDir()
	repo := filepath.Join(parent, "primary")
	if err := os.Mkdir(repo, 0o755); err != nil {
		t.Fatal(err)
	}
	fixtureGit(t, repo, "init")
	// Ignored, so git status is clean and only the nested check can keep the candidate.
	if err := os.WriteFile(filepath.Join(repo, ".gitignore"), []byte("nested/\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	fixtureGit(t, repo, "add", ".gitignore")
	fixtureGit(t, repo, "commit", "-m", "initial")
	fixtureGit(t, repo, "update-ref", "refs/remotes/origin/main", "HEAD")
	candidate := filepath.Join(parent, "candidate")
	fixtureGit(t, repo, "worktree", "add", "--detach", candidate, "HEAD")
	nested := filepath.Join(candidate, "nested")
	if err := os.Mkdir(nested, 0o755); err != nil {
		t.Fatal(err)
	}
	fixtureGit(t, nested, "init")
	fixtureGit(t, nested, "commit", "--allow-empty", "-m", "initial")
	fixtureGit(t, nested, "update-ref", "refs/remotes/origin/main", "HEAD")
	fixtureGit(t, nested, "worktree", "add", "--detach", filepath.Join(parent, "nested-linked"), "HEAD")
	var log bytes.Buffer
	if repositorySafe(openRootForTest(t, parent), "candidate", "candidate", &printer{w: &log}) {
		t.Fatal("accepted linked candidate containing nested primary")
	}
	if !strings.Contains(log.String(), "nested or bare") {
		t.Fatalf("missing reason: %s", log.String())
	}
}

func TestRepositorySafetyBareWithLinkedWorktree(t *testing.T) {
	parent := t.TempDir()
	repo := filepath.Join(parent, "candidate")
	if err := os.Mkdir(repo, 0o755); err != nil {
		t.Fatal(err)
	}
	fixtureGit(t, repo, "init", "--bare")
	seed := filepath.Join(parent, "seed")
	if err := os.Mkdir(seed, 0o755); err != nil {
		t.Fatal(err)
	}
	fixtureGit(t, seed, "init")
	fixtureGit(t, seed, "commit", "--allow-empty", "-m", "initial")
	fixtureGit(t, seed, "push", repo, "HEAD:refs/heads/main")
	fixtureGit(t, repo, "worktree", "add", "--detach", filepath.Join(parent, "linked"), "refs/heads/main")
	var log bytes.Buffer
	if repositorySafe(openRootForTest(t, parent), "candidate", "candidate", &printer{w: &log}) {
		t.Fatal("accepted bare repository with linked worktree")
	}
	if !strings.Contains(log.String(), "nested or bare") {
		t.Fatalf("missing reason: %s", log.String())
	}
}

func TestRepositorySafetyMarkers(t *testing.T) {
	for _, tc := range []struct {
		name  string
		setup func(*testing.T, string)
		want  string
	}{
		{name: "nested git", setup: func(t *testing.T, dir string) {
			nested := filepath.Join(dir, "nested")
			if err := os.Mkdir(nested, 0o755); err != nil {
				t.Fatal(err)
			}
			fixtureGit(t, nested, "init")
		}, want: "nested or bare"},
		{name: "corrupt nested marker", setup: func(t *testing.T, dir string) {
			if err := os.Mkdir(filepath.Join(dir, "nested"), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(dir, "nested", ".git"), []byte("corrupt"), 0o600); err != nil {
				t.Fatal(err)
			}
		}, want: "nested or bare"},
		{name: "bare repository", setup: func(t *testing.T, dir string) {
			fixtureGit(t, dir, "init", "--bare")
		}, want: "nested or bare"},
		{name: "corrupt root marker", setup: func(t *testing.T, dir string) {
			if err := os.WriteFile(filepath.Join(dir, ".git"), []byte("bad"), 0o600); err != nil {
				t.Fatal(err)
			}
		}, want: "corrupt git marker"},
		{name: "symlink marker", setup: func(t *testing.T, dir string) {
			if err := os.Symlink("missing", filepath.Join(dir, ".git")); err != nil {
				t.Fatal(err)
			}
		}, want: "corrupt git marker"},
		{name: "jj beside git", setup: func(t *testing.T, dir string) {
			fixtureGit(t, dir, "init")
			fixtureGit(t, dir, "commit", "--allow-empty", "-m", "initial")
			fixtureGit(t, dir, "update-ref", "refs/remotes/origin/main", "HEAD")
			if err := os.Mkdir(filepath.Join(dir, ".jj"), 0o755); err != nil {
				t.Fatal(err)
			}
		}, want: "skip jj"},
		{name: "unreadable state marker", setup: func(t *testing.T, dir string) {
			if os.Geteuid() == 0 {
				t.Skip("root bypasses directory permissions")
			}
			marker := filepath.Join(dir, ".git")
			if err := os.Mkdir(marker, 0o000); err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() {
				if err := os.Chmod(marker, 0o700); err != nil {
					t.Error(err)
				}
			})
		}, want: "skip safety inspection"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			tc.setup(t, dir)
			root := openRootForTest(t, dir)
			var log bytes.Buffer
			if repositorySafe(root, ".", "candidate", &printer{w: &log}) {
				t.Fatal("accepted unsafe repository")
			}
			if !strings.Contains(log.String(), tc.want) {
				t.Fatalf("log = %s, want %s", log.String(), tc.want)
			}
		})
	}
}

func TestRepositorySafetyIgnoresGitEnvironment(t *testing.T) {
	dir := t.TempDir()
	fixtureGit(t, dir, "init")
	fixtureGit(t, dir, "commit", "--allow-empty", "-m", "initial")
	fixtureGit(t, dir, "update-ref", "refs/remotes/origin/main", "HEAD")
	t.Setenv("GIT_DIR", filepath.Join(dir, "missing"))
	t.Setenv("GIT_WORK_TREE", t.TempDir())
	root := openRootForTest(t, dir)
	var log bytes.Buffer
	if !repositorySafe(root, ".", "candidate", &printer{w: &log}) {
		t.Fatalf("clean repository rejected: %s", log.String())
	}
}

func TestFixtureGitIgnoresGitEnvironment(t *testing.T) {
	dir := t.TempDir()
	other := t.TempDir()
	fixtureGit(t, other, "init")
	t.Setenv("GIT_DIR", filepath.Join(other, ".git"))
	t.Setenv("GIT_WORK_TREE", other)
	fixtureGit(t, dir, "init")
	fixtureGit(t, dir, "commit", "--allow-empty", "-m", "isolated")
	if _, err := os.Stat(filepath.Join(dir, ".git", "HEAD")); err != nil {
		t.Fatalf("fixture repository was not initialized: %v", err)
	}
}

func TestGitCredentialSelection(t *testing.T) {
	for _, tc := range []struct {
		name                  string
		euid, uid, gid        uint32
		wantSwitch, wantError bool
	}{
		{name: "root owned candidate", euid: 0, uid: 0, gid: 0, wantError: true},
		{name: "root switches owner", euid: 0, uid: 1001, gid: 1002, wantSwitch: true},
		{name: "root primary group", euid: 0, uid: 1001, gid: 0, wantError: true},
		{name: "same non-root owner", euid: 1001, uid: 1001, gid: 1002},
		{name: "different non-root owner", euid: 1001, uid: 1002, gid: 1002, wantError: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cred, err := gitCredential(tc.euid, tc.uid, tc.gid)
			if (err != nil) != tc.wantError || (cred != nil) != tc.wantSwitch {
				t.Fatalf("credential = %#v, error = %v", cred, err)
			}
			if cred != nil && (cred.Uid != tc.uid || cred.Gid != tc.gid || len(cred.Groups) != 0 || cred.NoSetGroups) {
				t.Fatalf("unexpected credential: %#v", cred)
			}
		})
	}
}

func TestGitReadCredentialSwitchFailure(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root can switch credentials")
	}
	cred := &syscall.Credential{Uid: uint32(os.Geteuid()) + 1, Gid: uint32(os.Getegid())}
	if _, err := gitRead(t.TempDir(), cred, "--version"); err == nil {
		t.Fatal("credential switch unexpectedly succeeded")
	}
}

func TestCandidateCredentialRejectsRootAndUnknownOwner(t *testing.T) {
	for _, tc := range []struct {
		name     string
		uid, gid uint32
	}{
		{name: "root-owned", uid: 0, gid: 0},
		{name: "unknown uid", uid: ^uint32(0), gid: 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			info := fakeOwnerInfo{FileInfo: mustStat(t, t.TempDir()), stat: syscall.Stat_t{Uid: tc.uid, Gid: tc.gid}}
			if _, err := candidateCredential(info, 0); err == nil {
				t.Fatal("unsafe owner accepted")
			}
		})
	}
}

type fakeOwnerInfo struct {
	fs.FileInfo
	stat syscall.Stat_t
}

func (f fakeOwnerInfo) Sys() any { return &f.stat }

func mustStat(t *testing.T, path string) fs.FileInfo {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info
}

func TestRootOwnedCandidateDoesNotRunGit(t *testing.T) {
	if os.Geteuid() != 0 {
		t.Skip("requires root-owned temp directory")
	}
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, ".git"), 0o700); err != nil {
		t.Fatal(err)
	}
	bin := t.TempDir()
	marker := filepath.Join(bin, "executed")
	if err := os.WriteFile(filepath.Join(bin, "git"), []byte("#!/bin/sh\n: > \""+marker+"\"\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)
	var log bytes.Buffer
	if repositorySafe(openRootForTest(t, dir), ".", "candidate", &printer{w: &log}) {
		t.Fatal("root-owned candidate accepted")
	}
	if _, err := os.Stat(marker); !os.IsNotExist(err) {
		t.Fatalf("git was run or marker check failed: %v", err)
	}
}

func TestGitCommandIgnoresRootHomeAndXDG(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	cmd := gitCommand(t.TempDir(), nil, "status")
	for _, entry := range cmd.Env {
		if strings.HasPrefix(entry, "XDG_CONFIG_HOME=") || strings.HasPrefix(entry, "HOME=") && entry != "HOME=/dev/null/nonexistent" {
			t.Fatalf("unsafe environment entry: %s", entry)
		}
	}
}
