package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"flag"
	"fmt"
	"io"
	"strings"

	"github.com/RigelBuild/nebula/tools/nemo-move/internal/phase"
)

type restoreBackend interface {
	deleteNode(context.Context, string) error
	scale(context.Context, int) error
	retainDeleteClaims(context.Context, string, string) error
	restoreBackup(context.Context, string, string) (string, error)
	waitRestored(context.Context, string) error
	bindClaims(context.Context, string, string) error
	open(context.Context) error
	writePhase(context.Context, phase.Value) error
	readPhase(context.Context) (phase.Value, error)
	writeRecord(context.Context, phase.RestorePrepareRecord) error
	readRecord(context.Context) (phase.RestorePrepareRecord, error)
	clearReplicasAnnotation(context.Context) error
	close(context.Context) error
}

type restoreDeps struct {
	backend func(string) restoreBackend
	nonce   func() (string, error)
	fault   func(string) error
}

// restoreArgs holds the validated restore flags.
type restoreArgs struct {
	kubeconfig string
	node       string
	data       string
	control    string
	nonce      string
	commit     bool
}

// RunRestore prepares or commits a restore using the supplied kubeconfig.
func RunRestore(ctx context.Context, args []string, stdout io.Writer) error {
	return restore(ctx, args, restoreDeps{backend: func(config string) restoreBackend {
		return &restoreKube{config: config, volumes: map[string]*restoreVolume{}}
	}, nonce: restoreNonce}, stdout)
}

func restore(ctx context.Context, args []string, deps restoreDeps, stdout io.Writer) error {
	a, err := parseRestoreArgs(args)
	if err != nil {
		return err
	}
	b := deps.backend(a.kubeconfig)
	if a.commit {
		return commitRestore(ctx, b, a)
	}
	return prepareRestore(ctx, b, deps, a, stdout)
}

func parseRestoreArgs(args []string) (restoreArgs, error) {
	flags := flag.NewFlagSet("restore", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	kubeconfig := flags.String("kubeconfig", "", "")
	node := flags.String("node-confirmed-off", "", "")
	data := flags.String("backup-data", "", "")
	control := flags.String("backup-control", "", "")
	nonce := flags.String("nonce", "", "")
	commit := flags.Bool("commit", false, "")
	if err := flags.Parse(args); err != nil {
		return restoreArgs{}, fmt.Errorf("parse restore flags: %w", err)
	}
	a := restoreArgs{kubeconfig: *kubeconfig, node: *node, data: *data, control: *control, nonce: *nonce, commit: *commit}
	if flags.NArg() != 0 || a.kubeconfig == "" || a.data == "" || a.control == "" || (a.commit && (a.nonce == "" || a.node != "")) || (!a.commit && (a.node == "" || a.nonce != "")) {
		return restoreArgs{}, fmt.Errorf("invalid restore arguments")
	}
	if !isDNS1123Label(a.data) || !isDNS1123Label(a.control) {
		return restoreArgs{}, fmt.Errorf("backup names must be DNS-1123 labels")
	}
	if !a.commit && !isDNS1123Subdomain(a.node) {
		return restoreArgs{}, fmt.Errorf("node-confirmed-off must be a DNS-1123 subdomain")
	}
	return a, nil
}

// commitRestore checks the prepare record, takes ownership, and scales nemo back up.
func commitRestore(ctx context.Context, b restoreBackend, a restoreArgs) error {
	record, err := b.readRecord(ctx)
	if err != nil {
		return fmt.Errorf("read prepare record: %w", err)
	}
	if record.BackupData != a.data || record.BackupControl != a.control || record.Nonce != a.nonce {
		return fmt.Errorf("restore prepare record does not match")
	}
	writeErr := b.writePhase(ctx, phase.Owner)
	value, readErr := b.readPhase(ctx)
	if readErr != nil {
		return fmt.Errorf("read owner after write: %w", readErr)
	}
	if value != phase.Owner {
		return fmt.Errorf("owner not verified after write: %v", writeErr)
	}
	if err := b.close(ctx); err != nil {
		return fmt.Errorf("close control path: %w", err)
	}
	if err := b.clearReplicasAnnotation(ctx); err != nil {
		return fmt.Errorf("clear stale replicas annotation: %w", err)
	}
	if err := b.scale(ctx, 1); err != nil {
		return fmt.Errorf("scale nemo: %w", err)
	}
	return nil
}

// prepareRestore restores both backups and publishes the prepare record for the commit step.
func prepareRestore(ctx context.Context, b restoreBackend, deps restoreDeps, a restoreArgs, stdout io.Writer) error {
	dataTime, controlTime, err := stageClaims(ctx, b, deps, a)
	if err != nil {
		return err
	}
	n, err := activateRestore(ctx, b, deps, a)
	if err != nil {
		return err
	}
	if _, err := fmt.Fprintf(stdout, "data backup: %s\ncontrol backup: %s\nnonce: %s\n", dataTime, controlTime, n); err != nil {
		return fmt.Errorf("write restore output: %w", err)
	}
	return nil
}

// stageClaims detaches the node, scales nemo down, retains the claims, and restores both backups.
func stageClaims(ctx context.Context, b restoreBackend, deps restoreDeps, a restoreArgs) (string, string, error) {
	if err := b.deleteNode(ctx, a.node); err != nil {
		return "", "", fmt.Errorf("delete confirmed-off node: %w", err)
	}
	if err := b.scale(ctx, 0); err != nil {
		return "", "", fmt.Errorf("scale nemo to zero: %w", err)
	}
	if err := b.retainDeleteClaims(ctx, a.data, a.control); err != nil {
		return "", "", fmt.Errorf("retain volumes and delete claims: %w", err)
	}
	dataTime, err := restoreClaim(ctx, b, "data", a.data)
	if err != nil {
		return "", "", err
	}
	if deps.fault != nil {
		if err := deps.fault("mid-restore"); err != nil {
			return "", "", err
		}
	}
	controlTime, err := restoreClaim(ctx, b, "control", a.control)
	if err != nil {
		return "", "", err
	}
	return dataTime, controlTime, nil
}

// restoreClaim restores one claim's backup volume and waits until it is detached.
func restoreClaim(ctx context.Context, b restoreBackend, kind, backup string) (string, error) {
	timestamp, err := b.restoreBackup(ctx, kind, backup)
	if err != nil {
		return "", fmt.Errorf("restore %s: %w", kind, err)
	}
	if err := b.waitRestored(ctx, kind); err != nil {
		return "", fmt.Errorf("wait for %s restore: %w", kind, err)
	}
	return timestamp, nil
}

// activateRestore binds the restored claims, opens the control path, blocks the phase, and publishes the prepare record.
func activateRestore(ctx context.Context, b restoreBackend, deps restoreDeps, a restoreArgs) (string, error) {
	if err := b.bindClaims(ctx, a.data, a.control); err != nil {
		return "", fmt.Errorf("bind claims: %w", err)
	}
	if err := b.open(ctx); err != nil {
		return "", fmt.Errorf("open control path: %w", err)
	}
	if err := b.writePhase(ctx, phase.Blocked); err != nil {
		return "", fmt.Errorf("block restored phase: %w", err)
	}
	n, err := deps.nonce()
	if err != nil {
		return "", fmt.Errorf("generate nonce: %w", err)
	}
	record := phase.RestorePrepareRecord{BackupData: a.data, BackupControl: a.control, Nonce: n}
	if err := publishPrepareRecord(ctx, b, record); err != nil {
		return "", err
	}
	return n, nil
}

// publishPrepareRecord writes the prepare record, reads it back, and closes the control path.
func publishPrepareRecord(ctx context.Context, b restoreBackend, record phase.RestorePrepareRecord) error {
	if err := b.writeRecord(ctx, record); err != nil {
		return fmt.Errorf("write prepare record: %w", err)
	}
	got, err := b.readRecord(ctx)
	if err != nil {
		return fmt.Errorf("read prepare record: %w", err)
	}
	if got != record {
		return fmt.Errorf("prepare record readback mismatch")
	}
	if err := b.close(ctx); err != nil {
		return fmt.Errorf("close control path: %w", err)
	}
	return nil
}

func restoreNonce() (string, error) {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(b[:]), nil
}

func isDNS1123Label(value string) bool {
	if len(value) == 0 || len(value) > 63 || !isDNS1123Alphanumeric(value[0]) || !isDNS1123Alphanumeric(value[len(value)-1]) {
		return false
	}
	for i := 1; i < len(value)-1; i++ {
		if !isDNS1123Alphanumeric(value[i]) && value[i] != '-' {
			return false
		}
	}
	return true
}

func isDNS1123Subdomain(value string) bool {
	if len(value) == 0 || len(value) > 253 {
		return false
	}
	for _, part := range strings.Split(value, ".") {
		if !isDNS1123Label(part) {
			return false
		}
	}
	return true
}

func isDNS1123Alphanumeric(char byte) bool {
	return char >= 'a' && char <= 'z' || char >= '0' && char <= '9'
}
