// SPDX-License-Identifier: MIT OR Apache-2.0

package cli

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/RigelBuild/nebula/tools/code-shape-gate/codeshape"
)

// resolveBase returns the commit that ref names in this checkout. It tries ref
// as given. If that fails, it fetches ref at depth 1 from origin and reads the
// result as a commit. Only the literal main then tries origin/main. Any other
// ref fails, naming ref; it is never replaced by another base.
func resolveBase(ctx context.Context, root, ref string) (string, error) {
	commit, err := verifyCommit(ctx, root, ref)
	if err == nil {
		return commit, nil
	}
	err = fetchBaseDepthOne(ctx, root, ref)
	if err == nil {
		commit, err = verifyCommit(ctx, root, "FETCH_HEAD")
		if err == nil {
			return commit, nil
		}
		err = fmt.Errorf("fetched %q is not a commit: %w", ref, err)
	}
	if ref == "main" {
		commit, err = verifyCommit(ctx, root, "origin/main")
		if err == nil {
			return commit, nil
		}
	}
	return "", fmt.Errorf("base %q is not a commit here and origin did not supply one: %w", ref, err)
}

func verifyCommit(ctx context.Context, root, rev string) (string, error) {
	commit, err := gitOutput(ctx, root, "rev-parse", "--verify", "--end-of-options", rev+"^{commit}")
	if err != nil {
		return "", fmt.Errorf("resolve %q as a commit: %w", rev, err)
	}
	return string(commit), nil
}

// fetchBaseDepthOne fetches ref from origin at depth 1, leaving it in
// FETCH_HEAD. It never deepens history.
func fetchBaseDepthOne(ctx context.Context, root, ref string) error {
	output, err := gitOutput(ctx, root, "fetch", "--depth=1", "--end-of-options", "origin", ref)
	if err != nil {
		return fmt.Errorf("fetch %q from origin: %w: %s", ref, err, string(output))
	}
	return nil
}

// resolveMergeBase returns the merge base of HEAD and commit. ref is the name
// the user gave; it appears only in error messages.
func resolveMergeBase(ctx context.Context, root, ref, commit string) (string, error) {
	mergeBase, err := gitOutput(ctx, root, "merge-base", "HEAD", commit)
	if err != nil {
		exitError, ok := errors.AsType[*exec.ExitError](err)
		if ok && exitError.ExitCode() == 1 {
			return "", fmt.Errorf(
				"base %q has no common ancestor with HEAD: this checkout has no history that reaches it (shallow clone)",
				ref,
			)
		}
		return "", fmt.Errorf("find merge base with %q: %w", ref, err)
	}
	return string(mergeBase), nil
}

func measureBaseFindings(
	ctx context.Context,
	root, commit string,
	config codeshape.Config,
) ([]codeshape.Finding, codeshape.Snapshot, error) {
	parent, err := os.MkdirTemp("", "code-shape-gate-base-")
	if err != nil {
		return nil, codeshape.Snapshot{}, fmt.Errorf("create base worktree directory: %w", err)
	}
	baseRoot := filepath.Join(parent, "repo")
	output, err := gitOutput(ctx, root, "worktree", "add", "--detach", baseRoot, commit)
	worktreeAdded := err == nil
	if err != nil {
		err = fmt.Errorf("create base worktree at %q: %w: %s", commit, err, string(output))
	}
	var findings []codeshape.Finding
	var snapshot codeshape.Snapshot
	if err == nil {
		var inventoryErr error
		snapshot, inventoryErr = codeshape.Inventory(ctx, baseRoot, config)
		if inventoryErr != nil {
			err = fmt.Errorf("inventory base: %w", inventoryErr)
		}
	}
	if err == nil {
		policy, _, collectErr := collectMeasurements(ctx, baseRoot, config, &snapshot, io.Discard)
		if collectErr != nil {
			err = fmt.Errorf("collect base measurements: %w", collectErr)
		} else {
			findings = codeshape.Judge(config, codeshape.EmptyAllowlist(), codeshape.EmptyAllowlist(), snapshot)
			findings = append(findings, policy...)
			codeshape.SortFindings(findings)
		}
	}
	if worktreeAdded {
		//nolint:gosec // Fixed git argv; no shell.
		command := exec.CommandContext(context.WithoutCancel(ctx), "git", "worktree", "remove", "--force", baseRoot)
		command.Dir = root
		output, removeErr := command.CombinedOutput()
		if removeErr != nil {
			err = errors.Join(err, fmt.Errorf("remove base worktree: %w: %s", removeErr, strings.TrimSpace(string(output))))
		}
	}
	removeErr := os.RemoveAll(parent)
	if removeErr != nil {
		err = errors.Join(err, fmt.Errorf("remove base worktree directory: %w", removeErr))
	}
	if err != nil {
		return nil, codeshape.Snapshot{}, err
	}
	return findings, snapshot, nil
}

func gitOutput(ctx context.Context, root string, args ...string) ([]byte, error) {
	//nolint:gosec // Fixed git argv; no shell.
	command := exec.CommandContext(ctx, "git", args...)
	command.Dir = root
	output, err := command.CombinedOutput()
	return []byte(strings.TrimSpace(string(output))), err
}

// onlyNewOrWorsened keeps head findings that are new or worse than the base.
// A worsened finding is dropped when its head row is a ruled raise that covers the measured value.
func onlyNewOrWorsened(findings, base []codeshape.Finding, allow, baseAllow codeshape.Allowlist, moves ...codeshape.Move) []codeshape.Finding {
	baseValues := make(map[findingIdentity]int, len(base))
	for _, finding := range base {
		identity := findingIdentity{path: finding.Path, metric: finding.Metric}
		if previous, exists := baseValues[identity]; !exists || finding.Value > previous {
			baseValues[identity] = finding.Value
		}
	}
	current := findings[:0]
	raised := ruledRaisedValues(allow, baseAllow)
	moveValues := movedFindingValues(moves)
	for _, finding := range findings {
		identity := findingIdentity{path: finding.Path, metric: finding.Metric}
		previous, exists := baseValues[identity]
		if values := moveValues[identity]; len(values) > 0 && finding.Value <= values[0] {
			moveValues[identity] = values[1:]
			continue
		}
		if exists && finding.Value <= previous {
			continue
		}
		if value, ruled := raised[identity]; exists && ruled && finding.Value <= value {
			continue
		}
		current = append(current, finding)
	}
	return current
}

func movedFindingValues(moves []codeshape.Move) map[findingIdentity][]int {
	values := map[findingIdentity][]int{}
	for _, move := range moves {
		identity := findingIdentity{path: move.Path + "#" + move.ID, metric: move.Metric}
		values[identity] = append(values[identity], move.Value)
	}
	return values
}

// ruledRaisedValues maps each head allowlist row that is a ruled raise to its
// recorded value, keyed by the finding path and metric that row governs.
func ruledRaisedValues(allow, baseAllow codeshape.Allowlist) map[findingIdentity]int {
	raised := make(map[findingIdentity]int)
	for path, entry := range allow.Files {
		previous, exists := baseAllow.Files[path]
		if codeshape.RuledRaise(entry, previous, exists) {
			identity := findingIdentity{path: codeshape.DisplayPath(codeshape.MetricFiles, path), metric: codeshape.MetricFiles}
			raised[identity] = entry.Value
		}
	}
	for path, entry := range allow.Dirs {
		previous, exists := baseAllow.Dirs[path]
		if codeshape.RuledRaise(entry, previous, exists) {
			identity := findingIdentity{path: codeshape.DisplayPath(codeshape.MetricDirs, path), metric: codeshape.MetricDirs}
			raised[identity] = entry.Value
		}
	}
	for metric, paths := range allow.Functions {
		for path, entries := range paths {
			for _, entry := range entries {
				previous, exists := baseFunctionRow(baseAllow.Functions[metric][path], entry.ID)
				if codeshape.RuledRaise(entry, previous, exists) {
					identity := findingIdentity{path: path + "#" + entry.ID, metric: metric}
					raised[identity] = entry.Value
				}
			}
		}
	}
	return raised
}

// baseFunctionRow returns the base row for a function ID, if one exists.
func baseFunctionRow(entries []codeshape.Entry, id string) (codeshape.Entry, bool) {
	for _, entry := range entries {
		if entry.ID == id {
			return entry, true
		}
	}
	return codeshape.Entry{}, false
}

type findingIdentity struct {
	path   string
	metric codeshape.Metric
}

func staleAllowlistFindings(
	config codeshape.Config,
	allow codeshape.Allowlist,
	snapshot codeshape.Snapshot,
) []codeshape.Finding {
	all := codeshape.Judge(config, allow, codeshape.EmptyAllowlist(), snapshot)
	stale := make([]codeshape.Finding, 0, len(all))
	for _, finding := range all {
		if finding.Fix == "remove the stale allowlist entry" ||
			finding.Fix == "remove the allowlist entry after splitting or shrinking" {
			stale = append(stale, finding)
		}
	}
	return stale
}
