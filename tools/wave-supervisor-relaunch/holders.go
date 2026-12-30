package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/RigelBuild/nebula/tools/go-lib/waveseats"
)

// Reasons a whole-wave stop is refused. A "skipped:" reason saw a live seat; holdersUnknown is a
// failure, because nothing showed whether one is live.
const (
	skippedSubagents = "skipped:subagents"
	skippedHolders   = "skipped:holders"
	holdersUnknown   = "holder-inventory-unknown"
)

var errLiveHolder = errors.New("live holder prevents the whole-wave stop")

// waveStopRefusal returns "" when both the subagent and holder checks clear the stop. Otherwise it
// logs the check that refused and returns its reason. Holders are read last, nearest the stop.
func waveStopRefusal(ctx context.Context, deps stopWaveDeps) string {
	if err := checkWaveSubagents(ctx, deps); err != nil {
		deps.noteSubagentRefusal(err)
		return skippedSubagents
	}
	err := checkWaveHolders(ctx, deps)
	if err == nil {
		return ""
	}
	deps.noteHolderRefusal(err)
	if errors.Is(err, errLiveHolder) {
		return skippedHolders
	}
	return holdersUnknown
}

// checkWaveHolders reads the holder list under its own deadline and fails unless it is empty.
func checkWaveHolders(ctx context.Context, deps stopWaveDeps) error {
	if deps.ReadHolders == nil {
		return errors.New("no holder list reader wired")
	}
	return checkWithDeadline(ctx, deps.CheckDeadline, "holder list", func(checkCtx context.Context) error {
		output, err := deps.ReadHolders(checkCtx)
		if err != nil {
			return fmt.Errorf("read holder list: %w", err)
		}
		rows, err := waveseats.ParseHolderList(output)
		if err != nil {
			return err
		}
		for _, row := range rows {
			// A status this build does not know proves nothing about the seat.
			if row.Status != waveseats.HolderRunning {
				return fmt.Errorf("holder %q has unknown status %q", row.Name, row.Status)
			}
		}
		if len(rows) != 0 {
			return fmt.Errorf("%w: %q", errLiveHolder, rows[0].Name)
		}
		return nil
	})
}

// refusedStopOutcome reports a refused whole-wave stop.
func refusedStopOutcome(reason string, startedAt time.Time, deps runDeps, sessionID string) Outcome {
	if reason == holdersUnknown {
		return failed(reason, startedAt, deps, stateOrphaned, sessionID)
	}
	return Outcome{Outcome: outcomeSkipped, Reason: reason, State: stateOrphaned, ElapsedMS: elapsedMS(deps, startedAt)}
}

func (deps stopWaveDeps) noteHolderRefusal(err error) {
	if deps.OnWarning != nil {
		deps.OnWarning("whole-wave stop refused: holder list", err)
	} else {
		slog.Warn("whole-wave stop refused: holder list", "error", err)
	}
}
