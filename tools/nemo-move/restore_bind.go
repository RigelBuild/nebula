package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
)

// cleanRestoreMetadata reduces an object's metadata to the fields a fresh create accepts.
func cleanRestoreMetadata(obj map[string]any, name, namespace string) {
	old := mapField(obj, "metadata")
	meta := map[string]any{"name": name}
	if namespace != "" {
		meta["namespace"] = namespace
	}
	if labels := old["labels"]; labels != nil {
		meta["labels"] = labels
	}
	if annotations, ok := old["annotations"].(map[string]any); ok {
		delete(annotations, "pv.kubernetes.io/bind-completed")
		delete(annotations, "pv.kubernetes.io/bound-by-controller")
		delete(annotations, "volume.kubernetes.io/selected-node")
		meta["annotations"] = annotations
	}
	obj["metadata"] = meta
	delete(obj, "status")
}

// bindClaims recreates both claims on their restored volumes, waiting for each to bind.
func (k *restoreKube) bindClaims(ctx context.Context, _, _ string) error {
	for _, kind := range []string{"data", "control"} {
		v := k.volumes[kind]
		if v.reused {
			if err := k.waitClaimBound(ctx, kind); err != nil {
				return err
			}
			continue
		}
		if err := k.bindFreshClaim(ctx, kind, v); err != nil {
			return err
		}
	}
	return nil
}

// waitClaimBound blocks until the claim reaches Bound.
func (k *restoreKube) waitClaimBound(ctx context.Context, kind string) error {
	_, err := k.command(ctx, nil, "-n", k.namespace, "wait", "--for=jsonpath={.status.phase}=Bound", "pvc/nemo-"+kind, "--timeout=10m")
	return err
}

// bindFreshClaim rewrites a captured PV and claim onto the restored volume, creates them, and waits for Bound.
func (k *restoreKube) bindFreshClaim(ctx context.Context, kind string, v *restoreVolume) error {
	snapshot, err := json.Marshal(map[string]any{"pvc": v.pvc, "pv": v.pv, "longhorn": v.longhorn, "oldHandle": v.oldHandle})
	if err != nil {
		return err
	}
	rewriteRestoredPV(v, snapshot, k.namespace, kind)
	if err := k.ensureRestoredPV(ctx, kind, v); err != nil {
		return err
	}
	if err := k.create(ctx, v.pvc); err != nil {
		return err
	}
	return k.waitClaimBound(ctx, kind)
}

// rewriteRestoredPV points a captured PV and claim at the restored volume and stores the recovery snapshot.
func rewriteRestoredPV(v *restoreVolume, snapshot []byte, namespace, kind string) {
	pvSpec := mapField(v.pv, "spec")
	pvcSpec := mapField(v.pvc, "spec")
	cleanRestoreMetadata(v.pv, v.name, "")
	cleanRestoreMetadata(v.pvc, "nemo-"+kind, namespace)
	setMetadataEntry(v.pv, "annotations", restoreAnnotation, string(snapshot))
	setMetadataEntry(v.pv, "labels", "nemo-move/backup", v.backup)
	setMetadataEntry(v.pvc, "labels", "nemo-move/backup", v.backup)
	pvSpec["persistentVolumeReclaimPolicy"] = "Retain"
	pvSpec["claimRef"] = map[string]any{"apiVersion": "v1", "kind": "PersistentVolumeClaim", "name": "nemo-" + kind, "namespace": namespace}
	mapField(pvSpec, "csi")["volumeHandle"] = v.name
	pvcSpec["volumeName"] = v.name
	delete(pvcSpec, "dataSource")
	delete(pvcSpec, "dataSourceRef")
}

// ensureRestoredPV creates the restored PV, or checks that an existing one belongs to this restore.
func (k *restoreKube) ensureRestoredPV(ctx context.Context, kind string, v *restoreVolume) error {
	out, err := k.command(ctx, nil, "get", "pv", v.name, "--ignore-not-found", "-o", "json")
	if err != nil {
		return err
	}
	if len(bytes.TrimSpace(out)) == 0 {
		return k.create(ctx, v.pv)
	}
	var existing map[string]any
	if err := json.Unmarshal(out, &existing); err != nil {
		return err
	}
	spec := mapField(existing, "spec")
	ref := mapField(spec, "claimRef")
	if stringField(mapField(spec, "csi"), "volumeHandle") != v.name || stringField(ref, "namespace") != k.namespace || stringField(ref, "name") != "nemo-"+kind || backupLabel(existing) != v.backup {
		return fmt.Errorf("restore pv %s identity mismatch", v.name)
	}
	return nil
}
