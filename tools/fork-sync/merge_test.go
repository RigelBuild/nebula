package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestMergeKeepsForkDeletions: a path the fork deleted stays deleted when upstream still changes it, and the PR says so.
func TestMergeKeepsForkDeletions(t *testing.T) {
	tests := []struct {
		name         string
		upstreamEdit func(t *testing.T, dir string)
		kept         string
	}{
		{
			name:         "upstream edits the file",
			upstreamEdit: func(t *testing.T, dir string) { writeTestFile(t, dir, "ci/pin.yml", mergeLines("top", "bottom")) },
			kept:         "ci/pin.yml",
		},
		{
			name:         "upstream renames the file",
			upstreamEdit: func(t *testing.T, dir string) { gitTest(t, dir, "mv", "ci/pin.yml", "ci/moved.yml") },
			kept:         "ci/moved.yml",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fixture := newMergeFixture(t, map[string]string{"ci/pin.yml": mergeLines("first", "last")}, test.upstreamEdit,
				func(t *testing.T, dir string) { removeTestFile(t, dir, "ci/pin.yml") })
			commit := fixture.syncMerge(t)
			files := blobsByPath(t, fixture.outbox, commit, "forks/widget")
			for _, path := range []string{"ci/pin.yml", "ci/moved.yml"} {
				if _, exists := files[path]; exists {
					t.Errorf("%s was restored in the sync commit", path)
				}
			}
			if fixture.label != "conflict" || !strings.Contains(fixture.body, test.kept) {
				t.Errorf("label = %q, body = %q; want the conflict label and %s", fixture.label, fixture.body, test.kept)
			}
			requireOnlyForkChanged(t, fixture.outbox, commit)
		})
	}
}

// TestMergeKeepsForkEditOfUpstreamDeletion: a file the fork edited survives when upstream deletes it.
func TestMergeKeepsForkEditOfUpstreamDeletion(t *testing.T) {
	want := mergeLines("fork", "last")
	fixture := newMergeFixture(t, map[string]string{"code.txt": mergeLines("first", "last")},
		func(t *testing.T, dir string) { removeTestFile(t, dir, "code.txt") },
		func(t *testing.T, dir string) { writeTestFile(t, dir, "code.txt", want) })
	commit := fixture.syncMerge(t)
	if got := string(gitOutput(t, fixture.outbox, "show", commit+":forks/widget/code.txt")); got != want {
		t.Errorf("code.txt = %q, want the fork version %q", got, want)
	}
	if fixture.label != "conflict" || strings.Contains(fixture.body, "code.txt") {
		t.Errorf("label = %q, body = %q; want the conflict label and no kept-deleted path", fixture.label, fixture.body)
	}
	requireOnlyForkChanged(t, fixture.outbox, commit)
}

func TestMergeCommitsContentConflictMarkers(t *testing.T) {
	fixture := newMergeFixture(t, map[string]string{"code.txt": mergeLines("first", "last")},
		func(t *testing.T, dir string) { writeTestFile(t, dir, "code.txt", mergeLines("upstream", "last")) },
		func(t *testing.T, dir string) { writeTestFile(t, dir, "code.txt", mergeLines("fork", "last")) })
	commit := fixture.syncMerge(t)
	content := string(gitOutput(t, fixture.outbox, "show", commit+":forks/widget/code.txt"))
	for _, want := range []string{"<<<<<<<", "fork\n", "=======", "upstream\n", ">>>>>>>"} {
		if !strings.Contains(content, want) {
			t.Errorf("code.txt = %q, want it to contain %q", content, want)
		}
	}
	if fixture.label != "conflict" {
		t.Errorf("label = %q, want conflict", fixture.label)
	}
	if strings.Contains(fixture.body, "deleted") {
		t.Errorf("body = %q, want no kept-deleted section", fixture.body)
	}
	requireOnlyForkChanged(t, fixture.outbox, commit)
}

// TestMergeAppliesCleanChanges covers each kind of upstream change beside fork edits and a fork-only file.
func TestMergeAppliesCleanChanges(t *testing.T) {
	fixture := newMergeFixture(t, cleanMergeBase(), editCleanUpstream, func(t *testing.T, dir string) {
		writeTestFile(t, dir, "both.txt", mergeLines("first", "fork"))
		writeTestFile(t, dir, "fork-only.txt", "fork only\n")
	})
	commit := fixture.syncMerge(t)
	requireCleanChanges(t, fixture, commit)
	if fixture.label != "" {
		t.Errorf("label = %q, want none", fixture.label)
	}
}

func TestMergeMixesForkDeletionWithCleanChanges(t *testing.T) {
	base := cleanMergeBase()
	base["ci/pin.yml"] = mergeLines("first", "last")
	fixture := newMergeFixture(t, base, func(t *testing.T, dir string) {
		editCleanUpstream(t, dir)
		writeTestFile(t, dir, "ci/pin.yml", mergeLines("upstream", "last"))
	}, func(t *testing.T, dir string) {
		writeTestFile(t, dir, "both.txt", mergeLines("first", "fork"))
		writeTestFile(t, dir, "fork-only.txt", "fork only\n")
		removeTestFile(t, dir, "ci/pin.yml")
	})
	commit := fixture.syncMerge(t)
	requireCleanChanges(t, fixture, commit)
	if _, exists := blobsByPath(t, fixture.outbox, commit, "forks/widget")["ci/pin.yml"]; exists {
		t.Error("ci/pin.yml was restored in the sync commit")
	}
	if fixture.label != "conflict" || !strings.Contains(fixture.body, "ci/pin.yml") {
		t.Errorf("label = %q, body = %q; want the conflict label and ci/pin.yml", fixture.label, fixture.body)
	}
}

func TestMergeBoundsKeptDeletedList(t *testing.T) {
	const count = 300
	path := func(i int) string { return fmt.Sprintf("removed/%s-%03d.txt", strings.Repeat("x", 60), i) }
	base := make(map[string]string, count)
	for i := range count {
		base[path(i)] = fmt.Sprintf("file %d\n", i)
	}
	fixture := newMergeFixture(t, base, func(t *testing.T, dir string) {
		for i := range count {
			writeTestFile(t, dir, path(i), fmt.Sprintf("file %d\nupstream\n", i))
		}
	}, func(t *testing.T, dir string) {
		for i := range count {
			removeTestFile(t, dir, path(i))
		}
	})
	fixture.syncMerge(t)
	if len(fixture.body) > 5000 || !strings.Contains(fixture.body, path(0)) || !strings.Contains(fixture.body, " more") {
		t.Errorf("body has %d bytes, want at most 5000 with the first path and a remainder count: %q", len(fixture.body), fixture.body)
	}
}

// TestMergeFailureDoesNotPush removes a blob the merge must read, so git fails instead of reporting a conflict.
func TestMergeFailureDoesNotPush(t *testing.T) {
	fixture := newSyncFixture(t, true)
	blob := strings.TrimSpace(string(gitOutput(t, fixture.root, "rev-parse", "HEAD:forks/widget/value.txt")))
	removeTestFile(t, fixture.root, filepath.Join(".git/objects", blob[:2], blob[2:]))
	server := fixture.github(t)
	defer server.Close()
	fixture.config.Client = newGitHubClient(t, server.URL)
	if err := syncFork(t.Context(), fixture.config, false); err == nil {
		t.Error("sync with an unreadable blob succeeded, want an error")
	}
	if _, err := git(t.Context(), fixture.outbox, nil, "show-ref", "--verify", "--quiet", "refs/heads/sync/widget"); gitExitCode(err) != 1 {
		t.Errorf("sync/widget ref lookup error = %v, want absent ref", err)
	}
	if fixture.createdPRs != 0 {
		t.Errorf("created %d pull requests, want 0", fixture.createdPRs)
	}
}

// TestUpstreamFetchSkipsMaintenance: background maintenance can rewrite the shallow file while the next deepen reads it.
func TestUpstreamFetchSkipsMaintenance(t *testing.T) {
	fixture := newSyncFixture(t, false)
	// Keep only the URL rewrite, since mapRemotes also turns maintenance off for the whole test process.
	t.Setenv("GIT_CONFIG_COUNT", "1")
	t.Setenv("GIT_CONFIG_KEY_0", "url."+fixture.upstream+".insteadOf")
	t.Setenv("GIT_CONFIG_VALUE_0", fixture.repo)
	trace := filepath.Join(t.TempDir(), "trace")
	t.Setenv("GIT_TRACE", trace)
	record := upstreamRecord{Repo: fixture.repo, Branch: "main", Commit: fixture.oldCommit}
	temporary := t.TempDir()
	tip, err := fetchUpstreamTip(t.Context(), temporary, record, "")
	if err != nil {
		t.Fatal(err)
	}
	if err := deepenUpstream(t.Context(), temporary, record, tip); err != nil {
		t.Fatal(err)
	}
	log := string(mustRead(t, trace))
	if !strings.Contains(log, "fetch --quiet --deepen") {
		t.Fatalf("trace does not record the deepen fetch: %q", log)
	}
	if strings.Contains(log, "maintenance run") {
		t.Errorf("upstream fetch started background maintenance: %q", log)
	}
}

// newMergeFixture records base as the last synced upstream tree, then applies one edit upstream and one in the fork.
func newMergeFixture(t *testing.T, base map[string]string, upstreamEdit, forkEdit func(t *testing.T, dir string)) *syncFixture {
	t.Helper()
	fixture := newSyncFixture(t, false)
	fork := filepath.Join(fixture.root, "forks/widget")
	writeTestFile(t, fork, "value.txt", "upstream\n")
	for path, content := range base {
		writeTestFile(t, fixture.upstream, path, content)
		writeTestFile(t, fork, path, content)
	}
	fixture.oldCommit = commitAll(t, fixture.upstream, "recorded")
	upstreamEdit(t, fixture.upstream)
	fixture.newCommit = commitAll(t, fixture.upstream, "upstream edit")
	forkEdit(t, fork)
	fixture.writeRecord(t, fixture.oldCommit)
	commitAll(t, fixture.root, "fork edit")
	gitTest(t, fixture.root, "push", "origin", "main")
	return fixture
}

// syncMerge runs a sync that must succeed and returns the pushed sync commit.
func (fixture *syncFixture) syncMerge(t *testing.T) string {
	t.Helper()
	server := fixture.github(t)
	defer server.Close()
	fixture.config.Client = newGitHubClient(t, server.URL)
	if err := syncFork(t.Context(), fixture.config, false); err != nil {
		t.Fatal(err)
	}
	if got := fixture.recordedCommit(t); got != fixture.newCommit {
		t.Errorf("recorded commit = %s, want %s", got, fixture.newCommit)
	}
	if status := string(gitOutput(t, fixture.root, "status", "--porcelain")); status != "" {
		t.Errorf("worktree is dirty after sync: %q", status)
	}
	return outboxBranch(t, fixture.outbox, "sync/widget")
}

func cleanMergeBase() map[string]string {
	return map[string]string{
		"both.txt":   mergeLines("first", "last"),
		"gone.txt":   "gone\n",
		"old.txt":    mergeLines("rename", "source"),
		"image.bin":  "\x00\x01base",
		"run.sh":     "#!/bin/sh\n",
		"steady.txt": "steady\n",
	}
}

func editCleanUpstream(t *testing.T, dir string) {
	t.Helper()
	writeTestFile(t, dir, "both.txt", mergeLines("upstream", "last"))
	writeTestFile(t, dir, "added/new.txt", "added\n")
	writeTestFile(t, dir, "image.bin", "\x00\x02upstream")
	removeTestFile(t, dir, "gone.txt")
	gitTest(t, dir, "mv", "old.txt", "renamed.txt")
	if err := os.Chmod(filepath.Join(dir, "run.sh"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("steady.txt", filepath.Join(dir, "link")); err != nil {
		t.Fatal(err)
	}
}

func requireCleanChanges(t *testing.T, fixture *syncFixture, commit string) {
	t.Helper()
	for path, want := range map[string]string{
		"both.txt":      mergeLines("upstream", "fork"),
		"added/new.txt": "added\n",
		"image.bin":     "\x00\x02upstream",
		"renamed.txt":   mergeLines("rename", "source"),
		"link":          "steady.txt",
		"steady.txt":    "steady\n",
		"fork-only.txt": "fork only\n",
	} {
		if got := string(gitOutput(t, fixture.outbox, "show", commit+":forks/widget/"+path)); got != want {
			t.Errorf("%s = %q, want %q", path, got, want)
		}
	}
	files := blobsByPath(t, fixture.outbox, commit, "forks/widget")
	for _, path := range []string{"gone.txt", "old.txt"} {
		if _, exists := files[path]; exists {
			t.Errorf("%s is still in the sync commit", path)
		}
	}
	for path, want := range map[string]string{"run.sh": "100755", "link": "120000", "both.txt": "100644"} {
		if got := commitMode(t, fixture.root, "forks/widget/"+path); got != want {
			t.Errorf("%s mode = %s, want %s", path, got, want)
		}
	}
	requireOnlyForkChanged(t, fixture.outbox, commit)
}

func requireOnlyForkChanged(t *testing.T, outbox, commit string) {
	t.Helper()
	for path := range strings.FieldsSeq(string(gitOutput(t, outbox, "diff", "--name-only", commit+"^", commit))) {
		if !strings.HasPrefix(path, "forks/widget/") {
			t.Errorf("sync commit changed %s outside the fork", path)
		}
	}
}

func commitAll(t *testing.T, dir, message string) string {
	t.Helper()
	gitTest(t, dir, "add", "-A")
	gitTest(t, dir, "commit", "-m", message)
	return strings.TrimSpace(string(gitOutput(t, dir, "rev-parse", "HEAD")))
}

func removeTestFile(t *testing.T, dir, path string) {
	t.Helper()
	if err := os.Remove(filepath.Join(dir, path)); err != nil {
		t.Fatal(err)
	}
}

// mergeLines returns a file whose first and last lines are far enough apart to merge separately.
func mergeLines(first, last string) string {
	return first + "\none\ntwo\nthree\nfour\nfive\nsix\nseven\n" + last + "\n"
}

const keptManifestPath = "packages/solid-virtual/package.json"

// keptManifests returns the fork's real manifest and the upstream one it was renamed from.
func keptManifests(t *testing.T) (upstream, fork string) {
	t.Helper()
	fork = string(mustRead(t, "testdata/solid-virtual-package.json"))
	upstream = strings.NewReplacer(
		`"@rigelbuild/solid-virtual"`, `"@tanstack/solid-virtual"`,
		`"version": "3.0.0-rc.0"`, `"version": "3.13.0"`,
		"  \"publishConfig\": {\n    \"access\": \"public\"\n  },\n", "",
	).Replace(fork)
	return upstream, fork
}

// newKeepFixture is newMergeFixture for the real manifest, with its fork-owned fields declared on main.
func newKeepFixture(t *testing.T, upstreamEdit, forkEdit *strings.Replacer) *syncFixture {
	t.Helper()
	upstream, fork := keptManifests(t)
	fixture := newMergeFixture(t, map[string]string{keptManifestPath: upstream},
		func(t *testing.T, dir string) {
			writeTestFile(t, dir, keptManifestPath, upstreamEdit.Replace(upstream))
		},
		func(t *testing.T, dir string) { writeTestFile(t, dir, keptManifestPath, forkEdit.Replace(fork)) })
	encoded, err := json.Marshal(upstreamRecord{
		Repo: fixture.repo, Branch: "main", Commit: fixture.oldCommit,
		Keep: map[string][]string{keptManifestPath: {"name", "version", "publishConfig"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	writeTestFile(t, fixture.root, "forks/widget/upstream.json", string(encoded)+"\n")
	commitAll(t, fixture.root, "declare kept fields")
	gitTest(t, fixture.root, "push", "origin", "main")
	return fixture
}

func bumpUpstreamManifest() *strings.Replacer {
	return strings.NewReplacer(`"version": "3.13.0"`, `"version": "3.14.0"`, `"3.0.0-next.27"`, `"3.0.0-next.28"`)
}

// requireKeptManifest checks the synced manifest is the fork's, plus only the upstream dependency change.
func requireKeptManifest(t *testing.T, fixture *syncFixture, commit string) {
	t.Helper()
	_, fork := keptManifests(t)
	want := strings.Replace(fork, `"3.0.0-next.27"`, `"3.0.0-next.28"`, 1)
	if got := fixture.synced(t, commit, keptManifestPath); got != want {
		t.Errorf("manifest = %q, want %q", got, want)
	}
	if fixture.label != "" {
		t.Errorf("label = %q, want none", fixture.label)
	}
	record, err := decodeUpstreamRecord([]byte(fixture.synced(t, commit, "upstream.json")))
	if err != nil {
		t.Fatal(err)
	}
	if len(record.Keep[keptManifestPath]) != 3 {
		t.Errorf("keep = %v, want the three declared fields", record.Keep)
	}
}

func TestMergeKeepsForkOwnedFields(t *testing.T) {
	tests := []struct {
		name     string
		upstream *strings.Replacer
	}{
		{name: "upstream bumps version", upstream: bumpUpstreamManifest()},
		{name: "upstream adds publishConfig", upstream: strings.NewReplacer(
			`"version": "3.13.0",`, "\"version\": \"3.14.0\",\n  \"publishConfig\": {\n    \"access\": \"restricted\"\n  },",
			`"3.0.0-next.27"`, `"3.0.0-next.28"`,
		)},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fixture := newKeepFixture(t, test.upstream, strings.NewReplacer())
			requireKeptManifest(t, fixture, fixture.syncMerge(t))
		})
	}
}

func TestMergeConflictsInUndeclaredField(t *testing.T) {
	const old = "Headless UI for virtualizing scrollable elements in Solid"
	fixture := newKeepFixture(t, strings.NewReplacer(old, "upstream text"), strings.NewReplacer(old, "fork text"))
	got := fixture.synced(t, fixture.syncMerge(t), keptManifestPath)
	for _, want := range []string{"<<<<<<<", "fork text", "upstream text", ">>>>>>>"} {
		if !strings.Contains(got, want) {
			t.Errorf("manifest = %q, want it to contain %q", got, want)
		}
	}
	if fixture.label != "conflict" {
		t.Errorf("label = %q, want conflict", fixture.label)
	}
}

func TestMergeRefusesKeptFileThatIsNotAnObject(t *testing.T) {
	upstream, _ := keptManifests(t)
	fixture := newKeepFixture(t, strings.NewReplacer(upstream, "[]\n"), strings.NewReplacer())
	server := fixture.github(t)
	defer server.Close()
	fixture.config.Client = newGitHubClient(t, server.URL)
	if err := syncFork(t.Context(), fixture.config, false); err == nil || !strings.Contains(err.Error(), keptManifestPath) {
		t.Errorf("sync error = %v, want it to name %s", err, keptManifestPath)
	}
	if _, err := git(t.Context(), fixture.outbox, nil, "show-ref", "--verify", "--quiet", "refs/heads/sync/widget"); gitExitCode(err) != 1 {
		t.Errorf("sync/widget ref lookup error = %v, want absent ref", err)
	}
}

func TestDecodeUpstreamRecordRefusesInvalidKeep(t *testing.T) {
	tests := map[string]string{
		"empty path":  `{"":["name"]}`,
		"fork root":   `{".":["name"]}`,
		"absolute":    `{"/etc/package.json":["name"]}`,
		"parent":      `{"../package.json":["name"]}`,
		"unclean":     `{"a/./package.json":["name"]}`,
		"no fields":   `{"package.json":[]}`,
		"empty field": `{"package.json":[""]}`,
	}
	for name, keep := range tests {
		t.Run(name, func(t *testing.T) {
			data := `{"repo":"https://fixture.invalid/upstream","branch":"main","commit":"abc","keep":` + keep + `}`
			if _, err := decodeUpstreamRecord([]byte(data)); err == nil || !strings.Contains(err.Error(), "keep path") {
				t.Errorf("decode error = %v, want the keep path refused", err)
			}
		})
	}
}
