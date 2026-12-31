// SPDX-License-Identifier: MIT OR Apache-2.0

// Package main renders the nebula CI workflow from ci.cue. The render is
// checked in at .github/workflows/ci.yaml; render_test.go fails when the two
// differ. The wait-dns argument instead waits for the system resolver, for the
// workflow's macOS jobs.
package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"os"
)

func main() {
	cuePath := flag.String("cue", "ci.cue", "CUE source of the workflow")
	out := flag.String("out", "", "output path (default stdout)")
	flag.Parse()
	switch cmd := flag.Arg(0); cmd {
	case "":
		if err := run(*cuePath, *out); err != nil {
			slog.Error("ci-workflow render failed", "err", err)
			os.Exit(1)
		}
	case "wait-dns":
		// waitDNS logs its own failure.
		if err := waitDNS(context.Background(), slog.Default(), net.DefaultResolver.LookupHost); err != nil {
			os.Exit(1)
		}
	default:
		slog.Error("ci-workflow failed", "err", fmt.Errorf("unknown command %q", cmd))
		os.Exit(2)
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
