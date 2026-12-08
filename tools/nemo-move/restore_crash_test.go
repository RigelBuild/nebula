package main

import (
	"context"
	"strings"
	"testing"
)

// crashWindows are the injected interruption points the recovery test runs through.
var crashWindows = []string{"patch-data", "patch-control", "delete-data", "delete-control", "volume-data", "complete-data", "volume-control", "complete-control", "pv-data", "pvc-data", "pv-control", "pvc-control"}

func TestRestoreRecoveryCrashWindows(t *testing.T) {
	for _, point := range crashWindows {
		t.Run(point, func(t *testing.T) {
			f := newRestoreCommandFake()
			f.fail = point
			run := restoreRecoveryRun(f)
			if err := run(); err == nil {
				t.Fatal("expected interruption")
			}
			if err := run(); err != nil {
				t.Fatalf("recovery: %v", err)
			}
			checkRecoveredState(t, f)
		})
	}
}

// restoreRecoveryRun returns one pass of the restore sequence against the fake, from retain to bind.
func restoreRecoveryRun(f *restoreCommandFake) func() error {
	return func() error {
		k := &restoreKube{namespace: "nemo", volumes: map[string]*restoreVolume{}, run: f.run}
		ctx := context.Background()
		if err := k.retainDeleteClaims(ctx, "backup-data", "backup-control"); err != nil {
			return err
		}
		for _, kind := range []string{"data", "control"} {
			if _, err := k.restoreBackup(ctx, kind, "backup-"+kind); err != nil {
				return err
			}
			if err := k.waitRestored(ctx, kind); err != nil {
				return err
			}
		}
		return k.bindClaims(ctx, "backup-data", "backup-control")
	}
}

// checkRecoveredState checks each restored volume was created once, from its backup, and each old PV was retained.
func checkRecoveredState(t *testing.T, f *restoreCommandFake) {
	for _, kind := range []string{"data", "control"} {
		name := restoreVolumeName("nemo", kind, "backup-"+kind)
		if f.volumeCreates[name] != 1 {
			t.Fatalf("%s volume creates = %d", kind, f.volumeCreates[name])
		}
		volume := f.objects["volume/"+name]
		if stringField(mapField(volume, "spec"), "fromBackup") != "s3://"+kind || stringField(mapField(mapField(volume, "metadata"), "labels"), "nemo-move/backup") != "backup-"+kind {
			t.Fatalf("%s restored from wrong backup: %v", kind, volume)
		}
		if stringField(mapField(f.objects["pv/old-"+kind], "spec"), "persistentVolumeReclaimPolicy") != "Retain" {
			t.Fatalf("old %s PV not retained", kind)
		}
	}
}

func TestRestoreCommitRecreatesMissingMaintenance(t *testing.T) {
	var calls []string
	k := &restoreKube{namespace: "nemo", volumes: map[string]*restoreVolume{}}
	k.run = func(_ context.Context, _ []byte, args ...string) ([]byte, error) {
		call := strings.Join(args, " ")
		calls = append(calls, call)
		switch {
		case strings.Contains(call, "get pod nemo-move-maint"):
			return []byte(""), nil
		case strings.Contains(call, "get statefulset nemo"):
			return []byte(`{"spec":{"replicas":0,"template":{"spec":{"containers":[{"name":"hermes","image":"nemo"}]}}}}`), nil
		case strings.Contains(call, "get pod nemo-0"):
			return []byte(""), nil
		case strings.Contains(call, "restore-read"):
			return []byte(`{"backupData":"data","backupControl":"control","nonce":"nonce"}`), nil
		default:
			return []byte(""), nil
		}
	}
	record, err := k.readRecord(context.Background())
	if err != nil || record.Nonce != "nonce" {
		t.Fatalf("record=%+v err=%v", record, err)
	}
	joined := strings.Join(calls, "\n")
	if !strings.Contains(joined, "create -f -") || strings.Contains(joined, " scale ") || strings.Contains(joined, " delete ") {
		t.Fatalf("calls=%v", calls)
	}
}
