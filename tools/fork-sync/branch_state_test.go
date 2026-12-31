package main

import (
	"encoding/json"
	"strconv"
	"strings"
	"testing"
)

// TestRerunAppliesUpstreamRevert: upstream reverts what the open sync PR already brought in, so the branch must lose it.
func TestRerunAppliesUpstreamRevert(t *testing.T) {
	original := mergeLines("first", "last")
	fixture := newMergeFixture(t, map[string]string{"a.txt": original}, func(t *testing.T, dir string) {
		writeTestFile(t, dir, "a.txt", mergeLines("middle", "last"))
		writeTestFile(t, dir, "added.txt", "added\n")
	}, keepFork)
	fixture.syncMerge(t)
	commit := fixture.rerun(t, func(t *testing.T, dir string) {
		writeTestFile(t, dir, "a.txt", original)
		removeTestFile(t, dir, "added.txt")
		writeTestFile(t, dir, "other.txt", "other\n")
	})
	if got := fixture.synced(t, commit, "a.txt"); got != original {
		t.Errorf("a.txt = %q, want the reverted content %q", got, original)
	}
	files := blobsByPath(t, fixture.outbox, commit, "forks/widget")
	if _, exists := files["added.txt"]; exists {
		t.Error("added.txt is still on the sync branch after upstream removed it")
	}
	if _, exists := files["other.txt"]; !exists {
		t.Error("other.txt is missing from the sync branch")
	}
	if fixture.label != "" {
		t.Errorf("label = %q, want none", fixture.label)
	}
}

// TestRerunKeepsLabelWhenUpstreamRevertsConflict: the branch still holds markers, so the PR must keep its label.
func TestRerunKeepsLabelWhenUpstreamRevertsConflict(t *testing.T) {
	revert := func(t *testing.T, dir string) { writeTestFile(t, dir, "a.txt", mergeLines("first", "last")) }
	tests := []struct {
		name string
		edit func(t *testing.T, dir string)
	}{
		{name: "revert with another change", edit: func(t *testing.T, dir string) {
			revert(t, dir)
			addOther(t, dir)
		}},
		{name: "revert to the tree main records", edit: revert},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fixture := newConflictFixture(t)
			fixture.syncMerge(t)
			commit := fixture.rerun(t, test.edit)
			if got := fixture.synced(t, commit, "a.txt"); !strings.Contains(got, "<<<<<<<") {
				t.Errorf("a.txt = %q, want unresolved markers", got)
			}
			if fixture.label != "conflict" {
				t.Errorf("label = %q, want conflict while markers remain", fixture.label)
			}
		})
	}
}

func TestRerunDoesNotNestMarkers(t *testing.T) {
	fixture := newConflictFixture(t)
	want := fixture.synced(t, fixture.syncMerge(t), "a.txt")
	commit := fixture.rerun(t, addOther)
	if got := fixture.synced(t, commit, "a.txt"); got != want {
		t.Errorf("a.txt = %q, want the first sync's content %q", got, want)
	}
	if fixture.label != "conflict" {
		t.Errorf("label = %q, want conflict", fixture.label)
	}
}

// TestRerunKeepsDeletedPathsInBody also checks that the PR range still starts at main's recorded commit.
func TestRerunKeepsDeletedPathsInBody(t *testing.T) {
	fixture := newMergeFixture(t, map[string]string{"ci/pin.yml": "pin\n", "ci/later.yml": "later\n"},
		func(t *testing.T, dir string) { writeTestFile(t, dir, "ci/pin.yml", "pin\nupstream\n") },
		func(t *testing.T, dir string) {
			removeTestFile(t, dir, "ci/pin.yml")
			removeTestFile(t, dir, "ci/later.yml")
		})
	fixture.syncMerge(t)
	commit := fixture.rerun(t, func(t *testing.T, dir string) { writeTestFile(t, dir, "ci/later.yml", "later\nupstream\n") })
	files := blobsByPath(t, fixture.outbox, commit, "forks/widget")
	for _, path := range []string{"ci/pin.yml", "ci/later.yml"} {
		if strings.Count(fixture.body, path) != 1 {
			t.Errorf("body = %q, want %s listed once", fixture.body, path)
		}
		if _, exists := files[path]; exists {
			t.Errorf("%s was restored in the sync commit", path)
		}
	}
	if want := "sync(widget): " + short(fixture.oldCommit) + ".." + short(fixture.newCommit); fixture.title != want {
		t.Errorf("title = %q, want %q", fixture.title, want)
	}
	if want := "from " + fixture.oldCommit + " to " + fixture.newCommit; !strings.Contains(fixture.body, want) {
		t.Errorf("body = %q, want range %q", fixture.body, want)
	}
}

// TestRerunLabelsMarkersFromGitApply: earlier syncs used git apply --3way, whose markers read "ours" and "theirs".
func TestRerunLabelsMarkersFromGitApply(t *testing.T) {
	fixture := newConflictFixture(t)
	fixture.syncMerge(t)
	markers := "<<<<<<< ours\nfork\n=======\nupstream\n>>>>>>> theirs\n"
	fixture.editSyncBranch(t, func(t *testing.T) { writeTestFile(t, fixture.root, "forks/widget/a.txt", markers) })
	fixture.label = "" // An earlier clean run may already have removed the label.
	commit := fixture.rerun(t, addOther)
	if got := fixture.synced(t, commit, "a.txt"); got != markers {
		t.Errorf("a.txt = %q, want the committed markers %q", got, markers)
	}
	if fixture.label != "conflict" {
		t.Errorf("label = %q, want conflict", fixture.label)
	}
}

// TestRerunLeavesResolvedConflictLabel: when the branch has no markers but main's whole range still conflicts, a person decides on the label.
func TestRerunLeavesResolvedConflictLabel(t *testing.T) {
	for _, label := range []string{"conflict", ""} {
		t.Run("label "+strconv.Quote(label), func(t *testing.T) {
			fixture := newConflictFixture(t)
			fixture.syncMerge(t)
			resolved := mergeLines("fork and upstream", "last")
			fixture.editSyncBranch(t, func(t *testing.T) { writeTestFile(t, fixture.root, "forks/widget/a.txt", resolved) })
			fixture.label = label
			commit := fixture.rerun(t, addOther)
			if got := fixture.synced(t, commit, "a.txt"); got != resolved {
				t.Errorf("a.txt = %q, want the resolution %q", got, resolved)
			}
			if fixture.label != label {
				t.Errorf("label = %q, want it left at %q", fixture.label, label)
			}
		})
	}
}

func TestRerunIgnoresOrdinaryMarkerText(t *testing.T) {
	text := "Example:\n<<<<<<< ours\nleft\n=======\nright\n>>>>>>> theirs\n"
	fixture := newMergeFixture(t, map[string]string{"base.txt": "base\n"},
		func(t *testing.T, dir string) { writeTestFile(t, dir, "guide.md", text) },
		func(t *testing.T, dir string) { writeTestFile(t, dir, "fork-guide.md", text) })
	fixture.syncMerge(t)
	fixture.rerun(t, addOther)
	if fixture.label != "" {
		t.Errorf("label = %q, want none for marker text that no sync wrote", fixture.label)
	}
}

// TestRerunRefusesForeignBranchRecord: a branch record the sync cannot merge from must stop it before the push.
func TestRerunRefusesForeignBranchRecord(t *testing.T) {
	tests := []struct {
		name string
		edit func(t *testing.T, fixture *syncFixture, record *upstreamRecord)
		want string
	}{
		{
			name: "other repo",
			edit: func(_ *testing.T, _ *syncFixture, record *upstreamRecord) {
				record.Repo = "https://fixture.invalid/other"
			},
			want: "differs",
		},
		{
			name: "other branch",
			edit: func(_ *testing.T, _ *syncFixture, record *upstreamRecord) { record.Branch = "next" },
			want: "differs",
		},
		{
			name: "commit outside upstream history",
			edit: func(t *testing.T, fixture *syncFixture, record *upstreamRecord) {
				record.Commit = strings.TrimSpace(string(gitOutput(t, fixture.upstream, "commit-tree", "HEAD^{tree}", "-m", "unrelated")))
			},
			want: "is not in upstream",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			fixture := newMergeFixture(t, map[string]string{"base.txt": "base\n"},
				func(t *testing.T, dir string) { writeTestFile(t, dir, "a.txt", "a\n") }, keepFork)
			fixture.syncMerge(t)
			record := upstreamRecord{Repo: fixture.repo, Branch: "main", Commit: fixture.newCommit}
			test.edit(t, fixture, &record)
			encoded, err := json.Marshal(record)
			if err != nil {
				t.Fatal(err)
			}
			fixture.editSyncBranch(t, func(t *testing.T) {
				writeTestFile(t, fixture.root, "forks/widget/upstream.json", string(encoded)+"\n")
			})
			before := outboxBranch(t, fixture.outbox, "sync/widget")
			fixture.advance(t, addOther)
			server := fixture.github(t)
			defer server.Close()
			fixture.config.Client = newGitHubClient(t, server.URL)
			if err := syncFork(t.Context(), fixture.config, false); err == nil || !strings.Contains(err.Error(), test.want) {
				t.Errorf("sync error = %v, want it to contain %q", err, test.want)
			}
			if after := outboxBranch(t, fixture.outbox, "sync/widget"); after != before {
				t.Errorf("sync/widget moved from %s to %s", short(before), short(after))
			}
		})
	}
}

// newConflictFixture has upstream and the fork change the same line of a.txt.
func newConflictFixture(t *testing.T) *syncFixture {
	t.Helper()
	return newMergeFixture(t, map[string]string{"a.txt": mergeLines("first", "last")},
		func(t *testing.T, dir string) { writeTestFile(t, dir, "a.txt", mergeLines("upstream", "last")) },
		func(t *testing.T, dir string) { writeTestFile(t, dir, "a.txt", mergeLines("fork", "last")) })
}

func keepFork(*testing.T, string) {}

func addOther(t *testing.T, dir string) {
	t.Helper()
	writeTestFile(t, dir, "other.txt", "other\n")
}

// advance commits an upstream edit and checks the root out at main, where every scheduled run starts.
func (fixture *syncFixture) advance(t *testing.T, edit func(t *testing.T, dir string)) {
	t.Helper()
	edit(t, fixture.upstream)
	fixture.newCommit = commitAll(t, fixture.upstream, "later upstream edit")
	gitTest(t, fixture.root, "switch", "main")
	fixture.existingPR = true
}

// rerun advances upstream, syncs onto the open PR's branch and returns the pushed commit.
func (fixture *syncFixture) rerun(t *testing.T, edit func(t *testing.T, dir string)) string {
	t.Helper()
	fixture.advance(t, edit)
	return fixture.syncMerge(t)
}

// editSyncBranch pushes one more commit to the sync branch, which the first sync left checked out. The commit
// looks like one an earlier sync made, because sync leaves a branch with any other commit alone.
func (fixture *syncFixture) editSyncBranch(t *testing.T, edit func(t *testing.T)) {
	t.Helper()
	edit(t)
	gitTest(t, fixture.root, "add", "-A")
	gitTest(t, fixture.root, "-c", "user.name=mintaka", "-c", "user.email=mintaka@rigel.build", "commit", "-m", "sync(widget): 00000000..11111111")
	gitTest(t, fixture.root, "push", "origin", "sync/widget")
}

func (fixture *syncFixture) synced(t *testing.T, commit, path string) string {
	t.Helper()
	return string(gitOutput(t, fixture.outbox, "show", commit+":forks/widget/"+path))
}

// TestRerunKeepsForkOwnedFields: the earlier-conflict check merges from main's base, so it must keep fields against it.
func TestRerunKeepsForkOwnedFields(t *testing.T) {
	fixture := newKeepFixture(t, bumpUpstreamManifest(), strings.NewReplacer())
	fixture.syncMerge(t)
	fixture.label = "conflict" // A clean rerun must clear it; a false earlier conflict would leave it.
	commit := fixture.rerun(t, func(t *testing.T, dir string) {
		upstream, _ := keptManifests(t)
		next := strings.Replace(bumpUpstreamManifest().Replace(upstream), `"version": "3.14.0"`, `"version": "3.15.0"`, 1)
		writeTestFile(t, dir, keptManifestPath, next)
	})
	requireKeptManifest(t, fixture, commit)
}
