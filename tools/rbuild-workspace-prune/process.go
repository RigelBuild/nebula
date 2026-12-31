package main

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
)

// isStagedBusy matches a staged name even when its parent moved outside root.
func isStagedBusy(staged, target string) bool {
	name := filepath.Base(staged)
	parts := strings.Split(strings.TrimSuffix(target, " (deleted)"), string(filepath.Separator))
	return slices.Contains(parts, name)
}

// busyRelative returns each readable process cwd under root, as a root-relative
// path. A cwd that cannot be read because the process exited (ENOENT or ESRCH),
// or a cwd outside root, is skipped. Any other read error is returned so the
// caller removes nothing.
func busyRelative(procDir, root string, readLink func(string) (string, error)) ([]string, error) {
	entries, err := os.ReadDir(procDir)
	if err != nil {
		return nil, fmt.Errorf("read process table: %w", err)
	}
	var busy []string
	for _, entry := range entries {
		if !isPID(entry.Name()) {
			continue
		}
		cwd, err := readLink(filepath.Join(procDir, entry.Name(), "cwd"))
		if exitedProcess(err) {
			continue
		}
		if err != nil {
			return nil, fmt.Errorf("read cwd of pid %s: %w", entry.Name(), err)
		}
		rel, ok := relativeUnder(root, cwd)
		if !ok {
			continue
		}
		busy = append(busy, rel)
	}
	return busy, nil
}

// relativeUnder returns path relative to root when path is root or inside it.
func relativeUnder(root, path string) (string, bool) {
	rel, err := filepath.Rel(root, path)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", false
	}
	return rel, true
}

// isBusy reports whether a busy cwd is rel itself or lies inside it.
func isBusy(rel string, busy []string) bool {
	for _, cwd := range busy {
		if cwd == rel || strings.HasPrefix(cwd, rel+string(filepath.Separator)) {
			return true
		}
	}
	return false
}

// exitedProcess reports whether err means the process exited during the scan.
func exitedProcess(err error) bool {
	return errors.Is(err, fs.ErrNotExist) || errors.Is(err, syscall.ESRCH)
}

func isPID(name string) bool {
	_, err := strconv.Atoi(name)
	return err == nil
}

// scanBusy returns root-relative process paths and detects staged names anywhere.
func scanBusy(opts options, staged string) ([]string, error) {
	var stagedBusy bool
	readCwd := func(path string) (string, error) {
		target, err := opts.readCwd(path)
		if err == nil && staged != "" && isStagedBusy(staged, target) {
			stagedBusy = true
		}
		return target, err
	}
	busy, err := busyRelative(opts.procDir, opts.root, readCwd)
	if err != nil {
		return nil, err
	}
	open, err := openFilesRelative(opts.procDir, opts.root, staged)
	if stagedBusy {
		busy = append(busy, staged)
	}
	return append(busy, open...), err
}

// openFilesRelative returns the root-relative files that live processes hold open.
// A process that exits during the scan is skipped; any other read error is returned.
func openFilesRelative(procDir, root, staged string) ([]string, error) {
	pids, err := os.ReadDir(procDir)
	if err != nil {
		return nil, fmt.Errorf("read process table: %w", err)
	}
	var open []string
	for _, pid := range pids {
		if !isPID(pid.Name()) {
			continue
		}
		fdDir := filepath.Join(procDir, pid.Name(), "fd")
		fds, err := os.ReadDir(fdDir)
		if exitedProcess(err) {
			continue
		}
		if err != nil {
			return nil, fmt.Errorf("read open files of pid %s: %w", pid.Name(), err)
		}
		for _, fd := range fds {
			target, err := os.Readlink(filepath.Join(fdDir, fd.Name()))
			if exitedProcess(err) {
				continue
			}
			if err != nil {
				return nil, fmt.Errorf("read fd %s of pid %s: %w", fd.Name(), pid.Name(), err)
			}
			if staged != "" && isStagedBusy(staged, target) {
				open = append(open, staged)
			}
			if rel, ok := relativeUnder(root, target); ok {
				open = append(open, rel)
			}
		}
	}
	return open, nil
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
