// Package main removes rbuild workspaces that no running process is using.
package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const (
	defaultMaxIdle    = 24 * time.Hour
	lockDirName       = ".locks"
	pruneStagePrefix  = ".prune-"
	pruneDeletePrefix = ".prune-delete-"
	// pruneDeleteSuffix keeps an approved name apart from the staged name of a
	// folder called delete-*, which ends in a PID.
	pruneDeleteSuffix = ".approved"
)

// options holds settings for one prune root.
type options struct {
	root            string
	pattern         string
	maxIdle         time.Duration
	procDir         string
	patchDir        string
	dryRun          bool
	home            bool                         // prunes the fleet home tree (see home.go) instead of seat workspaces
	keepHome        []string                     // additional top-level home names to keep
	walk            homeWalk                     // bounds the home idle walk; the zero value uses the defaults
	readCwd         func(string) (string, error) // reads one cwd link; tests substitute it
	afterOpenParent func()                       // tests move the held parent before staging
	onQueueLockWait func()                       // tests coordinate a blocked queue lock
	mountPoints     func() ([]string, error)     // lists mount points; tests inject a fixed list
	afterApproval   func(string) error           // tests interrupt after approval and before deletion
	patchLimits     patchLimits
}

// homeKeepFlags accepts repeated top-level names that the home prune must keep.
type homeKeepFlags []string

func (f *homeKeepFlags) String() string { return "" }

var errInvalidKeepHomeName = errors.New("--keep-home name")
var errKeepHomeRequiresHome = errors.New("--keep-home requires --home")

func (f *homeKeepFlags) Set(value string) error {
	if value == "" || value == "." || value == ".." || strings.Contains(value, "/") {
		return fmt.Errorf("%w %q must be nonempty, not '.' or '..', and contain no '/'", errInvalidKeepHomeName, value)
	}
	if strings.HasPrefix(value, pruneStagePrefix) {
		return fmt.Errorf("%w %q must not start with %q", errInvalidKeepHomeName, value, pruneStagePrefix)
	}
	*f = append(*f, value)
	return nil
}

type rootSpec struct {
	dir     string
	pattern string
}

type rootFlags []rootSpec

func (f *rootFlags) String() string { return "" }

func (f *rootFlags) Set(value string) error {
	dir, pattern, hasPattern := strings.Cut(value, "=")
	if dir == "" {
		return errors.New("--root requires a directory")
	}
	if hasPattern {
		if pattern == "" || filepath.IsAbs(pattern) || strings.HasPrefix(filepath.Clean(pattern), "..") {
			return errors.New("--root glob must be a nonempty relative path")
		}
		if _, err := filepath.Match(pattern, ""); err != nil {
			return fmt.Errorf("invalid --root glob: %w", err)
		}
	}
	*f = append(*f, rootSpec{dir: dir, pattern: pattern})
	return nil
}

// printer writes progress lines and keeps the first write error.
type printer struct {
	w             io.Writer
	jjSkips       int
	jjBytes       int64
	worktreeSkips int
	worktreeBytes int64
	err           error
}

func (p *printer) printf(format string, args ...any) {
	if p.err == nil {
		_, p.err = fmt.Fprintf(p.w, format, args...)
	}
}

func main() {
	if err := run(os.Args[1:], os.Stdout, os.Stderr); err != nil {
		// Nothing is left to report to if stderr is gone; the exit code still signals failure.
		_, _ = fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(args []string, stdout, stderr io.Writer) error {
	flags := flag.NewFlagSet("rbuild-workspace-prune", flag.ContinueOnError)
	flags.SetOutput(stderr)
	var opts options
	var roots rootFlags
	var keepHome homeKeepFlags
	var home, maxIdleText string
	flags.Var(&roots, "root", "prune a root directory, optionally followed by =GLOB")
	flags.Var(&keepHome, "keep-home", "additional top-level home name to keep; may be repeated")
	flags.StringVar(&home, "home", "", "rbuild home to prune instead of --root, for example $HOME")
	flags.StringVar(&maxIdleText, "max-idle", defaultMaxIdle.String(), "remove workspaces untouched for longer than this")
	flags.StringVar(&opts.procDir, "proc", "/proc", "process table checked for busy workspaces")
	flags.StringVar(&opts.patchDir, "patch-dir", "", "save changed rbuild slots before removal; no default")
	flags.BoolVar(&opts.dryRun, "dry-run", false, "report what would be removed without removing it")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return errors.New("unexpected positional arguments")
	}
	if opts.patchDir != "" {
		if !filepath.IsAbs(opts.patchDir) {
			return errors.New("--patch-dir must be absolute")
		}
		resolved, err := filepath.EvalSymlinks(opts.patchDir)
		if err != nil {
			return fmt.Errorf("resolve patch directory: %w", err)
		}
		if resolved != filepath.Clean(opts.patchDir) {
			return errors.New("--patch-dir must not contain symlinks")
		}
		info, err := os.Stat(resolved)
		if err != nil {
			return fmt.Errorf("stat patch directory: %w", err)
		}
		if !info.IsDir() || info.Mode().Perm()&0o077 != 0 {
			return errors.New("--patch-dir must be a private directory with no group or world access")
		}
	}
	if len(keepHome) != 0 && home == "" {
		return errKeepHomeRequiresHome
	}
	if (len(roots) == 0) == (home == "") {
		return errors.New("exactly one of --root or --home is required")
	}
	maxIdle, err := time.ParseDuration(maxIdleText)
	if err != nil || maxIdle <= 0 {
		return errors.New("--max-idle must be a positive duration")
	}
	opts.maxIdle, opts.readCwd, opts.keepHome = maxIdle, os.Readlink, []string(keepHome)
	if home != "" {
		roots = append(roots, rootSpec{dir: home})
		opts.home = true
	}
	resolvedRoots := make([]rootSpec, 0, len(roots))
	for _, spec := range roots {
		root, err := filepath.EvalSymlinks(spec.dir)
		if errors.Is(err, fs.ErrNotExist) {
			// A host without one of the configured roots has nothing to prune there.
			continue
		}
		if err != nil {
			return fmt.Errorf("resolve workspace root %s: %w", spec.dir, err)
		}
		root, err = filepath.Abs(root)
		if err != nil {
			return fmt.Errorf("resolve workspace root %s: %w", spec.dir, err)
		}
		if opts.patchDir != "" {
			rel, err := filepath.Rel(root, opts.patchDir)
			if err != nil || rel == "." || filepath.IsLocal(rel) {
				return errors.New("--patch-dir must be outside every prune root")
			}
		}
		resolvedRoots = append(resolvedRoots, rootSpec{dir: root, pattern: spec.pattern})
	}
	for _, spec := range resolvedRoots {
		opts.root, opts.pattern = spec.dir, spec.pattern
		if err := prune(opts, time.Now(), stdout); err != nil {
			return err
		}
	}
	return nil
}

// prune removes idle, unbusy workspaces under opts.root.
// Candidates are staged and the process table is scanned again. A process can
// be missed during or after that scan; renaming the staged directory itself
// also defeats detection. A recreated original name leaves the copy staged; a
// failed restore returns an error and two busy copies are reported.
func prune(opts options, now time.Time, stdout io.Writer) error {
	root, err := os.OpenRoot(opts.root)
	if err != nil {
		return fmt.Errorf("open workspace root: %w", err)
	}
	defer func() { _ = root.Close() }()

	out := &printer{w: stdout}
	candidates, leftovers, err := selectCandidates(root, now, opts, out)
	if err != nil {
		return err
	}
	busy, err := scanBusy(opts, "")
	if err != nil {
		return fmt.Errorf("refusing to prune: %w", err)
	}
	var removeErrs []error
	for _, staged := range leftovers {
		if err := pruneStaged(root, staged, busy, opts, now, out); err != nil {
			removeErrs = append(removeErrs, err)
		}
	}
	for _, rel := range candidates {
		if err := pruneCandidate(root, rel, busy, opts, now, out); err != nil {
			removeErrs = append(removeErrs, err)
		}
	}
	if out.jjSkips > 0 {
		out.printf("jj skips: %d bytes: %d\n", out.jjSkips, out.jjBytes)
	}
	if out.worktreeSkips > 0 {
		out.printf("git worktree skips: %d bytes: %d\n", out.worktreeSkips, out.worktreeBytes)
	}
	return errors.Join(append(removeErrs, out.err)...)
}

// pruneCandidate stages a candidate, rescans processes and rechecks its idle
// tree before deletion. Busy or non-idle copies are restored unless their name
// was recreated, in which case the staged copy is kept. Under rbuild/ the queue
// lock is held from before the rename until the tree is approved for deletion.
func pruneCandidate(root *os.Root, rel string, busy []string, opts options, now time.Time, out *printer) (err error) {
	if isBusy(rel, busy) {
		out.printf("skip busy %s\n", rel)
		return nil
	}
	parent, err := openParent(root, rel, nil)
	if err != nil {
		return fmt.Errorf("stage %s: %w", rel, err)
	}
	defer func() { _ = parent.Close() }() // The read-only directory handle has no buffered writes.
	path := filepath.Join(opts.root, rel)
	rbuildDir := rbuildDirFor(opts, path)
	if opts.dryRun && rbuildDir != "" && !guardAllows(rbuildDir, path, path, rel, opts, out) {
		return nil
	}
	var slots []slotPatch
	if !repositorySlots(root, rel, rel, out, opts.patchDir != "", &slots) {
		return nil
	}
	if opts.dryRun {
		if !archiveSlots(root, rel, rel, slots, opts, now, out) {
			return nil
		}
		out.printf("would remove %s\n", rel)
		return nil
	}
	if opts.afterOpenParent != nil {
		opts.afterOpenParent()
	}
	var release func() error
	if rbuildDir != "" {
		var ok bool
		release, ok = lockAndGuard(rbuildDir, path, path, rel, opts, out)
		if !ok {
			return nil
		}
		defer func() { err = errors.Join(err, release()) }()
	}
	base := filepath.Base(rel)
	staged := stagedName(rel)
	// A slot can be taken while the checks above run.
	if rbuildDir != "" {
		if reason, err := heldSlotReason(rbuildDir, path, path); !allows(rel, reason, err, out) {
			return nil
		}
	}
	if err := stageCandidate(parent, base, filepath.Base(staged)); err != nil {
		return fmt.Errorf("stage %s: %w", rel, err)
	}
	rescan, err := scanBusy(opts, staged)
	if err != nil {
		restoreErr := restoreStaged(parent, staged, base)
		return errors.Join(fmt.Errorf("refusing to prune %s: %w", rel, err), restoreErr)
	}
	if err := sameParent(root, parent, rel); err != nil {
		restoreErr := restoreStaged(parent, staged, base)
		return errors.Join(fmt.Errorf("refusing to prune %s: %w", rel, err), restoreErr)
	}
	if isBusy(staged, rescan) {
		out.printf("skip busy after stage %s\n", rel)
		if isBusy(rel, rescan) {
			out.printf("staged copy remains at %s\n", staged)
			return nil
		}
		if err := restoreStaged(parent, staged, base); err != nil {
			return err
		}
		return nil
	}
	idle, err := stagedIdle(parent, filepath.Base(staged), now, opts, out)
	if err != nil {
		return errors.Join(fmt.Errorf("recheck %s: %w", staged, err), restoreStaged(parent, staged, base))
	}
	if !idle {
		out.printf("skip non-idle after stage %s\n", rel)
		return restoreStaged(parent, staged, base)
	}
	slots = nil
	if !repositorySlots(parent, filepath.Base(staged), rel, out, opts.patchDir != "", &slots) ||
		!archiveSlots(parent, filepath.Base(staged), rel, slots, opts, now, out) {
		if err := restoreStaged(parent, staged, base); err != nil {
			out.printf("cannot restore %s; staged copy remains at %s: %v\n", rel, staged, err)
			return err
		}
		return nil
	}
	if release == nil {
		return removeStaged(parent, filepath.Base(staged), rel, out)
	}
	approved := approvedName(filepath.Base(staged))
	if err := stageCandidate(parent, filepath.Base(staged), approved); err != nil {
		return errors.Join(fmt.Errorf("approve %s for deletion: %w", rel, err), restoreStaged(parent, staged, base))
	}
	return deleteApproved(parent, approved, rel, opts, release, out)
}

// pruneStaged deletes a workspace left staged by a crashed run, if it is idle.
// A tree already approved for deletion is finished instead.
func pruneStaged(root *os.Root, staged string, busy []string, opts options, now time.Time, out *printer) (err error) {
	if isBusy(staged, busy) {
		out.printf("skip busy leftover %s\n", staged)
		return nil
	}
	parent, err := openParent(root, staged, nil)
	if errors.Is(err, fs.ErrNotExist) {
		out.printf("skip missing leftover %s\n", staged)
		return nil
	}
	if err != nil {
		return fmt.Errorf("remove %s: %w", staged, err)
	}
	defer func() { _ = parent.Close() }() // The read-only directory handle has no buffered writes.
	original := stagedOriginal(staged)
	path, originalPath := filepath.Join(opts.root, staged), filepath.Join(opts.root, original)
	rbuildDir := rbuildDirFor(opts, path)
	// Only rbuild trees are ever approved; elsewhere the name gets every check.
	if rbuildDir != "" && isApprovedName(filepath.Base(staged)) {
		return finishApproved(root, parent, staged, opts, out)
	}
	if opts.dryRun && rbuildDir != "" && !guardAllows(rbuildDir, path, originalPath, staged, opts, out) {
		return nil
	}
	var slots []slotPatch
	if !repositorySlots(root, staged, original, out, opts.patchDir != "", &slots) {
		return nil
	}
	if opts.dryRun {
		if !archiveSlots(root, staged, original, slots, opts, now, out) {
			return nil
		}
		out.printf("would remove leftover %s\n", staged)
		return nil
	}
	var release func() error
	if rbuildDir != "" {
		var ok bool
		release, ok = lockAndGuard(rbuildDir, path, originalPath, staged, opts, out)
		if !ok {
			return nil
		}
		defer func() { err = errors.Join(err, release()) }()
	}
	rescan, err := scanBusy(opts, staged)
	if err != nil {
		return fmt.Errorf("refusing to prune leftover %s: %w", staged, err)
	}
	if err := sameParent(root, parent, staged); err != nil {
		return fmt.Errorf("refusing to prune leftover %s: %w", staged, err)
	}
	if isBusy(staged, rescan) {
		out.printf("skip busy leftover %s\n", staged)
		return nil
	}
	idle, err := stagedIdle(parent, filepath.Base(staged), now, opts, out)
	if err != nil {
		return fmt.Errorf("recheck leftover %s: %w", staged, err)
	}
	if !idle {
		out.printf("skip non-idle leftover %s\n", staged)
		return nil
	}
	slots = nil
	if !repositorySlots(parent, filepath.Base(staged), original, out, opts.patchDir != "", &slots) ||
		!archiveSlots(parent, filepath.Base(staged), original, slots, opts, now, out) {
		return nil
	}
	if release == nil {
		return removeStaged(parent, filepath.Base(staged), staged, out)
	}
	// A slot can be taken while the checks above run.
	if reason, err := heldSlotReason(rbuildDir, path, originalPath); !allows(staged, reason, err, out) {
		return nil
	}
	approved := approvedName(filepath.Base(staged))
	if err := stageCandidate(parent, filepath.Base(staged), approved); err != nil {
		return fmt.Errorf("approve %s for deletion: %w", staged, err)
	}
	return deleteApproved(parent, approved, staged, opts, release, out)
}

func stagedOriginal(staged string) string {
	name := strings.TrimPrefix(filepath.Base(staged), pruneStagePrefix)
	idx := strings.LastIndexByte(name, '-')
	if idx < 0 {
		return staged
	}
	base, pid := name[:idx], name[idx+1:]
	if base == "" {
		return staged
	}
	if _, err := strconv.Atoi(pid); err != nil {
		return staged
	}
	return filepath.Join(filepath.Dir(staged), base)
}

// removeStaged deletes name through its parent handle and reports success under label.
// Errors name the staged path, which is where the leftover stays.
func removeStaged(root *os.Root, name, label string, out *printer) error {
	if err := root.RemoveAll(name); err != nil {
		return fmt.Errorf("remove %s: %w", filepath.Join(filepath.Dir(label), name), err)
	}
	out.printf("removed %s\n", label)
	return nil
}

func sameParent(root, held *os.Root, rel string) (err error) {
	current, err := openParent(root, rel, nil)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, current.Close()) }()
	heldInfo, err := held.Stat(".")
	if err != nil {
		return fmt.Errorf("stat held parent: %w", err)
	}
	currentInfo, err := current.Stat(".")
	if err != nil {
		return fmt.Errorf("stat current parent: %w", err)
	}
	if !os.SameFile(heldInfo, currentInfo) {
		return fmt.Errorf("parent %q was replaced", filepath.Dir(rel))
	}
	return nil
}

// openParent opens each parent component without following symlinks.
// It checks that each opened directory is the one just inspected.
func openParent(root *os.Root, rel string, afterStat func()) (*os.Root, error) {
	parent, err := root.OpenRoot(".")
	if err != nil {
		return nil, err
	}
	path := ""
	for part := range strings.SplitSeq(filepath.ToSlash(filepath.Dir(rel)), "/") {
		if part == "." || part == "" {
			continue
		}
		path = filepath.Join(path, part)
		info, err := parent.Lstat(part)
		if err != nil {
			return nil, errors.Join(fmt.Errorf("parent %q: %w", path, err), parent.Close())
		}
		if info.Mode()&fs.ModeSymlink != 0 {
			return nil, errors.Join(fmt.Errorf("parent %q is a symlink", path), parent.Close())
		}
		if !info.IsDir() {
			return nil, errors.Join(fmt.Errorf("parent %q is not a directory", path), parent.Close())
		}
		if afterStat != nil {
			afterStat()
		}
		next, err := parent.OpenRoot(part)
		if err != nil {
			return nil, errors.Join(fmt.Errorf("open parent %q: %w", path, err), parent.Close())
		}
		if err := parent.Close(); err != nil {
			return nil, errors.Join(err, next.Close())
		}
		parent = next
		opened, err := parent.Stat(".")
		if err != nil {
			return nil, errors.Join(fmt.Errorf("stat parent %q: %w", path, err), parent.Close())
		}
		if !os.SameFile(info, opened) {
			return nil, errors.Join(fmt.Errorf("parent %q was replaced", path), parent.Close())
		}
	}
	return parent, nil
}

// stagedName returns the staging name for rel, e.g. seat/.prune-ws-<pid>.
func stagedName(rel string) string {
	seat, ws := filepath.Split(rel)
	return filepath.Join(seat, pruneStagePrefix+ws+"-"+strconv.Itoa(os.Getpid()))
}

// idleCandidates returns root-relative seat/workspace paths whose last activity
// is older than maxIdle. Lock directories, staged names and files are skipped.
func idleCandidates(root *os.Root, now time.Time, maxIdle time.Duration, out *printer) ([]string, error) {
	var candidates []string
	seats, err := listSeats(root)
	if err != nil {
		return nil, err
	}
	for _, seat := range seats {
		workspaces, err := readDirFS(root, seat)
		if err != nil {
			return nil, fmt.Errorf("read seat %s: %w", seat, err)
		}
		for _, workspace := range workspaces {
			if !workspace.IsDir() || workspace.Name() == lockDirName || strings.HasPrefix(workspace.Name(), pruneStagePrefix) {
				continue
			}
			rel := filepath.Join(seat, workspace.Name())
			idle, err := idleLongerThan(root, rel, now, maxIdle, out)
			if err != nil {
				return nil, err
			}
			if idle {
				candidates = append(candidates, rel)
			}
		}
	}
	return candidates, nil
}

// idleLongerThan checks the entire tree and keeps it when the walk is bounded.
func idleLongerThan(root *os.Root, rel string, now time.Time, maxIdle time.Duration, out *printer) (bool, error) {
	scan := homeScan{
		root: root, now: now, maxIdle: maxIdle, budget: defaultWalkBudget,
		clock:     time.Now,
		out:       out,
		keepHome:  nil,
		entryInfo: nil,
	}
	idle, err := scan.treeIdle(rel)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	return idle, err
}

// stagedLeftovers returns staged seat/.prune-* directories from earlier runs
// that have been idle longer than maxIdle.
func stagedLeftovers(root *os.Root, now time.Time, maxIdle time.Duration, out *printer) ([]string, error) {
	var leftovers []string
	seats, err := listSeats(root)
	if err != nil {
		return nil, err
	}
	for _, seat := range seats {
		workspaces, err := readDirFS(root, seat)
		if err != nil {
			return nil, fmt.Errorf("read seat %s: %w", seat, err)
		}
		for _, workspace := range workspaces {
			if !workspace.IsDir() || !strings.HasPrefix(workspace.Name(), pruneStagePrefix) {
				continue
			}
			rel := filepath.Join(seat, workspace.Name())
			// An approved tree may be partly deleted, so its age says nothing.
			if isApprovedName(workspace.Name()) {
				leftovers = append(leftovers, rel)
				continue
			}
			idle, err := idleLongerThan(root, rel, now, maxIdle, out)
			if err != nil {
				return nil, err
			}
			if idle {
				leftovers = append(leftovers, rel)
			}
		}
	}
	return leftovers, nil
}

// listSeats returns the seat directory names under root, skipping the lock directory.
func listSeats(root *os.Root) ([]string, error) {
	entries, err := readDirFS(root, ".")
	if err != nil {
		return nil, fmt.Errorf("read workspace root: %w", err)
	}
	var seats []string
	for _, entry := range entries {
		if entry.IsDir() && entry.Name() != lockDirName {
			seats = append(seats, entry.Name())
		}
	}
	return seats, nil
}

// readDirFS lists name through the root, so no path can resolve outside it.
func readDirFS(root *os.Root, name string) ([]fs.DirEntry, error) {
	dir, err := root.Open(name)
	if err != nil {
		return nil, err
	}
	defer func() { _ = dir.Close() }()
	return dir.ReadDir(-1)
}
