package proc

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// procReader is the narrow /proc view the identity rule reads.
type procReader interface {
	readText(path string) (string, error)
}

// osProcReader reads the live /proc.
type osProcReader struct{}

func (osProcReader) readText(path string) (string, error) {
	data, err := os.ReadFile(path) //nolint:gosec // G304: path is a /proc path under the watchdog's proc root, never external input.
	if err != nil {
		return "", err
	}
	return string(data), nil
}

// mainPIDIdentity confirms the unit process and its stable start time.
// Any mismatch or incomplete read is ambiguous and must fail closed.
func mainPIDIdentity(procRoot, runtimeDir, pid string, fsys procReader) string {
	if !IsDigits(pid) || pid == "0" {
		return IdentityUnavailable
	}
	socket := regexp.MustCompile("^" + regexp.QuoteMeta(strings.TrimRight(runtimeDir, "/")) + `/zellij/contract_version_\d+/[^/]+$`)
	cmdlinePath := fmt.Sprintf("%s/%s/cmdline", procRoot, pid)
	statPath := fmt.Sprintf("%s/%s/stat", procRoot, pid)
	valid := func() bool {
		cmdline, err := fsys.readText(cmdlinePath)
		if err != nil {
			return false
		}
		argv := strings.Split(cmdline, "\x00")
		if filepath.Base(argv[0]) != "zellij" {
			return false
		}
		for i, arg := range argv {
			if arg == "--server" && i+1 < len(argv) && socket.MatchString(argv[i+1]) {
				return true
			}
		}
		return false
	}
	if !valid() {
		return IdentityUnavailable
	}
	before, err := fsys.readText(statPath)
	if err != nil || !valid() {
		return IdentityUnavailable
	}
	after, err := fsys.readText(statPath)
	start := StatStartTime(before)
	if err != nil || start == "" || start != StatStartTime(after) {
		return IdentityUnavailable
	}
	return pid + ":" + start
}

// MainPIDIdentity resolves a systemd MainPID against the live /proc.
func MainPIDIdentity(procRoot, runtimeDir, pid string) string {
	return mainPIDIdentity(procRoot, runtimeDir, pid, osProcReader{})
}
