// SPDX-License-Identifier: MIT OR Apache-2.0

package cli

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestMainPureFunctionMove(t *testing.T) {
	root := newFixtureRepo(t)
	allow := `functions: "go-lines": "%s": [{id: "Large", value: 62, reason: "split by concern"}]`
	writeConfigFiles(t, root, validConfig, strings.Replace(allow, "%s", "old.go", 1))
	trackedFile(t, root, "go.mod", "module example.com/fixture\n\ngo 1.25\n")
	source := "package p\nfunc Large() {\n" + strings.Repeat("\n", 60) + "println(1)\n}\n"
	trackedFile(t, root, "old.go", source)
	commitFiles(t, root)
	if err := os.Remove(filepath.Join(root, "old.go")); err != nil {
		t.Fatal(err)
	}
	trackedFile(t, root, "new.go", source)
	writeConfigFiles(t, root, validConfig, strings.Replace(allow, "%s", "new.go", 1))
	if output, err := exec.CommandContext(t.Context(), "git", "-C", root, "add", "--all").CombinedOutput(); err != nil {
		t.Fatalf("git add: %v: %s", err, output)
	}
	var stdout, stderr strings.Builder
	code := Main(t.Context(), []string{root}, func(key string) string {
		if key == "GATE_BASE" {
			return "HEAD"
		}
		return ""
	}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("code=%d stdout=%q stderr=%q", code, stdout.String(), stderr.String())
	}
}

func TestMainMovedFunctionGrowthWithinAllowanceFails(t *testing.T) {
	root := newFixtureRepo(t)
	allow := `functions: "go-lines": "%s": [{id: "Large", value: 70, reason: "split by concern"}]`
	writeConfigFiles(t, root, validConfig, strings.Replace(allow, "%s", "old.go", 1))
	trackedFile(t, root, "go.mod", "module example.com/fixture\n\ngo 1.25\n")
	source := func(lines int) string {
		return "package p\nfunc Large() {\n" + strings.Repeat("\n", lines) + "println(1)\n}\n"
	}
	trackedFile(t, root, "old.go", source(60))
	commitFiles(t, root)
	if err := os.Remove(filepath.Join(root, "old.go")); err != nil {
		t.Fatal(err)
	}
	trackedFile(t, root, "new.go", source(68))
	writeConfigFiles(t, root, validConfig, strings.Replace(allow, "%s", "new.go", 1))
	if output, err := exec.CommandContext(t.Context(), "git", "-C", root, "add", "--all").CombinedOutput(); err != nil {
		t.Fatalf("git add: %v: %s", err, output)
	}
	var stdout, stderr strings.Builder
	code := Main(t.Context(), []string{root}, func(key string) string {
		if key == "GATE_BASE" {
			return "HEAD"
		}
		return ""
	}, &stdout, &stderr)
	if code != 1 || !strings.Contains(stdout.String(), "new.go#Large go-lines") {
		t.Fatalf("code=%d stdout=%q stderr=%q", code, stdout.String(), stderr.String())
	}
}
