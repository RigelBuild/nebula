package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"strings"
)

// backupLabel returns the nemo-move backup label on an object's metadata.
func backupLabel(obj map[string]any) string {
	return stringField(mapField(mapField(obj, "metadata"), "labels"), "nemo-move/backup")
}

// captureClaim records the claim and its PV before restore replaces them.
func (k *restoreKube) captureClaim(ctx context.Context, kind, backup string) error {
	out, err := k.command(ctx, nil, "-n", k.namespace, "get", "pvc", "nemo-"+kind, "--ignore-not-found", "-o", "json")
	if err != nil {
		return err
	}
	if len(bytes.TrimSpace(out)) == 0 {
		return k.recoverClaim(ctx, kind, backup)
	}
	var pvc map[string]any
	if err := json.Unmarshal(out, &pvc); err != nil {
		return err
	}
	pvName := stringField(mapField(pvc, "spec"), "volumeName")
	if pvName == "" {
		return fmt.Errorf("claim nemo-%s has no volume", kind)
	}
	v, err := k.loadLonghornVolume(ctx, kind, backup, pvc, pvName)
	if err != nil {
		return err
	}
	k.volumes[kind] = v
	if backupLabel(v.pvc) != "" || backupLabel(v.pv) != "" {
		return reuseClaim(v, kind, backup, pvName, v.oldHandle)
	}
	return k.adoptClaim(ctx, kind, pvName, v)
}

// loadLonghornVolume reads the PV behind a claim and the Longhorn volume it names.
func (k *restoreKube) loadLonghornVolume(ctx context.Context, kind, backup string, pvc map[string]any, pvName string) (*restoreVolume, error) {
	pv, err := k.object(ctx, "get", "pv", pvName, "-o", "json")
	if err != nil {
		return nil, err
	}
	csi := mapField(mapField(pv, "spec"), "csi")
	handle := stringField(csi, "volumeHandle")
	if stringField(csi, "driver") != "driver.longhorn.io" || handle == "" {
		return nil, fmt.Errorf("claim nemo-%s is not a Longhorn volume", kind)
	}
	source, err := k.object(ctx, "-n", "longhorn-system", "get", "volumes.longhorn.io", handle, "-o", "json")
	if err != nil {
		return nil, err
	}
	return &restoreVolume{pvc: pvc, pv: pv, oldHandle: handle, longhorn: mapField(source, "spec"), backup: backup}, nil
}

// reuseClaim takes over a claim that already carries this backup's label, using its saved recovery state.
func reuseClaim(v *restoreVolume, kind, backup, pvName, handle string) error {
	pvcBackup, pvBackup := backupLabel(v.pvc), backupLabel(v.pv)
	if (pvcBackup != "" && pvcBackup != backup) || (pvBackup != "" && pvBackup != backup) {
		return fmt.Errorf("restore claim nemo-%s identity mismatch", kind)
	}
	prior := stringField(mapField(mapField(v.pv, "metadata"), "annotations"), restoreAnnotation)
	if prior == "" {
		return fmt.Errorf("pv %s lacks recovery annotation", pvName)
	}
	var saved map[string]any
	if err := json.Unmarshal([]byte(prior), &saved); err != nil {
		return fmt.Errorf("invalid recovery annotation on pv %s: %w", pvName, err)
	}
	if err := loadRecovery(v, saved, pvName); err != nil {
		return err
	}
	v.name, v.reused = handle, true
	return nil
}

// adoptClaim saves the claim's recovery state on its PV, retains the PV, and deletes the claim.
func (k *restoreKube) adoptClaim(ctx context.Context, kind, pvName string, v *restoreVolume) error {
	saved := map[string]any{"pvc": v.pvc, "pv": v.pv, "longhorn": v.longhorn, "oldHandle": v.oldHandle}
	if prior := stringField(mapField(mapField(v.pv, "metadata"), "annotations"), restoreAnnotation); prior != "" {
		if err := json.Unmarshal([]byte(prior), &saved); err != nil {
			return fmt.Errorf("invalid recovery annotation on pv %s: %w", pvName, err)
		}
	}
	encoded, err := json.Marshal(saved)
	if err != nil {
		return err
	}
	patch, err := json.Marshal(map[string]any{"metadata": map[string]any{"annotations": map[string]any{restoreAnnotation: string(encoded)}}, "spec": map[string]any{"persistentVolumeReclaimPolicy": "Retain"}})
	if err != nil {
		return err
	}
	if _, err := k.command(ctx, nil, "patch", "pv", pvName, "--type=merge", "-p", string(patch)); err != nil {
		return err
	}
	if err := loadRecovery(v, saved, pvName); err != nil {
		return err
	}
	_, err = k.command(ctx, nil, "-n", k.namespace, "delete", "pvc", "nemo-"+kind, "--wait=true", "--ignore-not-found")
	return err
}

func loadRecovery(v *restoreVolume, saved map[string]any, pvName string) error {
	v.pvc = mapField(saved, "pvc")
	v.pv = mapField(saved, "pv")
	v.longhorn = mapField(saved, "longhorn")
	v.oldHandle = stringField(saved, "oldHandle")
	if len(v.pvc) == 0 || len(v.pv) == 0 || len(v.longhorn) == 0 || v.oldHandle == "" {
		return fmt.Errorf("pv %s has invalid recovery annotation", pvName)
	}
	return nil
}

func restoreVolumeName(namespace, kind, backup string) string {
	hash := sha256.Sum256([]byte(namespace + "\x00" + kind + "\x00" + backup))
	return fmt.Sprintf("nemo-restore-%s-%x", kind, hash[:16])
}

// recoverClaim rebuilds a missing claim's recovery state from the single retained PV that names it.
func (k *restoreKube) recoverClaim(ctx context.Context, kind, backup string) error {
	list, err := k.object(ctx, "get", "pv", "-o", "json")
	if err != nil {
		return err
	}
	items, ok := list["items"].([]any)
	if !ok {
		return fmt.Errorf("invalid pv list")
	}
	expected := restoreVolumeName(k.namespace, kind, backup)
	found, names, matches := retainedClaimPVs(items, k.namespace, kind, backup, expected)
	if len(names) == 0 || (len(names) > 1 && matches != 1) {
		return fmt.Errorf("claim nemo-%s has %d retained PV candidates: %s", kind, len(names), strings.Join(names, ", "))
	}
	annotation := stringField(mapField(mapField(found, "metadata"), "annotations"), restoreAnnotation)
	pvName := stringField(mapField(found, "metadata"), "name")
	if annotation == "" {
		return fmt.Errorf("retained pv %s lacks recovery annotation", pvName)
	}
	var saved map[string]any
	if err := json.Unmarshal([]byte(annotation), &saved); err != nil {
		return fmt.Errorf("invalid recovery annotation on pv %s: %w", pvName, err)
	}
	v := &restoreVolume{backup: backup}
	if err := loadRecovery(v, saved, pvName); err != nil {
		return err
	}
	k.volumes[kind] = v
	return nil
}

// retainedClaimPVs returns the first retained PV bound to this kind's claim, every such PV name,
// and how many of them are the exact expected volume for this backup.
func retainedClaimPVs(items []any, namespace, kind, backup, expected string) (map[string]any, []string, int) {
	var found map[string]any
	names := []string{}
	matches := 0
	for _, item := range items {
		pv, ok := item.(map[string]any)
		if !ok {
			continue
		}
		spec := mapField(pv, "spec")
		ref := mapField(spec, "claimRef")
		if stringField(ref, "namespace") != namespace || stringField(ref, "name") != "nemo-"+kind || stringField(spec, "persistentVolumeReclaimPolicy") != "Retain" {
			continue
		}
		name := stringField(mapField(pv, "metadata"), "name")
		names = append(names, name)
		if len(names) == 1 {
			found = pv
		}
		if name == expected && backupLabel(pv) == backup && stringField(mapField(spec, "csi"), "volumeHandle") == expected {
			matches++
			found = pv
		}
	}
	return found, names, matches
}
