// SPDX-License-Identifier: MIT OR Apache-2.0

//nolint:exhaustruct,noinlineerr // Keep TS-derived cases direct and readable.
package refgate

import (
	"bytes"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"syscall"
	"testing"
)

func createTrackedRepository(t *testing.T, files map[string]string) string {
	t.Helper()
	repository := filepath.Join(t.TempDir(), "repo")
	if err := os.Mkdir(repository, 0o755); err != nil {
		t.Fatal(err)
	}
	git := func(args ...string) {
		t.Helper()
		command := exec.CommandContext(t.Context(), "git", append([]string{"-C", repository}, args...)...)
		if output, err := command.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, output)
		}
	}
	git("init", "-q")
	for name, text := range files {
		path := filepath.Join(repository, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
		git("add", name)
	}
	return repository
}

// requireInvalidUTF8Filenames skips the test only when the filesystem rejects a filename with invalid UTF-8.
// APFS (macOS) returns EILSEQ for such names; Linux filesystems accept them. Any other error fails the test.
func requireInvalidUTF8Filenames(t *testing.T) {
	t.Helper()
	probe := filepath.Join(t.TempDir(), "probe\xff.txt")
	err := os.WriteFile(probe, []byte("probe\n"), 0o600)
	if errors.Is(err, syscall.EILSEQ) {
		t.Skipf("filesystem cannot store non-UTF-8 filenames: %v", err)
	}
	if err != nil {
		t.Fatal(err)
	}
}

func TestDecodeGitGrepOutput(t *testing.T) {
	tests := []struct {
		name  string
		input []byte
		want  string
	}{
		{
			name:  "isolated invalid byte",
			input: []byte{0xff},
			want:  "\uFFFD",
		},
		{
			name:  "preserves valid multibyte characters",
			input: []byte("café 😀"),
			want:  "café 😀",
		},
		{
			name:  "preserves valid multibyte characters after malformed bytes",
			input: []byte("\xffcafé 😀"),
			want:  "\uFFFDcafé 😀",
		},
		{
			name:  "preserves embedded BOM after malformed bytes",
			input: []byte("\xff\uFEFFtext"),
			want:  "\uFFFD\uFEFFtext",
		},
		{
			name:  "strips only the first BOM on malformed input",
			input: []byte("\uFEFF\uFEFF\xff"),
			want:  "\uFEFF\uFFFD",
		},
		{
			name:  "adjacent invalid bytes each get a replacement",
			input: []byte{0xff, 0xfe},
			want:  "\uFFFD\uFFFD",
		},
		{
			name:  "invalid continuation reprocesses the following bytes",
			input: []byte{0xe2, 0x28, 0xa1},
			want:  "\uFFFD(\uFFFD",
		},
		{
			name:  "truncated three-byte sequence",
			input: []byte{0xe2, 0x82},
			want:  "\uFFFD",
		},
		{
			name:  "truncated four-byte sequence",
			input: []byte{0xf0, 0x9f, 0x92},
			want:  "\uFFFD",
		},
		{
			name:  "invalid two-byte leading value",
			input: []byte{0xc0, 0x80},
			want:  "\uFFFD\uFFFD",
		},
		{
			name:  "overlong sequence",
			input: []byte{0xe0, 0x80, 0x80},
			want:  "\uFFFD\uFFFD\uFFFD",
		},
		{
			name:  "encoded surrogate",
			input: []byte{0xed, 0xa0, 0x80},
			want:  "\uFFFD\uFFFD\uFFFD",
		},
		{
			name:  "code point above Unicode maximum",
			input: []byte{0xf4, 0x90, 0x80, 0x80},
			want:  "\uFFFD\uFFFD\uFFFD\uFFFD",
		},
		{
			name:  "truncated sequence before invalid continuation",
			input: []byte{0xe2, 0x82, 0x28},
			want:  "\uFFFD(",
		},
		{
			name:  "leading byte order mark is omitted",
			input: []byte{0xef, 0xbb, 0xbf, 'a'},
			want:  "a",
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := decodeGitGrepOutput(test.input); got != test.want {
				t.Fatalf("decodeGitGrepOutput(% x) = %q; want %q", test.input, got, test.want)
			}
		})
	}
}

func TestGitGrep(t *testing.T) {
	t.Run("passes the POSIX ERE and case option to git grep", func(t *testing.T) {
		repository := createTrackedRepository(t, map[string]string{"fixture.txt": "Acme reference\nclean\n"})
		got, err := GitGrep(t.Context(), repository, Prefilter{ERE: "acme", IgnoreCase: true})
		want := []string{"fixture.txt\x001\x00Acme reference"}
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("GitGrep = %#v, %v; want %#v", got, err, want)
		}
	})

	t.Run("returns no hits when git grep finds no match", func(t *testing.T) {
		repository := createTrackedRepository(t, map[string]string{"fixture.txt": "clean\n"})
		got, err := GitGrep(t.Context(), repository, Prefilter{ERE: "acme", IgnoreCase: false})
		if err != nil || len(got) != 0 {
			t.Fatalf("GitGrep = %#v, %v; want no hits", got, err)
		}
	})

	t.Run("throws on a git grep error instead of passing", func(t *testing.T) {
		repository := createTrackedRepository(t, map[string]string{"fixture.txt": "acme\n"})
		_, err := GitGrep(t.Context(), repository, Prefilter{ERE: "acme(", IgnoreCase: false})
		if err == nil || !strings.Contains(err.Error(), "git grep exited") {
			t.Fatalf("GitGrep error = %v", err)
		}
		_, err = GitGrep(t.Context(), t.TempDir(), Prefilter{ERE: "acme", IgnoreCase: false})
		if err == nil || !strings.Contains(err.Error(), "not the top level of a git repository") {
			t.Fatalf("GitGrep non-repository error = %v", err)
		}
	})

	t.Run("a newline in a tracked path cannot spoof a carve-out", func(t *testing.T) {
		repository := createTrackedRepository(t, map[string]string{
			"sub\ngate.json": "acme here\n",
			"other.txt":      "acme there\n",
		})
		config := testConfig()
		config.CarveOutPaths = []string{"gate.json"}
		hits, err := GitGrep(t.Context(), repository, config.Prefilter)
		if err != nil {
			t.Fatal(err)
		}
		got, err := FindViolations(config, hits)
		if err != nil {
			t.Fatal(err)
		}
		files := make([]string, 0, len(got))
		for _, reference := range got {
			files = append(files, reference.File)
		}
		want := []string{"other.txt", "sub\ngate.json"}
		if !reflect.DeepEqual(files, want) {
			t.Fatalf("files = %#v; want %#v", files, want)
		}
	})
	t.Run("replaces invalid UTF-8 from tracked content", func(t *testing.T) {
		repository := createTrackedRepository(t, map[string]string{
			"fixture.txt": "prefix \xff\xe2\x82 end\n",
		})
		got, err := GitGrep(t.Context(), repository, Prefilter{ERE: "prefix", IgnoreCase: false})
		want := []string{"fixture.txt\x001\x00prefix \uFFFD\uFFFD end"}
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("GitGrep = %#v, %v; want %#v", got, err, want)
		}
	})
	t.Run("replaces invalid UTF-8 in tracked paths", func(t *testing.T) {
		requireInvalidUTF8Filenames(t)
		repository := createTrackedRepository(t, map[string]string{
			"fixture\xff.txt": "prefix\n",
		})
		got, err := GitGrep(t.Context(), repository, Prefilter{ERE: "prefix", IgnoreCase: false})
		want := []string{"fixture\uFFFD.txt\x001\x00prefix"}
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("GitGrep = %#v, %v; want %#v", got, err, want)
		}
	})

	t.Run("scans files git would treat as binary", func(t *testing.T) {
		repository := createTrackedRepository(t, map[string]string{
			".gitattributes": "marked.md binary\n",
			"marked.md":      "acme marked\n",
			"nul.md":         "acme nul\n\x00\n",
		})
		config := testConfig()
		hits, err := GitGrep(t.Context(), repository, config.Prefilter)
		if err != nil {
			t.Fatal(err)
		}
		got, err := FindViolations(config, hits)
		if err != nil {
			t.Fatal(err)
		}
		files := make([]string, 0, len(got))
		for _, reference := range got {
			files = append(files, reference.File)
		}
		want := []string{"marked.md", "nul.md"}
		if !reflect.DeepEqual(files, want) {
			t.Fatalf("files = %#v; want %#v", files, want)
		}
	})

	t.Run("accepts a root reached through a symlink", func(t *testing.T) {
		repository := createTrackedRepository(t, map[string]string{"fixture.txt": "acme\n"})
		link := filepath.Join(t.TempDir(), "repo")
		if err := os.Symlink(repository, link); err != nil {
			t.Fatal(err)
		}
		got, err := GitGrep(t.Context(), link, Prefilter{ERE: "acme", IgnoreCase: false})
		if err != nil || len(got) != 1 {
			t.Fatalf("GitGrep = %#v, %v; want one hit", got, err)
		}
	})
}

func TestMainEndToEnd(t *testing.T) {
	t.Run("scans staged files in a temporary Git repository", func(t *testing.T) {
		workspace := t.TempDir()
		repository := filepath.Join(workspace, "repo")
		if err := os.Mkdir(repository, 0o755); err != nil {
			t.Fatal(err)
		}
		configPath := writeConfig(t, configJSON(testConfig()))
		git := func(t *testing.T, args ...string) {
			t.Helper()
			command := exec.CommandContext(t.Context(), "git", append([]string{"-C", repository}, args...)...)
			if output, err := command.CombinedOutput(); err != nil {
				t.Fatalf("git %v: %v\n%s", args, err, output)
			}
		}
		git(t, "init", "-q")
		fixture := filepath.Join(repository, "fixture.txt")
		run := func(t *testing.T) (int, string, string) {
			t.Helper()
			var stdout, stderr bytes.Buffer
			code := Main(t.Context(), []string{"--config", configPath}, func(key string) string {
				if key == "GATE_ROOT" {
					return repository
				}
				return ""
			}, &stdout, &stderr)
			return code, stdout.String(), stderr.String()
		}

		if err := os.WriteFile(fixture, []byte("reference to acme\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		git(t, "add", "fixture.txt")
		code, _, stderr := run(t)
		if code != 1 || !strings.Contains(stderr, "fixture.txt:1: reference to acme") {
			t.Fatalf("violating run = %d, %q", code, stderr)
		}

		if err := os.WriteFile(fixture, []byte("clean content\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		git(t, "add", "fixture.txt")
		code, stdout, stderr := run(t)
		if code != 0 || stdout != "ref-gate: clean\n" || stderr != "" {
			t.Fatalf("clean run = %d, stdout %q, stderr %q", code, stdout, stderr)
		}
		if err := os.WriteFile(fixture, []byte("reference \xff to acme\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		git(t, "add", "fixture.txt")
		code, _, stderr = run(t)
		if code != 1 || stderr != "fixture.txt:1: reference \uFFFD to acme\n" {
			t.Fatalf("malformed content run = %d, %q", code, stderr)
		}

		t.Run("malformed filename", func(t *testing.T) {
			requireInvalidUTF8Filenames(t)
			if err := os.WriteFile(fixture, []byte("clean content\n"), 0o600); err != nil {
				t.Fatal(err)
			}
			git(t, "add", "fixture.txt")
			invalidPath := filepath.Join(repository, "fixture\xff.txt")
			if err := os.WriteFile(invalidPath, []byte("reference to acme\n"), 0o600); err != nil {
				t.Fatal(err)
			}
			git(t, "add", "fixture\xff.txt")
			code, _, stderr := run(t)
			if code != 1 || stderr != "fixture\uFFFD.txt:1: reference to acme\n" {
				t.Fatalf("malformed filename run = %d, %q", code, stderr)
			}
		})
	})
}

func TestMainEndToEndRepositoryConfig(t *testing.T) {
	workingDir, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	configPath := filepath.Join(workingDir, "..", "ref-gate.config.json")
	former := strings.Join([]string{"seal", "ed"}, "")
	repository := createTrackedRepository(t, map[string]string{
		"docs/page.md": "see " + former + "/x for details\n",
	})
	run := func() (int, string, string) {
		t.Helper()
		var stdout, stderr bytes.Buffer
		code := Main(t.Context(), []string{"--config", configPath}, func(key string) string {
			if key == "GATE_ROOT" {
				return repository
			}
			return ""
		}, &stdout, &stderr)
		return code, stdout.String(), stderr.String()
	}

	code, stdout, stderr := run()
	if code != 1 || stdout != "" || stderr != "docs/page.md:1: see " + former + "/x for details\nSee README.md.\n" {
		t.Fatalf("staged sealed reference run = %d, stdout %q, stderr %q", code, stdout, stderr)
	}

	if err := os.WriteFile(filepath.Join(repository, "docs/page.md"), []byte("see the public docs\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	command := exec.CommandContext(t.Context(), "git", "-C", repository, "add", "docs/page.md")
	if output, err := command.CombinedOutput(); err != nil {
		t.Fatalf("git add docs/page.md: %v\n%s", err, output)
	}
	code, stdout, stderr = run()
	if code != 0 || stdout != "ref-gate: clean\n" || stderr != "" {
		t.Fatalf("staged clean content run = %d, stdout %q, stderr %q", code, stdout, stderr)
	}
}

func TestParseGitGrepOutput(t *testing.T) {
	t.Run("parses records and reports the UTF-16 offset", func(t *testing.T) {
		got, err := ParseGitGrepOutput("f\x001\x00acme\n")
		if err != nil || !reflect.DeepEqual(got, []string{"f\x001\x00acme"}) {
			t.Fatalf("ParseGitGrepOutput = %#v, %v", got, err)
		}
		_, err = ParseGitGrepOutput("😀\x00x")
		if err == nil || err.Error() != "unparsable git grep output at offset 0" {
			t.Fatalf("ParseGitGrepOutput error = %v", err)
		}
	})
}

func TestRepositoryPrefilterKeepsEveryConfiguredPattern(t *testing.T) {
	t.Run("the prefilter keeps a hit for every configured pattern", func(t *testing.T) {
		workingDir, err := os.Getwd()
		if err != nil {
			t.Fatal(err)
		}
		configPath := filepath.Join(workingDir, "..", "ref-gate.config.json")
		config, err := LoadConfig(configPath)
		if err != nil {
			t.Fatal(err)
		}

		name := strings.Join([]string{"or", "ion"}, "")
		former := strings.Join([]string{"seal", "ed"}, "")
		issue := strings.Join([]string{"SE", "A-12"}, "")
		samples := []string{
			"the " + name + " repo",
			"see " + former + "/apps",
			former + " tools/gate.ts",
			"the " + former + "-monorepo",
			former + "'s docs",
			"the " + former + " platform",
			"see " + issue,
		}
		if len(samples) != len(config.Patterns) {
			t.Fatalf("samples count = %d; want %d", len(samples), len(config.Patterns))
		}

		repository := createTrackedRepository(t, map[string]string{
			"fixture.txt": strings.Join(samples, "\n") + "\n",
		})
		hits, err := GitGrep(t.Context(), repository, config.Prefilter)
		if err != nil {
			t.Fatal(err)
		}
		violations, err := FindViolations(config, hits)
		if err != nil {
			t.Fatal(err)
		}
		want := make([]Reference, 0, len(samples))
		for index, sample := range samples {
			want = append(want, Reference{File: "fixture.txt", Line: index + 1, Text: sample})
		}
		if !reflect.DeepEqual(violations, want) {
			t.Fatalf("FindViolations = %#v; want %#v", violations, want)
		}
	})
}

func TestRepositoryConfigRejectsSealedReferences(t *testing.T) {
	workingDir, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	config, err := LoadConfig(filepath.Join(workingDir, "..", "ref-gate.config.json"))
	if err != nil {
		t.Fatal(err)
	}

	former := strings.Join([]string{"seal", "ed"}, "")
	tests := []struct {
		name     string
		path     string
		text     string
		wantCode int
		wantLine string
	}{
		{
			name:     "a former-name path reference in a non-allowlisted file fails the gate",
			path:     "docs/page.md",
			text:     "see " + former + "/x for details\n",
			wantCode: 1,
			wantLine: "docs/page.md:1: see " + former + "/x for details\n",
		},
		{
			name:     "a file without a sealed reference passes the gate",
			path:     "docs/page.md",
			text:     "see the public docs\n",
			wantCode: 0,
			wantLine: "ref-gate: clean\n",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			repository := createTrackedRepository(t, map[string]string{test.path: test.text})
			var stdout, stderr bytes.Buffer
			code := runOnce(t.Context(), repository, config, GitGrep, &stdout, &stderr)
			if code != test.wantCode {
				t.Fatalf("runOnce = %d, stdout %q, stderr %q; want %d", code, stdout.String(), stderr.String(), test.wantCode)
			}
			got := stdout.String() + stderr.String()
			if !strings.Contains(got, test.wantLine) {
				t.Fatalf("output = %q; want it to contain %q", got, test.wantLine)
			}
		})
	}
}
