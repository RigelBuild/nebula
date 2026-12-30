package main

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"syscall"
)

// procPath is a path some process holds, as its cwd or an open file.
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

// addProc records every readable link of one process and reports whether any was denied.
func (u *procUse) addProc(pid, dir string) (denied bool) {
	denied = u.addLink(pid, "cwd", filepath.Join(dir, "cwd"))
	fds, err := os.ReadDir(filepath.Join(dir, "fd"))
	if err != nil {
		return u.fail(pid, err) || denied
	}
	for _, fd := range fds {
		if u.addLink(pid, "open file", filepath.Join(dir, "fd", fd.Name())) {
			denied = true
		}
	}
	return denied
}

func (u *procUse) addLink(pid, kind, link string) (denied bool) {
	target, err := os.Readlink(link)
	if err != nil {
		return u.fail(pid, err)
	}
	u.paths = append(u.paths, procPath{pid: pid, kind: kind, path: target})
	return false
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
