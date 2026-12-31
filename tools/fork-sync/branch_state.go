package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
)

// syncMainRef tracks the remote main branch, which the sync pull request merges into.
const syncMainRef = "refs/remotes/fork-sync/main"

// recordAt reads the fork's upstream record at revision and refuses one that tracks another upstream than want.
func recordAt(ctx context.Context, config forkConfig, revision string, want upstreamRecord) (upstreamRecord, error) {
	data, err := git(ctx, config.Root, nil, "show", revision+":forks/"+config.Name+"/upstream.json")
	if err != nil {
		return upstreamRecord{}, fmt.Errorf("read upstream record at %s: %w", revision, err)
	}
	record, err := decodeUpstreamRecord(data)
	if err != nil {
		return upstreamRecord{}, fmt.Errorf("upstream record at %s: %w", revision, err)
	}
	if record.Repo != want.Repo || record.Branch != want.Branch {
		return upstreamRecord{}, fmt.Errorf("upstream record at %s differs: %s %s, want %s %s", revision, record.Repo, record.Branch, want.Repo, want.Branch)
	}
	return record, nil
}

// mergeSelectedBranch merges the tip into the checked-out sync branch, from the upstream commit that branch records.
func mergeSelectedBranch(ctx context.Context, config forkConfig, temporary string, mainRecord, branchRecord upstreamRecord, tip string) (mergeResult, error) {
	for _, record := range []upstreamRecord{mainRecord, branchRecord} {
		if err := deepenUpstream(ctx, temporary, record, tip); err != nil {
			return mergeResult{}, err
		}
	}
	trees, err := prepareUpstreamTrees(ctx, config, temporary, branchRecord, tip, mainRecord.Keep)
	if err != nil {
		return mergeResult{}, err
	}
	firstSync := branchRecord.Commit == mainRecord.Commit
	if !trees.changed && firstSync {
		return mergeResult{}, errors.New("upstream commit advanced but its tree diff is empty")
	}
	merged, err := mergeUpstream(ctx, config, trees)
	if err != nil {
		return mergeResult{}, err
	}
	if !firstSync {
		if err := addEarlierConflicts(ctx, config, temporary, mainRecord, tip, &merged); err != nil {
			return mergeResult{}, err
		}
	}
	markers, err := hasSyncMarkers(ctx, config, trees.tip)
	if err != nil {
		return mergeResult{}, err
	}
	merged.conflict = merged.conflict || markers
	return merged, nil
}

// addEarlierConflicts merges the pull request's whole upstream range into main's fork tree without applying it.
// That finds conflicts from earlier sync commits, which the merge from the branch's own record no longer reports.
func addEarlierConflicts(ctx context.Context, config forkConfig, temporary string, mainRecord upstreamRecord, tip string, merged *mergeResult) error {
	// Kept fields must come from this range's base, not the branch record's.
	base, tipTree, err := mergeTrees(ctx, config, temporary, mainRecord.Commit, tip, mainRecord.Keep)
	if err != nil {
		return err
	}
	_, whole, err := mergeForkTree(ctx, config, syncMainRef, base, tipTree)
	if err != nil {
		return err
	}
	merged.earlierConflict = whole.conflict
	listing, err := git(ctx, config.Root, nil, "ls-files", "-z", "--", "forks/"+config.Name)
	if err != nil {
		return fmt.Errorf("list merged fork files: %w", err)
	}
	present := make(map[string]bool)
	for path := range strings.SplitSeq(string(listing), "\x00") {
		present[path] = true
	}
	for _, path := range whole.keptDeleted {
		// A path that is back on the branch was restored there, so it is no longer deleted.
		if !present[path] {
			merged.keptDeleted = append(merged.keptDeleted, path)
		}
	}
	slices.Sort(merged.keptDeleted)
	merged.keptDeleted = slices.Compact(merged.keptDeleted)
	return nil
}

// hasSyncMarkers reports whether a staged fork file has more conflict openers than both main and the upstream tip.
// Marker text that is part of a file's own content is in one of those two, so only a sync can have added the rest.
func hasSyncMarkers(ctx context.Context, config forkConfig, tipTree string) (bool, error) {
	staged, err := markerCounts(ctx, config, "")
	if err != nil || len(staged) == 0 {
		return false, err
	}
	onMain, err := markerCounts(ctx, config, syncMainRef)
	if err != nil {
		return false, err
	}
	nested, err := nestTree(ctx, config, tipTree)
	if err != nil {
		return false, err
	}
	onTip, err := markerCounts(ctx, config, nested)
	if err != nil {
		return false, err
	}
	for path, count := range staged {
		if count > max(onMain[path], onTip[path]) {
			return true, nil
		}
	}
	return false, nil
}

// markerCounts counts conflict opener lines per fork file at revision, or in the index when revision is empty.
func markerCounts(ctx context.Context, config forkConfig, revision string) (map[string]int, error) {
	source, prefix := "--cached", ""
	if revision != "" {
		source, prefix = revision, revision+":"
	}
	// --text keeps files that attributes mark as binary, since Git can still merge those as text.
	output, err := git(ctx, config.Root, nil, "grep", "--text", "--count", "-z", "-E", "-e", "^<{7,} ", source, "--", "forks/"+config.Name)
	if err != nil && gitExitCode(err) != 1 {
		return nil, fmt.Errorf("search conflict markers: %w", err)
	}
	counts := make(map[string]int)
	for len(output) > 0 {
		path, rest, foundPath := bytes.Cut(output, []byte{0})
		number, next, foundCount := bytes.Cut(rest, []byte("\n"))
		count, err := strconv.Atoi(string(number))
		if !foundPath || !foundCount || err != nil {
			return nil, fmt.Errorf("parse conflict marker count %q", output)
		}
		counts[strings.TrimPrefix(string(path), prefix)] = count
		output = next
	}
	return counts, nil
}
