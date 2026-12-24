// SPDX-License-Identifier: MIT OR Apache-2.0

// Package main renders the nebula CI workflow from ci.cue. The render is
// checked in at .github/workflows/ci.yaml; render_test.go fails when the two
// differ.
package main

import (
	"flag"
	"log/slog"
	"os"
)

func main() {
	cuePath := flag.String("cue", "ci.cue", "CUE source of the workflow")
	out := flag.String("out", "", "output path (default stdout)")
	flag.Parse()
	if err := run(*cuePath, *out); err != nil {
		slog.Error("ci-workflow render failed", "err", err)
		os.Exit(1)
	}
}

func run(cuePath, out string) error {
	data, err := renderFile(cuePath)
	if err != nil {
		return err
	}
	if out == "" {
		_, err = os.Stdout.Write(data)
		return err
	}
	return os.WriteFile(out, data, 0o644)
}
