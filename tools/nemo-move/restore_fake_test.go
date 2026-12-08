package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

// restoreCommandFake is an in-memory kube for the claim and volume restore paths.
type restoreCommandFake struct {
	objects       map[string]map[string]any
	fail          string
	volumeCreates map[string]int
}

func newRestoreCommandFake() *restoreCommandFake {
	f := &restoreCommandFake{objects: map[string]map[string]any{}, volumeCreates: map[string]int{}}
	for _, kind := range []string{"data", "control"} {
		old := "old-" + kind
		f.objects["pvc/nemo-"+kind] = map[string]any{"kind": "PersistentVolumeClaim", "metadata": map[string]any{"name": "nemo-" + kind, "namespace": "nemo"}, "spec": map[string]any{"volumeName": old}}
		f.objects["pv/"+old] = map[string]any{"kind": "PersistentVolume", "metadata": map[string]any{"name": old}, "spec": map[string]any{"persistentVolumeReclaimPolicy": "Delete", "claimRef": map[string]any{"namespace": "nemo", "name": "nemo-" + kind}, "csi": map[string]any{"driver": "driver.longhorn.io", "volumeHandle": old}}}
		f.objects["volume/"+old] = map[string]any{"spec": map[string]any{"numberOfReplicas": float64(1)}}
		f.objects["backup/backup-"+kind] = map[string]any{"status": map[string]any{"state": "Completed", "url": "s3://" + kind, "volumeSize": "1024", "backupCreatedAt": "time", "volumeName": old}}
	}
	return f
}

func (f *restoreCommandFake) run(_ context.Context, input []byte, args ...string) ([]byte, error) {
	call := strings.Join(args, " ")
	if strings.Contains(call, "delete pod") || strings.Contains(call, "wait --for=") {
		return nil, nil
	}
	if strings.Contains(call, "get pv -o json") {
		return f.listPVs()
	}
	if out, ok, err := f.getObject(call); ok {
		return out, err
	}
	return f.mutate(call, args, input)
}

// listPVs returns every PV in the fake as one list.
func (f *restoreCommandFake) listPVs() ([]byte, error) {
	items := []any{}
	for key, obj := range f.objects {
		if strings.HasPrefix(key, "pv/") {
			items = append(items, obj)
		}
	}
	return json.Marshal(map[string]any{"items": items})
}

// getObject answers a "get <kind> <name>" command. ok reports whether call was a get command.
func (f *restoreCommandFake) getObject(call string) ([]byte, bool, error) {
	for _, typ := range []struct{ command, prefix string }{{"get pvc ", "pvc/"}, {"get pv ", "pv/"}, {"get volumes.longhorn.io ", "volume/"}, {"get backups.longhorn.io ", "backup/"}} {
		i := strings.Index(call, typ.command)
		if i < 0 {
			continue
		}
		name := strings.Fields(call[i+len(typ.command):])[0]
		obj := f.objects[typ.prefix+name]
		if typ.prefix == "volume/" && obj != nil && !strings.Contains(call, "--ignore-not-found") {
			point := "complete-" + strings.TrimPrefix(stringField(mapField(mapField(obj, "metadata"), "labels"), "nemo-move/backup"), "backup-")
			if point == f.fail {
				f.fail = ""
				return nil, true, errors.New("interrupted after " + point)
			}
		}
		if obj == nil {
			if strings.Contains(call, "--ignore-not-found") {
				return nil, true, nil
			}
			return nil, true, fmt.Errorf("missing %s", name)
		}
		out, err := json.Marshal(obj)
		return out, true, err
	}
	return nil, false, nil
}

// mutate applies a patch, delete, or create command and fires the injected crash point, if any.
func (f *restoreCommandFake) mutate(call string, args []string, input []byte) ([]byte, error) {
	point := ""
	switch {
	case strings.HasPrefix(call, "patch pv "):
		p, err := f.patchPV(args)
		if err != nil {
			return nil, err
		}
		point = p
	case strings.Contains(call, "delete pvc "):
		name := args[4]
		delete(f.objects, "pvc/"+name)
		point = "delete-" + strings.TrimPrefix(name, "nemo-")
	case call == "create -f -":
		p, err := f.createObject(input)
		if err != nil {
			return nil, err
		}
		point = p
	default:
		return nil, fmt.Errorf("unexpected command %s", call)
	}
	if point == f.fail {
		f.fail = ""
		return nil, errors.New("interrupted after " + point)
	}
	return nil, nil
}

// patchPV applies a merge patch to a fake PV and returns its crash point name.
func (f *restoreCommandFake) patchPV(args []string) (string, error) {
	name := args[2]
	var patch map[string]any
	if err := json.Unmarshal([]byte(args[len(args)-1]), &patch); err != nil {
		return "", err
	}
	obj := f.objects["pv/"+name]
	mapField(obj, "metadata")["annotations"] = mapField(mapField(patch, "metadata"), "annotations")
	mapField(obj, "spec")["persistentVolumeReclaimPolicy"] = "Retain"
	return "patch-" + strings.TrimPrefix(name, "old-"), nil
}

// createObject stores a created Volume, PV, or PVC in the fake and returns its crash point name.
func (f *restoreCommandFake) createObject(input []byte) (string, error) {
	var obj map[string]any
	if err := json.Unmarshal(input, &obj); err != nil {
		return "", err
	}
	name := stringField(mapField(obj, "metadata"), "name")
	switch stringField(obj, "kind") {
	case "Volume":
		f.volumeCreates[name]++
		obj["status"] = map[string]any{"state": "detached", "restoreRequired": false}
		f.objects["volume/"+name] = obj
		return "volume-" + strings.TrimPrefix(stringField(mapField(mapField(obj, "metadata"), "labels"), "nemo-move/backup"), "backup-"), nil
	case "PersistentVolume":
		f.objects["pv/"+name] = obj
		return "pv-" + strings.TrimPrefix(stringField(mapField(mapField(obj, "spec"), "claimRef"), "name"), "nemo-"), nil
	case "PersistentVolumeClaim":
		obj["status"] = map[string]any{"phase": "Bound"}
		f.objects["pvc/"+name] = obj
		return "pvc-" + strings.TrimPrefix(name, "nemo-"), nil
	default:
		return "", fmt.Errorf("unexpected kind")
	}
}
