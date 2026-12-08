package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"

	"github.com/RigelBuild/nebula/tools/nemo-move/internal/layout"
	"github.com/RigelBuild/nebula/tools/nemo-move/internal/phase"
	"github.com/RigelBuild/nebula/tools/nemo-move/internal/transfer"
)

// maintSide dispatches one maintenance-side operation against the control directory.
func maintSide(args []string, stdout io.Writer, controlDir string) error {
	if len(args) == 0 {
		return errors.New("maint-side requires an operation")
	}
	paths := maintPaths{
		cutover: filepath.Join(controlDir, "cutover.json"),
		restore: filepath.Join(controlDir, "restore-prepare.json"),
		phase:   filepath.Join(controlDir, "phase"),
	}
	switch args[0] {
	case "extract":
		return maintExtract(args, stdout)
	case "phase-read", "phase-write":
		return maintPhase(args, stdout, paths.phase)
	case "cutover-read", "cutover-write":
		return maintCutover(args, stdout, paths.cutover)
	case "restore-read", "restore-write":
		return maintRestore(args, stdout, paths.restore)
	default:
		return fmt.Errorf("unknown maint-side operation %q", args[0])
	}
}

// maintPaths are the control-directory files maint-side reads and writes.
type maintPaths struct {
	cutover, restore, phase string
}

// maintExtract extracts a transfer stream from stdin into the source home and prints its manifest.
func maintExtract(args []string, stdout io.Writer) error {
	if len(args) != 3 {
		return errors.New("extract requires the source home and the layout JSON")
	}
	lay, err := layout.FromJSON(args[2])
	if err != nil {
		return err
	}
	manifest, err := transfer.Extract(os.Stdin, "/", transfer.Options{SourceHome: args[1], Layout: lay})
	if err != nil {
		return err
	}
	return json.NewEncoder(stdout).Encode(manifest)
}

// maintPhase reads or writes the runtime phase file.
func maintPhase(args []string, stdout io.Writer, phasePath string) error {
	switch args[0] {
	case "phase-read":
		if len(args) != 1 {
			return errors.New("phase-read takes no arguments")
		}
		value, err := phase.Read(phasePath)
		if err != nil {
			value = phase.Blocked
		}
		_, err = io.WriteString(stdout, string(value))
		return err
	default:
		if len(args) != 2 || (args[1] != "owner" && args[1] != "blocked") {
			return errors.New("phase-write requires owner or blocked")
		}
		return phase.WriteAtomic(phasePath, phase.Value(args[1]))
	}
}

// maintCutover reads or writes the cutover record.
func maintCutover(args []string, stdout io.Writer, cutoverPath string) error {
	switch args[0] {
	case "cutover-read":
		if len(args) != 1 {
			return errors.New("cutover-read takes no arguments")
		}
		record, err := phase.ReadCutover(cutoverPath)
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		if err != nil {
			return err
		}
		return json.NewEncoder(stdout).Encode(record)
	default:
		if len(args) != 3 {
			return errors.New("cutover-write requires run ID and state")
		}
		return phase.WriteCutover(cutoverPath, phase.CutoverRecord{RunID: args[1], State: args[2]})
	}
}

// maintRestore reads or writes the restore prepare record.
func maintRestore(args []string, stdout io.Writer, restorePath string) error {
	switch args[0] {
	case "restore-read":
		if len(args) != 1 {
			return errors.New("restore-read takes no arguments")
		}
		record, err := phase.ReadRestorePrepare(restorePath)
		if err != nil {
			return err
		}
		return json.NewEncoder(stdout).Encode(record)
	default:
		if len(args) != 4 {
			return errors.New("restore-write requires backup names and nonce")
		}
		return phase.WriteRestorePrepare(restorePath, phase.RestorePrepareRecord{BackupData: args[1], BackupControl: args[2], Nonce: args[3]})
	}
}
