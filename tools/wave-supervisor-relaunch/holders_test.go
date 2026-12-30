package main

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/RigelBuild/nebula/tools/go-lib/cotalreach"
	"github.com/RigelBuild/nebula/tools/go-lib/relaunch"
)

const liveHolderList = `{"name":"worker","status":"running"}` + "\n"

func noWaveHolders(context.Context) (string, error) { return "", nil }

type holderRead struct {
	output string
	err    error
}

// holderReads answers one scripted read per call, then repeats the last one.
func holderReads(reads ...holderRead) func(context.Context) (string, error) {
	return func(context.Context) (string, error) {
		read := reads[0]
		if len(reads) > 1 {
			reads = reads[1:]
		}
		return read.output, read.err
	}
}

func TestStopWaveHolderGuard(t *testing.T) {
	empty := holderRead{}
	failedRead := holderRead{err: errors.New("probing seat socket: permission denied")}
	both := []string{"seats", "slice"}
	for _, tc := range []struct {
		name  string
		read  func(context.Context) (string, error)
		want  string
		stops []string
	}{
		{name: "valid empty list", read: holderReads(empty), want: "stopped", stops: both},
		{name: "live holder", read: holderReads(holderRead{output: liveHolderList}), want: skippedHolders},
		{name: "failed list", read: holderReads(failedRead), want: holdersUnknown},
		{name: "unreadable list", read: holderReads(holderRead{output: "{\n"}), want: holdersUnknown},
		{name: "malformed row after a live one", read: holderReads(holderRead{output: liveHolderList + "[]\n"}), want: holdersUnknown},
		{name: "incomplete row", read: holderReads(holderRead{output: `{"name":"worker"}`}), want: holdersUnknown},
		{name: "unknown status", read: holderReads(holderRead{output: `{"name":"worker","status":"lost"}`}), want: holdersUnknown},
		{name: "no reader wired", want: holdersUnknown},
		{name: "deadline expiry", read: func(ctx context.Context) (string, error) { <-ctx.Done(); return "", nil }, want: holdersUnknown},
		{name: "holder appears before the slice stop", read: holderReads(empty, holderRead{output: liveHolderList}), want: skippedHolders, stops: []string{"seats"}},
		{name: "list unknown before the slice stop", read: holderReads(empty, failedRead), want: holdersUnknown, stops: []string{"seats"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var stops []string
			got := stopWave(t.Context(), stopWaveDeps{
				CheckSubagents: func(context.Context) error { return nil },
				ReadHolders:    tc.read,
				CheckDeadline:  50 * time.Millisecond,
				StopSeats:      func(context.Context) error { stops = append(stops, "seats"); return nil },
				StopSlice:      func(context.Context) (bool, error) { stops = append(stops, "slice"); return true, nil },
				PresenceGone:   func(context.Context) (bool, error) { return true, nil },
				OnWarning:      func(string, error) {},
			})
			if got != tc.want || !slices.Equal(stops, tc.stops) {
				t.Fatalf("stopWave() = %q stops=%q, want %q stops=%q", got, stops, tc.want, tc.stops)
			}
		})
	}
}

func spawnCharges(t *testing.T, h *runHarness) int {
	t.Helper()
	state, valid := relaunch.ReadState(h.deps.Paths.State, h.fs)
	if !valid {
		t.Fatal("relaunch state is unreadable")
	}
	return len(state.Spawns)
}

// The first check runs before the charge, so a refusal spends no spawn slot.
func TestOrphanHolderRefusalSpendsNoSpawnSlot(t *testing.T) {
	for _, tc := range []struct {
		name    string
		read    holderRead
		wedged  bool
		outcome string
		reason  string
	}{
		{name: "live holder", read: holderRead{output: liveHolderList}, outcome: outcomeSkipped, reason: skippedHolders},
		{name: "unknown list", read: holderRead{err: errors.New("permission denied")}, outcome: outcomeFailed, reason: holdersUnknown},
		{name: "unknown list on a wedged server", read: holderRead{err: errors.New("permission denied")}, wedged: true, outcome: outcomeFailed, reason: holdersUnknown},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := newRunHarness()
			h.installWaveScope()
			h.endpoints = testOrphanEndpoints
			if tc.wedged {
				h.probe = []bool{false, false, false}
			}
			h.deps.Holders = holderReads(tc.read)
			got := runSupervisor(t.Context(), h.deps)
			if got.Outcome != tc.outcome || got.Reason != tc.reason {
				t.Fatalf("run = %#v, want %s %s", got, tc.outcome, tc.reason)
			}
			if h.hasCall("stop-slice") || h.hasCall("restart") || h.countPrefix("cotal stop") != 0 || h.countPrefix("spawn:") != 0 {
				t.Fatalf("calls = %v, want nothing stopped or spawned", h.calls)
			}
			if charges := spawnCharges(t, h); charges != 0 {
				t.Fatalf("spawn charges = %d, want 0", charges)
			}
		})
	}
}

// Reads one and two clear the pre-charge and pre-seat checks; the third precedes the slice stop.
func TestOrphanUnknownListBeforeSliceStopFails(t *testing.T) {
	h := newRunHarness()
	h.installWaveScope()
	h.endpoints = testOrphanEndpoints
	h.deps.Holders = holderReads(holderRead{}, holderRead{}, holderRead{err: errors.New("permission denied")})
	got := runSupervisor(t.Context(), h.deps)
	if got.Outcome != outcomeFailed || got.Reason != holdersUnknown || h.hasCall("stop-slice") || h.countPrefix("spawn:") != 0 {
		t.Fatalf("run = %#v calls = %v", got, h.calls)
	}
}

func TestSpawnHolderProbeFailureKeepsSessionAndSlot(t *testing.T) {
	for _, tc := range []struct {
		name   string
		codes  []int
		orphan bool
	}{
		{name: "first spawn", codes: []int{spawnHoldersUnread}},
		{name: "retried spawn", codes: []int{cotalreach.SPAWN_REFUSED, spawnHoldersUnread}},
		{name: "orphan spawn charged before the stop", codes: []int{spawnHoldersUnread}, orphan: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := newRunHarness()
			if tc.orphan {
				h.installWaveScope()
				h.endpoints = testOrphanEndpoints
			}
			earlier := h.time.Add(-time.Minute).Format(time.RFC3339Nano)
			h.write(h.deps.Paths.State, fmt.Sprintf(`{"version":1,"spawns":[%q],"burned":[]}`, earlier))
			h.spawnCodes = slices.Clone(tc.codes)
			got := runSupervisor(t.Context(), h.deps)
			if got.Outcome != outcomeFailed || got.Reason != "holder-probe-failed" {
				t.Fatalf("run = %#v", got)
			}
			state, valid := relaunch.ReadState(h.deps.Paths.State, h.fs)
			if !valid || len(state.Burned) != 0 || !slices.Equal(state.Spawns, []string{earlier}) {
				t.Fatalf("state = %#v valid=%t, want no burned session and only the earlier charge", state, valid)
			}
		})
	}
}
