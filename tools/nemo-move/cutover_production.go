package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec" //nolint:depguard // Resolves the SSH executable.

	"github.com/RigelBuild/nebula/tools/nemo-move/internal/layout"
	"github.com/RigelBuild/nebula/tools/nemo-move/internal/transfer"
)

type productionCutover struct {
	macBinary  string
	source     transfer.Options
	jobs       []launchdJob
	archiveDir string
	ctl        controlPath
	stderr     io.Writer
	archive    *os.File
	manifest   []byte
}

func newCutoverID() (string, error) {
	var id [16]byte
	if _, err := rand.Read(id[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(id[:]), nil
}

func (p *productionCutover) open(ctx context.Context) error {
	return p.ctl.open(ctx)
}

func (p *productionCutover) close(ctx context.Context) error {
	return p.ctl.close(ctx)
}

func (p *productionCutover) maint(ctx context.Context, args ...string) ([]byte, error) {
	return p.ctl.maint(ctx, nil, args...)
}

func (p *productionCutover) record(ctx context.Context) (string, string, error) {
	data, err := p.maint(ctx, "cutover-read")
	if err != nil || len(data) == 0 {
		return "", "", err
	}
	var record struct {
		RunID string `json:"runID"`
		State string `json:"state"`
	}
	if err := json.Unmarshal(data, &record); err != nil {
		return "", "", err
	}
	return record.RunID, record.State, nil
}

func (p *productionCutover) readPhase(ctx context.Context) (string, error) {
	data, err := p.maint(ctx, "phase-read")
	return string(data), err
}

func (p *productionCutover) writePhase(ctx context.Context, value string) error {
	_, err := p.maint(ctx, "phase-write", value)
	return err
}

func (p *productionCutover) writeRecord(ctx context.Context, id, state string) error {
	_, err := p.maint(ctx, "cutover-write", id, state)
	return err
}

func (p *productionCutover) checkHome(ctx context.Context, target string) error {
	ssh, err := resolveSSHPath("", exec.LookPath)
	if err != nil {
		return err
	}
	return transfer.CheckSourceHome(ctx, p.source, target, ssh, transfer.SSHRemote())
}

func (p *productionCutover) stop(ctx context.Context, target string) error {
	ssh, err := resolveSSHPath("", exec.LookPath)
	if err != nil {
		return err
	}
	return stopMac(ctx, target, ssh, macStopConfig{home: p.source.SourceHome, jobs: p.jobs, processes: p.source.Layout.Processes}, sshRunner)
}

func (p *productionCutover) prepareArchiveSpool() error {
	directory, err := os.MkdirTemp("", "nemo-move-cutover-*")
	if err != nil {
		return fmt.Errorf("create per-run operator spool: %w", err)
	}
	if err := os.Chmod(directory, 0o700); err != nil {
		return errors.Join(fmt.Errorf("secure per-run operator spool: %w", err), os.RemoveAll(directory))
	}
	p.archiveDir = directory
	return nil
}

func (p *productionCutover) export(ctx context.Context, target string) error {
	archive, err := os.CreateTemp(p.archiveDir, "nemo-cutover-*.tar")
	if err != nil {
		return err
	}
	p.archive = archive
	ssh, err := resolveSSHPath("", exec.LookPath)
	if err != nil {
		return err
	}
	return transfer.ExportToSpool(ctx, p.source, target, ssh, p.macBinary, p.archiveDir, transfer.SSHRemote(), archive, p.stderr)
}

func (p *productionCutover) removeArchive() error {
	var cleanupErr error
	if p.archive != nil {
		cleanupErr = errors.Join(p.archive.Close(), os.Remove(p.archive.Name()))
	}
	if p.archiveDir != "" {
		cleanupErr = errors.Join(cleanupErr, os.RemoveAll(p.archiveDir))
	}
	return cleanupErr
}

func (p *productionCutover) extract(ctx context.Context, fault func() error) error {
	if err := fault(); err != nil {
		return err
	}
	if _, err := p.archive.Seek(0, io.SeekStart); err != nil {
		return err
	}
	layoutJSON, err := p.source.Layout.JSON()
	if err != nil {
		return err
	}
	manifest, err := p.ctl.execIn(ctx, p.archive, "nemo-move", "maint-side", "extract", p.source.SourceHome, layoutJSON)
	if err != nil {
		return err
	}
	p.manifest = manifest
	return nil
}

func (p *productionCutover) verify(ctx context.Context) error {
	layoutJSON, err := p.source.Layout.JSON()
	if err != nil {
		return err
	}
	_, err = p.ctl.execIn(ctx, bytes.NewReader(p.manifest), "nemo-move", "verify-stream", layoutJSON)
	return err
}

// cleanupStagingScript removes the Mac staging tree after a committed cutover.
// Its arguments are the source home, then the staging path. It refuses a
// symlinked home, state parent, or staging path before it removes anything,
// and it never follows a symlink into another tree.
const cleanupStagingScript = `set -eu
home=$1
base=$2
for dir in "$home" "$home/.local" "$home/.local/state"; do
  if [ -L "$dir" ]; then echo "refusing symlinked directory $dir" >&2; exit 1; fi
done
if [ -L "$base" ]; then echo "refusing symlinked staging $base" >&2; exit 1; fi
/bin/rm -rf "$base"
`

func (p *productionCutover) cleanup(ctx context.Context, target string) error {
	ssh, err := resolveSSHPath("", exec.LookPath)
	if err != nil {
		return err
	}
	staging := p.source.SourceHome + "/" + layout.StagingDir
	command := "/bin/sh -c " + transfer.ShellQuote(cleanupStagingScript) + " sh " + transfer.ShellQuote(p.source.SourceHome) + " " + transfer.ShellQuote(staging)
	_, err = sshRunner(ctx, ssh, "-o", "BatchMode=yes", target, command)
	return err
}
