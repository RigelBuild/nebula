// SPDX-License-Identifier: MIT OR Apache-2.0

package golang

import (
	"fmt"
	"go/build"
	"go/parser"
	"go/token"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"

	"github.com/RigelBuild/nebula/tools/code-shape-gate/codeshape"
)

func TestGoCollectorFixture(t *testing.T) {
	root := newFixtureRepo(t)
	trackedFile(t, root, "go.mod", "module example.com/fixture\n\ngo 1.25\n")
	var source strings.Builder
	source.WriteString("package fixture\n")
	for i := range 25 {
		fmt.Fprintf(&source, "func F%d() {\n", i)
		for range 41 {
			source.WriteString("println(1)\n")
		}
		source.WriteString("}\n")
	}
	trackedFile(t, root, "fixture.go", source.String())
	commitFiles(t, root)
	cfg := testConfig()
	cfg.Functions = codeshape.FunctionLimits{Go: codeshape.GoFunctionLimits{Cognitive: 20, Lines: 60, Statements: 40},
		TS: codeshape.TSFunctionLimits{Cognitive: 0, Lines: 0}}
	values, _, err := GoMetrics(t.Context(), root, cfg)
	if err != nil {
		t.Fatal(err)
	}
	count := 0
	for _, entry := range values[codeshape.MetricGoStatements]["fixture.go"] {
		if entry.Value > 40 {
			count++
		}
	}
	if count != 25 {
		t.Fatalf("got %d offenders, want 25: %#v", count, values)
	}
	binary, err := exec.LookPath("golangci-lint")
	if err != nil {
		t.Fatal(err)
	}
	report, err := runGolangci(t.Context(), binary, root, ".", runtime.GOOS, "funlen", 10, 10, cfg)
	if err != nil {
		t.Fatal(err)
	}
	if len(report.Issues) != 25 {
		t.Fatalf("one funlen run reported %d issues for 25 functions exceeding both limits", len(report.Issues))
	}
}

// TestGoMetricsThroughSymlinkedRoot opens the repository through a symlink. golangci-lint reports the resolved
// path for the directory it runs in, so the gate must resolve the root too. Without that, every diagnostic fails
// with errGoSourceUnknown. The test runs on any platform with symlinks, not only darwin.
func TestGoMetricsThroughSymlinkedRoot(t *testing.T) {
	root := goTestRepo(t, "package p\nfunc Large() {\n"+strings.Repeat("println(1)\n", 41)+"}\n")
	link := filepath.Join(t.TempDir(), "repo-link")
	err := os.Symlink(root, link)
	if err != nil {
		t.Skipf("symlinks unavailable: %v", err)
	}
	values, _, err := GoMetrics(t.Context(), link, testConfig())
	if err != nil {
		t.Fatal(err)
	}
	if len(values[codeshape.MetricGoStatements]["x.go"]) != 1 {
		t.Fatalf("symlinked root: %#v", values[codeshape.MetricGoStatements])
	}
}

// TestGoMetricsMeasuresSymlinkedFile measures a Go file that is a relative symlink inside the repository. The
// reported path must keep the symlink's own name (pkg/link.go), not the target's name. Resolving the whole path
// would report it under the target's name and lose the measurement, so the value would be 0 instead of 41.
func TestGoMetricsMeasuresSymlinkedFile(t *testing.T) {
	root := goTestRepo(t, "package p\nfunc Parent() {}\n")
	trackedFile(t, root, "shared/target.go", "package p\nfunc Large() {\n"+strings.Repeat("println(1)\n", 41)+"}\n")
	err := os.MkdirAll(filepath.Join(root, "pkg"), 0o755)
	if err != nil {
		t.Fatal(err)
	}
	err = os.Symlink(filepath.Join("..", "shared", "target.go"), filepath.Join(root, "pkg", "link.go"))
	if err != nil {
		t.Skipf("symlinks unavailable: %v", err)
	}
	commitFiles(t, root)
	values, _, err := GoMetrics(t.Context(), root, testConfig())
	if err != nil {
		t.Fatal(err)
	}
	entries := values[codeshape.MetricGoStatements]["pkg/link.go"]
	if len(entries) != 1 || entries[0].Value != 41 {
		t.Fatalf("pkg/link.go entries = %#v; want one entry with value 41 (all: %#v)",
			entries, values[codeshape.MetricGoStatements])
	}
}

func TestGoInitIDsStableWhenDifferentFunctionAdded(t *testing.T) {
	ids := func(source string) []string {
		set := token.NewFileSet()
		file, err := parser.ParseFile(set, "x.go", source, 0)
		if err != nil {
			t.Fatal(err)
		}
		functions := goFunctions(file, set)
		result := []string{}
		for _, fn := range functions {
			if strings.HasPrefix(fn.id, "init") {
				result = append(result, fn.id)
			}
		}
		return result
	}
	a := ids("package p\nfunc init() {}\nfunc init() {}")
	b := ids("package p\nfunc other() {}\nfunc init() {}\nfunc init() {}")
	if len(a) != 2 || a[0] == a[1] || strings.Join(a, ",") != strings.Join(b, ",") {
		t.Fatalf("unstable ids: %v %v", a, b)
	}
}

func TestGoTopLevelLiteralIdentity(t *testing.T) {
	ids := func(source string) []goFunction {
		set := token.NewFileSet()
		file, err := parser.ParseFile(set, "x.go", source, 0)
		if err != nil {
			t.Fatal(err)
		}
		return goFunctions(file, set)
	}
	a := ids("package p\nvar target = func() {}")
	b := ids("package p\nvar other = func() {}\nvar target = func() {}")
	if a[0].id != "target" || b[1].id != a[0].id {
		t.Fatalf("ids %v %v", a, b)
	}
}

func TestGoSuppressionFinding(t *testing.T) {
	root := newFixtureRepo(t)
	trackedFile(t, root, "go.mod", "module example.com/x\n\ngo 1.25\n")
	trackedFile(t, root, "x.go", "package p\n//nolint:gocognit,funlen\n//nolint:all\n"+
		"//nolint\n//nolint:gocyclo\n//nolint:unused\nfunc x() {}\n")
	commitFiles(t, root)
	findings, err := SuppressionFindings(t.Context(), root, testConfig())
	if err != nil || len(findings) != 7 || findings[0].Path != "x.go:2" {
		t.Fatalf("findings=%v err=%v", findings, err)
	}
}
func goTestRepo(t *testing.T, source string) string {
	t.Helper()
	root := newFixtureRepo(t)
	writeConfigFiles(t, root, validConfig, "files: {}\n")
	trackedFile(t, root, "go.mod", "module example.com/fixture\n\ngo 1.25\n")
	trackedFile(t, root, "x.go", source)
	commitFiles(t, root)
	return root
}
func TestGoNestedModules(t *testing.T) {
	root := goTestRepo(t, "package p\nfunc Parent() {\n"+strings.Repeat("println(1)\n", 41)+"}\n")
	trackedFile(t, root, "child/go.mod", "module example.com/child\n\ngo 1.25\n")
	trackedFile(t, root, "child/child.go", "package child\nfunc Child() {\n"+strings.Repeat("println(1)\n", 41)+"}\n")
	commitFiles(t, root)
	values, _, err := GoMetrics(t.Context(), root, testConfig())
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"x.go", "child/child.go"} {
		entries := values[codeshape.MetricGoStatements][path]
		if len(entries) != 1 || entries[0].Value != 41 {
			t.Fatalf("%s: %#v", path, entries)
		}
	}
	if len(values[codeshape.MetricGoStatements]) != 2 {
		t.Fatalf("unexpected paths: %#v", values[codeshape.MetricGoStatements])
	}
}

func TestGoExcludedAndUnbuiltFiles(t *testing.T) {
	root := goTestRepo(t, "package p\nfunc Parent() {}\n")
	offender := "package fixture\nfunc Large() {\n" + strings.Repeat("println(1)\n", 41) + "}\n"
	trackedFile(t, root, "fixtures/x.go", offender)
	trackedFile(t, root, "excluded/x.go", offender)
	trackedFile(t, root, "tagged.go", "//go:build integration\n\n"+offender)
	trackedFile(t, root, "platform_windows.go", strings.Replace(offender, "package fixture", "package p", 1))
	commitFiles(t, root)
	cfg := testConfig()
	cfg.Exclude = []string{"excluded/**"}
	values, skips, err := GoMetrics(t.Context(), root, cfg)
	if err != nil {
		t.Fatal(err)
	}
	if len(skips) != 1 || skips[0].Path != "tagged.go" || len(values[codeshape.MetricGoStatements]) != 2 {
		t.Fatalf("skips=%v measurements=%v", skips, values[codeshape.MetricGoStatements])
	}
}

func TestGoOtherGOOSFilesMeasured(t *testing.T) {
	root := goTestRepo(t, "package p\nfunc Parent() {\n"+strings.Repeat("println(1)\n", 41)+"}\n")
	body := "() {\n" + strings.Repeat("println(1)\n", 42) + "}\n"
	trackedFile(t, root, "x_darwin.go", "package p\nfunc Darwin"+body)
	trackedFile(t, root, "x_windows.go", "package p\nfunc Windows"+body)
	trackedFile(t, root, "both.go", "//go:build darwin || windows\n\npackage p\nfunc Both"+body)
	commitFiles(t, root)
	values, skips, err := GoMetrics(t.Context(), root, testConfig())
	if err != nil {
		t.Fatal(err)
	}
	if len(skips) != 0 {
		t.Fatalf("skips=%v", skips)
	}
	want := map[string]int{"x.go": 41, "x_darwin.go": 42, "x_windows.go": 42, "both.go": 42}
	statements := values[codeshape.MetricGoStatements]
	if len(statements) != len(want) {
		t.Fatalf("unexpected paths: %#v", statements)
	}
	for path, value := range want {
		for _, metric := range []codeshape.Metric{
			codeshape.MetricGoStatements, codeshape.MetricGoLines, codeshape.MetricGoCognitive,
		} {
			if len(values[metric][path]) != 1 {
				t.Fatalf("%s %s: %#v", metric, path, values[metric][path])
			}
		}
		if entries := statements[path]; entries[0].Value != value {
			t.Fatalf("%s: %#v", path, entries)
		}
	}
}
func TestGoExcludedModule(t *testing.T) {
	root := goTestRepo(t, "package p\nfunc Parent() {}\n")
	trackedFile(t, root, "excluded/go.mod", "module example.com/excluded\n\ngo 1.25\n")
	trackedFile(t, root, "excluded/x.go", "not valid go")
	commitFiles(t, root)
	cfg := testConfig()
	cfg.Exclude = []string{"excluded/**"}
	_, _, err := GoMetrics(t.Context(), root, cfg)
	if err != nil {
		t.Fatal(err)
	}
	_, err = SuppressionFindings(t.Context(), root, cfg)
	if err != nil {
		t.Fatal(err)
	}
}
func TestGoBareAndAllSuppressions(t *testing.T) {
	root := goTestRepo(t, "package p\n//nolint\n//nolint:all\nfunc F() {}\n")
	findings, err := SuppressionFindings(t.Context(), root, testConfig())
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range []int{2, 3} {
		for _, metric := range []codeshape.Metric{codeshape.MetricGoCognitive, codeshape.MetricGoLines} {
			found := false
			for _, finding := range findings {
				if finding.Path == fmt.Sprintf("x.go:%d", line) && finding.Value == 1 && finding.Metric == metric {
					found = true
				}
			}
			if !found {
				t.Fatalf("missing %s line %d: %#v", metric, line, findings)
			}
		}
	}
}

func TestGoLoneOtherGOOSFileMeasured(t *testing.T) {
	root := goTestRepo(t, "package p\nfunc Parent() {}\n")
	trackedFile(t, root, "x_darwin.go", "package p\nfunc Darwin() {\n"+strings.Repeat("println(1)\n", 41)+"}\n")
	commitFiles(t, root)
	cfg := testConfig()
	cfg.Functions = codeshape.FunctionLimits{Go: codeshape.GoFunctionLimits{Cognitive: 20, Lines: 60, Statements: 40},
		TS: codeshape.TSFunctionLimits{Cognitive: 0, Lines: 0}}
	values, skips, err := GoMetrics(t.Context(), root, cfg)
	if err != nil {
		t.Fatal(err)
	}
	if len(skips) != 0 {
		t.Fatalf("skips=%v", skips)
	}
	entries := values[codeshape.MetricGoStatements]["x_darwin.go"]
	if len(entries) != 1 || entries[0].Value != 41 {
		t.Fatalf("x_darwin.go: %#v", entries)
	}
}

func TestGoOtherGOOSCgoFileUnmeasured(t *testing.T) {
	other := "darwin"
	if build.Default.GOOS == other {
		other = "windows"
	}
	path := "c_" + other + ".go"
	root := goTestRepo(t, "package p\nfunc Parent() {}\n")
	trackedFile(t, root, path, "package p\nimport \"C\"\nfunc Cgo() {\n"+strings.Repeat("println(1)\n", 41)+"}\n")
	commitFiles(t, root)
	values, skips, err := GoMetrics(t.Context(), root, testConfig())
	if err != nil {
		t.Fatal(err)
	}
	if len(skips) != 1 || skips[0].Path != path || skips[0].Unmeasured == nil ||
		!strings.Contains(skips[0].Reason, "cgo") {
		t.Fatalf("skips=%#v", skips)
	}
	if entries := values[codeshape.MetricGoStatements][path]; len(entries) != 0 {
		t.Fatalf("cgo file measured: %#v", entries)
	}
}

func TestGoFilesAssignedToHostThenFirstMatch(t *testing.T) {
	root := goTestRepo(t, "package p\nfunc Parent() {}\n")
	trackedFile(t, root, "both.go", "//go:build darwin || windows\n\npackage p\nfunc Both() {}\n")
	commitFiles(t, root)
	files, skips, err := parseGoSources(root, ".", []string{"both.go", "x.go"}, testConfig())
	if err != nil {
		t.Fatal(err)
	}
	if len(skips) != 0 {
		t.Fatalf("skips=%v", skips)
	}
	if got := files["x.go"].goos; got != build.Default.GOOS {
		t.Fatalf("x.go measured under %q, want host %q", got, build.Default.GOOS)
	}
	// MeasuredGOOS order is host, then linux, darwin, windows: first match wins.
	want := "darwin"
	if build.Default.GOOS == "windows" {
		want = "windows"
	}
	if got := files["both.go"].goos; got != want {
		t.Fatalf("both.go measured under %q, want %q", got, want)
	}
}

func TestGoOnlyHostPassWithoutOtherGOOSFiles(t *testing.T) {
	root := goTestRepo(t, "package p\nfunc Parent() {}\n")
	log := filepath.Join(t.TempDir(), "goos.log")
	dir := t.TempDir()
	script := "#!/bin/sh\nif [ \"$1\" = --version ]; then echo 'golangci-lint has version 2.15.0'; exit 0; fi\n" +
		"echo \"$GOOS\" >> '" + log + "'\n" +
		"printf '%s' '{\"Issues\":[],\"Report\":{\"Linters\":[" +
		"{\"Name\":\"gocognit\",\"Enabled\":true},{\"Name\":\"funlen\",\"Enabled\":true}]}}'\n"
	err := os.WriteFile(filepath.Join(dir, "golangci-lint"), []byte(script), 0o755)
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	_, _, err = GoMetrics(t.Context(), root, testConfig())
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(log)
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for goos := range strings.FieldsSeq(string(data)) {
		seen[goos] = true
	}
	if len(seen) != 1 || !seen[build.Default.GOOS] {
		t.Fatalf("golangci-lint ran for GOOS %v, want only host %q", seen, build.Default.GOOS)
	}
}

// TestGoSharedFileCountedOnceUnderItsAssignedGOOS pins the count-once invariant:
// a file built for two GOOS sets is assigned to one of them, and a pass for the
// other GOOS must not record a value for it. The fake linter reports a larger
// value under GOOS=windows; only the assignment filter keeps it out.
func TestGoSharedFileCountedOnceUnderItsAssignedGOOS(t *testing.T) {
	root := goTestRepo(t, "package p\nfunc Parent() {}\n")
	trackedFile(t, root, "both.go", "//go:build darwin || windows\n\npackage p\nfunc Both() {\n"+
		strings.Repeat("println(1)\n", 41)+"}\n")
	// A windows-only file makes the windows pass run, so it can offer both.go a value.
	trackedFile(t, root, "w_windows.go", "package p\nfunc W() {}\n")
	commitFiles(t, root)
	dir := t.TempDir()
	script := "#!/bin/sh\nif [ \"$1\" = --version ]; then echo 'golangci-lint has version 2.15.0'; exit 0; fi\n" +
		"linter=\"\"\nwhile [ $# -gt 0 ]; do if [ \"$1\" = --enable-only ]; then linter=$2; fi; shift; done\n" +
		"if [ \"$linter\" != funlen ]; then " +
		"printf '%s' '{\"Issues\":[],\"Report\":{\"Linters\":[{\"Name\":\"'\"$linter\"'\",\"Enabled\":true}]}}'; " +
		"exit 0; fi\n" +
		"value=41\nif [ \"$GOOS\" = windows ]; then value=99; fi\n" +
		"printf '%s' \"{\\\"Issues\\\":[{\\\"FromLinter\\\":\\\"funlen\\\",\\\"Text\\\":" +
		"\\\"Func Both is too long ($value > 40)\\\"," +
		"\\\"Pos\\\":{\\\"Filename\\\":\\\"both.go\\\",\\\"Line\\\":4,\\\"Column\\\":1}}],\\\"Report\\\":{\\\"Linters\\\":" +
		"[{\\\"Name\\\":\\\"funlen\\\",\\\"Enabled\\\":true}]}}\"\n" +
		"exit 1\n"
	err := os.WriteFile(filepath.Join(dir, "golangci-lint"), []byte(script), 0o755)
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	values, _, err := GoMetrics(t.Context(), root, testConfig())
	if err != nil {
		t.Fatal(err)
	}
	entries := values[codeshape.MetricGoStatements]["both.go"]
	if len(entries) != 1 || entries[0].Value == 99 {
		t.Fatalf("other GOOS pass leaked into both.go: %#v", entries)
	}
}

// TestGoHostCgoFileStaysMeasured pins the host-GOOS cgo behavior: a file built
// for the host GOOS is measured as before, not reported as unmeasured. Its
// CGO_ENABLED=0 measurement stays a silent 0, as it was on base.
func TestGoHostCgoFileStaysMeasured(t *testing.T) {
	path := "c_" + build.Default.GOOS + ".go"
	root := goTestRepo(t, "package p\nfunc Parent() {}\n")
	trackedFile(t, root, path, "package p\nimport \"C\"\nfunc Cgo() {}\n")
	commitFiles(t, root)
	files, skips, err := parseGoSources(root, ".", []string{path, "x.go"}, testConfig())
	if err != nil {
		t.Fatal(err)
	}
	if len(skips) != 0 {
		t.Fatalf("host cgo file skipped: %#v", skips)
	}
	if got := files[path]; got.goos != build.Default.GOOS || len(got.functions) != 1 {
		t.Fatalf("%s: goos=%q functions=%d", path, got.goos, len(got.functions))
	}
}

func TestGolangciCacheDirUsesCallerRoot(t *testing.T) {
	root := t.TempDir()
	t.Setenv("GOLANGCI_LINT_CACHE", root)
	dir, err := golangciCacheDir("darwin")
	if err != nil {
		t.Fatal(err)
	}
	if want := filepath.Join(root, "darwin"); dir != want {
		t.Fatalf("cache dir %q, want %q", dir, want)
	}
	_, err = os.Stat(dir)
	if err != nil {
		t.Fatal(err)
	}
}

func TestGolangciCacheDirDefaultsToUserCache(t *testing.T) {
	t.Setenv("GOLANGCI_LINT_CACHE", "")
	t.Setenv("HOME", t.TempDir())
	t.Setenv("XDG_CACHE_HOME", t.TempDir())
	base, err := os.UserCacheDir()
	if err != nil {
		t.Fatal(err)
	}
	dir, err := golangciCacheDir("darwin")
	if err != nil {
		t.Fatal(err)
	}
	if want := filepath.Join(base, "golangci-lint-code-shape", "darwin"); dir != want {
		t.Fatalf("cache dir %q, want %q", dir, want)
	}
}

func TestRunGolangciUsesUniqueTempAndPreservesFindings(t *testing.T) {
	dir := t.TempDir()
	binary := filepath.Join(dir, "golangci-lint")
	log := filepath.Join(dir, "lockdirs")
	script := "#!/bin/sh\n" +
		"if [ \"$1\" = --version ]; then echo 'golangci-lint has version 2.15.0'; exit 0; fi\n" +
		"printf '%s\\n' \"$TMPDIR\" >> '" + log + "'\n" +
		"printf '%s' '{\"Issues\":[{\"FromLinter\":\"gocognit\",\"Text\":\"cognitive complexity 5 of func\",\"Pos\":{\"Filename\":\"x.go\",\"Line\":1,\"Column\":1}}],\"Report\":{\"Linters\":[{\"Name\":\"gocognit\",\"Enabled\":true}]}}'\n" +
		"exit 1\n"
	if err := os.WriteFile(binary, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	for range 2 {
		report, err := runGolangci(t.Context(), binary, root, ".", runtime.GOOS, "gocognit", 0, 0, testConfig())
		if err != nil {
			t.Fatal(err)
		}
		if len(report.Issues) != 1 {
			t.Fatalf("runGolangci() returned %d issues, want 1", len(report.Issues))
		}
	}
	data, err := os.ReadFile(log)
	if err != nil {
		t.Fatal(err)
	}
	paths := strings.Fields(string(data))
	if len(paths) != 2 || paths[0] == paths[1] {
		t.Fatalf("golangci-lint TMPDIRs = %v, want two unique directories", paths)
	}
	for _, path := range paths {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatalf("temporary directory %q remains after run: %v", path, err)
		}
	}
}

// TestRunGolangciReturnsTempDirRemovalError pins that a failed removal of the
// per-invocation temporary directory is returned, not dropped. The fake linter
// makes its own temporary directory unwritable, so removing the config file in
// it fails with permission denied. Cleanup restores write access so t.TempDir
// can remove the tree.
func TestRunGolangciReturnsTempDirRemovalError(t *testing.T) {
	base := t.TempDir()
	t.Setenv("TMPDIR", base)
	dir := t.TempDir()
	binary := filepath.Join(dir, "golangci-lint")
	record := filepath.Join(dir, "tmpdir")
	script := "#!/bin/sh\n" +
		"printf '%s' \"$TMPDIR\" > '" + record + "'\n" +
		"chmod 0555 \"$TMPDIR\"\n" +
		"printf '%s' '{\"Issues\":[],\"Report\":{\"Linters\":[{\"Name\":\"gocognit\",\"Enabled\":true}]}}'\n"
	if err := os.WriteFile(binary, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		data, err := os.ReadFile(record)
		if err != nil {
			return
		}
		err = os.Chmod(string(data), 0o700)
		if err != nil {
			t.Errorf("restore temporary directory mode: %v", err)
		}
	})
	root := t.TempDir()
	_, err := runGolangci(t.Context(), binary, root, ".", runtime.GOOS, "gocognit", 0, 0, testConfig())
	if err == nil || !strings.Contains(err.Error(), "remove golangci-lint temporary directory") {
		t.Fatalf("runGolangci() error = %v, want temporary directory removal error", err)
	}
}

// TestRunGolangciConcurrentInvocationsDoNotRefuse runs two golangci-lint invocations at the same time. The fake
// linter models the host lock os.TempDir()/golangci-lint.lock as an exclusive create, so a shared TMPDIR makes
// the second run refuse. Each run then waits in a file barrier until the other has started, so the runs overlap
// by construction rather than by timing. Both runs must return a nil error and their own findings.
func TestRunGolangciConcurrentInvocationsDoNotRefuse(t *testing.T) {
	dir := t.TempDir()
	binary := filepath.Join(dir, "golangci-lint")
	arrived := filepath.Join(dir, "arrived-")
	script := "#!/bin/sh\n" +
		"name=$(basename \"$(pwd -P)\")\n" +
		"set -C\n" +
		"if ! printf '' > \"$TMPDIR/golangci-lint.lock\"; then exit 2; fi\n" +
		"touch '" + arrived + "'\"$name\"\n" +
		"waited=0\n" +
		"while [ ! -e '" + arrived + "a' ] || [ ! -e '" + arrived + "b' ]; do\n" +
		"  waited=$((waited + 1))\n" +
		"  if [ \"$waited\" -gt 200 ]; then exit 3; fi\n" +
		"  sleep 0.05\n" +
		"done\n" +
		"rm -f \"$TMPDIR/golangci-lint.lock\"\n" +
		"printf '{\"Issues\":[{\"FromLinter\":\"gocognit\",\"Text\":\"cognitive complexity 5 of func\",\"Pos\":{\"Filename\":\"%s/x.go\",\"Line\":1,\"Column\":1}}],\"Report\":{\"Linters\":[{\"Name\":\"gocognit\",\"Enabled\":true}]}}' \"$name\"\n" +
		"exit 1\n"
	if err := os.WriteFile(binary, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	modules := []string{"a", "b"}
	for _, module := range modules {
		if err := os.Mkdir(filepath.Join(root, module), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	reports := make([]golangciReport, len(modules))
	errs := make([]error, len(modules))
	var wg sync.WaitGroup
	for i, module := range modules {
		wg.Go(func() {
			reports[i], errs[i] = runGolangci(
				t.Context(), binary, root, module, runtime.GOOS, "gocognit", 0, 0, testConfig())
		})
	}
	wg.Wait()
	for i, module := range modules {
		if errs[i] != nil {
			t.Fatalf("runGolangci(%q) error = %v, want nil", module, errs[i])
		}
		if len(reports[i].Issues) != 1 {
			t.Fatalf("runGolangci(%q) returned %d issues, want 1", module, len(reports[i].Issues))
		}
		if got, want := reports[i].Issues[0].Pos.Filename, module+"/x.go"; got != want {
			t.Errorf("runGolangci(%q) issue file = %q, want %q", module, got, want)
		}
	}
}
