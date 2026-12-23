// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const (
	githubAPIURL           = "https://api.github.com"
	defaultReleaseAttempts = 5
	releasePageSize        = 20
	maxReleaseListBytes    = 16 << 20
	maxReleasePages        = 100
	secondaryRateLimitWait = 60 * time.Second
)

type releasePublisher struct {
	client      *http.Client
	apiURL      string
	token       string
	maxAttempts int
	now         func() time.Time
	sleep       func(context.Context, time.Duration) error
}

type githubRelease struct {
	ID        int64          `json:"id"`
	TagName   string         `json:"tag_name"`
	UploadURL string         `json:"upload_url"`
	Draft     bool           `json:"draft"`
	Assets    []releaseAsset `json:"assets"`
}

type releaseAsset struct {
	ID    int64  `json:"id"`
	Name  string `json:"name"`
	State string `json:"state"`
}

// publish creates or resumes a draft release, uploads each missing asset in
// order, and makes it public only after every upload succeeds.
func (p releasePublisher) publish(ctx context.Context, repository, tag, commit, title, notes string, assetPaths []string) error {
	if tag == "" || strings.ContainsAny(tag, "\r\n\x00") || commit == "" || strings.ContainsAny(commit, "\r\n\x00") || title == "" || strings.ContainsAny(title, "\r\n\x00") {
		return errors.New("release needs a tag, commit and title")
	}
	configured, repositoryURL, err := p.configured(repository)
	if err != nil {
		return err
	}
	release, found, err := configured.findDraft(ctx, repositoryURL+"/releases", tag)
	if err != nil {
		return err
	}
	if !found {
		release, err = configured.createDraft(ctx, repositoryURL+"/releases", tag, commit, title, notes)
		if err != nil {
			return err
		}
	}
	if !release.Draft {
		return nil
	}
	if release.ID <= 0 {
		return errors.New("GitHub returned a release with an invalid id")
	}
	if err := configured.uploadMissingAssets(ctx, repositoryURL, release, assetPaths); err != nil {
		return err
	}
	return configured.publishDraft(ctx, repositoryURL+"/releases/"+strconv.FormatInt(release.ID, 10))
}

func (p releasePublisher) configured(repository string) (releasePublisher, string, error) {
	owner, name, err := splitGitHubRepository(repository)
	if err != nil {
		return releasePublisher{}, "", err
	}
	if p.token == "" {
		return releasePublisher{}, "", errors.New("GitHub token is required")
	}
	if p.client == nil {
		return releasePublisher{}, "", errors.New("GitHub HTTP client is required")
	}
	apiRoot, err := url.Parse(strings.TrimRight(p.apiURL, "/"))
	if err != nil || (apiRoot.Scheme != "https" && apiRoot.Scheme != "http") || apiRoot.Host == "" || apiRoot.User != nil || apiRoot.RawQuery != "" || apiRoot.Fragment != "" || apiRoot.Path != "" {
		return releasePublisher{}, "", errors.New("invalid GitHub API URL")
	}
	if p.maxAttempts <= 0 {
		p.maxAttempts = defaultReleaseAttempts
	}
	if p.maxAttempts > defaultReleaseAttempts {
		p.maxAttempts = defaultReleaseAttempts
	}
	if p.now == nil {
		p.now = time.Now
	}
	if p.sleep == nil {
		p.sleep = sleepWithContext
	}
	repositoryURL := strings.TrimRight(p.apiURL, "/") + "/repos/" + url.PathEscape(owner) + "/" + url.PathEscape(name)
	return p, repositoryURL, nil
}

func (p releasePublisher) uploadMissingAssets(ctx context.Context, repositoryURL string, release githubRelease, paths []string) error {
	existing := make(map[string]releaseAsset, len(release.Assets))
	for _, asset := range release.Assets {
		existing[asset.Name] = asset
	}
	for _, path := range paths {
		assetName := filepath.Base(path)
		if assetName == "." || assetName == string(filepath.Separator) || assetName == "" {
			return fmt.Errorf("invalid release asset path %q", path)
		}
		asset, ok := existing[assetName]
		if ok && asset.State == "uploaded" {
			continue
		}
		if ok {
			if err := p.deleteIncompleteReleaseAsset(ctx, repositoryURL, asset); err != nil {
				return fmt.Errorf("delete incomplete release asset %q: %w", assetName, err)
			}
		}
		if err := p.uploadAsset(ctx, repositoryURL, release, path); err != nil {
			return fmt.Errorf("upload release asset %q: %w", assetName, err)
		}
		existing[assetName] = releaseAsset{Name: assetName, State: "uploaded"}
	}
	for name, asset := range existing {
		if asset.State != "uploaded" {
			return fmt.Errorf("release asset %q is incomplete", name)
		}
	}
	return nil
}

func (p releasePublisher) deleteIncompleteReleaseAsset(ctx context.Context, repositoryURL string, asset releaseAsset) error {
	if asset.ID <= 0 {
		return fmt.Errorf("release asset %q has an invalid id", asset.Name)
	}
	endpoint := repositoryURL + "/releases/assets/" + strconv.FormatInt(asset.ID, 10)
	response, err := p.request(ctx, http.MethodDelete, endpoint, nil, "")
	if err != nil {
		return fmt.Errorf("send delete request: %w", err)
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return responseError(response)
	}
	response.Body.Close()
	return nil
}


func splitGitHubRepository(repository string) (string, string, error) {
	parts := strings.Split(repository, "/")
	if len(parts) != 2 || !safeRepositoryPart(parts[0]) || !safeRepositoryPart(parts[1]) {
		return "", "", fmt.Errorf("invalid GitHub repository %q; expected owner/name", repository)
	}
	return parts[0], parts[1], nil
}

func safeRepositoryPart(part string) bool {
	if part == "" || part == "." || part == ".." {
		return false
	}
	for _, char := range part {
		valid := char >= 'a' && char <= 'z' || char >= 'A' && char <= 'Z' || char >= '0' && char <= '9' || strings.ContainsRune("-_.", char)
		if !valid {
			return false
		}
	}
	return true
}

func (p releasePublisher) findDraft(ctx context.Context, endpoint, tag string) (githubRelease, bool, error) {
	listURL, err := url.Parse(endpoint)
	if err != nil {
		return githubRelease{}, false, fmt.Errorf("parse GitHub releases URL: %w", err)
	}
	query := listURL.Query()
	query.Set("per_page", strconv.Itoa(releasePageSize))
	for page := 1; page <= maxReleasePages; page++ {
		query.Set("page", strconv.Itoa(page))
		listURL.RawQuery = query.Encode()
		response, err := p.request(ctx, http.MethodGet, listURL.String(), nil, "application/json")
		if err != nil {
			return githubRelease{}, false, err
		}
		if response.StatusCode < 200 || response.StatusCode >= 300 {
			return githubRelease{}, false, fmt.Errorf("list GitHub releases: %w", responseError(response))
		}
		releases, err := decodeReleases(response.Body)
		response.Body.Close()
		if err != nil {
			return githubRelease{}, false, fmt.Errorf("decode GitHub releases: %w", err)
		}
		for _, release := range releases {
			if release.TagName == tag {
				return release, true, nil
			}
		}
		if len(releases) < releasePageSize {
			return githubRelease{}, false, nil
		}
	}
	return githubRelease{}, false, fmt.Errorf("GitHub release list exceeds %d pages", maxReleasePages)
}

func (p releasePublisher) createDraft(ctx context.Context, endpoint, tag, commit, title, notes string) (githubRelease, error) {
	body, err := json.Marshal(struct {
		TagName         string `json:"tag_name"`
		TargetCommitish string `json:"target_commitish"`
		Name            string `json:"name"`
		Body            string `json:"body"`
		Draft           bool   `json:"draft"`
	}{TagName: tag, TargetCommitish: commit, Name: title, Body: notes, Draft: true})
	if err != nil {
		return githubRelease{}, fmt.Errorf("encode release draft: %w", err)
	}
	response, err := p.request(ctx, http.MethodPost, endpoint, body, "application/json")
	if err != nil {
		return githubRelease{}, err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return githubRelease{}, responseError(response)
	}
	release, err := decodeRelease(response.Body)
	if err != nil {
		return githubRelease{}, fmt.Errorf("decode created GitHub release: %w", err)
	}
	return release, nil
}

func decodeRelease(body io.Reader) (githubRelease, error) {
	var release githubRelease
	if err := json.NewDecoder(io.LimitReader(body, 1<<20)).Decode(&release); err != nil {
		return githubRelease{}, err
	}
	if release.ID <= 0 || release.UploadURL == "" {
		return githubRelease{}, errors.New("response is missing release id or upload URL")
	}
	return release, nil
}

func decodeReleases(body io.Reader) ([]githubRelease, error) {
	limited := &io.LimitedReader{R: body, N: maxReleaseListBytes + 1}
	decoder := json.NewDecoder(limited)
	releases := []githubRelease{}
	if err := decoder.Decode(&releases); err != nil {
		if limited.N == 0 {
			return nil, fmt.Errorf("release list exceeds %d bytes", maxReleaseListBytes)
		}
		return nil, err
	}
	var extra json.RawMessage
	if err := decoder.Decode(&extra); err != io.EOF {
		if limited.N == 0 {
			return nil, fmt.Errorf("release list exceeds %d bytes", maxReleaseListBytes)
		}
		if err == nil {
			return nil, errors.New("release list contains multiple JSON values")
		}
		return nil, err
	}
	if limited.N == 0 {
		return nil, fmt.Errorf("release list exceeds %d bytes", maxReleaseListBytes)
	}
	if releases == nil {
		return nil, errors.New("release list is null")
	}
	return releases, nil
}

func (p releasePublisher) refreshReleaseAssets(ctx context.Context, repositoryURL string, releaseID int64) ([]releaseAsset, error) {
	endpoint := repositoryURL + "/releases/" + strconv.FormatInt(releaseID, 10)
	response, err := p.request(ctx, http.MethodGet, endpoint, nil, "application/json")
	if err != nil {
		return nil, fmt.Errorf("send release refresh request: %w", err)
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return nil, fmt.Errorf("refresh GitHub release: %w", responseError(response))
	}
	release, err := decodeRelease(response.Body)
	response.Body.Close()
	if err != nil {
		return nil, fmt.Errorf("decode refreshed GitHub release: %w", err)
	}
	return release.Assets, nil
}

func (p releasePublisher) uploadAsset(ctx context.Context, repositoryURL string, release githubRelease, path string) error {
	name := filepath.Base(path)
	endpoint, err := p.uploadEndpoint(release.UploadURL, name)
	if err != nil {
		return err
	}
	for attempt := 1; attempt <= p.maxAttempts; attempt++ {
		file, err := os.Open(path)
		if err != nil {
			return fmt.Errorf("open asset: %w", err)
		}
		info, err := file.Stat()
		if err != nil {
			file.Close()
			return fmt.Errorf("stat asset: %w", err)
		}
		request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, file)
		if err != nil {
			file.Close()
			return fmt.Errorf("create asset upload request: %w", err)
		}
		request.ContentLength = info.Size()
		request.Header.Set("Accept", "application/vnd.github+json")
		request.Header.Set("Authorization", "Bearer "+p.token)
		request.Header.Set("X-GitHub-Api-Version", "2022-11-28")
		request.Header.Set("User-Agent", "nebula-cd")
		request.Header.Set("Content-Type", "application/octet-stream")
		response, err := p.do(request)
		file.Close()
		if err != nil {
			return fmt.Errorf("send asset upload request: %w", err)
		}
		if response.StatusCode >= 200 && response.StatusCode < 300 {
			response.Body.Close()
			return nil
		}
		if isSecondaryRateLimit(response) {
			if attempt == p.maxAttempts {
				return fmt.Errorf("secondary rate limit after %d attempts: %w", p.maxAttempts, responseError(response))
			}
			delay := retryDelay(response.Header.Get("Retry-After"), p.now())
			response.Body.Close()
			if err := p.sleep(ctx, delay); err != nil {
				return fmt.Errorf("wait before retrying release asset upload: %w", err)
			}
			continue
		}
		if response.StatusCode != http.StatusBadGateway {
			return responseError(response)
		}
		response.Body.Close()
		assets, err := p.refreshReleaseAssets(ctx, repositoryURL, release.ID)
		if err != nil {
			return fmt.Errorf("recover release asset upload after HTTP 502: %w", err)
		}
		asset, found := findReleaseAsset(assets, name)
		if found && asset.State == "uploaded" {
			return nil
		}
		if found && asset.State != "open" && asset.State != "starter" {
			return fmt.Errorf("release asset %q has unknown state %q after HTTP 502", name, asset.State)
		}
		if found {
			if err := p.deleteIncompleteReleaseAsset(ctx, repositoryURL, asset); err != nil {
				return fmt.Errorf("delete incomplete release asset %q after HTTP 502: %w", name, err)
			}
		}
		if attempt == p.maxAttempts {
			return fmt.Errorf("release asset upload failed after %d attempts: HTTP 502", p.maxAttempts)
		}
		if err := p.sleep(ctx, secondaryRateLimitWait); err != nil {
			return fmt.Errorf("wait before retrying release asset upload after HTTP 502: %w", err)
		}
	}
	return errors.New("release asset upload exhausted retries without a response")
}

func findReleaseAsset(assets []releaseAsset, name string) (releaseAsset, bool) {
	for _, asset := range assets {
		if asset.Name == name {
			return asset, true
		}
	}
	return releaseAsset{}, false
}

func (p releasePublisher) uploadEndpoint(template, name string) (string, error) {
	// GitHub's upload URL ends in an RFC 6570 query template.
	template = strings.TrimSuffix(template, "{?name,label}")
	endpoint, err := url.Parse(template)
	if err != nil || endpoint.Scheme == "" || endpoint.Host == "" || endpoint.User != nil || endpoint.Fragment != "" {
		return "", errors.New("GitHub returned an invalid release upload URL")
	}
	api, err := url.Parse(strings.TrimRight(p.apiURL, "/"))
	if err != nil {
		return "", errors.New("invalid GitHub API URL")
	}
	trustedHost := strings.EqualFold(endpoint.Host, api.Host)
	if api.Host == "api.github.com" && strings.EqualFold(endpoint.Host, "uploads.github.com") {
		trustedHost = true
	}
	if !trustedHost || endpoint.Scheme != api.Scheme {
		return "", errors.New("GitHub returned an untrusted release upload URL")
	}
	query := endpoint.Query()
	query.Set("name", name)
	endpoint.RawQuery = query.Encode()
	return endpoint.String(), nil
}

func (p releasePublisher) publishDraft(ctx context.Context, endpoint string) error {
	body := []byte(`{"draft":false}`)
	response, err := p.request(ctx, http.MethodPatch, endpoint, body, "application/json")
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return responseError(response)
	}
	return nil
}

func (p releasePublisher) request(ctx context.Context, method, endpoint string, body []byte, contentType string) (*http.Response, error) {
	for attempt := 1; attempt <= p.maxAttempts; attempt++ {
		request, err := http.NewRequestWithContext(ctx, method, endpoint, bytes.NewReader(body))
		if err != nil {
			return nil, fmt.Errorf("create GitHub request: %w", err)
		}
		request.Header.Set("Accept", "application/vnd.github+json")
		request.Header.Set("Authorization", "Bearer "+p.token)
		request.Header.Set("X-GitHub-Api-Version", "2022-11-28")
		request.Header.Set("User-Agent", "nebula-cd")
		if contentType != "" {
			request.Header.Set("Content-Type", contentType)
		}
		response, err := p.do(request)
		if err != nil {
			return nil, fmt.Errorf("send GitHub request: %w", err)
		}
		if !isSecondaryRateLimit(response) {
			return response, nil
		}
		if attempt == p.maxAttempts {
			return nil, fmt.Errorf("secondary rate limit after %d attempts: %w", p.maxAttempts, responseError(response))
		}
		delay := retryDelay(response.Header.Get("Retry-After"), p.now())
		response.Body.Close()
		if err := p.sleep(ctx, delay); err != nil {
			return nil, fmt.Errorf("wait before retrying GitHub request: %w", err)
		}
	}
	return nil, errors.New("GitHub request exhausted retries without a response")
}

func (p releasePublisher) do(request *http.Request) (*http.Response, error) {
	return p.client.Do(request)
}

func isSecondaryRateLimit(response *http.Response) bool {
	if response.StatusCode != http.StatusForbidden && response.StatusCode != http.StatusTooManyRequests {
		return false
	}
	body, err := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	response.Body.Close()
	response.Body = io.NopCloser(bytes.NewReader(body))
	if err != nil {
		return false
	}
	message := strings.ToLower(string(body))
	return strings.Contains(message, "secondary rate limit") || strings.Contains(message, "secondary rate limiting")
}

func retryDelay(value string, now time.Time) time.Duration {
	if seconds, err := strconv.Atoi(strings.TrimSpace(value)); err == nil && seconds >= 0 {
		return time.Duration(seconds) * time.Second
	}
	if retryAt, err := http.ParseTime(value); err == nil {
		if delay := retryAt.Sub(now); delay > 0 {
			return delay
		}
		return 0
	}
	return secondaryRateLimitWait
}

func responseError(response *http.Response) error {
	defer response.Body.Close()
	body, err := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if err != nil {
		return fmt.Errorf("GitHub API returned HTTP %d (read response: %w)", response.StatusCode, err)
	}
	message := strings.TrimSpace(string(body))
	if message == "" {
		return fmt.Errorf("GitHub API returned HTTP %d", response.StatusCode)
	}
	return fmt.Errorf("GitHub API returned HTTP %d: %s", response.StatusCode, message)
}

func sleepWithContext(ctx context.Context, delay time.Duration) error {
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}
