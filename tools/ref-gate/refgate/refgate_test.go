// SPDX-License-Identifier: MIT OR Apache-2.0

//nolint:exhaustruct,lll // Keep TS-derived cases direct and readable.
package refgate

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/dlclark/regexp2/v2"
	"github.com/samber/mo"
)

func testConfig() Config {
	return Config{
		Prefilter:        Prefilter{ERE: "acme", IgnoreCase: false},
		Patterns:         []Pattern{{Source: `\bacme\b`, Flags: ""}},
		Ignore:           []string{},
		CarveOutPaths:    []string{},
		CarveOutPrefixes: []string{},
		Allowlist:        map[string]string{},
		RemediationDoc:   mo.None[string](),
	}
}

func writeConfig(t *testing.T, value any) string {
	t.Helper()
	data, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "gate.json")
	err = os.WriteFile(path, data, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	return path
}

func TestLoadConfig(t *testing.T) {
	t.Run("rejects an empty pattern list", func(t *testing.T) {
		config := testConfig()
		config.Patterns = []Pattern{}
		value := configJSON(config)
		path := writeConfig(t, value)
		_, err := LoadConfig(path)
		if err == nil || !strings.Contains(err.Error(), "non-empty") {
			t.Fatalf("LoadConfig error = %v, want non-empty pattern error", err)
		}
	})

	t.Run("rejects unknown keys at the top level and in prefilter", func(t *testing.T) {
		base := configJSON(testConfig())
		base["unexpected"] = true
		path := writeConfig(t, base)
		_, err := LoadConfig(path)
		if err == nil || !strings.Contains(err.Error(), `Unknown key "unexpected"`) {
			t.Fatalf("top-level error = %v", err)
		}
		base = configJSON(testConfig())
		prefilter, ok := base["prefilter"].(map[string]any)
		if !ok {
			t.Fatal("config prefilter is not an object")
		}
		prefilter["extra"] = true
		path = writeConfig(t, base)
		_, err = LoadConfig(path)
		if err == nil || !strings.Contains(err.Error(), `Unknown key "extra"`) {
			t.Fatalf("prefilter error = %v", err)
		}
	})

	t.Run("rejects malformed JavaScript regular expressions", func(t *testing.T) {
		value := configJSON(testConfig())
		value["patterns"] = []any{map[string]any{"source": "(", "flags": ""}}
		_, err := LoadConfig(writeConfig(t, value))
		if err == nil || !strings.Contains(err.Error(), "Invalid regular expression") {
			t.Fatalf("LoadConfig error = %v", err)
		}
	})

	t.Run("rejects fields with the wrong type", func(t *testing.T) {
		value := configJSON(testConfig())
		prefilter, ok := value["prefilter"].(map[string]any)
		if !ok {
			t.Fatal("config prefilter is not an object")
		}
		prefilter["ignoreCase"] = "false"
		_, err := LoadConfig(writeConfig(t, value))
		if err == nil || !strings.Contains(err.Error(), "prefilter.ignoreCase must be a boolean") {
			t.Fatalf("LoadConfig error = %v", err)
		}
	})

	t.Run("maps every JavaScript flag", func(t *testing.T) {
		cases := []struct {
			name   string
			flags  string
			source string
			input  string
		}{
			{name: "i", flags: "i", source: "acme", input: "ACME"},
			{name: "m", flags: "m", source: "^acme", input: "before\nacme"},
			{name: "s", flags: "s", source: "a.*b", input: "a\nb"},
			{name: "u", flags: "u", source: `\u00e9`, input: "é"},
			{name: "g", flags: "g", source: "acme", input: "acme"},
			{name: "d", flags: "d", source: "acme", input: "acme"},
			{name: "y", flags: "y", source: "acme", input: "acme"},
		}
		for _, test := range cases {
			t.Run(test.name, func(t *testing.T) {
				value := testConfig()
				value.Patterns = []Pattern{{Source: test.source, Flags: test.flags}}
				got, err := FindViolations(value, []string{"f.txt\x001\x00" + test.input})
				if err != nil || len(got) != 1 {
					t.Fatalf("FindViolations = %#v, %v; want one match", got, err)
				}
			})
		}
	})

	t.Run("rejects the v flag", func(t *testing.T) {
		value := configJSON(testConfig())
		value["patterns"] = []any{map[string]any{"source": "acme", "flags": "v"}}
		_, err := LoadConfig(writeConfig(t, value))
		if err == nil || !strings.Contains(err.Error(), "Invalid regular expression in patterns[0]:") {
			t.Fatalf("LoadConfig error = %v", err)
		}
	})
}

func configJSON(config Config) map[string]any {
	patterns := make([]any, 0, len(config.Patterns))
	for _, pattern := range config.Patterns {
		patterns = append(patterns, map[string]any{"source": pattern.Source, "flags": pattern.Flags})
	}
	value := map[string]any{
		"prefilter":        map[string]any{"ere": config.Prefilter.ERE, "ignoreCase": config.Prefilter.IgnoreCase},
		"patterns":         patterns,
		"ignore":           config.Ignore,
		"carveOutPaths":    config.CarveOutPaths,
		"carveOutPrefixes": config.CarveOutPrefixes,
		"allowlist":        config.Allowlist,
	}
	if doc, present := config.RemediationDoc.Get(); present {
		value["remediationDoc"] = doc
	}
	return value
}

func TestFindViolations(t *testing.T) {
	t.Run("throws on a hit it cannot parse instead of skipping it", func(t *testing.T) {
		_, err := FindViolations(testConfig(), []string{"no separators acme"})
		if err == nil || !strings.Contains(err.Error(), "unparsable grep hit") {
			t.Fatalf("FindViolations error = %v", err)
		}
	})

	t.Run("skips exact carve-outs and matching path prefixes", func(t *testing.T) {
		config := testConfig()
		config.CarveOutPaths = []string{"generated/one.txt"}
		config.CarveOutPrefixes = []string{"generated/docs/"}
		got, err := FindViolations(config, []string{
			"generated/one.txt:1:acme",
			"generated/docs/page.txt:2:acme",
			"docs/page.txt:3:acme",
		})
		want := []Reference{{File: "docs/page.txt", Line: 3, Text: "acme"}}
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("FindViolations = %#v, %v; want %#v", got, err, want)
		}
	})

	t.Run("skips an allowlisted exact path", func(t *testing.T) {
		config := testConfig()
		config.Allowlist["fixtures/example.txt"] = "Synthetic reference"
		got, err := FindViolations(config, []string{
			"fixtures/example.txt:1:acme",
			"docs/example.txt:2:acme",
		})
		want := []Reference{{File: "docs/example.txt", Line: 2, Text: "acme"}}
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("FindViolations = %#v, %v; want %#v", got, err, want)
		}
	})

	t.Run("removes the compound name before matching but keeps a bare name", func(t *testing.T) {
		config := testConfig()
		config.Ignore = []string{"acme-gate"}
		got, err := FindViolations(config, []string{
			"docs/compound.txt:1:acme-gate",
			"docs/bare.txt:2:acme-gate detects acme",
		})
		want := []Reference{{File: "docs/bare.txt", Line: 2, Text: "acme-gate detects acme"}}
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("FindViolations = %#v, %v; want %#v", got, err, want)
		}
	})

	t.Run("matches case-insensitive patterns and parses colons in paths and text", func(t *testing.T) {
		config := testConfig()
		config.Patterns = []Pattern{{Source: `\bacme\b`, Flags: "i"}}
		got, err := FindViolations(config, []string{"docs:notes/file.txt\x0042\x00ACME: see docs:notes again"})
		want := []Reference{{File: "docs:notes/file.txt", Line: 42, Text: "ACME: see docs:notes again"}}
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("FindViolations = %#v, %v; want %#v", got, err, want)
		}
	})

	t.Run("y-sticky matches only at index zero", func(t *testing.T) {
		config := testConfig()
		config.Patterns = []Pattern{{Source: "acme", Flags: "y"}}
		got, err := FindViolations(config, []string{"f.txt:1:acme first", "f.txt:2:before acme"})
		want := []Reference{{File: "f.txt", Line: 1, Text: "acme first"}}
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("FindViolations = %#v, %v; want %#v", got, err, want)
		}
	})

	t.Run("JSON string golden for U+2028", func(t *testing.T) {
		assertJSONGolden(t, "a\u2028b", `"a\u2028b"`)
	})
	t.Run("JSON string golden for U+2029", func(t *testing.T) {
		assertJSONGolden(t, "a\u2029b", `"a\u2029b"`)
	})
	t.Run("JSON string golden for invalid UTF-8", func(t *testing.T) {
		assertJSONGolden(t, string([]byte{'a', 0xff, 'b'}), `"a�b"`)
	})
	t.Run("JSON string golden for a truncated multi-byte sequence", func(t *testing.T) {
		// TextDecoder replaces the maximal subpart e2 82 with one U+FFFD, then keeps '('.
		assertJSONGolden(t, string([]byte{'a', 0xe2, 0x82, '('}), `"a�("`)
	})
	t.Run("JSON string golden for HTML characters", func(t *testing.T) {
		assertJSONGolden(t, "<>&", `"<>&"`)
	})
}

func assertJSONGolden(t *testing.T, value, want string) {
	t.Helper()
	got, err := jsonString(value)
	if err != nil || got != want {
		t.Fatalf("jsonString = %q, %v; want %q", got, err, want)
	}
}

func TestRunOnce(t *testing.T) {
	t.Run("returns 0 for a clean scan", func(t *testing.T) {
		var stdout, stderr bytes.Buffer
		code := runOnce(t.Context(), "repo", testConfig(), func(_ context.Context, _ string, _ Prefilter) ([]string, error) {
			return []string{}, nil
		}, &stdout, &stderr)
		if code != 0 || stdout.String() != "ref-gate: clean\n" || stderr.Len() != 0 {
			t.Fatalf("runOnce = %d, stdout %q, stderr %q", code, stdout.String(), stderr.String())
		}
	})

	t.Run("returns 1 and prints each violation plus the remediation hint", func(t *testing.T) {
		config := testConfig()
		config.Patterns = []Pattern{{Source: `\bacme\b`, Flags: "i"}}
		config.RemediationDoc = mo.Some("docs/reference-policy.md")
		var stdout, stderr bytes.Buffer
		code := runOnce(t.Context(), "repo", config, func(_ context.Context, _ string, _ Prefilter) ([]string, error) {
			return []string{"docs/one.md:7:acme", "docs/two.md:8:ACME"}, nil
		}, &stdout, &stderr)
		want := "docs/one.md:7: acme\ndocs/two.md:8: ACME\nSee docs/reference-policy.md.\n"
		if code != 1 || stderr.String() != want || stdout.Len() != 0 {
			t.Fatalf("runOnce = %d, stdout %q, stderr %q; want %q", code, stdout.String(), stderr.String(), want)
		}
	})

	t.Run("returns 2 when the scan fails", func(t *testing.T) {
		var stdout, stderr bytes.Buffer
		code := runOnce(t.Context(), "repo", testConfig(), func(_ context.Context, _ string, _ Prefilter) ([]string, error) {
			return nil, errors.New("not a git tree") //nolint:err113 // This is the upstream TS test's synthetic error.
		}, &stdout, &stderr)
		if code != 2 || !strings.Contains(stderr.String(), "not a git tree") {
			t.Fatalf("runOnce = %d, stderr %q", code, stderr.String())
		}
	})

	t.Run("passes the POSIX ERE prefilter verbatim instead of deriving it", func(t *testing.T) {
		config := testConfig()
		config.Prefilter = Prefilter{ERE: `\bacme\b`, IgnoreCase: true}
		var got Prefilter
		var stdout, stderr bytes.Buffer
		code := runOnce(t.Context(), "repo", config, func(_ context.Context, _ string, actual Prefilter) ([]string, error) {
			got = actual
			return []string{}, nil
		}, &stdout, &stderr)
		if code != 0 || got != config.Prefilter {
			t.Fatalf("runOnce = %d, seen %#v; want %#v", code, got, config.Prefilter)
		}
	})

	t.Run("reports MatchTimeout with pattern and reference", func(t *testing.T) {
		config := testConfig()
		config.Patterns = []Pattern{{Source: `(a+)+$`, Flags: ""}}
		var stdout, stderr bytes.Buffer
		hits := []string{"timeout.txt:12:" + strings.Repeat("a", 5000) + "!"}
		code := runOnceWithLimitsForTest(t, config, hits, time.Nanosecond, 100000, &stdout, &stderr)
		if code != 2 || !strings.Contains(stderr.String(), "ref-gate: patterns[0] timed out on timeout.txt:12") {
			t.Fatalf("runOnce = %d, stderr %q", code, stderr.String())
		}
	})

	t.Run("reports backtracking stack limit with pattern and reference", func(t *testing.T) {
		config := testConfig()
		config.Patterns = []Pattern{{Source: `(a+)+$`, Flags: ""}}
		var stdout, stderr bytes.Buffer
		hits := []string{"limit.txt:14:" + strings.Repeat("a", 500) + "!"}
		code := runOnceWithLimitsForTest(t, config, hits, time.Second, 1, &stdout, &stderr)
		want := "ref-gate: patterns[0] hit the backtracking limit on limit.txt:14"
		if code != 2 || !strings.Contains(stderr.String(), want) {
			t.Fatalf("runOnce = %d, stderr %q", code, stderr.String())
		}
	})
}

func runOnceWithLimitsForTest(t *testing.T, config Config, hits []string, timeout time.Duration, stackLimit int, stdout, stderr *bytes.Buffer) int {
	t.Helper()
	grep := func(_ context.Context, _ string, _ Prefilter) ([]string, error) { return hits, nil }
	return runOnceWithLimits(t.Context(), "repo", config, grep, stdout, stderr, timeout, stackLimit)
}

func TestCLIUsage(t *testing.T) {
	t.Run("returns usage exit code when the config flag is missing", func(t *testing.T) {
		var stdout, stderr bytes.Buffer
		code := Main(t.Context(), []string{}, func(string) string { return "" }, &stdout, &stderr)
		if code != 2 || !strings.Contains(stderr.String(), "Usage: ref-gate --config <path>") {
			t.Fatalf("Main = %d, stderr %q", code, stderr.String())
		}
	})

	t.Run("returns internal-error exit code for an invalid config", func(t *testing.T) {
		value := configJSON(testConfig())
		value["unexpected"] = true
		var stdout, stderr bytes.Buffer
		args := []string{"--config", writeConfig(t, value)}
		code := Main(t.Context(), args, func(string) string { return "" }, &stdout, &stderr)
		if code != 2 || !strings.Contains(stderr.String(), "Unknown key") {
			t.Fatalf("Main = %d, stderr %q", code, stderr.String())
		}
	})
}

func TestRegexp2FailureClassification(t *testing.T) {
	t.Run("identifies the backtracking stack limit", func(t *testing.T) {
		config := testConfig()
		config.Patterns = []Pattern{{Source: `(a+)+$`, Flags: ""}}
		_, err := findViolationsWithLimits(config, []string{"f.txt:1:" + strings.Repeat("a", 500) + "!"}, time.Second, 1)
		if !errors.Is(err, regexp2.ErrBacktrackingStackLimit) && !strings.Contains(fmt.Sprint(err), "hit the backtracking limit") {
			t.Fatalf("findViolationsWithLimits error = %v", err)
		}
	})
}
