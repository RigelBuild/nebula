package main

import (
	"bytes"
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/RigelBuild/nebula/tools/nemo-move/internal/phase"
)

type restoreFake struct {
	calls          []string
	record         phase.RestorePrepareRecord
	replicas       int
	owner, lostAck bool
	fault          error
}

func newRestoreFake() *restoreFake { return &restoreFake{} }
func (f *restoreFake) deps() restoreDeps {
	return restoreDeps{backend: func(string) restoreBackend { return f }, nonce: func() (string, error) { return "random-nonce", nil }, fault: func(string) error { return f.fault }}
}
func (f *restoreFake) deleteNode(context.Context, string) error {
	f.calls = append(f.calls, "delete-node")
	return nil
}
func (f *restoreFake) scale(_ context.Context, n int) error {
	f.replicas = n
	if n == 0 {
		f.calls = append(f.calls, "scale-0")
	} else {
		f.calls = append(f.calls, "scale-1")
	}
	return nil
}
func (f *restoreFake) retainDeleteClaims(context.Context, string, string) error {
	f.calls = append(f.calls, "retain-delete-claims")
	return nil
}
func (f *restoreFake) waitRestored(_ context.Context, kind string) error {
	f.calls = append(f.calls, "wait-"+kind)
	return nil
}
func (f *restoreFake) bindClaims(context.Context, string, string) error {
	f.calls = append(f.calls, "bind-claims")
	return nil
}
func (f *restoreFake) restoreBackup(_ context.Context, kind, _ string) (string, error) {
	f.calls = append(f.calls, "restore-"+kind)
	return kind + "-time", nil
}
func (f *restoreFake) open(context.Context) error { f.calls = append(f.calls, "open"); return nil }
func (f *restoreFake) writePhase(_ context.Context, v phase.Value) error {
	f.owner = v == phase.Owner
	if f.owner {
		f.calls = append(f.calls, "owner")
		if f.lostAck {
			return errors.New("lost ack")
		}
	} else {
		f.calls = append(f.calls, "blocked")
	}
	return nil
}
func (f *restoreFake) readPhase(context.Context) (phase.Value, error) {
	f.calls = append(f.calls, "fresh-read-owner")
	if f.owner {
		return phase.Owner, nil
	}
	return phase.Blocked, nil
}
func (f *restoreFake) writeRecord(_ context.Context, r phase.RestorePrepareRecord) error {
	f.calls = append(f.calls, "write-record")
	f.record = r
	return nil
}
func (f *restoreFake) readRecord(context.Context) (phase.RestorePrepareRecord, error) {
	f.calls = append(f.calls, "read-record")
	return f.record, nil
}
func (f *restoreFake) close(context.Context) error                   { f.calls = append(f.calls, "close"); return nil }
func (f *restoreFake) clearReplicasAnnotation(context.Context) error { return nil }
func containsRestoreCall(calls []string, s string) bool {
	for _, call := range calls {
		if call == s {
			return true
		}
	}
	return false
}

func TestRestorePrepare(t *testing.T) {
	args := []string{"--kubeconfig", "config", "--node-confirmed-off", "node", "--backup-data", "data", "--backup-control", "control"}
	t.Run("confirmation required", func(t *testing.T) {
		f := newRestoreFake()
		if err := restore(context.Background(), []string{"--kubeconfig", "config", "--backup-data", "data", "--backup-control", "control"}, f.deps(), &bytes.Buffer{}); err == nil || len(f.calls) != 0 {
			t.Fatalf("err=%v calls=%v", err, f.calls)
		}
	})
	t.Run("ordered prepare", func(t *testing.T) {
		f := newRestoreFake()
		var out bytes.Buffer
		if err := restore(context.Background(), args, f.deps(), &out); err != nil {
			t.Fatal(err)
		}
		want := []string{"delete-node", "scale-0", "retain-delete-claims", "restore-data", "wait-data", "restore-control", "wait-control", "bind-claims", "open", "blocked", "write-record", "read-record", "close"}
		if !reflect.DeepEqual(f.calls, want) {
			t.Fatalf("calls=%v want=%v", f.calls, want)
		}
		if f.record.BackupData != "data" || f.record.BackupControl != "control" || f.record.Nonce == "" {
			t.Fatalf("record=%+v", f.record)
		}
		for _, s := range []string{"data-time", "control-time", f.record.Nonce} {
			if !strings.Contains(out.String(), s) {
				t.Fatalf("output %q missing %q", out.String(), s)
			}
		}
	})
	t.Run("mid restore fault", func(t *testing.T) {
		f := newRestoreFake()
		f.fault = errors.New("mid-restore")
		if err := restore(context.Background(), args, f.deps(), &bytes.Buffer{}); !errors.Is(err, f.fault) {
			t.Fatalf("err=%v", err)
		}
		if f.replicas != 0 || f.owner {
			t.Fatalf("replicas=%d owner=%v", f.replicas, f.owner)
		}
	})
}

func TestRestoreCommit(t *testing.T) {
	t.Run("invalid arguments cause no mutations", testRestoreCommitInvalidArguments)
	for _, tc := range []struct {
		name, data, control, nonce string
		match                      bool
	}{
		{"data", "wrong", "control", "nonce", false}, {"control", "data", "wrong", "nonce", false}, {"nonce", "data", "control", "wrong", false}, {"match", "data", "control", "nonce", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			testRestoreCommitMatch(t, tc.data, tc.control, tc.nonce, tc.match)
		})
	}
	t.Run("lost acknowledgement", testRestoreCommitLostAcknowledgement)
}

func testRestoreCommitInvalidArguments(t *testing.T) {
	for _, args := range [][]string{
		{"--commit", "--kubeconfig", "config", "--backup-data", "data", "--backup-control", "control"},
		{"--commit", "--kubeconfig", "config", "--backup-data", "data", "--backup-control", "control", "--nonce", "nonce", "--node-confirmed-off", "node"},
	} {
		f := newRestoreFake()
		if err := restore(context.Background(), args, f.deps(), &bytes.Buffer{}); err == nil || len(f.calls) != 0 {
			t.Fatalf("args=%v err=%v calls=%v", args, err, f.calls)
		}
	}
}

func testRestoreCommitMatch(t *testing.T, data, control, nonce string, match bool) {
	f := newRestoreFake()
	f.record.BackupData = "data"
	f.record.BackupControl = "control"
	f.record.Nonce = "nonce"
	err := restore(context.Background(), []string{"--commit", "--kubeconfig", "config", "--backup-data", data, "--backup-control", control, "--nonce", nonce}, f.deps(), &bytes.Buffer{})
	checkCommitState(t, f, match, err)
	checkCommitCalls(t, f, match)
}

// checkCommitState checks ownership and the replica count after a commit attempt.
func checkCommitState(t *testing.T, f *restoreFake, match bool, err error) {
	if match {
		if err != nil || !f.owner || f.replicas != 1 {
			t.Fatalf("err=%v owner=%v replicas=%d", err, f.owner, f.replicas)
		}
	} else if err == nil || f.owner || f.replicas != 0 {
		t.Fatalf("err=%v owner=%v replicas=%d", err, f.owner, f.replicas)
	}
}

// checkCommitCalls checks which maintenance and node calls a commit made.
func checkCommitCalls(t *testing.T, f *restoreFake, match bool) {
	if !match && (containsRestoreCall(f.calls, "open") || containsRestoreCall(f.calls, "scale-0")) {
		t.Fatalf("mismatch opened maintenance or scaled down: %v", f.calls)
	}
	if match && containsRestoreCall(f.calls, "open") {
		t.Fatalf("commit reopened maintenance: %v", f.calls)
	}
	for _, call := range f.calls {
		if strings.Contains(call, "mac") || call == "delete-node" {
			t.Fatalf("unexpected call %q", call)
		}
	}
}

func testRestoreCommitLostAcknowledgement(t *testing.T) {
	f := newRestoreFake()
	f.record.BackupData = "data"
	f.record.BackupControl = "control"
	f.record.Nonce = "nonce"
	f.lostAck = true
	if err := restore(context.Background(), []string{"--commit", "--kubeconfig", "config", "--backup-data", "data", "--backup-control", "control", "--nonce", "nonce"}, f.deps(), &bytes.Buffer{}); err != nil {
		t.Fatal(err)
	}
	if !containsRestoreCall(f.calls, "fresh-read-owner") || f.replicas != 1 {
		t.Fatalf("calls=%v replicas=%d", f.calls, f.replicas)
	}
}

func TestRestoreRejectsInvalidDNSNamesBeforeBackend(t *testing.T) {
	tests := []struct {
		name        string
		args        []string
		wantRefusal bool
	}{
		{name: "all selector is refused", args: []string{"--kubeconfig", "config", "--node-confirmed-off", "--all", "--backup-data", "data", "--backup-control", "control"}, wantRefusal: true},
		{name: "invalid node name", args: []string{"--kubeconfig", "config", "--node-confirmed-off", "Bad_Node", "--backup-data", "data", "--backup-control", "control"}, wantRefusal: true},
		{name: "invalid data backup name", args: []string{"--kubeconfig", "config", "--node-confirmed-off", "node-1", "--backup-data", "bad/name", "--backup-control", "control"}, wantRefusal: true},
		{name: "invalid control backup name", args: []string{"--kubeconfig", "config", "--node-confirmed-off", "node-1", "--backup-data", "data", "--backup-control", "bad/name"}, wantRefusal: true},
		{name: "valid DNS labels reach the backend", args: []string{"--kubeconfig", "config", "--node-confirmed-off", "node-1", "--backup-data", "data-2026-11-15", "--backup-control", "control-2026-11-15"}},
		{name: "node DNS subdomain accepted", args: []string{"--kubeconfig", "config", "--node-confirmed-off", "node-1.lan", "--backup-data", "data", "--backup-control", "control"}},
		{name: "empty node label rejected", args: []string{"--kubeconfig", "config", "--node-confirmed-off", "node..lan", "--backup-data", "data", "--backup-control", "control"}, wantRefusal: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			called := false
			deps := restoreDeps{
				backend: func(string) restoreBackend { called = true; return newRestoreFake() },
				nonce:   func() (string, error) { return "nonce", nil },
			}
			err := restore(context.Background(), tt.args, deps, &bytes.Buffer{})
			if tt.wantRefusal {
				if err == nil || called {
					t.Fatalf("restore() err=%v backendCalled=%v, want pre-backend refusal", err, called)
				}
				return
			}
			if !called {
				t.Fatalf("restore() err=%v backendCalled=%v, want valid args to reach backend", err, called)
			}
		})
	}
}
