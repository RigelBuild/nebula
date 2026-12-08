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
		if codeshape.RuledRaise(entry, previous, exists) && !acknowledgedDir(key, snapshot, acks) {
			continue
		}
		kept.Dirs[key] = entry
	}
	return kept, nil
}

// raiseAcks maps each directory named by an acknowledgement line to the counts it declares.
// A line that does not match the exact shape is ignored and acknowledges nothing.
func raiseAcks(body string) map[string][]int {
	acks := map[string][]int{}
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
		acks[fields[0]] = append(acks[fields[0]], count)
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

// acknowledgedDir reports whether the PR body acknowledges the directory at key with exactly one
// line whose count equals the directory's direct file count at head.
func acknowledgedDir(key string, snapshot codeshape.Snapshot, acks map[string][]int) bool {
	counts := acks[codeshape.DisplayPath(codeshape.MetricDirs, key)]
	return len(counts) == 1 && counts[0] == snapshot.Dirs[key]
}
