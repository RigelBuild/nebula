package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/google/go-github/v93/github"
)

type forkConfig struct {
	Name        string
	Root        string
	BaseBranch  string
	Repository  string
	Outbox      string
	UpstreamTip string
	Client      *github.Client
	Output      io.Writer
	// Refresh rebuilds an open sync branch from main instead of building on it.
	Refresh bool
}

type syncResult struct {
	Old, New, Commit string
	Conflict         bool
	EarlierConflict  bool
	KeptDeleted      []string
	PullRequest      int
}

func syncFork(ctx context.Context, config forkConfig, dryRun bool) error {
	if err := validateName(config.Name); err != nil {
		return err
	}
	recordPath := filepath.Join(config.Root, "forks", config.Name, "upstream.json")
	record, err := readUpstreamRecord(recordPath)
	if err != nil {
		return err
	}
	if err := ensureClean(ctx, config.Root); err != nil {
		return fmt.Errorf("sync requires a clean worktree: %w", err)
	}
	if config.BaseBranch == "" {
		config.BaseBranch = "main"
	}
	temporary, err := os.MkdirTemp("", "nebula-fork-sync-")
	if err != nil {
		return fmt.Errorf("create temporary upstream repository: %w", err)
	}
	defer func() { _ = os.RemoveAll(temporary) }() // The temporary object store cannot affect the repository.
	tip, err := fetchUpstreamTip(ctx, temporary, record, config.UpstreamTip)
	if err != nil {
		return err
	}
	if tip != record.Commit {
		if err := deepenUpstream(ctx, temporary, record, tip); err != nil {
			return err
		}
	}
	if dryRun {
		if tip == record.Commit {
			reportUpToDate(config, tip)
			return nil
		}
		return reportDryRun(ctx, config, temporary, record, tip)
	}
	return executeSync(ctx, config, temporary, recordPath, record, tip)
}

func executeSync(ctx context.Context, config forkConfig, temporary, recordPath string, record upstreamRecord, tip string) error {
	branch := "sync/" + config.Name
	remote := "origin"
	if config.Outbox != "" {
		remote = config.Outbox
	}
	if err := fetchSyncMain(ctx, config, remote); err != nil {
		return err
	}
	mainRecord, err := recordAt(ctx, config, syncMainRef, record)
	if err != nil {
		return err
	}
	if mainRecord.Commit == tip {
		return resetSupersededBranch(ctx, config, remote, branch, tip)
	}
	leaseSHA, err := selectSyncBranch(ctx, config, remote, branch)
	if errors.Is(err, errForeignCommits) {
		reportForeignCommits(config, branch, err)
		return nil
	}
	if err != nil {
		return err
	}
	branchRecord := mainRecord
	rebuild := config.Refresh
	if !rebuild {
		if branchRecord, err = recordAt(ctx, config, "HEAD", mainRecord); err != nil {
			return err
		}
		if branchRecord.Commit == tip {
			if rebuild, err = conflictsWithMain(ctx, config, "HEAD"); err != nil {
				return err
			}
			if !rebuild {
				fmt.Fprintf(syncOutput(config), "%s: sync branch already at %s\n", config.Name, short(tip))
				return nil
			}
		}
	}
	if rebuild {
		// Rebuild from main, so the branch holds only main plus the upstream tip.
		if _, err := git(ctx, config.Root, nil, "switch", "-C", branch, syncMainRef); err != nil {
			return fmt.Errorf("reset sync branch for refresh: %w", err)
		}
		branchRecord = mainRecord
	}
	merged, err := mergeSelectedBranch(ctx, config, temporary, mainRecord, branchRecord, tip)
	if err != nil {
		return err
	}
	// The title and body describe the whole pull request, so their range starts at main's record.
	result, err := commitSync(ctx, config, recordPath, mainRecord, tip, merged)
	if err != nil {
		return err
	}
	lease := "--force-with-lease=refs/heads/" + branch + ":" + leaseSHA
	if _, err := git(ctx, config.Root, nil, "push", lease, "--", remote, "HEAD:refs/heads/"+branch); err != nil {
		return fmt.Errorf("push sync branch: %w", err)
	}
	return updatePullRequest(ctx, config, branch, &result)
}

// resetSupersededBranch handles an upstream tip that main already records. An open sync pull request has nothing
// left to sync, so its branch is rebuilt from main only when it conflicts with main or a refresh is requested.
// It changes no local branch or file, and writes no pull request.
func resetSupersededBranch(ctx context.Context, config forkConfig, remote, branch, tip string) error {
	leaseSHA, err := fetchSyncBranch(ctx, config, remote, branch)
	if err != nil {
		return err
	}
	if leaseSHA == "" {
		reportUpToDate(config, tip)
		return nil
	}
	if err := checkAutomationCommits(ctx, config, leaseSHA); err != nil {
		if errors.Is(err, errForeignCommits) {
			reportForeignCommits(config, branch, err)
			return nil
		}
		return err
	}
	pulls, err := listOpenPullRequests(ctx, config, branch)
	if err != nil {
		return err
	}
	if len(pulls) == 0 {
		reportUpToDate(config, tip)
		return nil
	}
	refresh := config.Refresh
	if !refresh {
		if refresh, err = conflictsWithMain(ctx, config, leaseSHA); err != nil {
			return err
		}
	}
	if !refresh {
		reportUpToDate(config, tip)
		return nil
	}
	lease := "--force-with-lease=refs/heads/" + branch + ":" + leaseSHA
	if _, err := git(ctx, config.Root, nil, "push", lease, "--", remote, syncMainRef+":refs/heads/"+branch); err != nil {
		return fmt.Errorf("reset superseded sync branch: %w", err)
	}
	fmt.Fprintf(syncOutput(config), "%s: main already contains upstream tip %s; reset %s to main\n", config.Name, short(tip), branch)
	return nil
}

func reportUpToDate(config forkConfig, tip string) {
	fmt.Fprintf(syncOutput(config), "%s: up to date at %s\n", config.Name, short(tip))
}

// reportForeignCommits logs why the branch is left alone and raises a GitHub Actions warning. The annotation
// carries no commit text, which the commit's author controls.
func reportForeignCommits(config forkConfig, branch string, reason error) {
	fmt.Fprintf(syncOutput(config), "%s: leaving %s and its pull request unchanged: %v\n", config.Name, branch, reason)
	fmt.Fprintf(syncOutput(config), "::warning::%s: %s has commits that sync did not make; the branch and its pull request are unchanged\n", config.Name, branch)
}

func fetchUpstreamTip(ctx context.Context, temporary string, record upstreamRecord, override string) (string, error) {
	if _, err := git(ctx, temporary, nil, "init", "--bare", "-q"); err != nil {
		return "", fmt.Errorf("initialize upstream repository: %w", err)
	}
	// Background maintenance can rewrite the shallow file, which can make the next deepen fail.
	if _, err := git(ctx, temporary, nil, "config", "maintenance.auto", "false"); err != nil {
		return "", fmt.Errorf("disable upstream repository maintenance: %w", err)
	}
	if _, err := git(ctx, temporary, nil, "fetch", "--quiet", "--depth=1", "--", record.Repo, "refs/heads/"+record.Branch); err != nil {
		return "", fmt.Errorf("fetch upstream branch %s: %w", record.Branch, err)
	}
	tipBytes, err := git(ctx, temporary, nil, "rev-parse", "FETCH_HEAD^{commit}")
	if err != nil {
		return "", fmt.Errorf("resolve upstream tip: %w", err)
	}
	tip := strings.TrimSpace(string(tipBytes))
	if override != "" {
		tip = override
	}
	return tip, nil
}

func deepenUpstream(ctx context.Context, temporary string, record upstreamRecord, tip string) error {
	depth := 32
	for {
		if _, err := git(ctx, temporary, nil, "cat-file", "-e", record.Commit+"^{commit}"); err == nil {
			break
		}
		shallow, err := git(ctx, temporary, nil, "rev-parse", "--is-shallow-repository")
		if err != nil {
			return fmt.Errorf("check shallow history: %w", err)
		}
		if strings.TrimSpace(string(shallow)) == "false" {
			return fmt.Errorf("recorded commit %s is not in upstream %s:%s history", record.Commit, record.Repo, record.Branch)
		}
		if _, err := git(ctx, temporary, nil, "fetch", "--quiet", "--deepen", fmt.Sprint(depth), "--", record.Repo, "refs/heads/"+record.Branch); err != nil {
			return fmt.Errorf("deepen upstream history: %w", err)
		}
		depth *= 2
	}
	if _, err := git(ctx, temporary, nil, "merge-base", "--is-ancestor", record.Commit, tip); err != nil {
		return fmt.Errorf("recorded commit %s is not an ancestor of upstream tip %s: %w", short(record.Commit), short(tip), err)
	}
	return nil
}

func reportDryRun(ctx context.Context, config forkConfig, temporary string, record upstreamRecord, tip string) error {
	if err := unshallowUpstream(ctx, temporary, record.Repo, record.Branch); err != nil {
		return fmt.Errorf("fetch full upstream history: %w", err)
	}
	count, err := git(ctx, temporary, nil, "rev-list", "--count", record.Commit+".."+tip)
	if err != nil {
		return fmt.Errorf("count upstream commits: %w", err)
	}
	fmt.Fprintf(syncOutput(config), "%s: would open sync/%s (%s commits, %s..%s)\n", config.Name, config.Name, strings.TrimSpace(string(count)), short(record.Commit), short(tip))
	return nil
}

func fetchSyncMain(ctx context.Context, config forkConfig, remote string) error {
	if _, err := git(ctx, config.Root, nil, "fetch", "--quiet", "--", remote, "refs/heads/main:"+syncMainRef); err != nil {
		if gitExitCode(err) != 128 {
			return fmt.Errorf("fetch main branch: %w", err)
		}
		if _, err := git(ctx, config.Root, nil, "update-ref", syncMainRef, "HEAD"); err != nil {
			return fmt.Errorf("initialize fork-sync base ref: %w", err)
		}
	}
	return nil
}

// automationIdentity is the author and committer of every commit sync makes, as set by commitIdentityEnv.
// Agents commit under it too, so checkAutomationCommits also checks the subject and parent count.
const automationIdentity = "mintaka <mintaka@rigel.build>"

// syncCommitRange matches what follows "sync(<name>): " in the subject that commitSync writes.
var syncCommitRange = regexp.MustCompile(`^[0-9a-f]{8}\.\.[0-9a-f]{8}$`)

// errForeignCommits reports a sync branch that carries commits sync did not make, so it must not be rewritten.
var errForeignCommits = errors.New("sync branch has non-automation commits")

// checkAutomationCommits returns errForeignCommits when a commit on revision, and not on main, is not one that sync made:
// it has another author or committer, different author and committer timestamps, a subject that is not a sync subject
// for this fork, or does not have exactly one parent.
func checkAutomationCommits(ctx context.Context, config forkConfig, revision string) error {
	log, err := git(
		ctx,
		config.Root,
		nil,
		"log",
		"--format=%H%x00%an <%ae>%x00%cn <%ce>%x00%aI%x00%cI%x00%P%x00%s",
		syncMainRef+".."+revision,
		"--",
	)
	if err != nil {
		return fmt.Errorf("inspect sync branch commits: %w", err)
	}
	subjectPrefix := "sync(" + config.Name + "): "
	for line := range strings.Lines(string(log)) {
		fields := strings.SplitN(strings.TrimSuffix(line, "\n"), "\x00", 7)
		if len(fields) != 7 {
			return fmt.Errorf("parse sync branch commit %q", line)
		}
		commit, author, committer := fields[0], fields[1], fields[2]
		authorTime, err := time.Parse(time.RFC3339, fields[3])
		if err != nil {
			return fmt.Errorf("parse sync branch commit author time %q: %w", fields[3], err)
		}
		committerTime, err := time.Parse(time.RFC3339, fields[4])
		if err != nil {
			return fmt.Errorf("parse sync branch commit committer time %q: %w", fields[4], err)
		}
		parents, subject := fields[5], fields[6]
		commitRange, hasPrefix := strings.CutPrefix(subject, subjectPrefix)
		generatedSubject := hasPrefix && syncCommitRange.MatchString(commitRange)
		oneParent := parents != "" && !strings.Contains(parents, " ")
		automatedIdentity := author == automationIdentity && committer == automationIdentity
		matchingTimestamps := authorTime.Equal(committerTime)
		acceptedCommit := automatedIdentity && matchingTimestamps && generatedSubject && oneParent
		if !acceptedCommit {
			return fmt.Errorf("%w: %s %q by author %s, committer %s, parents %q", errForeignCommits, short(commit), subject, author, committer, parents)
		}
	}
	return nil
}

// conflictsWithMain reports whether merging the sync branch commit at revision into main would conflict.
func conflictsWithMain(ctx context.Context, config forkConfig, revision string) (bool, error) {
	_, err := git(ctx, config.Root, nil, "merge-tree", "--write-tree", syncMainRef, revision)
	if err == nil {
		return false, nil
	}
	if gitExitCode(err) == 1 {
		return true, nil
	}
	return false, fmt.Errorf("check sync branch against main: %w", err)
}

// fetchSyncBranch returns the remote commit of the sync branch, or "" when the remote has no such branch.
func fetchSyncBranch(ctx context.Context, config forkConfig, remote, branch string) (string, error) {
	// The tracking ref must accept a non-fast-forward update when no PR is open.
	if _, err := git(ctx, config.Root, nil, "fetch", "--quiet", "--", remote, "+refs/heads/"+branch+":refs/remotes/fork-sync/"+branch); err != nil {
		if gitExitCode(err) != 128 {
			return "", fmt.Errorf("fetch existing sync branch: %w", err)
		}
		return "", nil
	}
	fetched, err := git(ctx, config.Root, nil, "rev-parse", "refs/remotes/fork-sync/"+branch)
	if err != nil {
		return "", fmt.Errorf("resolve existing sync branch: %w", err)
	}
	return strings.TrimSpace(string(fetched)), nil
}

// selectSyncBranch checks out the sync branch and returns the remote commit that the push must replace.
func selectSyncBranch(ctx context.Context, config forkConfig, remote, branch string) (string, error) {
	leaseSHA, err := fetchSyncBranch(ctx, config, remote, branch)
	if err != nil {
		return "", err
	}
	if leaseSHA == "" {
		if _, err := git(ctx, config.Root, nil, "switch", "-C", branch, syncMainRef); err != nil {
			return "", fmt.Errorf("create sync branch: %w", err)
		}
		return "", nil
	}
	if err := checkAutomationCommits(ctx, config, leaseSHA); err != nil {
		return "", err
	}
	pulls, err := listOpenPullRequests(ctx, config, branch)
	if err != nil {
		return "", err
	}
	if len(pulls) == 0 {
		// Keep the fetched SHA as a lease while resetting a stale branch to main.
		if _, err := git(ctx, config.Root, nil, "switch", "-C", branch, syncMainRef); err != nil {
			return "", fmt.Errorf("reset stale sync branch: %w", err)
		}
		return leaseSHA, nil
	}
	if _, err := git(ctx, config.Root, nil, "switch", "-C", branch, "refs/remotes/fork-sync/"+branch); err != nil {
		return "", fmt.Errorf("checkout existing sync branch: %w", err)
	}
	return leaseSHA, nil
}

func commitSync(ctx context.Context, config forkConfig, recordPath string, record upstreamRecord, tip string, merged mergeResult) (syncResult, error) {
	old := record.Commit
	record.Commit = tip
	encoded, err := json.MarshalIndent(record, "", "  ")
	if err != nil {
		return syncResult{}, fmt.Errorf("encode upstream record: %w", err)
	}
	if err := os.WriteFile(recordPath, append(encoded, '\n'), 0o644); err != nil {
		return syncResult{}, fmt.Errorf("update upstream record: %w", err)
	}
	// The merge staged exact blobs; adding the whole fork again could rewrite them through its filters.
	if _, err := git(ctx, config.Root, nil, "add", "--", "forks/"+config.Name+"/upstream.json"); err != nil {
		return syncResult{}, fmt.Errorf("stage upstream record: %w", err)
	}
	commitMessage := fmt.Sprintf("sync(%s): %s..%s", config.Name, short(old), short(tip))
	commit := exec.CommandContext(ctx, "git", "commit", "-m", commitMessage) //nolint:gosec // Fixed subcommand and generated message.
	commit.Dir = config.Root
	commit.Env = commitIdentityEnv()
	if output, err := commit.CombinedOutput(); err != nil {
		return syncResult{}, fmt.Errorf("commit upstream sync: %w: %s", err, strings.TrimSpace(string(output)))
	}
	headBytes, err := git(ctx, config.Root, nil, "rev-parse", "HEAD")
	if err != nil {
		return syncResult{}, fmt.Errorf("resolve sync commit: %w", err)
	}
	return syncResult{
		Old:             old,
		New:             tip,
		Commit:          strings.TrimSpace(string(headBytes)),
		Conflict:        merged.conflict,
		EarlierConflict: merged.earlierConflict,
		KeptDeleted:     merged.keptDeleted,
	}, nil
}

type rawDiffEntry struct {
	sourcePath, destinationPath string
	sourceMode, destinationMode string
}

func parseRawDiff(raw []byte) ([]rawDiffEntry, error) {
	fields := bytes.Split(raw, []byte{0})
	entries := make([]rawDiffEntry, 0)
	for i := 0; i < len(fields) && len(fields[i]) > 0; {
		metadata := strings.Fields(string(fields[i]))
		if len(metadata) != 5 || !strings.HasPrefix(metadata[0], ":") || metadata[4] == "" {
			return nil, fmt.Errorf("parse raw diff metadata %q", fields[i])
		}
		entry := rawDiffEntry{
			sourceMode:      metadata[0][1:],
			destinationMode: metadata[1],
		}
		i++
		if i >= len(fields) {
			return nil, errors.New("raw diff is missing path")
		}
		entry.sourcePath = string(fields[i])
		i++
		entry.destinationPath = entry.sourcePath
		if metadata[4][0] == 'R' {
			if i >= len(fields) {
				return nil, errors.New("raw rename diff is missing destination path")
			}
			entry.destinationPath = string(fields[i])
			i++
		}
		entries = append(entries, entry)
	}
	return entries, nil
}

// unshallowUpstream fetches the rest of the upstream history when the temporary repository is shallow. A shallow
// fetch can stop before a merge's other parent, so a commit count taken there is wrong. The blob filter keeps the
// fetch to commits and trees, which is all a count reads.
func unshallowUpstream(ctx context.Context, repository, upstream, branch string) error {
	shallow, err := git(ctx, repository, nil, "rev-parse", "--is-shallow-repository")
	if err != nil {
		return fmt.Errorf("check shallow history: %w", err)
	}
	if strings.TrimSpace(string(shallow)) != "true" {
		return nil
	}
	_, err = git(ctx, repository, nil, "fetch", "--quiet", "--unshallow", "--filter=blob:none", "--", upstream, "refs/heads/"+branch)
	return err
}

func syncOutput(config forkConfig) io.Writer {
	if config.Output != nil {
		return config.Output
	}
	return os.Stdout
}

func githubRepository(config forkConfig) (owner, repository string, err error) {
	owner, repository, ok := strings.Cut(config.Repository, "/")
	if !ok || owner == "" || repository == "" {
		return "", "", fmt.Errorf("invalid GitHub repository %q", config.Repository)
	}
	return owner, repository, nil
}

// listOpenPullRequests returns the open pull requests from branch into the base branch.
func listOpenPullRequests(ctx context.Context, config forkConfig, branch string) ([]*github.PullRequest, error) {
	if config.Client == nil {
		return nil, errors.New("GitHub client is not configured")
	}
	owner, repository, err := githubRepository(config)
	if err != nil {
		return nil, err
	}
	pulls, _, err := config.Client.PullRequests.List(ctx, owner, repository, &github.PullRequestListOptions{State: "open", Head: owner + ":" + branch, Base: config.BaseBranch})
	if err != nil {
		return nil, fmt.Errorf("list sync pull requests: %w", err)
	}
	return pulls, nil
}

func updatePullRequest(ctx context.Context, config forkConfig, branch string, result *syncResult) error {
	owner, repository, err := githubRepository(config)
	if err != nil {
		return err
	}
	title := fmt.Sprintf("sync(%s): %s..%s", config.Name, short(result.Old), short(result.New))
	body := fmt.Sprintf("Sync upstream %s from %s to %s.\n", config.Name, result.Old, result.New) + keptDeletedSummary(result.KeptDeleted)
	pulls, err := listOpenPullRequests(ctx, config, branch)
	if err != nil {
		return err
	}
	if len(pulls) == 0 {
		created, _, createErr := config.Client.PullRequests.Create(ctx, owner, repository, github.CreatePullRequest{Title: &title, Head: owner + ":" + branch, Base: config.BaseBranch, Body: &body})
		if createErr != nil {
			return fmt.Errorf("create sync pull request: %w", createErr)
		}
		result.PullRequest = created.GetNumber()
	} else {
		result.PullRequest = pulls[0].GetNumber()
		_, _, err = config.Client.PullRequests.Edit(ctx, owner, repository, result.PullRequest, &github.PullRequest{Title: &title, Body: &body})
		if err != nil {
			return fmt.Errorf("update sync pull request: %w", err)
		}
	}
	if result.Conflict {
		if _, _, err := config.Client.Issues.AddLabelsToIssue(ctx, owner, repository, result.PullRequest, []string{"conflict"}); err != nil {
			return fmt.Errorf("label sync pull request conflict: %w", err)
		}
		return nil
	}
	if result.EarlierConflict {
		// Only a reviewer can tell whether an earlier conflict without markers is settled, so leave the label alone.
		return nil
	}
	if _, err := config.Client.Issues.RemoveLabelForIssue(ctx, owner, repository, result.PullRequest, "conflict"); err != nil && !isGitHubNotFound(err) {
		return fmt.Errorf("remove stale conflict label: %w", err)
	}
	return nil
}

func isGitHubNotFound(err error) bool {
	var response *github.ErrorResponse
	return errors.As(err, &response) && response.Response != nil && response.Response.StatusCode == 404
}

func listForks(root string) ([]string, error) {
	matches, err := filepath.Glob(filepath.Join(root, "forks", "*", "upstream.json"))
	if err != nil {
		return nil, fmt.Errorf("find upstream records: %w", err)
	}
	names := make([]string, 0, len(matches))
	for _, match := range matches {
		name := filepath.Base(filepath.Dir(match))
		if err := validateName(name); err != nil {
			return nil, fmt.Errorf("invalid upstream record file %q: %w", match, err)
		}
		names = append(names, name)
	}
	return names, nil
}
