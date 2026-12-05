// SPDX-License-Identifier: MIT OR Apache-2.0

package golang

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"github.com/RigelBuild/nebula/tools/code-shape-gate/codeshape"
)

var (
	gocognitValue      = regexp.MustCompile(`cognitive complexity ([0-9]+) of func`)
	funlenValue        = regexp.MustCompile(`\(([0-9]+) > [0-9]+\)`)
	errGoLintMissing   = errors.New("measurement omitted")
	errGoMetricParse   = errors.New("cannot parse value")
	errGoMetricInvalid = errors.New("invalid value")
)

//nolint:tagliatelle // external wire format
type golangciReport struct {
	Issues []struct {
		FromLinter string `json:"FromLinter"`
		Text       string `json:"Text"`
		Pos        struct {
			Filename string `json:"Filename"`
			Line     int    `json:"Line"`
			Column   int    `json:"Column"`
		} `json:"Pos"`
	} `json:"Issues"`
	Report struct {
		Error   string `json:"Error"`
		Linters []struct {
			Name    string `json:"Name"`
			Enabled bool   `json:"Enabled"`
		} `json:"Linters"`
	} `json:"Report"`
}

//nolint:nonamedreturns // the deferred removal joins its error into the result
func runGolangci(
	ctx context.Context,
	binary, root, module, goos, linter string,
	lines, statements int,
	cfg codeshape.Config,
) (report golangciReport, err error) {
	configuration := fmt.Sprintf(
		"version: '2'\nlinters:\n  default: none\n  enable:\n    - %s\n"+
			"  settings:\n    gocognit:\n      min-complexity: %d\n    funlen:\n"+
			"      lines: %d\n      statements: %d\n      ignore-comments: true\n"+
			"issues:\n  max-issues-per-linter: 0\n  max-same-issues: 0\n",
		linter,
		cfg.Functions.Go.Cognitive,
		lines,
		statements,
	)
	temporaryDir, err := os.MkdirTemp("", "code-shape-golangci-*")
	if err != nil {
		return golangciReport{}, fmt.Errorf("create golangci-lint temporary directory: %w", err)
	}
	defer func() {
		removeErr := os.RemoveAll(temporaryDir)
		if removeErr != nil {
			err = errors.Join(err, fmt.Errorf("remove golangci-lint temporary directory: %w", removeErr))
		}
	}()
	temporary, err := os.CreateTemp(temporaryDir, "config-*.yml")
	if err != nil {
		return golangciReport{}, fmt.Errorf("create golangci-lint config: %w", err)
	}
	return runGolangciWithConfig(ctx, binary, root, module, goos, linter, configuration, temporary, temporaryDir)
}

func runGolangciWithConfig(
	ctx context.Context, binary, root, module, goos, linter, configuration string, temporary *os.File, temporaryDir string,
) (golangciReport, error) {
	var err error
	_, err = temporary.WriteString(configuration)
	if err != nil {
		closeErr := temporary.Close()
		if closeErr != nil {
			err = errors.Join(err, fmt.Errorf("close golangci-lint config: %w", closeErr))
		}
		return golangciReport{}, fmt.Errorf("write golangci-lint config: %w", err)
	}
	err = temporary.Close()
	if err != nil {
		return golangciReport{}, fmt.Errorf("close golangci-lint config: %w", err)
	}
	// golangci-lint uses os.TempDir()/golangci-lint.lock as a host-wide run lock.
	// Each invocation gets a private temp directory so runs retain the lock but
	// do not contend with independent code-shape-gate invocations.
	//nolint:gosec // G204: execute the configured golangci-lint binary
	command := exec.CommandContext(ctx, binary, "run", "--config", temporary.Name(), "--enable-only", linter,
		"--output.json.path", "stdout", "--path-mode", "abs", "--show-stats=false", "--uniq-by-line=false",
		"--max-issues-per-linter", "0", "--max-same-issues", "0", "./...")
	command.Dir = filepath.Join(root, filepath.FromSlash(module))
	cache, err := golangciCacheDir(goos)
	if err != nil {
		return golangciReport{}, err
	}
	command.Env = append(os.Environ(), "CGO_ENABLED=0", "GOOS="+goos, "TMPDIR="+temporaryDir, "TMP="+temporaryDir, "TEMP="+temporaryDir, "GOLANGCI_LINT_CACHE="+cache)
	var stdout, stderr bytes.Buffer
	command.Stdout = &stdout
	command.Stderr = &stderr
	runErr := command.Run()
	if runErr != nil {
		var exitError *exec.ExitError
		if !errors.As(runErr, &exitError) || exitError.ExitCode() != 1 {
			return golangciReport{}, fmt.Errorf("golangci-lint %s failed in %q: %w: %s",
				linter, module, runErr, strings.TrimSpace(stderr.String()))
		}
	}
	var report golangciReport
	err = json.Unmarshal(stdout.Bytes(), &report)
	if err != nil {
		return golangciReport{}, fmt.Errorf("parse golangci-lint %s output in %q: %w", linter, module, err)
	}
	if report.Report.Error != "" {
		return golangciReport{}, fmt.Errorf("golangci-lint %s %w: %s", linter, errGoLintReport, report.Report.Error)
	}
	if runErr != nil && len(report.Issues) == 0 {
		return golangciReport{}, fmt.Errorf("golangci-lint %s failed without issues: %w", linter, runErr)
	}
	enabled := false
	for _, entry := range report.Report.Linters {
		if entry.Name == linter && entry.Enabled {
			enabled = true
		}
	}
	if !enabled {
		return golangciReport{}, fmt.Errorf("golangci-lint output omitted enabled %s measurement: %w",
			linter, errGoLintMissing)
	}
	return report, nil
}

// golangciCacheDir returns a cache directory for one GOOS pass. The package
// cache key omits GOOS, so passes that share a cache reuse each other's issues:
// a file built only for another GOOS would take the host pass's empty result.
// A caller-set GOLANGCI_LINT_CACHE is the root, so a persisted cache stays
// persisted; otherwise the root is the user cache directory. The root is made
// absolute because golangci-lint resolves the value in the module directory.
func golangciCacheDir(goos string) (string, error) {
	root := os.Getenv("GOLANGCI_LINT_CACHE")
	if root == "" {
		base, err := os.UserCacheDir()
		if err != nil {
			return "", fmt.Errorf("locate user cache for golangci-lint: %w", err)
		}
		root = filepath.Join(base, "golangci-lint-code-shape")
	}
	absRoot, err := filepath.Abs(root)
	if err != nil {
		return "", fmt.Errorf("resolve golangci-lint cache root %q: %w", root, err)
	}
	dir := filepath.Join(absRoot, goos)
	//nolint:gosec // G703: the cache root comes from the caller's own environment, not repository input
	err = os.MkdirAll(dir, 0o750)
	if err != nil {
		return "", fmt.Errorf("create golangci-lint cache %q: %w", dir, err)
	}
	return dir, nil
}

func metricValue(text string, metric codeshape.Metric) (int, error) {
	pattern := funlenValue
	if metric == codeshape.MetricGoCognitive {
		pattern = gocognitValue
	}
	matches := pattern.FindStringSubmatch(text)
	if len(matches) < 2 {
		return 0, fmt.Errorf("cannot parse %s value from %q: %w", metric, text, errGoMetricParse)
	}
	value, err := strconv.Atoi(matches[1])
	if err != nil || value <= 0 {
		return 0, fmt.Errorf("invalid %s value in %q: %w", metric, text, errGoMetricInvalid)
	}
	return value, nil
}
