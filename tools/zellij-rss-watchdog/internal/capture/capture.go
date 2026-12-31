package capture

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/RigelBuild/nebula/tools/zellij-rss-watchdog/internal/command"
	"github.com/RigelBuild/nebula/tools/zellij-rss-watchdog/internal/proc"
	"github.com/RigelBuild/nebula/tools/zellij-rss-watchdog/internal/seam"
)

const (
	MaxCaptures = 3
	// MaxLogBytes caps the zellij log tail copied into one capture.
	MaxLogBytes     int64 = 20 << 20
	userTimeoutSecs       = 25
	// EnvCommand is the argv head that sets a child environment before exec.
	EnvCommand = "env"
)

// userTimeoutArgv bounds a user command; runuser execs it so the command's own timeout fires first.
var userTimeoutArgv = []string{"timeout", "--kill-after=2", "25"}

// RunAsUser runs argv as the configured server user under userTimeoutArgv. Its 124/137 exits read as timeouts.
func RunAsUser(ctx context.Context, io seam.IO, argv []string) (command.Result, error) {
	args := append([]string{"-u", io.Config().User, "--"}, userTimeoutArgv...)
	args = append(args, argv...)
	result, err := io.Run(ctx, "runuser", args, command.CommandTimeout)
	if err == nil {
		return result, nil
	}
	var cmdErr *command.Error
	if errors.As(err, &cmdErr) && isUserTimeoutStatus(cmdErr.Status) {
		return result, fmt.Errorf("command timed out after %ds as %s (%w)", userTimeoutSecs, io.Config().User, err)
	}
	return result, err
}

// isUserTimeoutStatus matches the exit codes and signal names that mean the user timeout fired.
func isUserTimeoutStatus(status string) bool {
	return status == "124" || status == "137" || status == "SIGKILL"
}

// PruneCaptures returns the directories beyond the newest MaxCaptures, to be removed.
func PruneCaptures(captureDirs []string) []string {
	ordered := slices.Clone(captureDirs)
	slices.SortFunc(ordered, func(left, right string) int {
		return strings.Compare(right, left)
	})
	if len(ordered) <= MaxCaptures {
		return nil
	}
	return ordered[MaxCaptures:]
}

// CaptureName names a capture directory by its UTC time, which sorts lexically.
func CaptureName(ms int64) string {
	return time.UnixMilli(ms).UTC().Format("2006-01-02T15:04:05.000Z")
}

// Logfmt quotes a value as a JSON string so one log line stays parseable.
func Logfmt(value string) string {
	var buf bytes.Buffer
	encoder := json.NewEncoder(&buf)
	encoder.SetEscapeHTML(false)
	// Encoding a string cannot fail; the fallback keeps the line well-formed if it ever did.
	if err := encoder.Encode(value); err != nil {
		return strconv.Quote(value)
	}
	return strings.TrimSuffix(buf.String(), "\n")
}

// captureStep runs one capture step and records its failure without stopping the others.
func captureStep(name string, errs *[]string, operation func() error) {
	if err := operation(); err != nil {
		*errs = append(*errs, fmt.Sprintf("%s: %s", name, err))
	}
}

// parseSsPeers returns the server rows and the peer pids that share a local socket inode.
func parseSsPeers(sockets, serverPID string) (serverLines []string, peerPIDs []string) {
	lines := strings.Split(sockets, "\n")
	for _, line := range lines {
		if strings.Contains(line, "pid="+serverPID+",") {
			serverLines = append(serverLines, line)
		}
	}
	localInodes := map[string]bool{}
	for _, line := range serverLines {
		if addresses, ok := inodesFor(line); ok && proc.IsDigits(addresses.local) {
			localInodes[addresses.local] = true
		}
	}
	seen := map[string]bool{}
	for _, line := range lines {
		addresses, ok := inodesFor(line)
		if !ok || !localInodes[addresses.peer] {
			continue
		}
		for _, match := range pidPattern.FindAllStringSubmatch(line, -1) {
			pid := match[1]
			if pid != serverPID && !seen[pid] {
				seen[pid] = true
				peerPIDs = append(peerPIDs, pid)
			}
		}
	}
	return serverLines, peerPIDs
}

var pidPattern = regexp.MustCompile(`pid=(\d+),`)

type socketInodes struct {
	local string
	peer  string
}

// inodesFor reads the local and peer inode columns from one ss -xp row. Field order is fixed by ss.
func inodesFor(line string) (socketInodes, bool) {
	before, _, found := strings.Cut(line, "users:")
	if !found {
		return socketInodes{}, false
	}
	fields := strings.Fields(before)
	const localInodeIndex = 5
	const peerInodeIndex = 7
	if len(fields) <= peerInodeIndex {
		return socketInodes{}, false
	}
	return socketInodes{local: fields[localInodeIndex], peer: fields[peerInodeIndex]}, true
}
