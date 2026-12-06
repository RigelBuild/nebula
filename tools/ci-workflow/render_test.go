// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"bytes"
	"os"
	"testing"
)

// checkedIn is the rendered workflow at the repository root. Tests run in the
// package directory, so the path is relative to tools/ci-workflow.
const checkedIn = "../../.github/workflows/ci.yaml"

// TestCheckedInWorkflowIsRender fails when ci.yaml is not the render of ci.cue.
// A hand edit to ci.yaml fails it, and so does a ci.cue edit that was not
// rendered into ci.yaml.
func TestCheckedInWorkflowIsRender(t *testing.T) {
	got, err := renderFile("ci.cue")
	if err != nil {
		t.Fatalf("render ci.cue: %v", err)
	}
	want, err := os.ReadFile(checkedIn)
	if err != nil {
		t.Fatalf("read %s: %v", checkedIn, err)
	}
	if !bytes.Equal(got, want) {
		t.Fatalf("%s differs from the render of ci.cue, first at line %d; regenerate with: go run . -out %s",
			checkedIn, firstDiffLine(got, want), checkedIn)
	}
}

// firstDiffLine returns the 1-based number of the first line where a and b differ.
func firstDiffLine(a, b []byte) int {
	al := bytes.Split(a, []byte("\n"))
	bl := bytes.Split(b, []byte("\n"))
	for i := range min(len(al), len(bl)) {
		if !bytes.Equal(al[i], bl[i]) {
			return i + 1
		}
	}
	return min(len(al), len(bl)) + 1
}
