package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

const (
	patchMaxBytes   = int64(64 << 20)
	patchCapBytes   = int64(2 << 30)
	patchMaxAge     = 30 * 24 * time.Hour
	patchFilePrefix = "rbuild-workspace-prune-"
)

// inspectSlot accepts only the two-commit trees produced by rbuild.
func inspectSlot(root *os.Root, dir string, cred *syscall.Credential) (slotPatch, error) {
	marker := filepath.Join(dir, ".git")
	if err := inspectGit(root, marker, true, cred); err != nil {
		return slotPatch{}, err
	}
	revision, err := root.ReadFile(filepath.Join(dir, ".rbuild-revision"))
	if err != nil {
		return slotPatch{}, fmt.Errorf("read revision: %w", err)
	}
	rev := strings.TrimSuffix(string(revision), "\n")
	if len(rev) != 40 && len(rev) != 64 {
		return slotPatch{}, fmt.Errorf("invalid revision")
	}
	for _, c := range rev {
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
			return slotPatch{}, fmt.Errorf("invalid revision")
		}
	}
	path := filepath.Join(root.Name(), dir)
	read := func(args ...string) (string, error) { return gitRead(path, cred, args...) }
	refs, err := read("for-each-ref", "--format=%(refname)")
	if err != nil {
		return slotPatch{}, fmt.Errorf("read refs: %w", err)
	}
	if refs != "refs/heads/rbuild\nrefs/heads/rbuild-base\n" {
		return slotPatch{}, fmt.Errorf("unexpected refs: %q", refs)
	}
	branch, err := read("symbolic-ref", "--quiet", "--short", "HEAD")
	if err != nil {
		return slotPatch{}, fmt.Errorf("read HEAD: %w", err)
	}
	if branch != "rbuild\n" {
		return slotPatch{}, fmt.Errorf("unexpected HEAD: %q", branch)
	}
	base, err := read("rev-parse", "--verify", "refs/heads/rbuild-base^{commit}")
	if err != nil {
		return slotPatch{}, fmt.Errorf("resolve base: %w", err)
	}
	head, err := read("rev-parse", "--verify", "refs/heads/rbuild^{commit}")
	if err != nil {
		return slotPatch{}, fmt.Errorf("resolve head: %w", err)
	}
	base, head = strings.TrimSpace(base), strings.TrimSpace(head)
	baseInfo, err := read("show", "-s", "--format=%P%n%an <%ae>%n%B", base)
	if err != nil {
		return slotPatch{}, fmt.Errorf("read base commit: %w", err)
	}
	if baseInfo != "\nrbuild <rbuild@localhost>\nrbuild base\n\n" {
		return slotPatch{}, fmt.Errorf("unexpected base commit: %q", baseInfo)
	}
	headInfo, err := read("show", "-s", "--format=%P%n%an <%ae>%n%B", head)
	if err != nil {
		return slotPatch{}, fmt.Errorf("read head commit: %w", err)
	}
	if headInfo != base+"\nrbuild <rbuild@localhost>\nrbuild head\n\n" {
		return slotPatch{}, fmt.Errorf("unexpected head commit: %q", headInfo)
	}
	commits, err := read("rev-list", "--all", "--reflog")
	if err != nil {
		return slotPatch{}, fmt.Errorf("read reflog commits: %w", err)
	}
	ids := strings.Fields(commits)
	if len(ids) != 2 || !((ids[0] == base && ids[1] == head) || (ids[0] == head && ids[1] == base)) {
		return slotPatch{}, fmt.Errorf("unexpected reflog commits: %q", commits)
	}
	remote, err := read("remote")
	if err != nil {
		return slotPatch{}, fmt.Errorf("read remotes: %w", err)
	}
	if remote != "" {
		return slotPatch{}, fmt.Errorf("configured remote: %q", remote)
	}
	if err := inspectIndexFlags(path, cred); err != nil {
		return slotPatch{}, err
	}
	status, err := read("status", "--porcelain=v1", "--untracked-files=all", "--ignore-submodules=none")
	if err != nil {
		return slotPatch{}, fmt.Errorf("read status: %w", err)
	}
	if !slotStatusIsOnlyCacheTagDeletion(status) {
		return slotPatch{}, fmt.Errorf("dirty slot: %q", status)
	}
	return slotPatch{path: dir, revision: rev, base: base, head: head, cred: cred}, nil
}
func archiveSlots(root *os.Root, candidate, original string, slots []slotPatch, opts options, now time.Time, out *printer) bool {
	perPatch, total := opts.patchLimits.values()
	if len(slots) == 0 {
		return true
	}
	if !opts.dryRun {
		if err := expirePatches(opts.patchDir, now, patchMaxAge); err != nil {
			out.printf("skip %s: patch expiry failed: %v\n", original, err)
			return false
		}
	}
	used, err := patchDirSize(opts.patchDir)
	if err != nil {
		out.printf("skip %s: patch directory check failed: %v\n", original, err)
		return false
	}
	for _, slot := range slots {
		rel, err := filepath.Rel(candidate, slot.path)
		if err != nil || !filepath.IsLocal(rel) {
			out.printf("skip %s: invalid slot path\n", original)
			return false
		}
		originalPath := filepath.Join(opts.root, original, rel)
		patch, err := gitDiff(filepath.Join(root.Name(), slot.path), slot.base, slot.head, perPatch, slot.cred)
		if err != nil {
			out.printf("skip %s: patch generation failed: %v\n", originalPath, err)
			return false
		}
		out.printf("slot %s: patch bytes %d\n", originalPath, len(patch))
		content := append([]byte(fmt.Sprintf("slot-path: %s\nrevision: %s\n\n", originalPath, slot.revision)), patch...)
		name := patchFileName(originalPath, slot.revision)
		path := filepath.Join(opts.patchDir, name)
		exists, err := identicalPatch(path, content)
		if err != nil {
			out.printf("skip %s: patch write failed: %v\n", originalPath, err)
			return false
		}
		if used > total || (!exists && int64(len(content)) > total-used) {
			out.printf("skip %s: patch directory full, bytes %d cap %d\n", originalPath, used, total)
			return false
		}
		if !exists {
			used += int64(len(content))
		}
		if opts.dryRun {
			continue
		}
		if err := writePatchAtomic(filepath.Join(opts.patchDir, name), content); err != nil {
			out.printf("skip %s: patch write failed: %v\n", originalPath, err)
			return false
		}
		out.printf("saved patch %s bytes %d for %s\n", name, len(content), originalPath)
	}
	return true
}

func patchFileName(slotPath, revision string) string {
	key := sha256.Sum256([]byte(slotPath + "\x00" + revision))
	return patchFilePrefix + hex.EncodeToString(key[:]) + ".patch"
}

func patchDirSize(dir string) (int64, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return 0, err
	}
	var total int64
	for _, entry := range entries {
		if entry.IsDir() || !isPatchFile(entry.Name()) {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			return 0, err
		}
		if !info.Mode().IsRegular() || info.Size() < 0 {
			return 0, errors.New("invalid patch file")
		}
		if info.Size() > math.MaxInt64-total {
			return 0, errors.New("patch directory size overflow")
		}
		total += info.Size()
	}
	return total, nil
}

func expirePatches(dir string, now time.Time, maxAge time.Duration) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if entry.IsDir() || !isPatchFile(entry.Name()) {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		if info.Mode().IsRegular() && now.Sub(info.ModTime()) > maxAge {
			if err := os.Remove(filepath.Join(dir, entry.Name())); err != nil {
				return err
			}
		}
	}
	return nil
}

func isPatchFile(name string) bool {
	return strings.HasPrefix(name, ".rbuild-patch-") ||
		(strings.HasPrefix(name, patchFilePrefix) && strings.HasSuffix(name, ".patch"))
}

func identicalPatch(path string, content []byte) (bool, error) {
	info, err := os.Lstat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if !info.Mode().IsRegular() {
		return false, fs.ErrExist
	}
	if info.Size() != int64(len(content)) {
		return false, fs.ErrExist
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return false, err
	}
	if !bytes.Equal(data, content) {
		return false, fs.ErrExist
	}
	return true, nil
}

func writePatchAtomic(path string, content []byte) error {
	dir := filepath.Dir(path)
	tmp, err := os.CreateTemp(dir, ".rbuild-patch-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	defer func() { _ = os.Remove(tmpName) }()
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return err
	}
	if _, err := tmp.Write(content); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Link(tmpName, path); err != nil {
		if !errors.Is(err, fs.ErrExist) {
			return err
		}
		identical, checkErr := identicalPatch(path, content)
		if checkErr != nil {
			return checkErr
		}
		if !identical {
			return fs.ErrExist
		}
		now := time.Now()
		return os.Chtimes(path, now, now)
	}
	d, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer func() { _ = d.Close() }()
	return d.Sync()
}

type patchLimits struct {
	perPatch int64
	total    int64
}

func (l patchLimits) values() (int64, int64) {
	perPatch, total := l.perPatch, l.total
	if perPatch <= 0 {
		perPatch = patchMaxBytes
	}
	if total <= 0 {
		total = patchCapBytes
	}
	return perPatch, total
}

type slotPatch struct {
	path     string
	revision string
	base     string
	head     string
	cred     *syscall.Credential
}

func slotStatusIsOnlyCacheTagDeletion(status string) bool {
	if status == "" {
		return true
	}
	return strings.TrimSuffix(status, "\n") == " D .moon/cache/CACHEDIR.TAG"
}

func gitDiff(dir, base, head string, limit int64, cred *syscall.Credential) ([]byte, error) {
	cmd := gitCommand(dir, cred, "--no-pager", "diff", "--binary", "--full-index", "--no-ext-diff", "--no-textconv", "--no-color", "--default-prefix", "--unified=3", "--submodule=short", "--ignore-submodules=none", base, head, "--")
	pipe, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	killed := make(chan error, 1)
	timer := time.AfterFunc(defaultWalkBudget, func() { killed <- cmd.Process.Kill() })
	data, readErr := io.ReadAll(io.LimitReader(pipe, limit+1))
	var killErr error
	if int64(len(data)) > limit {
		killErr = cmd.Process.Kill()
	}
	waitErr := cmd.Wait()
	if !timer.Stop() {
		return nil, errors.Join(errors.New("git diff timed out"), <-killed, waitErr, readErr, killErr)
	}
	if int64(len(data)) > limit {
		return nil, errors.Join(errors.New("patch exceeds limit"), readErr, waitErr, killErr)
	}
	if err := errors.Join(readErr, waitErr, killErr); err != nil {
		return nil, fmt.Errorf("git diff: %w", err)
	}
	return data, nil
}
