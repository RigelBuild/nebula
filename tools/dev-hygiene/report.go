package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
)

type answer string

const (
	answerYes     answer = "yes"
	answerNo      answer = "no"
	answerUnknown answer = "unknown"
)

type finding struct {
	State  answer `json:"state"`
	Reason string `json:"reason"`
}

func unknown(reason string) finding { return finding{State: answerUnknown, Reason: reason} }

// workspaceReport is one JSON line. Safe is true only when all three findings are yes.
type workspaceReport struct {
	Path           string     `json:"path"`
	Clean          finding    `json:"clean"`
	Landed         finding    `json:"landed"`
	Unused         finding    `json:"unused"`
	NewestActivity *time.Time `json:"newest_activity"`
	Unlanded       []string   `json:"unlanded"`
	// IgnoredTrees are directories the file checks pass over, holding output that git ignore rules cover.
	IgnoredTrees []string `json:"ignored_trees"`
	// UnreadableProcesses counts processes this user may not read, which unused does not cover.
	UnreadableProcesses int  `json:"unreadable_processes"`
	Safe                bool `json:"safe"`
}

// reporter holds the per-run state shared by every workspace: /proc is read once.
type reporter struct {
	idle    time.Duration
	now     time.Time
	procs   procUse
	patches patchCache
}

type pinOpKey struct{}

// pinOp keeps a report query from merging divergent operations, which writes one; jj errors on them instead.
func pinOp(ctx context.Context, args []string) []string {
	if ctx.Value(pinOpKey{}) == nil || slices.Contains(args, "--at-op") {
		return args
	}
	return append([]string{"--at-op=@"}, args...)
}

// runReport writes one JSON line per workspace and changes nothing.
func runReport(ctx context.Context, cfg config, stdout io.Writer) error {
	r := reporter{idle: cfg.idle, now: time.Now(), procs: scanProcs("/proc"), patches: make(patchCache)}
	enc := json.NewEncoder(stdout)
	var errs []error
	for _, root := range cfg.roots {
		dirs, trash, skipped, err := workspaceRoots(root)
		errs = append(errs, skipped...)
		if err != nil {
			if !cfg.defaultRoot || !errors.Is(err, fs.ErrNotExist) {
				errs = append(errs, err)
			}
			continue
		}
		for _, dir := range append(dirs, trash...) {
			if err := ctx.Err(); err != nil {
				return errors.Join(append(errs, err)...)
			}
			if err := enc.Encode(r.inspect(ctx, dir)); err != nil {
				return errors.Join(append(errs, fmt.Errorf("write report: %w", err))...)
			}
		}
	}
	return errors.Join(errs...)
}

// inspect judges one workspace. Anything that cannot be checked stays unknown.
func (r *reporter) inspect(ctx context.Context, dir string) workspaceReport {
	ctx = context.WithValue(ctx, pinOpKey{}, true)
	rep := workspaceReport{Path: dir, Unlanded: []string{}, IgnoredTrees: []string{}, UnreadableProcesses: r.procs.denied}
	resolved, err := filepath.EvalSymlinks(dir)
	if err != nil {
		reason := "resolve path: " + err.Error()
		rep.Clean, rep.Landed, rep.Unused = unknown(reason), unknown(reason), unknown(reason)
		return rep
	}
	rep.Path = resolved
	scan, scanErr := scanTree(resolved, true)
	if scanErr != nil {
		rep.Unused = r.unused(resolved, time.Time{}, scanErr)
	} else {
		rep.NewestActivity = &scan.newest
		rep.Unused = r.unused(resolved, scan.newest, nil)
	}
	if reason := uncheckable(ctx, resolved); reason != "" {
		rep.Clean, rep.Landed = unknown(reason), unknown(reason)
		return rep
	}
	if scanErr != nil {
		rep.Clean = unknown("scan files: " + scanErr.Error())
	} else {
		var ignored []string
		rep.Clean, ignored = cleanFinding(ctx, resolved, scan)
		rep.IgnoredTrees = append(rep.IgnoredTrees, ignored...)
	}
	rep.Landed, rep.Unlanded = r.landed(ctx, resolved)
	rep.Safe = rep.Clean.State == answerYes && rep.Landed.State == answerYes && rep.Unused.State == answerYes
	return rep
}

func (r *reporter) unused(root string, newest time.Time, scanErr error) finding {
	if holder := r.procs.holder(root); holder != "" {
		return finding{answerNo, holder}
	}
	if scanErr != nil {
		return unknown("scan activity: " + scanErr.Error())
	}
	if newest.After(r.now.Add(-r.idle)) {
		return finding{answerNo, "active within the idle window"}
	}
	if r.procs.unreadable != "" {
		return unknown(r.procs.unreadable)
	}
	if r.procs.denied > 0 {
		return finding{answerYes, fmt.Sprintf("idle; no readable process inside; %d processes could not be read", r.procs.denied)}
	}
	return finding{answerYes, "idle and no process inside"}
}

// uncheckable says why jj cannot judge dir, or returns "".
func uncheckable(ctx context.Context, dir string) string {
	if strings.HasPrefix(filepath.Base(dir), trashPrefix) {
		return "leftover of an interrupted deletion"
	}
	secondary, err := secondaryWorkspace(dir)
	if err != nil {
		return err.Error()
	}
	if !secondary {
		return "primary checkout owns the store"
	}
	store, err := pointerTarget(dir)
	if err != nil {
		return err.Error()
	}
	if _, err := os.Stat(store); err != nil {
		return "store unavailable: " + err.Error()
	}
	if _, err := workspaceName(ctx, dir); err != nil {
		return err.Error()
	}
	return ""
}

func (r *reporter) landed(ctx context.Context, dir string) (finding, []string) {
	ctx, cancel := context.WithTimeout(ctx, landedCheckLimit)
	defer cancel()
	unlanded, err := findUnlandedChanges(ctx, dir, "@", r.patches)
	if err != nil {
		return unknown("list unlanded changes: " + err.Error()), []string{}
	}
	if len(unlanded) > 0 {
		return finding{answerNo, fmt.Sprintf("%d unlanded change(s)", len(unlanded))}, unlanded
	}
	return finding{answerYes, "no change outside trunk"}, []string{}
}

// cleanFinding judges the recorded working copy, then requires that disk has not changed since it was recorded.
// It also returns the passed-over trees known to hold ignored output.
func cleanFinding(ctx context.Context, dir string, scan treeScan) (finding, []string) {
	if reason := staleReason(ctx, dir); reason != "" {
		return unknown(reason), nil
	}
	dirty, err := jjQuery(ctx, dir, "log", "--no-graph", "-r", "@ & ~empty()", "-T", "change_id.short()")
	if err != nil {
		return unknown("check working copy: " + err.Error()), nil
	}
	if strings.TrimSpace(dirty.stdout) != "" {
		return finding{answerNo, "working-copy commit has changes"}, nil
	}
	if scan.nested {
		return finding{answerNo, "nested .jj"}, nil
	}
	listed, err := jjQuery(ctx, dir, "file", "list")
	if err != nil {
		return unknown("list tracked files: " + err.Error()), nil
	}
	tracked := make(map[string]bool)
	for _, path := range nonEmptyLines(listed.stdout) {
		tracked[path] = true
	}
	if extra := unclaimedFiles(scan.files, tracked); len(extra) > 0 {
		return finding{answerNo, fmt.Sprintf("%d untracked or ignored file(s), first %s", len(extra), extra[0])}, nil
	}
	changed, err := changedSinceSnapshot(dir, tracked)
	if err != nil {
		return unknown("compare with last snapshot: " + err.Error()), nil
	}
	if changed != "" {
		return unknown("changed since the last snapshot: " + changed), nil
	}
	ignored, reason, err := hiddenTrees(ctx, dir, scan.files, tracked)
	if err != nil {
		return unknown("check skipped trees: " + err.Error()), nil
	}
	if reason != "" {
		return unknown(reason), ignored
	}
	return finding{answerYes, "unchanged since a snapshot with no changes"}, ignored
}

// hiddenTrees checks the trees that scanTree and unclaimedFiles pass over. It lists those holding ignored output,
// and gives a reason when one holds a repository or a file not known to be ignored.
func hiddenTrees(ctx context.Context, root string, files []string, tracked map[string]bool) (ignored []string, reason string, err error) {
	trees := make(map[string]bool)
	err = filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || path == root || !entry.IsDir() {
			return err
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		if !excluded(rel, entry) {
			return nil
		}
		if entry.Name() != jjDir && rel != ".git" {
			trees[filepath.ToSlash(rel)] = true
		}
		return fs.SkipDir
	})
	if err != nil {
		return nil, "", err
	}
	dropped := make(map[string]bool)
	for _, rel := range files {
		if !tracked[rel] {
			underUntrackedBuildTree(rel, tracked, dropped)
		}
	}
	for dir, untracked := range dropped {
		if untracked {
			trees[dir] = true
		}
	}
	if len(trees) == 0 {
		return nil, "", nil
	}
	names := slices.Sorted(maps.Keys(trees))
	// A repository can hold unlanded work, so ignore rules do not cover it.
	for _, tree := range names {
		repo, err := nestedRepo(root, tree)
		if err != nil {
			return nil, "", err
		}
		if repo != "" {
			return nil, "nested repository " + repo, nil
		}
	}
	gitDir, err := storeGitDir(root)
	if err != nil {
		return nil, "", err
	}
	ignoredDirs, err := checkIgnored(ctx, root, gitDir, names)
	if err != nil {
		return nil, "", err
	}
	for _, tree := range names {
		if ignoredDirs[tree] {
			ignored = append(ignored, tree)
			continue
		}
		// The tree itself is not ignored, so each untracked file in it has to be.
		inside, err := untrackedUnder(root, tree, tracked)
		if err != nil {
			return nil, "", err
		}
		ignoredFiles, err := checkIgnored(ctx, root, gitDir, inside)
		if err != nil {
			return nil, "", err
		}
		for _, rel := range inside {
			if !ignoredFiles[rel] {
				return ignored, "files not known to be ignored in " + tree + ", first " + rel, nil
			}
		}
		if len(inside) > 0 {
			ignored = append(ignored, tree)
		}
	}
	return ignored, "", nil
}

// nestedRepo returns the first .jj or .git entry, directory or file, under tree, or "".
func nestedRepo(root, tree string) (string, error) {
	var found string
	err := filepath.WalkDir(filepath.Join(root, tree), func(path string, entry fs.DirEntry, err error) error {
		if err != nil || (entry.Name() != jjDir && entry.Name() != ".git") {
			return err
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		found = filepath.ToSlash(rel)
		return fs.SkipAll
	})
	return found, err
}

// untrackedUnder lists the untracked non-directories under tree, as slash-separated paths relative to root.
func untrackedUnder(root, tree string, tracked map[string]bool) ([]string, error) {
	var files []string
	err := filepath.WalkDir(filepath.Join(root, tree), func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		if rel = filepath.ToSlash(rel); !tracked[rel] {
			files = append(files, rel)
		}
		return nil
	})
	return files, err
}

// storeGitDir finds the git repo behind a secondary workspace, which has no .git of its own.
func storeGitDir(root string) (string, error) {
	repo, err := pointerTarget(root)
	if err != nil {
		return "", err
	}
	store := filepath.Join(repo, "store")
	raw, err := os.ReadFile(filepath.Join(store, "git_target"))
	if err != nil {
		return "", fmt.Errorf("find git store: %w", err)
	}
	target := strings.TrimSpace(string(raw))
	if !filepath.IsAbs(target) {
		target = filepath.Join(store, target)
	}
	return target, nil
}

// ignoreBatch keeps one check-ignore command line well under the argument size limit.
const ignoreBatch = 500

// checkIgnored returns which paths git's ignore rules match. A path git prints quoted counts as not ignored.
func checkIgnored(ctx context.Context, root, gitDir string, paths []string) (map[string]bool, error) {
	ignored := make(map[string]bool, len(paths))
	for batch := range slices.Chunk(paths, ignoreBatch) {
		args := []string{"--git-dir=" + gitDir, "--work-tree=.", "-c", "core.quotePath=false", "check-ignore", "--no-index", "--"}
		for _, path := range batch {
			// The prefix stops a leading colon from reading as pathspec magic.
			args = append(args, "./"+path)
		}
		result, err := commandRun(ctx, root, nil, "git", args...)
		// Exit 1 only means that nothing matched.
		var exit interface {
			error
			ExitCode() int
		}
		if err != nil && (!errors.As(err, &exit) || exit.ExitCode() != 1) {
			return nil, fmt.Errorf("check ignored files: %w", err)
		}
		for _, line := range nonEmptyLines(result.stdout) {
			ignored[strings.TrimPrefix(line, "./")] = true
		}
	}
	return ignored, nil
}

var operationIDPattern = regexp.MustCompile(`OperationId\("([0-9a-f]+)"\)`)

// staleReason compares @ as the working copy last saw it with @ now, without touching either.
func staleReason(ctx context.Context, dir string) string {
	// The default "auto" tests the exec bit with a temporary file in .jj/working_copy; a fixed value writes nothing.
	local, err := jjQuery(ctx, dir, "--config=working-copy.exec-bit-change=respect", "debug", "local-working-copy")
	if err != nil {
		return "read working-copy operation: " + err.Error()
	}
	match := operationIDPattern.FindStringSubmatch(local.stdout)
	if match == nil {
		return "working-copy operation not found"
	}
	query := []string{"log", "--no-graph", "-r", "@", "-T", "commit_id"}
	now, err := jjQuery(ctx, dir, query...)
	if err != nil {
		return "read working-copy commit: " + err.Error()
	}
	then, err := jjQuery(ctx, dir, append([]string{"--at-op", match[1]}, query...)...)
	if err != nil {
		return "read commit at working-copy operation: " + err.Error()
	}
	if now.stdout != then.stdout {
		return "stale working copy"
	}
	return ""
}

// changedSinceSnapshot names a tracked file that is gone, or whose ctime is after jj last saved its tree state.
// ctime cannot be backdated. Directories are skipped: build output changes them and new files are already caught.
func changedSinceSnapshot(root string, tracked map[string]bool) (string, error) {
	state, err := os.Stat(filepath.Join(root, jjDir, "working_copy", "tree_state"))
	if err != nil {
		return "", err
	}
	for path := range tracked {
		info, err := os.Lstat(filepath.Join(root, path))
		if errors.Is(err, fs.ErrNotExist) {
			return path, nil
		}
		if err != nil {
			return "", err
		}
		ctime, err := changeTime(info)
		if err != nil {
			return "", err
		}
		if ctime.After(state.ModTime()) {
			return path, nil
		}
	}
	return "", nil
}
