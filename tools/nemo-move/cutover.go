package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"

	"github.com/RigelBuild/nebula/tools/nemo-move/internal/transfer"
)

type cutoverOperations interface {
	open(context.Context) error
	close(context.Context) error
	record(context.Context) (string, string, error)
	readPhase(context.Context) (string, error)
	writePhase(context.Context, string) error
	writeRecord(context.Context, string, string) error
	checkHome(context.Context, string) error
	stop(context.Context, string) error
	export(context.Context, string) error
	extract(context.Context, func() error) error
	verify(context.Context) error
	cleanup(context.Context, string) error
}

type cutoverDeps struct {
	ops   cutoverOperations
	newID func() (string, error)
	fault func(string) error
}

// cutoverArgs holds the parsed and validated cutover flags.
type cutoverArgs struct {
	kubeconfig string
	mac        string
	macBinary  string
	resume     string
	source     transfer.Options
	jobs       launchdLabels
}

func cutover(ctx context.Context, args []string, deps cutoverDeps, stdout, stderr io.Writer) (result error) {
	a, err := parseCutoverArgs(args, stderr)
	if err != nil {
		return err
	}
	if deps.ops == nil {
		deps.ops = &productionCutover{ctl: controlPath{run: kubectlRun(a.kubeconfig)}, macBinary: a.macBinary, source: a.source, jobs: a.jobs, stderr: stderr}
	}
	if deps.newID == nil {
		deps.newID = newCutoverID
	}
	ops := deps.ops
	if p, ok := ops.(*productionCutover); ok {
		if err := p.prepareArchiveSpool(); err != nil {
			return fmt.Errorf("prepare operator archive spool: %w", err)
		}
		defer func() { result = errors.Join(result, p.removeArchive()) }()
	}
	if err := ops.open(ctx); err != nil {
		return fmt.Errorf("open maintenance path: %w", err)
	}
	id, state, err := ops.record(ctx)
	if err != nil {
		return errors.Join(fmt.Errorf("read cutover record: %w", err), ops.close(ctx))
	}
	if state == "committing" {
		return cutoverResume(ctx, deps, a, id)
	}
	return cutoverForward(ctx, deps, a)
}

// parseCutoverArgs parses the cutover flags and validates the required ones.
func parseCutoverArgs(args []string, stderr io.Writer) (cutoverArgs, error) {
	flags := flag.NewFlagSet("cutover", flag.ContinueOnError)
	flags.SetOutput(stderr)
	kubeconfig := flags.String("kubeconfig", "", "admin kubeconfig")
	mac := flags.String("mac", "", "source host")
	macBinary := flags.String("mac-binary", "", "macOS nemo-move binary")
	resume := flags.String("resume", "", "committing run ID")
	source := sourceFlags(flags)
	var jobs launchdLabels
	flags.Var(&jobs, "launchd-label", "launchd job to stop as <label>:<gui|system> (required, repeatable)")
	if err := flags.Parse(args); err != nil {
		return cutoverArgs{}, err
	}
	if flags.NArg() != 0 || *kubeconfig == "" || *mac == "" || *macBinary == "" || len(jobs) == 0 {
		return cutoverArgs{}, errors.New("cutover requires --kubeconfig, --mac, --mac-binary, --home-root, --ssh-user and --launchd-label")
	}
	opts, err := source.check("cutover", *mac)
	if err != nil {
		return cutoverArgs{}, err
	}
	return cutoverArgs{kubeconfig: *kubeconfig, mac: *mac, macBinary: *macBinary, resume: *resume, source: opts, jobs: jobs}, nil
}

// cutoverResume finishes a cutover whose record is already committing, after an operator passes its run ID.
func cutoverResume(ctx context.Context, deps cutoverDeps, a cutoverArgs, id string) error {
	ops := deps.ops
	if a.resume == "" || a.resume != id {
		return errors.Join(errors.New("committing cutover requires matching --resume"), ops.close(ctx))
	}
	value, err := ops.readPhase(ctx)
	if err != nil {
		return fmt.Errorf("read phase: %w", err)
	}
	if value != "owner" {
		if err := cutoverCommitOwner(ctx, deps); err != nil {
			return err
		}
	}
	if err := ops.writeRecord(ctx, id, "committed"); err != nil {
		return fmt.Errorf("write committed record: %w", err)
	}
	return ops.close(ctx)
}

// cutoverForward runs a fresh cutover: check the source, stop it, export, extract, verify, then commit.
func cutoverForward(ctx context.Context, deps cutoverDeps, a cutoverArgs) error {
	ops := deps.ops
	if a.resume != "" {
		return errors.Join(errors.New("--resume requires a committing record"), ops.close(ctx))
	}
	value, err := ops.readPhase(ctx)
	if err != nil {
		return fmt.Errorf("read phase: %w", err)
	}
	if value == "owner" {
		return errors.Join(errors.New("phase already owner"), ops.close(ctx))
	}
	if err := ops.checkHome(ctx, a.mac); err != nil {
		return errors.Join(fmt.Errorf("check source home: %w", err), ops.close(ctx))
	}
	if err := ops.stop(ctx, a.mac); err != nil {
		return fmt.Errorf("stop mac: %w", err)
	}
	if err := ops.export(ctx, a.mac); err != nil {
		return fmt.Errorf("export mac: %w", err)
	}
	id, err := deps.newID()
	if err != nil {
		return fmt.Errorf("generate cutover run ID: %w", err)
	}
	if err := stageCutover(ctx, deps, id); err != nil {
		return err
	}
	if err := ops.extract(ctx, func() error { return cutoverFault(deps, "mid-extract") }); err != nil {
		return fmt.Errorf("extract: %w", err)
	}
	if err := ops.verify(ctx); err != nil {
		return fmt.Errorf("verify: %w", err)
	}
	if err := cutoverFault(deps, "after-verify-before-commit"); err != nil {
		return err
	}
	if err := ops.writeRecord(ctx, id, "committing"); err != nil {
		return fmt.Errorf("write committing record: %w", err)
	}
	if err := cutoverCommitOwner(ctx, deps); err != nil {
		return err
	}
	if err := ops.writeRecord(ctx, id, "committed"); err != nil {
		return fmt.Errorf("write committed record: %w", err)
	}
	if err := ops.cleanup(ctx, a.mac); err != nil {
		return fmt.Errorf("clean staging: %w", err)
	}
	return ops.close(ctx)
}

// stageCutover records the started run, blocks the phase, and confirms both before extract may run.
func stageCutover(ctx context.Context, deps cutoverDeps, id string) error {
	ops := deps.ops
	if err := ops.writeRecord(ctx, id, "started"); err != nil {
		return fmt.Errorf("write started record: %w", err)
	}
	if err := ops.writePhase(ctx, "blocked"); err != nil {
		return fmt.Errorf("write blocked phase: %w", err)
	}
	if err := cutoverFault(deps, "before-extract"); err != nil {
		return err
	}
	recordID, recordState, err := ops.record(ctx)
	if err != nil {
		return fmt.Errorf("read cutover record before extract: %w", err)
	}
	phase, err := ops.readPhase(ctx)
	if err != nil {
		return fmt.Errorf("read phase before extract: %w", err)
	}
	if recordID != id || recordState != "started" || phase != "blocked" {
		return errors.New("extract requires matching started record and blocked phase")
	}
	return nil
}

func cutoverFault(deps cutoverDeps, point string) error {
	if deps.fault != nil {
		return deps.fault(point)
	}
	return nil
}

func cutoverCommitOwner(ctx context.Context, deps cutoverDeps) error {
	writeErr := deps.ops.writePhase(ctx, "owner")
	ackErr := cutoverFault(deps, "after-phase-write-before-ack")
	value, readErr := deps.ops.readPhase(ctx)
	if readErr != nil {
		return fmt.Errorf("read owner phase: %w", errors.Join(writeErr, ackErr, readErr))
	}
	if value != "owner" {
		return fmt.Errorf("phase read back as %q: %w", value, errors.Join(writeErr, ackErr, errors.New("owner not confirmed")))
	}
	return nil
}
