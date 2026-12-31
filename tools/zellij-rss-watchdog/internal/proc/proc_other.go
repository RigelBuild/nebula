//go:build !linux

package proc

import "errors"

var errLinuxOnly = errors.New("pinned log reads require Linux")

// ReadLogTail is Linux-only; other platforms cannot pin the log directory without following symlinks.
func ReadLogTail(_, _ string, _ int64) ([]byte, error) {
	return nil, errLinuxOnly
}
