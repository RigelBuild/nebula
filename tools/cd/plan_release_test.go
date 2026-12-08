// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

// testSlug is the repository every planner test names in GITHUB_REPOSITORY.
const testSlug = "RigelBuild/nebula"

// TestMain makes every tag published by default, so existing tests never call
// gh. Tests that need an unpublished tag replace releaseExists themselves.
func TestMain(m *testing.M) {
	if err := os.Setenv("GITHUB_REPOSITORY", testSlug); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	releaseExists = func(context.Context, string, string) (bool, error) { return true, nil }
	os.Exit(m.Run())
}

// stubReleases answers the release lookup from published. A tag it does not
// list fails the lookup, so a test cannot pass by accident on an unknown tag.
func stubReleases(t *testing.T, published map[string]bool) {
	t.Helper()
	prev := releaseExists
	t.Cleanup(func() { releaseExists = prev })
	releaseExists = func(_ context.Context, _, tag string) (bool, error) {
		ok, known := published[tag]
		if !known {
			return false, fmt.Errorf("unexpected release lookup for %s", tag)
		}
		return ok, nil
	}
}

// A newer tag with no GitHub Release is an attempt that has not finished, so
// the planner must diff from the newest tag that has one.
func TestPlanSkipsNewestTagWithNoRelease(t *testing.T) {
	dir := newRepo(t)
	first := testGit(t, dir, "rev-parse", "HEAD")
	release(t, dir, "nebula-20261101-9", first, nil)
	writeFile(t, dir, "tools/lib/x.go", "package lib\n")
	second := commitAll(t, dir, "lib change")
	release(t, dir, "nebula-20261202-20", second, nil)
	stubReleases(t, map[string]bool{"nebula-20261101-9": true, "nebula-20261202-20": false})

	p, err := makePlan(t.Context(), dir)
	if err != nil {
		t.Fatal(err)
	}
	if p.PreviousTag != "nebula-20261101-9" {
		t.Fatalf("previous tag = %q, want nebula-20261101-9 (nebula-20261202-20 has no release)", p.PreviousTag)
	}
}

// A lookup that fails for any reason other than "release not found" must fail
// the plan. It must never read as an unpublished tag.
func TestPlanFailsWhenReleaseLookupErrors(t *testing.T) {
	dir := newRepo(t)
	first := testGit(t, dir, "rev-parse", "HEAD")
	release(t, dir, "nebula-20261101-9", first, nil)
	lookupErr := errors.New("HTTP 401: Bad credentials")
	prev := releaseExists
	t.Cleanup(func() { releaseExists = prev })
	releaseExists = func(context.Context, string, string) (bool, error) { return false, lookupErr }

	if _, err := makePlan(t.Context(), dir); !errors.Is(err, lookupErr) {
		t.Fatalf("err = %v, want the lookup error", err)
	}
}

// A resume run finds the planned tag already pushed but not yet released. The
// publish must skip that tag and resume from the manifest commit on main.
func TestPublishResumesWhenPlannedTagHasNoRelease(t *testing.T) {
	f := newPublishFixture(t)
	tag := "nebula-20261117-6"
	o := f.options(tag)
	data, err := o.manifest.build()
	if err != nil {
		t.Fatal(err)
	}
	writeFile(t, f.work, manifestFile, string(data))
	want := commitAll(t, f.work, "release: "+tag)
	testGit(t, f.work, "tag", tag)
	testGit(t, f.work, "push", "-q", "origin", "main", "--tags")
	stubReleases(t, map[string]bool{tag: false})

	got, err := publish(t.Context(), o)
	if err != nil {
		t.Fatalf("publish on resume: err = %v, want no error", err)
	}
	if got != want {
		t.Fatalf("publish() = %s, want the existing manifest commit %s", got, want)
	}
}

// The release slug comes from GITHUB_REPOSITORY. An empty value fails loudly.
func TestPlanFailsWithoutRepoSlug(t *testing.T) {
	dir := newRepo(t)
	first := testGit(t, dir, "rev-parse", "HEAD")
	release(t, dir, "nebula-20261101-9", first, nil)
	t.Setenv("GITHUB_REPOSITORY", "")

	if _, err := makePlan(t.Context(), dir); !errors.Is(err, errNoRepoSlug) {
		t.Fatalf("err = %v, want errNoRepoSlug", err)
	}
}

// The default lookup treats only gh's "release not found" as unpublished. A fake
// gh exits 1 with the given stderr, as the real gh does.
func TestGhReleaseExistsOnlyNotFoundIsUnpublished(t *testing.T) {
	cases := []struct {
		name, stderr string
		exit         int
		published    bool
		wantErr      bool
	}{
		{"published", "", 0, true, false},
		{"not found", "release not found\n", 1, false, false},
		{"bad credentials", "HTTP 401: Bad credentials\n", 1, false, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			bin := t.TempDir()
			script := "#!/bin/sh\nprintf '%s' \"$FAKE_GH_STDERR\" >&2\nexit \"$FAKE_GH_EXIT\"\n"
			if err := os.WriteFile(filepath.Join(bin, "gh"), []byte(script), 0o755); err != nil {
				t.Fatal(err)
			}
			t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
			t.Setenv("FAKE_GH_STDERR", tc.stderr)
			t.Setenv("FAKE_GH_EXIT", strconv.Itoa(tc.exit))

			published, err := ghReleaseExists(t.Context(), testSlug, "nebula-20261101-9")
			if tc.wantErr != (err != nil) {
				t.Fatalf("err = %v, want error %v", err, tc.wantErr)
			}
			if published != tc.published {
				t.Fatalf("published = %v, want %v", published, tc.published)
			}
		})
	}
}
