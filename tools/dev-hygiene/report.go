package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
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
	rep := workspaceReport{Path: dir, Unlanded: []string{}, UnreadableProcesses: r.procs.denied}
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
		rep.Clean = cleanFinding(ctx, resolved, scan)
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
	unlanded, err := findUnlandedChanges(ctx, dir, r.patches)
	if err != nil {
		return unknown("list unlanded changes: " + err.Error()), []string{}
	}
	if len(unlanded) > 0 {
		return finding{answerNo, fmt.Sprintf("%d unlanded change(s)", len(unlanded))}, unlanded
	}
	return finding{answerYes, "no change outside trunk"}, []string{}
}

// cleanFinding judges the recorded working copy, then requires that disk has not changed since it was recorded.
func cleanFinding(ctx context.Context, dir string, scan treeScan) finding {
	if reason := staleReason(ctx, dir); reason != "" {
		return unknown(reason)
	}
	dirty, err := jjQuery(ctx, dir, "log", "--no-graph", "-r", "@ & ~empty()", "-T", "change_id.short()")
	if err != nil {
		return unknown("check working copy: " + err.Error())
	}
	if strings.TrimSpace(dirty.stdout) != "" {
		return finding{answerNo, "working-copy commit has changes"}
	}
	if scan.nested {
		return finding{answerNo, "nested .jj"}
	}
	listed, err := jjQuery(ctx, dir, "file", "list")
	if err != nil {
		return unknown("list tracked files: " + err.Error())
	}
	tracked := make(map[string]bool)
	for _, path := range nonEmptyLines(listed.stdout) {
		tracked[path] = true
	}
	if extra := unclaimedFiles(scan.files, tracked); len(extra) > 0 {
		return finding{answerNo, fmt.Sprintf("%d untracked or ignored file(s), first %s", len(extra), extra[0])}
	}
	changed, err := changedSinceSnapshot(dir, tracked)
	if err != nil {
		return unknown("compare with last snapshot: " + err.Error())
	}
	if changed != "" {
		return unknown("changed since the last snapshot: " + changed)
	}
	return finding{answerYes, "unchanged since a snapshot with no changes"}
}

var operationIDPattern = regexp.MustCompile(`OperationId\("([0-9a-f]+)"\)`)

// staleReason compares @ as the working copy last saw it with @ now, without touching either.
func staleReason(ctx context.Context, dir string) string {
	local, err := jjQuery(ctx, dir, "debug", "local-working-copy")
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
