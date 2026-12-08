package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

const restoreTimeout = 2 * time.Hour

// longhornBackup is the completed backup fields a restore needs.
type longhornBackup struct {
	url, size, timestamp string
}

// retainDeleteClaims keeps both claims' PVs for recovery and deletes the claims before restore.
func (k *restoreKube) retainDeleteClaims(ctx context.Context, data, control string) error {
	if err := k.discover(ctx); err != nil {
		return err
	}
	if _, err := k.command(ctx, nil, "-n", k.namespace, "delete", "pod", "nemo-move-maint", "--ignore-not-found", "--wait=true"); err != nil {
		return err
	}
	for _, item := range []struct{ kind, backup string }{{"data", data}, {"control", control}} {
		if err := k.captureClaim(ctx, item.kind, item.backup); err != nil {
			return err
		}
	}
	return nil
}

// completedBackup checks that a Longhorn backup is complete and belongs to the captured volume.
func completedBackup(obj map[string]any, backup, oldHandle string) (longhornBackup, error) {
	status := mapField(obj, "status")
	found := longhornBackup{url: stringField(status, "url"), size: stringField(status, "volumeSize"), timestamp: stringField(status, "backupCreatedAt")}
	if stringField(status, "state") != "Completed" || found.url == "" || found.size == "" || found.timestamp == "" {
		return longhornBackup{}, fmt.Errorf("backup %s is incomplete", backup)
	}
	if source := stringField(status, "volumeName"); source != "" && source != oldHandle {
		return longhornBackup{}, fmt.Errorf("backup %s belongs to another volume", backup)
	}
	return found, nil
}

// restoreVolumeIdentity reports whether a Longhorn volume was restored from this backup.
func restoreVolumeIdentity(existing map[string]any, backup, url string) bool {
	return backupLabel(existing) == backup && stringField(mapField(existing, "spec"), "fromBackup") == url
}

// restoreBackup creates or reuses the Longhorn volume restored from a backup and returns the backup timestamp.
func (k *restoreKube) restoreBackup(ctx context.Context, kind, backup string) (string, error) {
	v := k.volumes[kind]
	if v == nil {
		return "", fmt.Errorf("missing captured claim %s", kind)
	}
	obj, err := k.object(ctx, "-n", "longhorn-system", "get", "backups.longhorn.io", backup, "-o", "json")
	if err != nil {
		return "", err
	}
	found, err := completedBackup(obj, backup, v.oldHandle)
	if err != nil {
		return "", err
	}
	if v.reused {
		if err := k.checkReusedVolume(ctx, v, backup, found.url); err != nil {
			return "", err
		}
		return found.timestamp, nil
	}
	v.name = restoreVolumeName(k.namespace, kind, backup)
	spec := map[string]any{"size": found.size, "fromBackup": found.url}
	copyLonghornSpec(spec, v.longhorn)
	out, err := k.command(ctx, nil, "-n", "longhorn-system", "get", "volumes.longhorn.io", v.name, "--ignore-not-found", "-o", "json")
	if err != nil {
		return "", err
	}
	if len(bytes.TrimSpace(out)) != 0 {
		var existing map[string]any
		if err := json.Unmarshal(out, &existing); err != nil {
			return "", fmt.Errorf("decode restore volume: %w", err)
		}
		if !restoreVolumeIdentity(existing, backup, found.url) {
			return "", fmt.Errorf("restore volume %s identity mismatch", v.name)
		}
		return found.timestamp, nil
	}
	volume := map[string]any{"apiVersion": "longhorn.io/v1beta2", "kind": "Volume", "metadata": map[string]any{"name": v.name, "namespace": "longhorn-system", "labels": map[string]any{"nemo-move/backup": backup}}, "spec": spec}
	if err := k.create(ctx, volume); err != nil {
		return "", err
	}
	return found.timestamp, nil
}

// checkReusedVolume confirms that a reused claim's restore volume still belongs to this backup.
func (k *restoreKube) checkReusedVolume(ctx context.Context, v *restoreVolume, backup, url string) error {
	existing, err := k.object(ctx, "-n", "longhorn-system", "get", "volumes.longhorn.io", v.name, "-o", "json")
	if err != nil {
		return err
	}
	if !restoreVolumeIdentity(existing, backup, url) {
		return fmt.Errorf("restore volume %s identity mismatch", v.name)
	}
	return nil
}

// copyLonghornSpec copies the Longhorn settings a restored volume keeps from its source.
func copyLonghornSpec(spec, source map[string]any) {
	for _, key := range []string{"numberOfReplicas", "frontend", "dataEngine", "accessMode", "dataLocality", "backupCompressionMethod", "revisionCounterDisabled"} {
		if value, ok := source[key]; ok {
			spec[key] = value
		}
	}
}

// waitRestored polls a restore volume until Longhorn reports it detached and no longer restoring.
func (k *restoreKube) waitRestored(ctx context.Context, kind string) error {
	v := k.volumes[kind]
	if v == nil {
		return fmt.Errorf("missing restore volume %s", kind)
	}
	waitCtx, cancel := context.WithTimeout(ctx, restoreTimeout)
	defer cancel()
	for {
		obj, err := k.object(waitCtx, "-n", "longhorn-system", "get", "volumes.longhorn.io", v.name, "-o", "json")
		if err != nil {
			if errors.Is(waitCtx.Err(), context.DeadlineExceeded) {
				return fmt.Errorf("wait for %s restore completion: %w", kind, waitCtx.Err())
			}
			return err
		}
		done, err := restoreStatusDone(kind, obj)
		if err != nil {
			return err
		}
		if done {
			return nil
		}
		if err := waitRestoreTick(ctx, waitCtx, kind); err != nil {
			return err
		}
	}
}

// restoreStatusDone reports whether a restore volume is detached and finished restoring.
func restoreStatusDone(kind string, obj map[string]any) (bool, error) {
	status := mapField(obj, "status")
	if stringField(status, "robustness") == "faulted" {
		return false, fmt.Errorf("restore volume %s is faulted", kind)
	}
	if message, failed := restoreFailureMessage(status); failed {
		return false, fmt.Errorf("restore volume %s has restore error condition: %s", kind, message)
	}
	required, exists := status["restoreRequired"].(bool)
	return stringField(status, "state") == "detached" && exists && !required, nil
}

// restoreFailureMessage returns the message of a Restore/RestoreFailure condition, if one is set.
func restoreFailureMessage(status map[string]any) (string, bool) {
	conditions, ok := status["conditions"].([]any)
	if !ok {
		return "", false
	}
	for _, item := range conditions {
		condition, ok := item.(map[string]any)
		if ok && stringField(condition, "type") == "Restore" && stringField(condition, "reason") == "RestoreFailure" {
			return stringField(condition, "message"), true
		}
	}
	return "", false
}

// waitRestoreTick sleeps between restore polls and reports the wait's deadline or cancellation.
func waitRestoreTick(ctx, waitCtx context.Context, kind string) error {
	timer := time.NewTimer(2 * time.Second)
	select {
	case <-waitCtx.Done():
		timer.Stop()
		if errors.Is(waitCtx.Err(), context.DeadlineExceeded) && ctx.Err() == nil {
			return fmt.Errorf("wait for %s restore completion: %w", kind, waitCtx.Err())
		}
		return waitCtx.Err()
	case <-timer.C:
		return nil
	}
}
