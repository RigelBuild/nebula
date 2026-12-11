// SPDX-License-Identifier: MIT OR Apache-2.0

package cli

import (
	"fmt"
	"os"
	"strconv"
	"strings"

	"github.com/RigelBuild/nebula/tools/code-shape-gate/codeshape"
)

// raiseAckPrefix starts a PR body line that acknowledges one ruled raise of a directory row.
const raiseAckPrefix = "Allowlist-raise:"

// raiseAck is one acknowledgement line: the ruling key it cites and the direct file count it
// declares.
type raiseAck struct {
	ruling string
	count  int
}

// acknowledgedRaises returns allow without the ruled directory rows that the PR body does not
// acknowledge, so onlyNewOrWorsened keeps their measured findings. With an empty bodyPath the
// check is off and allow is returned unchanged. A bodyPath that cannot be read is an error, so
// the gate fails closed.
func acknowledgedRaises(
	allow, base codeshape.Allowlist, snapshot codeshape.Snapshot, bodyPath string,
) (codeshape.Allowlist, error) {
	if bodyPath == "" {
		return allow, nil
	}
	//nolint:gosec // The path is the CI-supplied PR body file, read once per run.
	body, err := os.ReadFile(bodyPath)
	if err != nil {
		return codeshape.Allowlist{}, fmt.Errorf("read PR body %q: %w", bodyPath, err)
	}
	acks := raiseAcks(string(body))
	kept := allow
	kept.Dirs = make(map[string]codeshape.Entry, len(allow.Dirs))
	for key, entry := range allow.Dirs {
		previous, exists := base.Dirs[key]
		if codeshape.RuledRaise(entry, previous, exists) &&
			!acknowledgedDir(key, entry, previous, exists, snapshot, acks) {
			continue
		}
		kept.Dirs[key] = entry
	}
	return kept, nil
}

// raiseAcks maps each directory named by an acknowledgement line to the lines that declare it.
// A line that does not match the exact shape is ignored and acknowledges nothing.
func raiseAcks(body string) map[string][]raiseAck {
	acks := map[string][]raiseAck{}
	for line := range strings.Lines(body) {
		rest, ok := strings.CutPrefix(strings.TrimSpace(line), raiseAckPrefix)
		if !ok {
			continue
		}
		fields := strings.Fields(rest)
		if len(fields) != 3 || !validRuling(fields[2]) {
			continue
		}
		count, err := strconv.Atoi(fields[1])
		if err != nil {
			continue
		}
		acks[fields[0]] = append(acks[fields[0]], raiseAck{ruling: fields[2], count: count})
	}
	return acks
}

// validRuling reports whether ruling has the form RIG-<digits>.
func validRuling(ruling string) bool {
	digits, ok := strings.CutPrefix(ruling, "RIG-")
	if !ok {
		return false
	}
	_, err := strconv.ParseUint(digits, 10, 64)
	return err == nil
}

// acknowledgedDir reports whether the PR body acknowledges the ruled raise of the directory at key
// with exactly one line. That line's count must equal the directory's direct file count at head,
// and its ruling key must be the key RuledRaise sees on the row.
func acknowledgedDir(
	key string, entry, previous codeshape.Entry, exists bool,
	snapshot codeshape.Snapshot, acks map[string][]raiseAck,
) bool {
	lines := acks[codeshape.DisplayPath(codeshape.MetricDirs, key)]
	return len(lines) == 1 && lines[0].count == snapshot.Dirs[key] &&
		citesRaiseKey(lines[0].ruling, entry, previous, exists)
}

// citesRaiseKey reports whether ruling is a key the row cites that the base row does not. It asks
// RuledRaise about a one-key reason: the key is new against previous, and entry already cites it.
func citesRaiseKey(ruling string, entry, previous codeshape.Entry, exists bool) bool {
	ack := codeshape.Entry{ID: "", Value: 0, Reason: ruling}
	return codeshape.RuledRaise(ack, previous, exists) && !codeshape.RuledRaise(ack, entry, true)
}
