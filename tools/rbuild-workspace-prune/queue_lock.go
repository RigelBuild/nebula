package main

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"golang.org/x/sys/unix"
)

const (
	rbuildDirName  = "rbuild"
	queueLockName  = "queue.lock"
	queueLockWait  = 30 * time.Second
	queueLockPoll  = 50 * time.Millisecond
	keepMarkerName = ".rbuild-keep"

	// slotDepth is the depth of <lane>/<repo>/sN below the rbuild directory.
	slotDepth         = 3
	alternatesMaxSize = 64 << 10
)

var (
	errQueueLockBusy    = errors.New("timed out waiting for the queue lock")
	errQueueLockNotFile = errors.New("queue lock is not a regular file")
	errBadAlternates    = errors.New("unsupported alternates file")
	errQueueLockMoved   = errors.New("queue lock was replaced or removed")
)

// rbuildDirFor returns the rbuild directory above path, or "" when path is not
// under one. The prune root and its rbuild child count even without a lock
// directory, so a missing lock skips the tree. Any other directory named rbuild,
// such as the rbuild user's home, counts only when it holds a lock directory.
func rbuildDirFor(opts options, path string) string {
	for dir := filepath.Dir(path); dir != filepath.Dir(dir); dir = filepath.Dir(dir) {
		if filepath.Base(dir) != rbuildDirName {
			continue
		}
		if (dir == opts.root && !opts.home) || dir == filepath.Join(opts.root, rbuildDirName) {
			return dir
		}
		if _, err := os.Lstat(filepath.Join(dir, lockDirName)); !errors.Is(err, fs.ErrNotExist) {
			return dir
		}
	}
	return ""
}

// lockQueue takes rbuild's queue lock without creating anything or following
// symlinks. The returned release closes the file once, which drops the lock.
func lockQueue(rbuildDir string, onWait func()) (func() error, error) {
	file, err := openQueueLock(rbuildDir)
	if err != nil {
		return nil, err
	}
	release := sync.OnceValue(file.Close)
	info, err := file.Stat()
	if err != nil {
		return nil, errors.Join(err, release())
	}
	if !info.Mode().IsRegular() {
		return nil, errors.Join(errQueueLockNotFile, release())
	}
	deadline := time.NewTimer(queueLockWait)
	defer deadline.Stop()
	poll := time.NewTicker(queueLockPoll)
	defer poll.Stop()
	for {
		err := unix.Flock(int(file.Fd()), unix.LOCK_EX|unix.LOCK_NB)
		if err == nil {
			if err := checkLockPath(rbuildDir, info); err != nil {
				return nil, errors.Join(err, release())
			}
			return release, nil
		}
		if !errors.Is(err, unix.EWOULDBLOCK) && !errors.Is(err, unix.EINTR) {
			return nil, errors.Join(fmt.Errorf("flock: %w", err), release())
		}
		if onWait != nil {
			onWait()
			onWait = nil
		}
		select {
		case <-deadline.C:
			return nil, errors.Join(errQueueLockBusy, release())
		case <-poll.C:
		}
	}
}

// checkLockPath fails unless the lock file held is still the one at its path;
// a lock on any other file excludes no build.
func checkLockPath(rbuildDir string, held fs.FileInfo) (err error) {
	current, err := openQueueLock(rbuildDir)
	if err != nil {
		return fmt.Errorf("%w: %w", errQueueLockMoved, err)
	}
	defer func() { err = errors.Join(err, current.Close()) }()
	info, err := current.Stat()
	if err != nil {
		return fmt.Errorf("%w: %w", errQueueLockMoved, err)
	}
	if !os.SameFile(held, info) {
		return errQueueLockMoved
	}
	return nil
}

// openQueueLock opens <rbuildDir>/.locks/queue.lock one component at a time.
func openQueueLock(rbuildDir string) (_ *os.File, err error) {
	const dirFlags = unix.O_RDONLY | unix.O_DIRECTORY | unix.O_NOFOLLOW | unix.O_CLOEXEC
	dir, err := unix.Open(rbuildDir, dirFlags, 0)
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", rbuildDir, err)
	}
	defer func() { err = errors.Join(err, unix.Close(dir)) }()
	locks, err := unix.Openat(dir, lockDirName, dirFlags, 0)
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", lockDirName, err)
	}
	defer func() { err = errors.Join(err, unix.Close(locks)) }()
	fd, err := unix.Openat(locks, queueLockName, unix.O_RDONLY|unix.O_NOFOLLOW|unix.O_NONBLOCK|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", queueLockName, err)
	}
	return os.NewFile(uintptr(fd), filepath.Join(rbuildDir, lockDirName, queueLockName)), nil
}

// lockAndGuard takes the queue lock and runs rbuildGuard under it. When ok is
// false the reason is already printed and the lock is released.
func lockAndGuard(rbuildDir, current, original, label string, opts options, out *printer) (release func() error, ok bool) {
	release, err := lockQueue(rbuildDir, opts.onQueueLockWait)
	if err != nil {
		out.printf("skip %s: queue lock: %v\n", label, err)
		return nil, false
	}
	if !guardAllows(rbuildDir, current, original, label, opts, out) {
		if err := release(); err != nil {
			out.printf("release queue lock after %s: %v\n", label, err)
		}
		return nil, false
	}
	return release, true
}

// guardAllows prints why a tree must be kept and reports whether it may go.
func guardAllows(rbuildDir, current, original, label string, opts options, out *printer) bool {
	reason, err := rbuildGuard(rbuildDir, current, original, opts)
	return allows(label, reason, err, out)
}

// allows prints the skip line for a check that failed or gave a reason.
func allows(label, reason string, err error, out *printer) bool {
	if err != nil {
		out.printf("skip %s: safety check failed: %v\n", label, err)
		return false
	}
	if reason != "" {
		out.printf("skip %s: %s\n", label, reason)
		return false
	}
	return true
}

// rbuildGuard returns why the tree now at current, first named original, must
// be kept: a held slot, a keep marker, a mount or a borrowed object store.
func rbuildGuard(rbuildDir, current, original string, opts options) (string, error) {
	reason, err := heldSlotReason(rbuildDir, current, original)
	if reason != "" || err != nil {
		return reason, err
	}
	reason, err = keepMarkerIn(current)
	if reason != "" || err != nil {
		return reason, err
	}
	mount, err := mountInside(opts, current, original)
	if err != nil {
		return "", err
	}
	if mount != "" {
		return "mount at " + mount, nil
	}
	borrower, err := borrowerOf(rbuildDir, current, original)
	if err != nil {
		return "", err
	}
	if borrower != "" {
		return "git objects borrowed by " + borrower, nil
	}
	return "", nil
}

// heldSlots returns the slot numbers with a slot-N or slot-N.reclaim entry.
func heldSlots(rbuildDir string) (map[string]bool, error) {
	entries, err := os.ReadDir(filepath.Join(rbuildDir, lockDirName))
	if errors.Is(err, fs.ErrNotExist) {
		return map[string]bool{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read slot locks: %w", err)
	}
	held := make(map[string]bool)
	for _, entry := range entries {
		name, ok := strings.CutPrefix(entry.Name(), "slot-")
		if ok {
			held[strings.TrimSuffix(name, ".reclaim")] = true
		}
	}
	return held, nil
}

// slotNumber returns N for a slot folder named sN.
func slotNumber(name string) (string, bool) {
	number, ok := strings.CutPrefix(name, "s")
	if !ok || number == "" || strings.Trim(number, "0123456789") != "" {
		return "", false
	}
	return number, true
}

// heldSlotReason reports a held slot that the tree is, is inside or contains.
// It lists no deeper than slot folders, so it is cheap enough for the lock.
func heldSlotReason(rbuildDir, current, original string) (string, error) {
	held, err := heldSlots(rbuildDir)
	if err != nil || len(held) == 0 {
		return "", err
	}
	rel, err := filepath.Rel(rbuildDir, original)
	if err != nil {
		return "", fmt.Errorf("locate %s: %w", original, err)
	}
	parts := strings.Split(rel, string(filepath.Separator))
	for _, part := range parts {
		if number, ok := slotNumber(part); ok && held[number] {
			return "slot " + number + " is held", nil
		}
	}
	var reason string
	deadline := time.Now().Add(defaultWalkBudget)
	err = filepath.WalkDir(current, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if time.Now().After(deadline) {
			return errWalkBound
		}
		if path == current || !entry.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(current, path)
		if err != nil {
			return err
		}
		depth := len(parts) + strings.Count(rel, string(filepath.Separator)) + 1
		if depth > slotDepth {
			return fs.SkipDir
		}
		if number, ok := slotNumber(entry.Name()); ok && held[number] {
			reason = "slot " + number + " is held"
			return fs.SkipAll
		}
		if depth == slotDepth {
			return fs.SkipDir
		}
		return nil
	})
	if err != nil {
		return "", fmt.Errorf("walk %s: %w", current, err)
	}
	return reason, nil
}

// keepMarkerIn looks for a keep marker anywhere in tree.
func keepMarkerIn(tree string) (string, error) {
	var reason string
	deadline := time.Now().Add(defaultWalkBudget)
	err := filepath.WalkDir(tree, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(tree, path)
		if err != nil {
			return err
		}
		depth := 0
		if rel != "." {
			depth = strings.Count(rel, string(filepath.Separator)) + 1
		}
		if depth > idleWalkMaxDepth || time.Now().After(deadline) {
			return errWalkBound
		}
		if entry.Name() == keepMarkerName {
			reason = "keep marker " + path
			return fs.SkipAll
		}
		return nil
	})
	if err != nil {
		return "", fmt.Errorf("walk %s: %w", tree, err)
	}
	return reason, nil
}

// mountInside returns a mount point at or below any of the paths.
func mountInside(opts options, paths ...string) (string, error) {
	list := opts.mountPoints
	if list == nil {
		list = systemMountPoints
	}
	mounts, err := list()
	if err != nil {
		return "", fmt.Errorf("list mounts: %w", err)
	}
	for _, mount := range mounts {
		for _, path := range paths {
			if _, ok := relativeUnder(path, mount); ok {
				return mount, nil
			}
		}
	}
	return "", nil
}

// systemMountPoints reads the mount points of this process's mount namespace.
func systemMountPoints() ([]string, error) {
	data, err := os.ReadFile("/proc/self/mountinfo")
	if err != nil {
		return nil, err
	}
	var mounts []string
	for line := range strings.Lines(string(data)) {
		fields := strings.Fields(line)
		if len(fields) > 4 {
			mounts = append(mounts, unescapeMount(fields[4]))
		}
	}
	return mounts, nil
}

// unescapeMount decodes the octal escapes mountinfo uses, such as \040.
func unescapeMount(path string) string {
	if !strings.Contains(path, `\`) {
		return path
	}
	var out strings.Builder
	for i := 0; i < len(path); i++ {
		if path[i] == '\\' && i+3 < len(path) {
			if value, err := strconv.ParseUint(path[i+1:i+4], 8, 8); err == nil {
				out.WriteByte(byte(value))
				i += 3
				continue
			}
		}
		out.WriteByte(path[i])
	}
	return out.String()
}

// borrowerOf returns a clone under rbuildDir, outside current, whose Git
// alternates point into current or original. It looks as deep as slot clones.
func borrowerOf(rbuildDir, current, original string) (string, error) {
	var borrower string
	deadline := time.Now().Add(defaultWalkBudget)
	err := filepath.WalkDir(rbuildDir, func(path string, entry fs.DirEntry, err error) error {
		// Other trees change while this walk runs; a vanished one borrows nothing.
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil {
			return err
		}
		if time.Now().After(deadline) {
			return errWalkBound
		}
		if !entry.IsDir() {
			return nil
		}
		if path == current || entry.Name() == lockDirName || isApprovedName(entry.Name()) {
			return fs.SkipDir
		}
		for _, objects := range []string{filepath.Join(path, ".git", "objects"), filepath.Join(path, "objects")} {
			borrows, err := alternatesPointInto(objects, current, original)
			if err != nil {
				return err
			}
			if borrows {
				borrower = path
				return fs.SkipAll
			}
		}
		rel, err := filepath.Rel(rbuildDir, path)
		if err != nil {
			return err
		}
		if rel != "." && strings.Count(rel, string(filepath.Separator))+1 >= slotDepth {
			return fs.SkipDir
		}
		return nil
	})
	if err != nil {
		return "", fmt.Errorf("search for borrowed git objects: %w", err)
	}
	return borrower, nil
}

// alternatesPointInto reports whether the object store at objects borrows from
// a store inside any of the trees.
func alternatesPointInto(objects string, trees ...string) (bool, error) {
	file := filepath.Join(objects, "info", "alternates")
	info, err := os.Lstat(file)
	if errors.Is(err, fs.ErrNotExist) || errors.Is(err, syscall.ENOTDIR) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if !info.Mode().IsRegular() || info.Size() > alternatesMaxSize {
		return false, fmt.Errorf("%w: %s", errBadAlternates, file)
	}
	data, err := os.ReadFile(file)
	if err != nil {
		return false, err
	}
	for line := range strings.Lines(string(data)) {
		target := strings.TrimSuffix(line, "\n")
		if target == "" || strings.HasPrefix(target, "#") {
			continue
		}
		if strings.HasPrefix(target, `"`) {
			return false, fmt.Errorf("%w: quoted path in %s", errBadAlternates, file)
		}
		if !filepath.IsAbs(target) {
			target = filepath.Join(objects, target)
		}
		resolved, err := filepath.EvalSymlinks(target)
		if errors.Is(err, fs.ErrNotExist) {
			resolved = filepath.Clean(target)
		} else if err != nil {
			return false, err
		}
		for _, tree := range trees {
			if _, ok := relativeUnder(tree, resolved); ok {
				return true, nil
			}
		}
	}
	return false, nil
}

// approvedName returns the delete name for a staged name. The suffix keeps it
// apart from the staged name of a folder called delete-*, which ends in a PID.
func approvedName(staged string) string {
	return pruneDeletePrefix + strings.TrimPrefix(staged, pruneStagePrefix) + pruneDeleteSuffix
}

// isApprovedName reports whether name passed every check and awaits deletion.
// Test it before pruneStagePrefix, which also matches these names.
func isApprovedName(name string) bool {
	return strings.HasPrefix(name, pruneDeletePrefix) && strings.HasSuffix(name, pruneDeleteSuffix)
}

// deleteApproved releases the queue lock, then deletes the approved tree.
func deleteApproved(parent *os.Root, approved, label string, opts options, release func() error, out *printer) error {
	if err := release(); err != nil {
		return fmt.Errorf("release queue lock before removing %s: %w", label, err)
	}
	if opts.afterApproval != nil {
		if err := opts.afterApproval(filepath.Join(opts.root, filepath.Dir(label), approved)); err != nil {
			return err
		}
	}
	return removeStaged(parent, approved, label, out)
}

// finishApproved completes a deletion an earlier run approved. Git and idle
// checks are not repeated: the tree may be partly deleted.
func finishApproved(root, parent *os.Root, rel string, opts options, out *printer) error {
	if opts.dryRun {
		out.printf("would remove approved leftover %s\n", rel)
		return nil
	}
	rescan, err := scanBusy(opts, rel)
	if err != nil {
		return fmt.Errorf("refusing to prune leftover %s: %w", rel, err)
	}
	if err := sameParent(root, parent, rel); err != nil {
		return fmt.Errorf("refusing to prune leftover %s: %w", rel, err)
	}
	if isBusy(rel, rescan) {
		out.printf("skip busy leftover %s\n", rel)
		return nil
	}
	mount, err := mountInside(opts, filepath.Join(opts.root, rel))
	if err != nil {
		return fmt.Errorf("refusing to prune leftover %s: %w", rel, err)
	}
	if mount != "" {
		out.printf("skip leftover %s: mount at %s\n", rel, mount)
		return nil
	}
	return removeStaged(parent, filepath.Base(rel), rel, out)
}
