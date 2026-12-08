package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"reflect"
	"time"

	"github.com/RigelBuild/nebula/tools/nemo-move/internal/layout"
	"github.com/RigelBuild/nebula/tools/nemo-move/internal/macside"
)

// macSide runs the Mac-side inventory or export against the operator's home directory.
func macSide(args []string, stdout io.Writer) (result error) {
	if len(args) != 2 {
		return errors.New("mac-side requires inventory or export and the layout JSON")
	}
	lay, err := layout.FromJSON(args[1])
	if err != nil {
		return err
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return fmt.Errorf("resolve home: %w", err)
	}
	switch args[0] {
	case "inventory":
		report, inventoryErr := macside.Inventory(home, lay, time.Now())
		return errors.Join(inventoryErr, json.NewEncoder(stdout).Encode(report))
	case "export":
		return macSideExport(home, lay, stdout)
	default:
		return fmt.Errorf("unknown mac-side command %q", args[0])
	}
}

// macSideExport writes the export manifest, then checks the source did not change while streaming it.
func macSideExport(home string, lay layout.Layout, stdout io.Writer) error {
	manifest, err := macside.Export(home, lay, io.Discard)
	if err != nil {
		return err
	}
	encoder := json.NewEncoder(stdout)
	if err := encoder.Encode(struct {
		Roots []string `json:"roots"`
	}{Roots: manifest.Roots}); err != nil {
		return fmt.Errorf("write manifest roots: %w", err)
	}
	for _, entry := range manifest.Entries {
		if err := encoder.Encode(entry); err != nil {
			return fmt.Errorf("write manifest entry: %w", err)
		}
	}
	if _, err := io.WriteString(stdout, "null\n"); err != nil {
		return fmt.Errorf("write manifest terminator: %w", err)
	}
	second, err := macside.ExportChecked(home, lay, stdout, manifest)
	if err != nil {
		return err
	}
	if !reflect.DeepEqual(manifest, second) {
		return errors.New("source changed during export")
	}
	return nil
}
