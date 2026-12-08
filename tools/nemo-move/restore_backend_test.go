package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
)

func TestRestoreBackendRejectsForeignBackup(t *testing.T) {
	k := &restoreKube{volumes: map[string]*restoreVolume{"data": {oldHandle: "source"}}}
	k.run = func(_ context.Context, _ []byte, _ ...string) ([]byte, error) {
		return []byte(`{"status":{"state":"Completed","url":"s3://backup","volumeSize":"1024","backupCreatedAt":"time","volumeName":"other"}}`), nil
	}
	if _, err := k.restoreBackup(context.Background(), "data", "backup"); err == nil {
		t.Fatal("foreign backup accepted")
	}
}

func TestRestoreBackupResumesLostCreateResponse(t *testing.T) {
	var created map[string]any
	creates := 0
	run := func(_ context.Context, input []byte, args ...string) ([]byte, error) {
		call := strings.Join(args, " ")
		switch {
		case strings.Contains(call, "get backups.longhorn.io"):
			return []byte(`{"status":{"state":"Completed","url":"s3://backup","volumeSize":"1024","backupCreatedAt":"time","volumeName":"source"}}`), nil
		case strings.Contains(call, "get volumes.longhorn.io"):
			if created == nil {
				return []byte(""), nil
			}
			return json.Marshal(created)
		case call == "create -f -":
			creates++
			if err := json.Unmarshal(input, &created); err != nil {
				return nil, err
			}
			return nil, errors.New("response lost")
		default:
			return nil, fmt.Errorf("unexpected command %s", call)
		}
	}
	newBackend := func() *restoreKube {
		return &restoreKube{run: run, volumes: map[string]*restoreVolume{"data": {oldHandle: "source", longhorn: map[string]any{}}}}
	}
	if _, err := newBackend().restoreBackup(context.Background(), "data", "backup"); err == nil {
		t.Fatal("expected lost response")
	}
	if _, err := newBackend().restoreBackup(context.Background(), "data", "backup"); err != nil {
		t.Fatalf("resume: %v", err)
	}
	if creates != 1 {
		t.Fatalf("created %d volumes, want one", creates)
	}
}

func TestRestoreAbsentClaimRejectsLegacyPV(t *testing.T) {
	k := &restoreKube{namespace: "nemo", volumes: map[string]*restoreVolume{}}
	k.run = func(_ context.Context, _ []byte, args ...string) ([]byte, error) {
		call := strings.Join(args, " ")
		switch {
		case strings.Contains(call, "delete pod nemo-move-maint"):
			return nil, nil
		case strings.Contains(call, "get pvc"):
			return []byte(""), nil
		case strings.Contains(call, "get pv"):
			return []byte(`{"items":[{"metadata":{"name":"legacy-pv"},"spec":{"persistentVolumeReclaimPolicy":"Retain","claimRef":{"namespace":"nemo","name":"nemo-data"}}}]}`), nil
		default:
			return nil, fmt.Errorf("unexpected command %s", call)
		}
	}
	err := k.retainDeleteClaims(context.Background(), "data", "control")
	if err == nil || !strings.Contains(err.Error(), "legacy-pv") {
		t.Fatalf("error = %v, want legacy-pv", err)
	}
}

func TestRestoreResumesAfterFreshPVCreate(t *testing.T) {
	name := restoreVolumeName("nemo", "data", "backup")
	saved := map[string]any{"pvc": map[string]any{"kind": "PersistentVolumeClaim", "metadata": map[string]any{"name": "nemo-data"}, "spec": map[string]any{"volumeName": "old"}}, "pv": map[string]any{"kind": "PersistentVolume", "metadata": map[string]any{"name": "old"}, "spec": map[string]any{"csi": map[string]any{"driver": "driver.longhorn.io", "volumeHandle": "source"}}}, "longhorn": map[string]any{"numberOfReplicas": float64(1)}, "oldHandle": "source"}
	encoded, err := json.Marshal(saved)
	if err != nil {
		t.Fatal(err)
	}
	ref := map[string]any{"namespace": "nemo", "name": "nemo-data"}
	old := map[string]any{"metadata": map[string]any{"name": "old", "annotations": map[string]any{restoreAnnotation: string(encoded)}}, "spec": map[string]any{"persistentVolumeReclaimPolicy": "Retain", "claimRef": ref}}
	fresh := map[string]any{"metadata": map[string]any{"name": name, "labels": map[string]any{"nemo-move/backup": "backup"}, "annotations": map[string]any{restoreAnnotation: string(encoded)}}, "spec": map[string]any{"persistentVolumeReclaimPolicy": "Retain", "claimRef": ref, "csi": map[string]any{"volumeHandle": name}}}
	createdPV, createdPVC := 0, 0
	k := &restoreKube{namespace: "nemo", volumes: map[string]*restoreVolume{}}
	k.run = func(_ context.Context, input []byte, args ...string) ([]byte, error) {
		call := strings.Join(args, " ")
		switch {
		case call == "get pv -o json":
			return json.Marshal(map[string]any{"items": []any{old, fresh}})
		case strings.Contains(call, "get pv "+name):
			return json.Marshal(fresh)
		case call == "create -f -":
			var obj map[string]any
			if err := json.Unmarshal(input, &obj); err != nil {
				return nil, err
			}
			if stringField(obj, "kind") == "PersistentVolume" {
				createdPV++
			} else {
				createdPVC++
			}
			return nil, nil
		case strings.Contains(call, "wait --for="):
			return nil, nil
		default:
			return nil, fmt.Errorf("unexpected command %s", call)
		}
	}
	if err := k.recoverClaim(context.Background(), "data", "backup"); err != nil {
		t.Fatal(err)
	}
	k.volumes["data"].name = name
	k.volumes["control"] = &restoreVolume{reused: true}
	if err := k.bindClaims(context.Background(), "backup", "control"); err != nil {
		t.Fatal(err)
	}
	if createdPV != 0 || createdPVC != 1 {
		t.Fatalf("created PV=%d PVC=%d", createdPV, createdPVC)
	}
}

func TestRestoreExistingFreshPVRejectsWrongBackup(t *testing.T) {
	name := restoreVolumeName("nemo", "data", "backup")
	v := &restoreVolume{name: name, backup: "backup", oldHandle: "source", longhorn: map[string]any{"numberOfReplicas": float64(1)}, pvc: map[string]any{"metadata": map[string]any{}, "spec": map[string]any{}}, pv: map[string]any{"metadata": map[string]any{}, "spec": map[string]any{"csi": map[string]any{}}}}
	k := &restoreKube{namespace: "nemo", volumes: map[string]*restoreVolume{"data": v, "control": {reused: true}}}
	k.run = func(_ context.Context, _ []byte, args ...string) ([]byte, error) {
		if strings.Contains(strings.Join(args, " "), "get pv "+name) {
			return json.Marshal(map[string]any{"metadata": map[string]any{"name": name, "labels": map[string]any{"nemo-move/backup": "wrong"}}, "spec": map[string]any{"csi": map[string]any{"volumeHandle": name}, "claimRef": map[string]any{"namespace": "nemo", "name": "nemo-data"}}})
		}
		return nil, fmt.Errorf("unexpected mutation: %s", strings.Join(args, " "))
	}
	err := k.bindClaims(context.Background(), "backup", "control")
	if err == nil || !strings.Contains(err.Error(), "identity mismatch") {
		t.Fatalf("error = %v, want identity mismatch", err)
	}
}

func TestRestoreMultipleCandidatesRejectWrongIdentity(t *testing.T) {
	name := restoreVolumeName("nemo", "data", "backup")
	for _, tc := range []struct{ name, label, handle string }{
		{"wrong label", "other", name},
		{"wrong handle", "backup", "other"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ref := map[string]any{"namespace": "nemo", "name": "nemo-data"}
			pv := func(n, label, handle string) map[string]any {
				return map[string]any{"metadata": map[string]any{"name": n, "labels": map[string]any{"nemo-move/backup": label}}, "spec": map[string]any{"persistentVolumeReclaimPolicy": "Retain", "claimRef": ref, "csi": map[string]any{"volumeHandle": handle}}}
			}
			k := &restoreKube{namespace: "nemo", volumes: map[string]*restoreVolume{}}
			k.run = func(_ context.Context, _ []byte, _ ...string) ([]byte, error) {
				return json.Marshal(map[string]any{"items": []any{pv("old", "", "old"), pv(name, tc.label, tc.handle)}})
			}
			err := k.recoverClaim(context.Background(), "data", "backup")
			if err == nil || !strings.Contains(err.Error(), "old") || !strings.Contains(err.Error(), name) {
				t.Fatalf("error = %v, want all candidates", err)
			}
		})
	}
}

func TestRestoreMultipleExactCandidatesFailClosed(t *testing.T) {
	name := restoreVolumeName("nemo", "data", "backup")
	pv := map[string]any{"metadata": map[string]any{"name": name, "labels": map[string]any{"nemo-move/backup": "backup"}}, "spec": map[string]any{"persistentVolumeReclaimPolicy": "Retain", "claimRef": map[string]any{"namespace": "nemo", "name": "nemo-data"}, "csi": map[string]any{"volumeHandle": name}}}
	k := &restoreKube{namespace: "nemo", volumes: map[string]*restoreVolume{}, run: func(_ context.Context, _ []byte, _ ...string) ([]byte, error) {
		return json.Marshal(map[string]any{"items": []any{pv, pv}})
	}}
	err := k.recoverClaim(context.Background(), "data", "backup")
	if err == nil || !strings.Contains(err.Error(), "2 retained PV candidates") || strings.Count(err.Error(), name) != 2 {
		t.Fatalf("error = %v", err)
	}
}

func TestRestoreBoundClaimRejectsWrongBackup(t *testing.T) {
	name := restoreVolumeName("nemo", "data", "other")
	k := &restoreKube{namespace: "nemo", volumes: map[string]*restoreVolume{}}
	k.run = func(_ context.Context, _ []byte, args ...string) ([]byte, error) {
		call := strings.Join(args, " ")
		switch {
		case strings.Contains(call, "get pvc"):
			return json.Marshal(map[string]any{"metadata": map[string]any{"labels": map[string]any{"nemo-move/backup": "other"}}, "spec": map[string]any{"volumeName": name}, "status": map[string]any{"phase": "Bound"}})
		case strings.Contains(call, "get pv"):
			return json.Marshal(map[string]any{"metadata": map[string]any{"name": name, "labels": map[string]any{"nemo-move/backup": "other"}}, "spec": map[string]any{"csi": map[string]any{"driver": "driver.longhorn.io", "volumeHandle": name}}})
		case strings.Contains(call, "get volumes.longhorn.io"):
			return []byte(`{"spec":{"numberOfReplicas":1},"status":{"restoreRequired":false}}`), nil
		default:
			return nil, fmt.Errorf("unexpected mutation: %s", call)
		}
	}
	err := k.captureClaim(context.Background(), "data", "backup")
	if err == nil || !strings.Contains(err.Error(), "identity mismatch") {
		t.Fatalf("error = %v, want identity mismatch", err)
	}
}

func TestRestoreBackendWaitRequiresRestoreCompletion(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	k := &restoreKube{volumes: map[string]*restoreVolume{"data": {name: "restored"}}}
	k.run = func(_ context.Context, _ []byte, _ ...string) ([]byte, error) {
		cancel()
		return []byte(`{"status":{"state":"detached","restoreRequired":true}}`), nil
	}
	if err := k.waitRestored(ctx, "data"); !errors.Is(err, context.Canceled) {
		t.Fatalf("wait error = %v, want cancellation", err)
	}
}

func TestRestoreBackendRejectsFailedRestores(t *testing.T) {
	tests := []struct {
		name   string
		status string
		want   string
	}{
		{name: "faulted volume", status: `{"status":{"robustness":"faulted"}}`, want: "faulted"},
		{name: "restore error condition", status: `{"status":{"conditions":[{"type":"Restore","status":"True","reason":"RestoreFailure","message":"restore failed"}]}}`, want: "restore error condition"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			k := &restoreKube{volumes: map[string]*restoreVolume{"data": {name: "restored"}}}
			k.run = func(_ context.Context, _ []byte, _ ...string) ([]byte, error) { return []byte(tt.status), nil }
			err := k.waitRestored(context.Background(), "data")
			if err == nil || !strings.Contains(err.Error(), tt.want) {
				t.Fatalf("waitRestored() error = %v, want %q", err, tt.want)
			}
		})
	}
}
