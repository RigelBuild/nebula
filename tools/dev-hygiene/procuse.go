package main

import (
	"bytes"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
)

// procPath is a path some process holds, as its cwd, executable, open file or mapping.
type procPath struct {
	pid  string
	kind string
	path string
}

// procUse is one scan of /proc. denied counts processes with a link this user may not read; they are not inspected.
// unreadable is set on any other failure, so absence then proves nothing.
type procUse struct {
	paths      []procPath
	denied     int
	unreadable string
}

// holder names a process using root or something beneath it, or returns "".
func (u procUse) holder(root string) string {
	for _, p := range u.paths {
		if within(p.path, root) {
			return "pid " + p.pid + " has its " + p.kind + " inside"
		}
	}
	return ""
}

func scanProcs(procRoot string) procUse {
	var use procUse
	entries, err := os.ReadDir(procRoot)
	if err != nil {
		use.unreadable = "read process list: " + err.Error()
		return use
	}
	for _, entry := range entries {
		if _, err := strconv.Atoi(entry.Name()); err != nil {
			continue
		}
		if use.addProc(entry.Name(), filepath.Join(procRoot, entry.Name())) {
			use.denied++
		}
	}
	return use
}

// addProc records every readable path of one process and reports whether any was denied.
// Only the report uses this scan; --apply reads /proc through liveCwds and the shm scan.
func (u *procUse) addProc(pid, dir string) (denied bool) {
	seen := make(map[string]bool)
	denied = u.addLink(seen, pid, "cwd", filepath.Join(dir, "cwd"))
	// A kernel thread has no exe target, which fail ignores like an exited process.
	if u.addLink(seen, pid, "executable", filepath.Join(dir, "exe")) {
		denied = true
	}
	if u.addMaps(seen, pid, filepath.Join(dir, "maps")) {
		denied = true
	}
	fds, err := os.ReadDir(filepath.Join(dir, "fd"))
	if err != nil {
		return u.fail(pid, err) || denied
	}
	for _, fd := range fds {
		if u.addLink(seen, pid, "open file", filepath.Join(dir, "fd", fd.Name())) {
			denied = true
		}
	}
	return denied
}

func (u *procUse) addLink(seen map[string]bool, pid, kind, link string) (denied bool) {
	target, err := os.Readlink(link)
	if err != nil {
		return u.fail(pid, err)
	}
	u.add(seen, pid, kind, target)
	return false
}

// addMaps records mapped files: a mapping outlives the descriptor that made it.
func (u *procUse) addMaps(seen map[string]bool, pid, maps string) (denied bool) {
	data, err := os.ReadFile(maps)
	if err != nil {
		return u.fail(pid, err)
	}
	for line := range bytes.Lines(data) {
		// The fields before the path hold no slash, and the path itself may hold spaces.
		start := bytes.IndexByte(line, '/')
		if start < 0 {
			continue
		}
		path := bytes.TrimSuffix(bytes.TrimSuffix(line[start:], []byte("\n")), []byte(deletedSuffix))
		// The lookup does not allocate, and most paths repeat once per segment.
		if !seen[string(path)] {
			u.add(seen, pid, "mapped file", string(path))
		}
	}
	return false
}

// deletedSuffix marks a removed file, which still counts as use of its old location.
const deletedSuffix = " (deleted)"

func (u *procUse) add(seen map[string]bool, pid, kind, path string) {
	path = strings.TrimSuffix(path, deletedSuffix)
	if seen[path] {
		return
	}
	seen[path] = true
	u.paths = append(u.paths, procPath{pid: pid, kind: kind, path: path})
}

// fail reports a permission denial. A process or descriptor that went away is ignored; anything else marks the scan incomplete.
func (u *procUse) fail(pid string, err error) (denied bool) {
	if errors.Is(err, fs.ErrPermission) {
		return true
	}
	gone := errors.Is(err, fs.ErrNotExist) || errors.Is(err, syscall.ESRCH)
	if !gone && u.unreadable == "" {
		u.unreadable = "cannot inspect pid " + pid + ": " + err.Error()
	}
	return false
}
