// SPDX-License-Identifier: MIT OR Apache-2.0

package codeshape

import (
	"strings"
	"testing"
)

func TestJudge(t *testing.T) {
	config := testConfig()
	config.Functions.TS.Cognitive = 15
	t.Run("growth fails with grew", func(t *testing.T) {
		allow := Allowlist{
			Files: map[string]Entry{"large.go": {ID: "", Value: 501, Reason: "split by concern"}},
			Dirs:  map[string]Entry{}, Functions: nil, Present: false,
		}
		snapshot := Snapshot{
			Files:     map[string]int{"large.go": 502},
			Dirs:      map[string]int{},
			Functions: nil,
		}
		findings := Judge(config, allow, EmptyAllowlist(), snapshot)
		if !hasFinding(findings, "large.go", MetricFiles, 502, 501, "grew") {
			t.Fatalf("missing grew finding: %#v", findings)
		}
	})
	t.Run("entry at limit fails with remove", func(t *testing.T) {
		allow := Allowlist{
			Files: map[string]Entry{"small.go": {ID: "", Value: 501, Reason: "split by concern"}},
			Dirs:  map[string]Entry{}, Functions: nil, Present: false,
		}
		snapshot := Snapshot{
			Files:     map[string]int{"small.go": 500},
			Dirs:      map[string]int{},
			Functions: nil,
		}
		findings := Judge(config, allow, EmptyAllowlist(), snapshot)
		if !hasFinding(findings, "small.go", MetricFiles, 500, 500, "remove") {
			t.Fatalf("missing remove finding: %#v", findings)
		}
	})
	t.Run("missing entry fails with remove", func(t *testing.T) {
		allow := Allowlist{
			Files: map[string]Entry{"gone.go": {ID: "", Value: 501, Reason: "split by concern"}},
			Dirs:  map[string]Entry{}, Functions: nil, Present: false,
		}
		findings := Judge(config, allow, EmptyAllowlist(), Snapshot{
			Files:     map[string]int{},
			Dirs:      map[string]int{},
			Functions: nil,
		})
		if !hasFinding(findings, "gone.go", MetricFiles, 0, 500, "remove") {
			t.Fatalf("missing stale entry finding: %#v", findings)
		}
	})
	t.Run("existing function below configured limit is not stale", func(t *testing.T) {
		allow := Allowlist{
			Functions: FunctionMeasurements{
				MetricTSCognitive: {"index.ts": {{ID: "owned function", Value: 412}}},
			},
		}
		snapshot := Snapshot{
			Functions: FunctionMeasurements{
				MetricTSCognitive: {"index.ts": {{ID: "owned function", Value: 15}}},
			},
		}
		findings := Judge(config, allow, EmptyAllowlist(), snapshot)
		if len(findings) != 0 {
			t.Fatalf("below-limit function with stale row must pass: %#v", findings)
		}
	})
	config.Functions.Go.Lines = 60
	t.Run("reduced function below row passes", func(t *testing.T) {
		allow := Allowlist{
			Functions: FunctionMeasurements{
				MetricGoLines: {"main.go": {{ID: "f", Value: 412}}},
			},
		}
		snapshot := Snapshot{
			Functions: FunctionMeasurements{
				MetricGoLines: {"main.go": {{ID: "f", Value: 350}}},
			},
		}
		findings := Judge(config, allow, EmptyAllowlist(), snapshot)
		if len(findings) != 0 {
			t.Fatalf("reduced function value with stale row must pass: %#v", findings)
		}
	})
	t.Run("function growth above row still fails", func(t *testing.T) {
		allow := Allowlist{
			Functions: FunctionMeasurements{
				MetricGoLines: {"main.go": {{ID: "f", Value: 412}}},
			},
		}
		snapshot := Snapshot{
			Functions: FunctionMeasurements{
				MetricGoLines: {"main.go": {{ID: "f", Value: 413}}},
			},
		}
		findings := Judge(config, allow, EmptyAllowlist(), snapshot)
		if !hasFinding(findings, "main.go#f", MetricGoLines, 413, 412, "grew") {
			t.Fatalf("missing growth finding for value above row: %#v", findings)
		}
	})
}

func TestJudgeBase(t *testing.T) {
	config := testConfig()
	t.Run("base rejects an added entry", func(t *testing.T) {
		allow := Allowlist{
			Files: map[string]Entry{"large.go": {ID: "", Value: 501, Reason: "split by concern"}},
			Dirs:  map[string]Entry{}, Functions: nil, Present: false,
		}
		base := EmptyAllowlist()
		base.Present = true
		findings := Judge(config, allow, base, Snapshot{
			Files:     map[string]int{"large.go": 501},
			Dirs:      map[string]int{},
			Functions: nil,
		})
		if !hasFinding(findings, "large.go", MetricFiles, 501, 0, "do not add") {
			t.Fatalf("missing added-entry finding: %#v", findings)
		}
	})
	t.Run("base rejects raised entry", func(t *testing.T) {
		allow := Allowlist{
			Files: map[string]Entry{"large.go": {ID: "", Value: 502, Reason: "split by concern"}},
			Dirs:  map[string]Entry{}, Functions: nil, Present: false,
		}
		base := Allowlist{
			Files: map[string]Entry{"large.go": {ID: "", Value: 501, Reason: "split by concern"}},
			Dirs:  map[string]Entry{}, Functions: nil, Present: true,
		}
		findings := Judge(config, allow, base, Snapshot{
			Files:     map[string]int{"large.go": 502},
			Dirs:      map[string]int{},
			Functions: nil,
		})
		if !hasFinding(findings, "large.go", MetricFiles, 502, 501, "do not add") {
			t.Fatalf("missing raised-entry finding: %#v", findings)
		}
	})
	t.Run("base rejects a raise that reuses the base ruling key", func(t *testing.T) {
		allow := Allowlist{
			Files: map[string]Entry{"large.go": {ID: "", Value: 502, Reason: "runtime-reconnect (RIG-17187)"}},
			Dirs:  map[string]Entry{}, Functions: nil, Present: false,
		}
		base := Allowlist{
			Files: map[string]Entry{"large.go": {ID: "", Value: 501, Reason: "earlier raise (RIG-17187)"}},
			Dirs:  map[string]Entry{}, Functions: nil, Present: true,
		}
		findings := Judge(config, allow, base, Snapshot{
			Files:     map[string]int{"large.go": 502},
			Dirs:      map[string]int{},
			Functions: nil,
		})
		if !hasFinding(findings, "large.go", MetricFiles, 502, 501, "do not add") {
			t.Fatalf("a raise reusing the base key must fail: %#v", findings)
		}
	})
	t.Run("base allows a raise that cites a new ruling key", func(t *testing.T) {
		allow := Allowlist{
			Files: map[string]Entry{"large.go": {ID: "", Value: 502, Reason: "runtime-reconnect (RIG-17187)"}},
			Dirs:  map[string]Entry{}, Functions: nil, Present: false,
		}
		base := Allowlist{
			Files: map[string]Entry{"large.go": {ID: "", Value: 501, Reason: "split by concern"}},
			Dirs:  map[string]Entry{}, Functions: nil, Present: true,
		}
		findings := Judge(config, allow, base, Snapshot{
			Files:     map[string]int{"large.go": 502},
			Dirs:      map[string]int{},
			Functions: nil,
		})
		if len(findings) != 0 {
			t.Fatalf("ruled raise must pass with no findings: %#v", findings)
		}
	})
	t.Run("base allows a function raise that cites a new ruling key", func(t *testing.T) {
		allow := Allowlist{
			Files: map[string]Entry{}, Dirs: map[string]Entry{}, Present: false,
			Functions: map[Metric]map[string][]Entry{MetricGoCognitive: {"f.go": {{ID: "work", Value: 31, Reason: "ruled raise (RIG-17187)"}}}},
		}
		base := Allowlist{
			Files: map[string]Entry{}, Dirs: map[string]Entry{}, Present: true,
			Functions: map[Metric]map[string][]Entry{MetricGoCognitive: {"f.go": {{ID: "work", Value: 30, Reason: "split by concern"}}}},
		}
		findings := Judge(config, allow, base, Snapshot{
			Files:     map[string]int{},
			Dirs:      map[string]int{},
			Functions: map[Metric]map[string][]Entry{MetricGoCognitive: {"f.go": {{ID: "work", Value: 31, Reason: "ruled raise (RIG-17187)"}}}},
		})
		for _, f := range findings {
			if strings.Contains(f.Fix, "do not add") {
				t.Fatalf("ruled function raise must pass: %#v", findings)
			}
		}
	})
	t.Run("base absence is head only", func(t *testing.T) {
		allow := Allowlist{
			Files: map[string]Entry{"large.go": {ID: "", Value: 501, Reason: "split by concern"}},
			Dirs:  map[string]Entry{}, Functions: nil, Present: false,
		}
		snapshot := Snapshot{
			Files:     map[string]int{"large.go": 501},
			Dirs:      map[string]int{},
			Functions: nil,
		}
		if findings := Judge(config, allow, EmptyAllowlist(), snapshot); len(findings) != 0 {
			t.Fatalf("head-only findings = %#v", findings)
		}
	})
	t.Run("base rejects entries for missing subjects", func(t *testing.T) {
		allow := Allowlist{
			Files: map[string]Entry{"gone.go": {ID: "", Value: 501, Reason: "split by concern"}},
			Dirs:  map[string]Entry{}, Functions: nil, Present: false,
		}
		base := EmptyAllowlist()
		base.Present = true
		findings := Judge(config, allow, base, Snapshot{
			Files:     map[string]int{},
			Dirs:      map[string]int{},
			Functions: nil,
		})
		if !hasFinding(findings, "gone.go", MetricFiles, 501, 0, "do not add") {
			t.Fatalf("missing base finding: %#v", findings)
		}
	})
}

func hasFinding(findings []Finding, path string, metric Metric, value, limit int, fragment string) bool {
	for _, finding := range findings {
		if finding.Path == path &&
			finding.Metric == metric &&
			finding.Value == value &&
			finding.Limit == limit &&
			strings.Contains(finding.Fix, fragment) {
			return true
		}
	}
	return false
}

func TestJudgeFunctionRatchets(t *testing.T) {
	cfg := testConfig()
	cfg.Functions.Go.Cognitive = 20
	entries := []Entry{{ID: "first", Value: 30, Reason: ""}, {ID: "second", Value: 30, Reason: ""}}
	allow := Allowlist{Files: nil, Dirs: nil,
		Functions: FunctionMeasurements{MetricGoCognitive: {"f.go": entries}}, Present: false}
	values := FunctionMeasurements{MetricGoCognitive: {"f.go": {
		{ID: "first", Value: 31, Reason: ""}, {ID: "second", Value: 29, Reason: ""},
	}}}
	findings := Judge(cfg, allow, EmptyAllowlist(), Snapshot{Files: nil, Dirs: nil, Functions: values})
	if len(findings) != 1 || !hasFinding(findings, "f.go#first", MetricGoCognitive, 31, 30, "grew") {
		t.Fatalf("independent ratchets: %#v", findings)
	}
	values[MetricGoCognitive]["f.go"][0].Value = 30
	findings = Judge(cfg, allow, EmptyAllowlist(), Snapshot{Files: nil, Dirs: nil, Functions: values})
	if len(findings) != 0 {
		t.Fatalf("unchanged and shrunk functions: %#v", findings)
	}
}

func TestJudgeFunctionRenameAndStale(t *testing.T) {
	cfg := testConfig()
	cfg.Functions.Go.Lines = 60
	base := Allowlist{Files: nil, Dirs: nil, Present: true,
		Functions: FunctionMeasurements{MetricGoLines: {"f.go": {{ID: "old", Value: 70, Reason: ""}}}}}
	head := Allowlist{Files: nil, Dirs: nil, Present: false, Functions: FunctionMeasurements{MetricGoLines: {"f.go": {
		{ID: "new", Value: 70, Reason: ""}, {ID: "old", Value: 70, Reason: ""},
	}}}}
	values := FunctionMeasurements{MetricGoLines: {"f.go": {{ID: "new", Value: 70, Reason: ""}}}}
	findings := Judge(cfg, head, base, Snapshot{Files: nil, Dirs: nil, Functions: values})
	if !hasFinding(findings, "f.go#old", MetricGoLines, 0, 60, "remove") ||
		!hasFinding(findings, "f.go#new", MetricGoLines, 70, 0, "do not add") {
		t.Fatalf("rename findings: %#v", findings)
	}
}
