package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"path"
	"path/filepath"
	"slices"
	"strings"

	"github.com/tidwall/gjson"
)

// validateKeep refuses paths that could leave the fork and empty field lists or names.
func validateKeep(keep map[string][]string) error {
	for file, fields := range keep {
		if !filepath.IsLocal(file) || path.Clean(file) != file || file == "." {
			return fmt.Errorf("upstream record keep path %q must be a clean relative path inside the fork", file)
		}
		if len(fields) == 0 || slices.Contains(fields, "") {
			return fmt.Errorf("upstream record keep path %q needs non-empty field names", file)
		}
	}
	return nil
}

// keepBaseFields returns tip with each declared field set as in base, so the merge sees no upstream change to it.
// The repository's index is overwritten.
func keepBaseFields(ctx context.Context, repository, base, tip string, keep map[string][]string) (string, error) {
	if len(keep) == 0 {
		return tip, nil
	}
	if _, err := git(ctx, repository, nil, "read-tree", tip); err != nil {
		return "", fmt.Errorf("index upstream tip: %w", err)
	}
	for _, file := range slices.Sorted(maps.Keys(keep)) {
		if err := keepFileFields(ctx, repository, base, tip, file, keep[file]); err != nil {
			return "", fmt.Errorf("keep fields of %s: %w", file, err)
		}
	}
	tree, err := git(ctx, repository, nil, "write-tree")
	if err != nil {
		return "", fmt.Errorf("write upstream tree with kept fields: %w", err)
	}
	return strings.TrimSpace(string(tree)), nil
}

// keepFileFields rewrites one file in the index. A file missing on either side is left to the merge.
func keepFileFields(ctx context.Context, repository, base, tip, file string, fields []string) error {
	baseEntry, inBase, err := treeFile(ctx, repository, base, file)
	if err != nil {
		return err
	}
	tipEntry, inTip, err := treeFile(ctx, repository, tip, file)
	if err != nil || !inBase || !inTip {
		return err
	}
	baseData, err := jsonObject(ctx, repository, baseEntry)
	if err != nil {
		return fmt.Errorf("recorded upstream version: %w", err)
	}
	tipData, err := jsonObject(ctx, repository, tipEntry)
	if err != nil {
		return fmt.Errorf("upstream tip version: %w", err)
	}
	kept := withBaseFields(baseData, tipData, fields)
	if bytes.Equal(kept, tipData) {
		return nil
	}
	id, err := git(ctx, repository, kept, "hash-object", "-w", "--no-filters", "--stdin")
	if err != nil {
		return fmt.Errorf("store rewritten file: %w", err)
	}
	info := tipEntry.mode + " " + strings.TrimSpace(string(id)) + "\t" + file + "\x00"
	if _, err := git(ctx, repository, []byte(info), "update-index", "-z", "--index-info"); err != nil {
		return fmt.Errorf("index rewritten file: %w", err)
	}
	return nil
}

// treeFile returns the entry at file in tree and whether it exists.
func treeFile(ctx context.Context, repository, tree, file string) (treeEntry, bool, error) {
	listing, err := git(ctx, repository, nil, "--literal-pathspecs", "ls-tree", "-z", tree, "--", file)
	if err != nil {
		return treeEntry{}, false, fmt.Errorf("list upstream file: %w", err)
	}
	entries, err := parseTreeListing(listing)
	if err != nil || len(entries) == 0 {
		return treeEntry{}, false, err
	}
	return entries[0], true, nil
}

// jsonObject reads a regular file that must hold a JSON object.
func jsonObject(ctx context.Context, repository string, entry treeEntry) ([]byte, error) {
	if entry.mode != "100644" && entry.mode != "100755" {
		return nil, errors.New("not a valid JSON object: not a regular file")
	}
	data, err := git(ctx, repository, nil, "cat-file", "blob", entry.object)
	if err != nil {
		return nil, fmt.Errorf("read blob: %w", err)
	}
	if !json.Valid(data) || !gjson.ParseBytes(data).IsObject() {
		return nil, errors.New("not a valid JSON object")
	}
	return data, nil
}

// jsonMember holds the byte offsets of one top-level member: its key's start and its value's start and end.
type jsonMember struct {
	name              string
	key, value, limit int
}

func jsonMembers(object []byte) []jsonMember {
	var members []jsonMember
	gjson.ParseBytes(object).ForEach(func(key, value gjson.Result) bool {
		members = append(members, jsonMember{name: key.String(), key: key.Index, value: value.Index, limit: value.Index + len(value.Raw)})
		return true
	})
	return members
}

func memberIndex(members []jsonMember, name string) int {
	return slices.IndexFunc(members, func(member jsonMember) bool { return member.name == name })
}

// withBaseFields edits only the declared members' bytes, since any reformatting would reach the merge as an upstream change.
func withBaseFields(base, tip []byte, fields []string) []byte {
	baseMembers := jsonMembers(base)
	// Replace and remove first, so restored members can follow their neighbours.
	for _, field := range fields {
		members := jsonMembers(tip)
		at := memberIndex(members, field)
		if at < 0 {
			continue
		}
		if from := memberIndex(baseMembers, field); from >= 0 {
			raw := base[baseMembers[from].value:baseMembers[from].limit]
			tip = slices.Concat(tip[:members[at].value], raw, tip[members[at].limit:])
			continue
		}
		start, end := members[at].key, members[at].limit
		switch {
		case at > 0:
			start = members[at-1].limit
		case len(members) > 1:
			end = members[1].key
		}
		tip = slices.Concat(tip[:start], tip[end:])
	}
	// Base order lets a restored member anchor the one after it.
	for i, member := range baseMembers {
		if slices.Contains(fields, member.name) && memberIndex(jsonMembers(tip), member.name) < 0 {
			tip = restoreMember(base, tip, baseMembers, i)
		}
	}
	return tip
}

// restoreMember inserts base member i into tip after its nearest earlier neighbour, with base's separator.
func restoreMember(base, tip []byte, baseMembers []jsonMember, i int) []byte {
	member := baseMembers[i]
	members := jsonMembers(tip)
	for previous := i - 1; previous >= 0; previous-- {
		if at := memberIndex(members, baseMembers[previous].name); at >= 0 {
			offset := members[at].limit
			return slices.Concat(tip[:offset], base[baseMembers[i-1].limit:member.limit], tip[offset:])
		}
	}
	if len(members) == 0 {
		offset := bytes.IndexByte(tip, '{') + 1
		return slices.Concat(tip[:offset], base[member.key:member.limit], tip[offset:])
	}
	separated := slices.Concat(base[member.key:member.limit], []byte(","))
	if i+1 < len(baseMembers) {
		separated = base[member.key:baseMembers[i+1].key]
	}
	offset := members[0].key
	return slices.Concat(tip[:offset], separated, tip[offset:])
}
