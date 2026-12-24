// SPDX-License-Identifier: MIT OR Apache-2.0

package cli

import (
	"testing"

	"github.com/RigelBuild/nebula/tools/code-shape-gate/codeshape"
)

func TestOnlyNewOrWorsenedMovedCopies(t *testing.T) {
	metric := codeshape.MetricGoLines
	findings := []codeshape.Finding{{Path: "new.go#f", Metric: metric, Value: 70}, {Path: "new.go#f", Metric: metric, Value: 70}}
	moves := []codeshape.Move{{Path: "new.go", ID: "f", Metric: metric, Value: 70}}
	remaining := onlyNewOrWorsened(findings, nil, codeshape.EmptyAllowlist(), codeshape.EmptyAllowlist(), moves...)
	if len(remaining) != 1 {
		t.Fatalf("remaining = %#v, want one copy", remaining)
	}
}
