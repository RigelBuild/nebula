// SPDX-License-Identifier: MIT OR Apache-2.0

package waveseats

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/RigelBuild/nebula/tools/go-lib/cotalreach"
)

// ManagerStatusAvailable reports whether a manager status value names a state and a completed
// last sweep. Without both, seat liveness is unknown.
func ManagerStatusAvailable(status any) bool {
	data := managerStatusData(status)
	if data == nil {
		return false
	}
	if _, ok := data["state"].(string); !ok {
		return false
	}
	lastSweep, ok := data["lastSweep"].(map[string]any)
	if !ok {
		return false
	}
	completed, exists := lastSweep["completedAt"]
	return exists && completed != nil && completed != ""
}

// PresentNames returns the seats that are present: a cotal ps row, a running holder, or one of
// names with a retrying or retry-scheduled manager failure. `wave-seats restart` refuses a seat
// this returns, so every caller that waits for a seat to leave must use it. An unreadable holder
// list is an error, never an absent seat.
func PresentNames(ps, holders string, status any, names []string) (map[string]struct{}, error) {
	rows, err := ParseHolderList(holders)
	if err != nil {
		return nil, err
	}
	present := make(map[string]struct{})
	_, items, _ := cotalreach.ParsePsItems(ps)
	for _, item := range items {
		var name string
		if json.Unmarshal(item["name"], &name) == nil {
			present[name] = struct{}{}
		}
	}
	for _, row := range rows {
		if row.Status == HolderRunning {
			present[row.Name] = struct{}{}
		}
	}
	failures, _ := managerStatusData(status)["failures"].([]any)
	for _, name := range names {
		if retryingFailure(failures, name) {
			present[name] = struct{}{}
		}
	}
	return present, nil
}

// managerStatusData returns the static reconciliation block when present, else the envelope.
func managerStatusData(status any) map[string]any {
	envelope, _ := status.(map[string]any)
	if data, ok := envelope["staticReconciliation"].(map[string]any); ok {
		return data
	}
	return envelope
}

func retryingFailure(failures []any, name string) bool {
	for _, item := range failures {
		failure, ok := item.(map[string]any)
		if !ok || failure["alias"] != name {
			continue
		}
		phase, _ := failure["phase"].(string)
		disposition, _ := failure["disposition"].(string)
		if phase == "retrying" || phase == "retry-scheduled" || disposition == "retrying" || disposition == "retry-scheduled" {
			return true
		}
	}
	return false
}

// HolderRunning is the status of a live seat in `wave-seat-holder list --json`.
const HolderRunning = "running"

// HolderRow is one seat of `wave-seat-holder list --json`.
type HolderRow struct {
	Name   string
	Status string
}

// ParseHolderList parses the NDJSON of `wave-seat-holder list --json`; empty output is an empty
// list. One bad row fails the whole list, because a skipped row would read as an absent seat.
func ParseHolderList(ndjson string) ([]HolderRow, error) {
	var rows []HolderRow
	number := 0
	for line := range strings.SplitSeq(ndjson, "\n") {
		number++
		if line == "" {
			continue
		}
		var fields map[string]any
		if err := json.Unmarshal([]byte(line), &fields); err != nil {
			return nil, fmt.Errorf("holder list line %d: %w", number, err)
		}
		name, nameOK := fields["name"].(string)
		status, statusOK := fields["status"].(string)
		if !nameOK || name == "" || !statusOK {
			return nil, fmt.Errorf("holder list line %d: not an object with a string name and status", number)
		}
		rows = append(rows, HolderRow{Name: name, Status: status})
	}
	return rows, nil
}
