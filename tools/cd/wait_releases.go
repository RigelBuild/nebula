// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const releaseWaitLimit = 30 * time.Minute
const releasePollInterval = 30 * time.Second
const releaseRequestTimeout = 30 * time.Second

type releaseRef struct {
	repository string
	tag        string
}

func manifestReleases(repo string) ([]releaseRef, error) {
	data, err := os.ReadFile(filepath.Join(repo, manifestFile))
	if err != nil {
		return nil, fmt.Errorf("read release manifest: %w", err)
	}
	var manifest Manifest
	if err := json.Unmarshal(data, &manifest); err != nil {
		return nil, fmt.Errorf("parse release manifest: %w", err)
	}
	refs := map[releaseRef]bool{}
	for name, pkg := range manifest.Packages {
		for system, asset := range pkg.Systems {
			u, err := url.Parse(asset.URL)
			if err != nil || u.Scheme != "https" || u.Host != "github.com" || u.RawQuery != "" || u.Fragment != "" {
				return nil, fmt.Errorf("invalid release URL for %s/%s: %q", name, system, asset.URL)
			}
			parts := strings.Split(strings.TrimPrefix(u.Path, "/"), "/")
			if len(parts) != 6 || parts[2] != "releases" || parts[3] != "download" || parts[4] == "" || parts[5] == "" {
				return nil, fmt.Errorf("invalid release URL for %s/%s: %q", name, system, asset.URL)
			}
			repository := parts[0] + "/" + parts[1]
			if _, _, err := splitGitHubRepository(repository); err != nil {
				return nil, fmt.Errorf("invalid release URL for %s/%s: %w", name, system, err)
			}
			refs[releaseRef{repository: repository, tag: parts[4]}] = true
		}
	}
	result := make([]releaseRef, 0, len(refs))
	for ref := range refs {
		result = append(result, ref)
	}
	sort.Slice(result, func(i, j int) bool {
		if result[i].repository != result[j].repository {
			return result[i].repository < result[j].repository
		}
		return result[i].tag < result[j].tag
	})
	return result, nil
}

type releaseWaiter struct {
	client         *http.Client
	apiURL         string
	token          string
	now            func() time.Time
	sleep          func(context.Context, time.Duration) error
	requestTimeout time.Duration
	log            io.Writer
}

func (w releaseWaiter) wait(ctx context.Context, refs []releaseRef) error {
	deadline := w.now().Add(releaseWaitLimit)
	parent := ctx
	ctx, cancel := context.WithTimeout(parent, releaseWaitLimit)
	defer cancel()
	pending := append([]releaseRef{}, refs...)
	for len(pending) > 0 {
		remaining := make([]releaseRef, 0, len(pending))
		for i, ref := range pending {
			if ctx.Err() != nil || !w.now().Before(deadline) {
				remaining = append(remaining, pending[i:]...)
				return releaseWaitError(parent, remaining)
			}
			published, err := w.published(ctx, ref)
			if ctx.Err() != nil {
				remaining = append(remaining, pending[i:]...)
				return releaseWaitError(parent, remaining)
			}
			if err != nil {
				return err
			}
			if !published {
				remaining = append(remaining, ref)
				fmt.Fprintf(w.log, "waiting for release %s/%s\n", ref.repository, ref.tag)
			}
		}
		pending = remaining
		if len(pending) == 0 {
			return nil
		}
		remainingTime := deadline.Sub(w.now())
		if remainingTime <= 0 {
			return releaseWaitError(parent, pending)
		}
		delay := min(releasePollInterval, remainingTime)
		if err := w.sleep(ctx, delay); err != nil {
			if ctx.Err() == nil {
				return fmt.Errorf("wait for releases: %w", err)
			}
			return releaseWaitError(parent, pending)
		}
	}
	return ctx.Err()
}

func releaseWaitError(ctx context.Context, pending []releaseRef) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	names := make([]string, 0, len(pending))
	for _, ref := range pending {
		names = append(names, ref.repository+"/"+ref.tag)
	}
	return fmt.Errorf("timed out waiting for published releases: %s", strings.Join(names, ", "))
}

func (w releaseWaiter) published(ctx context.Context, ref releaseRef) (bool, error) {
	timeout := w.requestTimeout
	if timeout <= 0 {
		timeout = releaseRequestTimeout
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	endpoint := strings.TrimRight(w.apiURL, "/") + "/repos/" + ref.repository + "/releases/tags/" + url.PathEscape(ref.tag)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return false, fmt.Errorf("create release request: %w", err)
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	req.Header.Set("User-Agent", "nebula-cd")
	if w.token != "" {
		req.Header.Set("Authorization", "Bearer "+w.token)
	}
	response, err := w.client.Do(req)
	if err != nil {
		return false, nil
	}
	defer response.Body.Close()
	switch {
	case response.StatusCode == http.StatusNotFound || response.StatusCode >= 500:
		return false, nil
	case response.StatusCode == http.StatusUnauthorized || response.StatusCode == http.StatusForbidden:
		return false, fmt.Errorf("GitHub authentication or permission error for %s/%s: HTTP %d", ref.repository, ref.tag, response.StatusCode)
	case response.StatusCode != http.StatusOK:
		return false, fmt.Errorf("GitHub release %s/%s: HTTP %d", ref.repository, ref.tag, response.StatusCode)
	}
	body, err := io.ReadAll(response.Body)
	if err != nil {
		return false, nil
	}
	var release githubRelease
	if err := json.Unmarshal(body, &release); err != nil {
		return false, fmt.Errorf("decode GitHub release %s/%s: %w", ref.repository, ref.tag, err)
	}
	return !release.Draft && release.TagName == ref.tag, nil
}
