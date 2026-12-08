package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/RigelBuild/nebula/tools/nemo-move/internal/phase"
)

const (
	defaultPhasePath = "/control/phase"
	statusPath       = "/opt/data/gateway_state.json"
	statusStaleAfter = 120 * time.Second
)

func probe(args []string) error {
	if len(args) == 0 {
		return errors.New("probe requires startup, live, or ready")
	}
	kind := args[0]
	if kind != "startup" && kind != "live" && kind != "ready" {
		return fmt.Errorf("unknown probe %q", kind)
	}
	flags := flag.NewFlagSet("probe", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	phasePath := flags.String("phase", defaultPhasePath, "phase file")
	if err := flags.Parse(args[1:]); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return errors.New("probe takes no positional arguments")
	}
	return probeStatus(kind, *phasePath, statusPath, time.Now())
}

func probeStatus(kind, phasePath, runtimeStatusPath string, now time.Time) error {
	value, readErr := phase.Read(phasePath)
	if readErr != nil || value != phase.Owner {
		if kind == "ready" {
			return errors.New("not ready: phase is not owner")
		}
		return nil
	}
	data, err := os.ReadFile(runtimeStatusPath) //nolint:gosec // probeStatus receives the fixed container status path; the parameter isolates tests.
	if err != nil {
		return fmt.Errorf("read gateway status: %w", err)
	}
	var status struct {
		PID          int    `json:"pid"`
		StartTime    *int64 `json:"start_time"`
		UpdatedAt    string `json:"updated_at"`
		GatewayState string `json:"gateway_state"`
	}
	if err := json.Unmarshal(data, &status); err != nil {
		return fmt.Errorf("decode gateway status: %w", err)
	}
	if status.PID <= 0 || status.StartTime == nil || *status.StartTime <= 0 {
		return errors.New("gateway process identity is unavailable")
	}
	if err := checkGatewayIdentity(status.PID, *status.StartTime); err != nil {
		return err
	}
	return checkGatewayFreshness(status.UpdatedAt, status.GatewayState, now)
}

// checkGatewayIdentity confirms the gateway process is the one this container started.
func checkGatewayIdentity(pid int, startTime int64) error {
	processStart, err := readProcessStartTime(pid)
	if err != nil {
		return fmt.Errorf("read gateway process start time: %w", err)
	}
	containerStart, err := readProcessStartTime(1)
	if err != nil {
		return fmt.Errorf("read container start time: %w", err)
	}
	if processStart != startTime || processStart < containerStart {
		return errors.New("gateway process identity does not match this container")
	}
	return nil
}

// checkGatewayFreshness confirms the gateway status was updated recently and is not a failed startup.
func checkGatewayFreshness(updated, gatewayState string, now time.Time) error {
	updatedAt, err := time.Parse(time.RFC3339Nano, updated)
	if err != nil {
		return fmt.Errorf("parse gateway update time: %w", err)
	}
	if updatedAt.After(now) || now.Sub(updatedAt) > statusStaleAfter {
		return errors.New("gateway status is stale")
	}
	if gatewayState == "startup_failed" {
		return errors.New("gateway process is not healthy")
	}
	return nil
}

// readProcessStartTime reads Linux /proc stat field 22, Hermes' Linux fingerprint.
func readProcessStartTime(pid int) (int64, error) {
	data, err := os.ReadFile(fmt.Sprintf("/proc/%d/stat", pid))
	if err != nil {
		return 0, err
	}
	_, commandAndFields, found := bytes.CutLast(data, []byte(")"))
	if !found {
		return 0, errors.New("process stat has no command terminator")
	}
	fields := strings.Fields(string(commandAndFields))
	if len(fields) <= 19 {
		return 0, errors.New("process stat has no start time")
	}
	startTime, err := strconv.ParseInt(fields[19], 10, 64)
	if err != nil {
		return 0, fmt.Errorf("parse process start time: %w", err)
	}
	return startTime, nil
}
