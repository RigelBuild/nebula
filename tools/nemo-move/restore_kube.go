package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"

	"github.com/RigelBuild/nebula/tools/nemo-move/internal/phase"
)

const restoreAnnotation = "nemo-move/recovery"

type restoreVolume struct {
	longhorn  map[string]any
	pvc       map[string]any
	pv        map[string]any
	oldHandle string
	backup    string
	reused    bool
	name      string
}

type restoreKube struct {
	config, namespace string
	volumes           map[string]*restoreVolume
	run               func(context.Context, []byte, ...string) ([]byte, error)
	control           *controlPath
}

func (k *restoreKube) command(ctx context.Context, input []byte, args ...string) ([]byte, error) {
	if k.run != nil {
		return k.run(ctx, input, args...)
	}
	var stdin io.Reader
	if input != nil {
		stdin = bytes.NewReader(input)
	}
	return kubectlRun(k.config)(ctx, stdin, args...)
}

// controlRun adapts command to the kubeRun the control path uses.
func (k *restoreKube) controlRun() kubeRun {
	return func(ctx context.Context, input io.Reader, args ...string) ([]byte, error) {
		var data []byte
		if input != nil {
			var err error
			if data, err = io.ReadAll(input); err != nil {
				return nil, err
			}
		}
		return k.command(ctx, data, args...)
	}
}

// ctl returns the restore's control path, created on first use.
func (k *restoreKube) ctl() *controlPath {
	if k.control == nil {
		k.control = &controlPath{run: k.controlRun(), namespace: k.namespace}
	}
	return k.control
}

func (k *restoreKube) object(ctx context.Context, args ...string) (map[string]any, error) {
	out, err := k.command(ctx, nil, args...)
	if err != nil {
		return nil, err
	}
	var obj map[string]any
	if err := json.Unmarshal(out, &obj); err != nil {
		return nil, fmt.Errorf("decode kubernetes object: %w", err)
	}
	return obj, nil
}

func mapField(m map[string]any, key string) map[string]any {
	v, _ := m[key].(map[string]any)
	return v
}

func stringField(m map[string]any, key string) string {
	v, _ := m[key].(string)
	return v
}

// setMetadataEntry sets one entry of obj's metadata map, creating that map when missing.
func setMetadataEntry(obj map[string]any, field, key string, value any) {
	entries := mapField(mapField(obj, "metadata"), field)
	if entries == nil {
		entries = map[string]any{}
		mapField(obj, "metadata")[field] = entries
	}
	entries[key] = value
}

func (k *restoreKube) discover(ctx context.Context) error {
	if k.namespace != "" {
		return nil
	}
	ns, err := discoverNamespace(ctx, k.controlRun())
	if err != nil {
		return err
	}
	k.namespace = ns
	return nil
}

func (k *restoreKube) deleteNode(ctx context.Context, node string) error {
	_, err := k.command(ctx, nil, "delete", "node", node, "--ignore-not-found")
	return err
}

func (k *restoreKube) scale(ctx context.Context, n int) error {
	if err := k.discover(ctx); err != nil {
		return err
	}
	_, err := k.command(ctx, nil, "-n", k.namespace, "scale", "statefulset/nemo", fmt.Sprintf("--replicas=%d", n))
	return err
}

func (k *restoreKube) clearReplicasAnnotation(ctx context.Context) error {
	if err := k.discover(ctx); err != nil {
		return err
	}
	sts, err := k.ctl().statefulSet(ctx)
	if err != nil {
		return err
	}
	if _, ok := sts.annotations[replicasAnnotation]; !ok {
		return nil
	}
	_, err = k.command(ctx, nil, "-n", k.namespace, "annotate", "statefulset", "nemo", replicasAnnotation+"-")
	return err
}

func (k *restoreKube) create(ctx context.Context, obj map[string]any) error {
	data, err := json.Marshal(obj)
	if err != nil {
		return err
	}
	_, err = k.command(ctx, data, "create", "-f", "-")
	return err
}

func (k *restoreKube) maintenance(ctx context.Context, args ...string) ([]byte, error) {
	return k.ctl().maint(ctx, nil, args...)
}

func (k *restoreKube) writePhase(ctx context.Context, p phase.Value) error {
	_, err := k.maintenance(ctx, "phase-write", string(p))
	return err
}

func (k *restoreKube) readPhase(ctx context.Context) (phase.Value, error) {
	out, err := k.maintenance(ctx, "phase-read")
	return phase.Value(out), err
}

func (k *restoreKube) writeRecord(ctx context.Context, r phase.RestorePrepareRecord) error {
	_, err := k.maintenance(ctx, "restore-write", r.BackupData, r.BackupControl, r.Nonce)
	return err
}

func (k *restoreKube) readRecord(ctx context.Context) (phase.RestorePrepareRecord, error) {
	var r phase.RestorePrepareRecord
	if err := k.discover(ctx); err != nil {
		return r, err
	}
	pod, err := k.command(ctx, nil, "-n", k.namespace, "get", "pod", "nemo-move-maint", "--ignore-not-found", "-o", "name")
	if err != nil {
		return r, err
	}
	if len(bytes.TrimSpace(pod)) == 0 {
		sts, err := k.object(ctx, "-n", k.namespace, "get", "statefulset", "nemo", "-o", "json")
		if err != nil {
			return r, err
		}
		replicas, ok := mapField(sts, "spec")["replicas"].(float64)
		if !ok || replicas != 0 {
			return r, fmt.Errorf("nemo must be scaled to zero before reading restore record")
		}
		old, err := k.command(ctx, nil, "-n", k.namespace, "get", "pod", "nemo-0", "--ignore-not-found", "-o", "name")
		if err != nil {
			return r, err
		}
		if len(bytes.TrimSpace(old)) != 0 {
			return r, fmt.Errorf("nemo-0 must be gone before reading restore record")
		}
		if err := k.ctl().ensurePod(ctx); err != nil {
			return r, err
		}
	}
	out, err := k.maintenance(ctx, "restore-read")
	if err != nil {
		return r, err
	}
	err = json.Unmarshal(out, &r)
	return r, err
}

func (k *restoreKube) open(ctx context.Context) error {
	if err := k.discover(ctx); err != nil {
		return err
	}
	return k.ctl().stop(ctx)
}

func (k *restoreKube) close(ctx context.Context) error {
	return k.ctl().close(ctx)
}
