package main

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

var errLinkedWorktrees = errors.New("linked git worktrees found")
var errWorktreeCheck = errors.New("git worktree check failed")

func repositorySlots(root *os.Root, rel, label string, out *printer, allow bool, slots *[]slotPatch) bool {
	var bytes int64
	var jjPath string
	var gitPaths []string
	depth := strings.Count(filepath.ToSlash(rel), "/")
	deadline := time.Now().Add(defaultWalkBudget)
	err := fs.WalkDir(root.FS(), filepath.ToSlash(rel), func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if strings.Count(path, "/")-depth > idleWalkMaxDepth || time.Now().After(deadline) {
			return errWalkBound
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		bytes += info.Size()
		if entry.Name() == ".jj" && jjPath == "" {
			jjPath = path
		}
		if entry.Name() == ".git" {
			gitPaths = append(gitPaths, path)
		}
		if entry.IsDir() && entry.Name() != ".git" {
			_, headErr := root.Lstat(filepath.Join(path, "HEAD"))
			_, objectsErr := root.Lstat(filepath.Join(path, "objects"))
			if headErr != nil && !errors.Is(headErr, fs.ErrNotExist) {
				return headErr
			}
			if objectsErr != nil && !errors.Is(objectsErr, fs.ErrNotExist) {
				return objectsErr
			}
			if headErr == nil && objectsErr == nil {
				gitPaths = append(gitPaths, path)
			}
		}
		return nil
	})
	if err != nil {
		out.printf("skip safety inspection %s: %v\n", label, err)
		return false
	}
	if jjPath != "" {
		out.jjSkips++
		out.jjBytes += bytes
		out.printf("skip jj %s: entry %s, bytes %d\n", label, jjPath, bytes)
		return false
	}
	var cred *syscall.Credential
	if len(gitPaths) != 0 {
		info, err := root.Lstat(rel)
		if err == nil {
			cred, err = candidateCredential(info, uint32(os.Geteuid()))
		}
		if err != nil {
			out.printf("skip safety inspection %s: %v\n", label, err)
			return false
		}
	}
	for _, marker := range gitPaths {
		slotDir := filepath.Dir(marker)
		name := filepath.Base(slotDir)
		isSlot := filepath.Dir(slotDir) == filepath.Clean(rel) && filepath.Base(marker) == ".git" && len(name) > 1 && name[0] == 's'
		for _, c := range name[1:] {
			if c < '0' || c > '9' {
				isSlot = false
			}
		}
		if isSlot {
			if !allow || strings.Contains(filepath.ToSlash(root.Name()+"/"+rel)+"/", "/rjc-hook/") {
				out.printf("skip slot %s: patch directory not configured or rjc-hook protected\n", marker)
				return false
			}
			slot, err := inspectSlot(root, slotDir, cred)
			if err != nil {
				out.printf("skip slot %s: %v\n", marker, err)
				return false
			}
			if slots != nil {
				*slots = append(*slots, slot)
			}
			continue
		}
		if filepath.Clean(marker) != filepath.Join(filepath.Clean(rel), ".git") {
			out.printf("skip git %s: nested or bare repository %s\n", label, marker)
			return false
		}
		if err := inspectGit(root, marker, false, cred); err != nil {
			if errors.Is(err, errWorktreeCheck) {
				out.worktreeSkips++
				out.worktreeBytes += bytes
				out.printf("skip git %s: %v, bytes %d\n", label, err, bytes)
			} else {
				out.printf("skip git %s: %v\n", label, err)
			}
			return false
		}
	}
	return true
}

// inspectGit accepts ordinary worktrees whose local history is remote-reachable.
func inspectGit(root *os.Root, marker string, slot bool, cred *syscall.Credential) error {
	if filepath.Base(marker) != ".git" {
		return fmt.Errorf("bare repository %s", marker)
	}
	info, err := root.Lstat(marker)
	if err != nil {
		return err
	}
	if info.Mode().IsRegular() {
		data, err := root.ReadFile(marker)
		if err != nil {
			return err
		}
		line := strings.TrimSuffix(string(data), "\n")
		if !strings.HasPrefix(line, "gitdir: ") || strings.ContainsAny(line, "\r\n") {
			return fmt.Errorf("corrupt git marker %s", marker)
		}
		if strings.TrimPrefix(line, "gitdir: ") == "" {
			return fmt.Errorf("corrupt git marker %s", marker)
		}
	} else if !info.IsDir() || info.Mode()&fs.ModeSymlink != 0 {
		return fmt.Errorf("linked or corrupt git marker %s", marker)
	}
	dir := filepath.Join(root.Name(), filepath.Dir(marker))
	top, err := gitRead(dir, cred, "rev-parse", "--show-toplevel")
	if err != nil {
		return fmt.Errorf("inspect %s: %w", marker, err)
	}
	want, err := filepath.Abs(dir)
	if err != nil {
		return fmt.Errorf("%w: resolve candidate directory for %s: %w", errWorktreeCheck, marker, err)
	}
	want, err = filepath.EvalSymlinks(want)
	if err != nil || filepath.Clean(strings.TrimSuffix(top, "\n")) != want {
		return fmt.Errorf("unexpected git worktree for %s", marker)
	}
	gitDir, err := gitRead(dir, cred, "rev-parse", "--absolute-git-dir")
	if err != nil {
		return fmt.Errorf("%w: resolve git directory for %s: %w", errWorktreeCheck, marker, err)
	}
	gitPath := strings.TrimSuffix(gitDir, "\n")
	if !filepath.IsAbs(gitPath) || strings.ContainsAny(gitPath, "\r\n") {
		return fmt.Errorf("%w: invalid git directory for %s", errWorktreeCheck, marker)
	}
	gitPath, err = filepath.EvalSymlinks(gitPath)
	if err != nil {
		return fmt.Errorf("%w: resolve git directory for %s: %w", errWorktreeCheck, marker, err)
	}
	for _, name := range []string{"rebase-merge", "rebase-apply", "MERGE_AUTOSTASH"} {
		_, err := os.Lstat(filepath.Join(gitPath, name))
		if err == nil {
			return fmt.Errorf("%w: git operation in progress: %s", errWorktreeCheck, name)
		}
		if !errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("%w: inspect git operation %s: %w", errWorktreeCheck, name, err)
		}
	}
	common, err := gitRead(dir, cred, "rev-parse", "--path-format=absolute", "--git-common-dir")
	if err != nil {
		return fmt.Errorf("%w: resolve git common directory for %s: %w", errWorktreeCheck, marker, err)
	}
	commonPath := strings.TrimSuffix(common, "\n")
	if !filepath.IsAbs(commonPath) || strings.ContainsAny(commonPath, "\r\n") {
		return fmt.Errorf("%w: invalid git common directory for %s", errWorktreeCheck, marker)
	}
	commonPath, err = filepath.Abs(commonPath)
	if err != nil {
		return fmt.Errorf("%w: resolve git common directory for %s: %w", errWorktreeCheck, marker, err)
	}
	commonPath, err = filepath.EvalSymlinks(commonPath)
	if err != nil {
		return fmt.Errorf("%w: resolve git common directory for %s: %w", errWorktreeCheck, marker, err)
	}
	// Reftable stores MERGE_AUTOSTASH in its table, so the file check above misses it.
	if _, err := os.Lstat(filepath.Join(commonPath, "reftable")); err == nil {
		return fmt.Errorf("%w: reftable ref storage is not supported: %s", errWorktreeCheck, marker)
	} else if !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("%w: inspect ref storage for %s: %w", errWorktreeCheck, marker, err)
	}
	commonRel, err := filepath.Rel(want, commonPath)
	if err != nil {
		return fmt.Errorf("%w: locate git common directory for %s: %w", errWorktreeCheck, marker, err)
	}
	primary := filepath.IsLocal(commonRel)
	if primary {
		listing, err := gitRead(dir, cred, "worktree", "list", "--porcelain", "-z")
		if err != nil {
			return fmt.Errorf("%w: list git worktrees for %s: %w", errWorktreeCheck, marker, err)
		}
		if err := inspectWorktreeList(listing, want); err != nil {
			return fmt.Errorf("%w: %w: %s", errWorktreeCheck, err, marker)
		}
		registrations, err := os.ReadDir(filepath.Join(commonPath, "worktrees"))
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("%w: read git worktree registrations for %s: %w", errWorktreeCheck, marker, err)
		}
		if len(registrations) != 0 {
			return fmt.Errorf("%w: git worktree registrations found for %s", errWorktreeCheck, marker)
		}
	}
	if slot {
		if !primary || !info.IsDir() {
			return fmt.Errorf("%w: slot is not a primary worktree", errWorktreeCheck)
		}
		return nil
	}
	if err := inspectIndexFlags(dir, cred); err != nil {
		return fmt.Errorf("inspect %s: %w", marker, err)
	}

	checks := [][]string{
		{"rev-parse", "--is-inside-work-tree", "--is-bare-repository", "--is-shallow-repository"},
		{"status", "--porcelain=v1", "--untracked-files=all", "--ignore-submodules=none"},
	}
	if primary {
		checks = append(checks, []string{"for-each-ref", "--format=%(refname)", "refs/tags", "refs/stash"})
	}
	checks = append(checks, []string{"for-each-ref", "--format=%(refname)", "refs/remotes"})
	for i, args := range checks {
		output, err := gitRead(dir, cred, args...)
		if err != nil {
			return fmt.Errorf("inspect %s: %w", marker, err)
		}
		switch {
		case i == 0:
			if output != "true\nfalse\nfalse\n" {
				return fmt.Errorf("unsupported git repository %s", marker)
			}
		case i == 1:
			if output != "" {
				return fmt.Errorf("unpublished or dirty git state %s", marker)
			}
		case primary && i == 2:
			if output != "" {
				return fmt.Errorf("local tags or stash in %s", marker)
			}
		default:
			if output == "" {
				return fmt.Errorf("no remote refs in %s", marker)
			}
		}
	}
	if primary {
		output, err := gitRead(dir, cred, "rev-list", "--all", "--reflog", "HEAD", "--not", "--remotes", "--max-count=1")
		if err != nil {
			return fmt.Errorf("inspect %s: %w", marker, err)
		}
		if output != "" {
			return fmt.Errorf("unpublished or dirty git state %s", marker)
		}
		return nil
	}
	refs, err := gitRead(dir, cred, "for-each-ref", "--format=%(refname)", "refs/worktree", "refs/bisect", "refs/rewritten")
	if err != nil {
		return fmt.Errorf("inspect %s: %w", marker, err)
	}
	reflog, err := gitRead(dir, cred, "reflog", "show", "--format=%H", "HEAD")
	if err != nil {
		return fmt.Errorf("inspect %s: %w", marker, err)
	}
	revList := []string{"rev-list", "HEAD"}
	revList = append(revList, strings.Fields(reflog)...)
	for _, ref := range strings.Fields(refs) {
		revList = append(revList, ref)
	}
	revList = append(revList, "--not", "--remotes", "--max-count=1")
	output, err := gitRead(dir, cred, revList...)
	if err != nil {
		return fmt.Errorf("inspect %s: %w", marker, err)
	}
	if output != "" {
		return fmt.Errorf("unpublished or dirty git state %s", marker)
	}
	return nil
}

// inspectWorktreeList requires complete NUL-terminated porcelain records.
func inspectWorktreeList(listing, want string) error {
	malformed := errors.New("malformed worktree list")
	if !strings.HasSuffix(listing, "\x00\x00") {
		return malformed
	}
	records := strings.Split(strings.TrimSuffix(listing, "\x00\x00"), "\x00\x00")
	stale, found, other := false, false, false
	for _, record := range records {
		fields := strings.Split(record, "\x00")
		if len(fields) < 2 || !strings.HasPrefix(fields[0], "worktree ") {
			return malformed
		}
		path := strings.TrimPrefix(fields[0], "worktree ")
		if path == "" || !filepath.IsAbs(path) {
			return malformed
		}
		head, state := false, false
		locked, prunable := false, false
		for _, field := range fields[1:] {
			switch {
			case strings.HasPrefix(field, "HEAD ") && len(field) > len("HEAD ") && !head:
				head = true
			case strings.HasPrefix(field, "branch ") && len(field) > len("branch ") && !state:
				state = true
			case field == "detached" && !state:
				state = true
			case (field == "locked" || strings.HasPrefix(field, "locked ")) && !locked:
				locked = true
			case (field == "prunable" || strings.HasPrefix(field, "prunable ")) && !prunable:
				stale = true
				prunable = true
			default:
				return malformed
			}
		}
		if !head || !state {
			return malformed
		}
		if filepath.Clean(path) == want {
			if found {
				return malformed
			}
			found = true
		} else {
			other = true
		}
	}
	if !found {
		return malformed
	}
	if stale {
		return fmt.Errorf("%w: stale worktree entry", errLinkedWorktrees)
	}
	if other {
		return errLinkedWorktrees
	}
	return nil
}

func inspectIndexFlags(dir string, cred *syscall.Credential) error {
	output, err := gitRead(dir, cred, "ls-files", "-v", "-z")
	if err != nil {
		return fmt.Errorf("read index flags: %w", err)
	}
	for _, entry := range strings.Split(output, "\x00") {
		if entry != "" && !strings.HasPrefix(entry, "H ") {
			return fmt.Errorf("unsafe index flags: %q", entry)
		}
	}
	return nil
}

func gitCredential(euid, uid, gid uint32) (*syscall.Credential, error) {
	if uid == 0 || (euid == 0 && gid == 0) {
		return nil, errors.New("root-owned candidate or root primary group")
	}
	if euid != 0 {
		if euid != uid {
			return nil, errors.New("candidate owner differs from current user")
		}
		return nil, nil
	}
	return &syscall.Credential{Uid: uid, Gid: gid, Groups: []uint32{}}, nil
}

func candidateCredential(info fs.FileInfo, euid uint32) (*syscall.Credential, error) {
	stat, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return nil, errors.New("candidate owner unavailable")
	}
	gid := stat.Gid
	if euid == 0 && stat.Uid != 0 {
		account, err := user.LookupId(strconv.FormatUint(uint64(stat.Uid), 10))
		if err != nil {
			return nil, fmt.Errorf("lookup candidate owner: %w", err)
		}
		group, err := strconv.ParseUint(account.Gid, 10, 32)
		if err != nil {
			return nil, fmt.Errorf("parse candidate primary group: %w", err)
		}
		gid = uint32(group)
	}
	return gitCredential(euid, stat.Uid, gid)
}

func gitCommand(dir string, cred *syscall.Credential, args ...string) *exec.Cmd {
	args = append([]string{"--no-optional-locks", "-c", "core.fsmonitor=false", "-C", dir}, args...)
	cmd := exec.Command("git", args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Credential: cred}
	for _, env := range os.Environ() {
		key, _, _ := strings.Cut(env, "=")
		if !strings.HasPrefix(strings.ToUpper(key), "GIT_") && key != "HOME" && key != "XDG_CONFIG_HOME" {
			cmd.Env = append(cmd.Env, env)
		}
	}
	cmd.Env = append(cmd.Env, "HOME=/dev/null/nonexistent", "GIT_TERMINAL_PROMPT=0", "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=/dev/null")
	return cmd
}

type boundedGitStderr struct {
	data []byte
}

func (b *boundedGitStderr) Write(p []byte) (int, error) {
	n := len(p)
	if remaining := 1024 - len(b.data); remaining > 0 {
		if len(p) > remaining {
			p = p[:remaining]
		}
		b.data = append(b.data, p...)
	}
	return n, nil
}

func gitRead(dir string, cred *syscall.Credential, args ...string) (string, error) {
	cmd := gitCommand(dir, cred, args...)
	var output bytes.Buffer
	cmd.Stdout = &output
	var stderr boundedGitStderr
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		return "", err
	}
	killed := make(chan error, 1)
	timer := time.AfterFunc(defaultWalkBudget, func() { killed <- cmd.Process.Kill() })
	err := cmd.Wait()
	if !timer.Stop() {
		killErr := <-killed
		return "", errors.Join(fmt.Errorf("git inspection timed out"), err, killErr)
	}
	if err != nil {
		return "", err
	}
	if len(args) > 0 && args[0] == "status" && len(stderr.data) != 0 {
		return "", fmt.Errorf("git status stderr: %q", stderr.data)
	}
	return output.String(), nil
}
