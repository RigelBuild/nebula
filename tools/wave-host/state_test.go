package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestStateRoundTrip(t *testing.T) {
	path := filepath.Join(t.TempDir(), "run", "state.json")
	want := State{Version: 1, State: "ready", Host: "macbook", InstanceID: "one"}
	if err := Save(path, want); err != nil {
		t.Fatal(err)
	}
	got, err := Load(path)
	if err != nil || got != want {
		t.Fatalf("got %+v: %v", got, err)
	}
	file, err := os.Stat(path)
	if err != nil || file.Mode().Perm() != 0600 {
		t.Fatalf("file mode: %v %v", file, err)
	}
	dir, err := os.Stat(filepath.Dir(path))
	if err != nil || dir.Mode().Perm() != 0700 {
		t.Fatalf("directory mode: %v %v", dir, err)
	}
}

func TestStatus(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.json")
	got := status(path, "host")
	if got.State != "stopped" || got.Host != "host" {
		t.Fatalf("missing: %+v", got)
	}
	if err := os.WriteFile(path, []byte("bad"), 0600); err != nil {
		t.Fatal(err)
	}
	got = status(path, "host")
	if got.State != "blocked" || got.Reason == "" {
		t.Fatalf("bad state: %+v", got)
	}
	data, err := json.Marshal(got)
	if err != nil {
		t.Fatal(err)
	}
	var result map[string]any
	if err := json.Unmarshal(data, &result); err != nil {
		t.Fatal(err)
	}
	if result["state"] != "blocked" || result["host"] != "host" || result["reason"] == nil || result["instanceId"] != nil {
		t.Fatalf("json: %s", data)
	}
}

func TestStatusReportsStaleManagerPID(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.json")
	identity, err := Identify(os.Getpid())
	if err != nil {
		t.Fatal(err)
	}
	state := State{
		Version:      1,
		State:        "ready",
		Host:         "host",
		ManagerPID:   os.Getpid(),
		ManagerToken: identity.StartToken + "-stale",
	}
	if err := Save(path, state); err != nil {
		t.Fatal(err)
	}

	got := status(path, "fallback")
	if got.State != "ready" || got.ManagerPID != state.ManagerPID || got.ManagerStartTime != state.ManagerToken || got.ManagerStatus != "stale" {
		t.Fatalf("status: %+v", got)
	}
	data, err := json.Marshal(got)
	if err != nil {
		t.Fatal(err)
	}
	var result map[string]any
	if err := json.Unmarshal(data, &result); err != nil {
		t.Fatal(err)
	}
	if result["managerPid"] != float64(state.ManagerPID) || result["managerStartTime"] != state.ManagerToken || result["managerStatus"] != "stale" {
		t.Fatalf("json: %s", data)
	}
}

func TestStatusReportsMatchingLiveManager(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.json")
	identity, err := Identify(os.Getpid())
	if err != nil {
		t.Fatal(err)
	}
	state := State{
		Version:      1,
		State:        "ready",
		Host:         "host",
		ManagerPID:   os.Getpid(),
		ManagerToken: identity.StartToken,
	}
	if err := Save(path, state); err != nil {
		t.Fatal(err)
	}

	got := status(path, "fallback")
	if got.State != "ready" || got.ManagerPID != state.ManagerPID || got.ManagerStartTime != identity.StartToken || got.ManagerStatus != "running" {
		t.Fatalf("status: %+v", got)
	}
}

func TestStatusReportsUnknownManagerIdentityWithoutBlocking(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.json")
	state := State{
		Version:      1,
		State:        "ready",
		Host:         "host",
		ManagerPID:   os.Getpid(),
		ManagerToken: "malformed.token",
	}
	if err := Save(path, state); err != nil {
		t.Fatal(err)
	}

	got := status(path, "fallback")
	if got.State != "ready" || got.ManagerPID != state.ManagerPID || got.ManagerStatus != "unknown" {
		t.Fatalf("status: %+v", got)
	}
}
