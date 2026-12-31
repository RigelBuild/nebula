package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

const gitlinkMode = "160000"

// upstreamTrees holds the recorded and tip upstream trees without gitlinks, stored in nebula's object store.
type upstreamTrees struct {
	base, tip string
	changed   bool
}

// mergeResult describes a merge into forks/<name>. keptDeleted lists paths upstream changed and the fork had deleted.
type mergeResult struct {
	conflict bool
	// earlierConflict means the pull request's whole range conflicts, though someone may have resolved it since.
	earlierConflict bool
	keptDeleted     []string
}

// prepareUpstreamTrees merges from record's commit; keep comes from main's record, which the branch may predate.
func prepareUpstreamTrees(ctx context.Context, config forkConfig, temporary string, record upstreamRecord, tip string, keep map[string][]string) (upstreamTrees, error) {
	rawDiff, err := git(ctx, temporary, nil, "diff", "--raw", "-z", "--find-renames", "--full-index", record.Commit, tip)
	if err != nil {
		return upstreamTrees{}, fmt.Errorf("create upstream raw diff: %w", err)
	}
	entries, err := parseRawDiff(rawDiff)
	if err != nil {
		return upstreamTrees{}, fmt.Errorf("parse upstream raw diff: %w", err)
	}
	for _, entry := range entries {
		switch gitlinkMode {
		case entry.destinationMode:
			warnGitlink(entry.destinationPath)
		case entry.sourceMode:
			warnGitlink(entry.sourcePath)
		}
	}
	trees := upstreamTrees{changed: len(entries) > 0}
	if trees.base, trees.tip, err = mergeTrees(ctx, config, temporary, record.Commit, tip, keep); err != nil {
		return upstreamTrees{}, err
	}
	return trees, nil
}

// mergeTrees stores the base and tip upstream trees to merge in nebula, with tip's kept fields taken from base.
func mergeTrees(ctx context.Context, config forkConfig, temporary, baseCommit, tipCommit string, keep map[string][]string) (base, tip string, err error) {
	if base, err = treeWithoutGitlinks(ctx, temporary, baseCommit); err != nil {
		return "", "", err
	}
	if tip, err = treeWithoutGitlinks(ctx, temporary, tipCommit); err != nil {
		return "", "", err
	}
	if tip, err = keepBaseFields(ctx, temporary, base, tip, keep); err != nil {
		return "", "", err
	}
	if err := transferTrees(ctx, temporary, config.Root, base, tip); err != nil {
		return "", "", err
	}
	return base, tip, nil
}

// treeWithoutGitlinks writes commit's tree minus its gitlinks, using the temporary repository's own index.
func treeWithoutGitlinks(ctx context.Context, repository, commit string) (string, error) {
	listing, err := git(ctx, repository, nil, "ls-tree", "-r", "-z", commit)
	if err != nil {
		return "", fmt.Errorf("list upstream tree %s: %w", short(commit), err)
	}
	var index bytes.Buffer
	for record := range bytes.SplitAfterSeq(listing, []byte{0}) {
		if !bytes.HasPrefix(record, []byte(gitlinkMode+" ")) {
			index.Write(record)
		}
	}
	if _, err := git(ctx, repository, nil, "read-tree", "--empty"); err != nil {
		return "", fmt.Errorf("clear upstream index: %w", err)
	}
	if _, err := git(ctx, repository, index.Bytes(), "update-index", "-z", "--index-info"); err != nil {
		return "", fmt.Errorf("index upstream tree %s: %w", short(commit), err)
	}
	tree, err := git(ctx, repository, nil, "write-tree")
	if err != nil {
		return "", fmt.Errorf("write upstream tree %s: %w", short(commit), err)
	}
	return strings.TrimSpace(string(tree)), nil
}

// transferTrees copies trees as a pack. A fetch would also bring upstream history and its shallow boundary.
func transferTrees(ctx context.Context, source, destination string, trees ...string) error {
	pack, err := git(ctx, source, []byte(strings.Join(trees, "\n")+"\n"), "pack-objects", "--quiet", "--revs", "--stdout")
	if err != nil {
		return fmt.Errorf("pack upstream trees: %w", err)
	}
	if _, err := git(ctx, destination, pack, "index-pack", "--stdin"); err != nil {
		return fmt.Errorf("store upstream trees: %w", err)
	}
	return nil
}

// mergeUpstream merges the upstream trees into forks/<name> and stages the result in the index and worktree.
func mergeUpstream(ctx context.Context, config forkConfig, trees upstreamTrees) (mergeResult, error) {
	tree, merged, err := mergeForkTree(ctx, config, "HEAD", trees.base, trees.tip)
	if err != nil {
		return mergeResult{}, err
	}
	if _, err := git(ctx, config.Root, nil, "restore", "--source="+tree, "--staged", "--worktree", "--", "forks/"+config.Name); err != nil {
		return mergeResult{}, fmt.Errorf("write merged fork tree: %w", err)
	}
	if err := removePaths(ctx, config.Root, merged.keptDeleted); err != nil {
		return mergeResult{}, err
	}
	return merged, nil
}

// mergeForkTree merges base..tip into revision's fork tree and returns the merged tree. It changes no index or file.
func mergeForkTree(ctx context.Context, config forkConfig, revision, base, tip string) (string, mergeResult, error) {
	ours, err := git(ctx, config.Root, nil, "rev-parse", "--verify", revision+":forks/"+config.Name)
	if err != nil {
		return "", mergeResult{}, fmt.Errorf("resolve fork tree: %w", err)
	}
	sides := []string{base, strings.TrimSpace(string(ours)), tip}
	for i, tree := range sides {
		if sides[i], err = nestTree(ctx, config, tree); err != nil {
			return "", mergeResult{}, err
		}
	}
	// Directory rename detection would move fork-only files when upstream renames their directory.
	output, err := git(ctx, config.Root, nil, "-c", "merge.directoryRenames=false", "merge-tree", "--write-tree", "-z", "--messages", "--merge-base="+sides[0], sides[1], sides[2])
	conflict := gitExitCode(err) == 1
	if err != nil && !conflict {
		return "", mergeResult{}, fmt.Errorf("merge upstream trees: %w", err)
	}
	tree, keptDeleted, err := parseMergeTree(output)
	if err != nil {
		return "", mergeResult{}, err
	}
	return tree, mergeResult{conflict: conflict, keptDeleted: keptDeleted}, nil
}

// nestTree places tree at forks/<name>, so merge attributes match the worktree paths and no other path takes part.
func nestTree(ctx context.Context, config forkConfig, tree string) (string, error) {
	for _, name := range []string{config.Name, "forks"} {
		output, err := git(ctx, config.Root, []byte("040000 tree "+tree+"\t"+name+"\n"), "mktree")
		if err != nil {
			return "", fmt.Errorf("nest fork tree: %w", err)
		}
		tree = strings.TrimSpace(string(output))
	}
	return tree, nil
}

// removePaths drops the upstream versions that merge-tree leaves at paths the fork deleted.
func removePaths(ctx context.Context, root string, paths []string) error {
	if len(paths) == 0 {
		return nil
	}
	input := []byte(strings.Join(paths, "\x00") + "\x00")
	if _, err := git(ctx, root, input, "--literal-pathspecs", "rm", "--quiet", "--force", "--pathspec-from-file=-", "--pathspec-file-nul"); err != nil {
		return fmt.Errorf("keep fork deletions: %w", err)
	}
	return nil
}

// parseMergeTree reads merge-tree -z output: the tree, the conflicted index entries, an empty field, then messages.
func parseMergeTree(output []byte) (tree string, keptDeleted []string, err error) {
	fields := strings.Split(strings.TrimSuffix(string(output), "\x00"), "\x00")
	tree, fields = fields[0], fields[1:]
	if tree == "" {
		return "", nil, errors.New("merge upstream trees: git reported no tree")
	}
	stages := make(map[string]string)
	order := make([]string, 0)
	for len(fields) > 0 && fields[0] != "" {
		metadata, path, found := strings.Cut(fields[0], "\t")
		columns := strings.Fields(metadata)
		if !found || len(columns) != 3 {
			return "", nil, fmt.Errorf("parse merge conflict entry %q", fields[0])
		}
		if stages[path] == "" {
			order = append(order, path)
		}
		stages[path] += columns[2]
		fields = fields[1:]
	}
	if len(fields) == 0 {
		return tree, nil, nil
	}
	deletions, err := parseDeleteConflicts(fields[1:])
	if err != nil {
		return "", nil, err
	}
	for _, path := range order {
		// Stages 1 and 3 without 2 also describe a type change, so the message must name a deletion too.
		if stages[path] == "13" && deletions[path] {
			keptDeleted = append(keptDeleted, path)
		}
	}
	return tree, keptDeleted, nil
}

// parseDeleteConflicts returns the paths named by delete conflicts. Each message is a path count, paths, type and text.
func parseDeleteConflicts(fields []string) (map[string]bool, error) {
	paths := make(map[string]bool)
	for len(fields) > 0 {
		count, err := strconv.Atoi(fields[0])
		if err != nil || count < 0 || len(fields) < count+3 {
			return nil, fmt.Errorf("parse merge message at %q", fields[0])
		}
		switch fields[count+1] {
		case "CONFLICT (modify/delete)", "CONFLICT (rename/delete)":
			for _, path := range fields[1 : count+1] {
				paths[path] = true
			}
		}
		fields = fields[count+3:]
	}
	return paths, nil
}

// keptDeletedSummary lists the kept deletions for the PR body, bounded because GitHub limits the body length.
func keptDeletedSummary(paths []string) string {
	const maxBytes = 4000
	if len(paths) == 0 {
		return ""
	}
	var summary strings.Builder
	fmt.Fprintf(&summary, "\nUpstream changed %d paths that this fork deleted. They stay deleted; check whether the fork needs the change:\n\n", len(paths))
	for i, path := range paths {
		// Quoted paths in an indented block cannot add Markdown or mentions to the PR body.
		line := "    " + strconv.Quote(path) + "\n"
		if summary.Len()+len(line) > maxBytes {
			fmt.Fprintf(&summary, "\nand %d more.\n", len(paths)-i)
			break
		}
		summary.WriteString(line)
	}
	return summary.String()
}
