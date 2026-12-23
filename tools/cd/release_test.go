// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func writeReleaseJSON(t *testing.T, w http.ResponseWriter, status int, value any) {
	t.Helper()
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		t.Errorf("write response JSON: %v", err)
	}
}

func releaseAssetNames(names ...string) []map[string]string {
	assets := make([]map[string]string, 0, len(names))
	for _, name := range names {
		assets = append(assets, map[string]string{"name": name, "state": "uploaded"})
	}
	return assets
}

func newReleaseTestPublisher(t *testing.T, server *httptest.Server, maxAttempts int, sleep func(context.Context, time.Duration) error) releasePublisher {
	t.Helper()
	return releasePublisher{
		client:      server.Client(),
		apiURL:      server.URL,
		token:       "test-token",
		maxAttempts: maxAttempts,
		now: func() time.Time {
			return time.Date(2026, 12, 8, 0, 0, 0, 0, time.UTC)
		},
		sleep: sleep,
	}
}

func writeReleaseAsset(t *testing.T, name string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(path, []byte("asset contents"), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestReleasePublisherRetriesSecondaryRateLimit(t *testing.T) {
	var mu sync.Mutex
	var waits []time.Duration
	var uploadAttempts int
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/releases"):
			writeReleaseJSON(t, w, http.StatusOK, []any{map[string]any{
				"id": 7, "tag_name": "v1", "upload_url": server.URL + "/repos/acme/tools/releases/7/assets{?name,label}",
				"draft": true, "assets": []map[string]string{},
			}})
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/releases/7/assets"):
			mu.Lock()
			uploadAttempts++
			attempt := uploadAttempts
			mu.Unlock()
			if attempt == 1 {
				w.Header().Set("Retry-After", "75")
				w.WriteHeader(http.StatusForbidden)
				if _, err := io.WriteString(w, `{"message":"You have exceeded a secondary rate limit"}`); err != nil {
					t.Errorf("write rate-limit response: %v", err)
				}
				return
			}
			writeReleaseJSON(t, w, http.StatusCreated, map[string]string{"name": r.URL.Query().Get("name")})
		case r.Method == http.MethodPatch && strings.HasSuffix(r.URL.Path, "/releases/7"):
			writeReleaseJSON(t, w, http.StatusOK, map[string]bool{"draft": false})
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	publisher := newReleaseTestPublisher(t, server, 3, func(ctx context.Context, delay time.Duration) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		mu.Lock()
		waits = append(waits, delay)
		mu.Unlock()
		return nil
	})

	err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "Source: commit", []string{writeReleaseAsset(t, "asset.bin")})
	if err != nil {
		t.Fatal(err)
	}
	if uploadAttempts != 2 {
		t.Fatalf("upload attempts = %d, want 2", uploadAttempts)
	}
	if want := []time.Duration{75 * time.Second}; !reflect.DeepEqual(waits, want) {
		t.Fatalf("retry waits = %v, want %v", waits, want)
	}
}

func TestReleasePublisherStopsAfterSecondaryRetryBound(t *testing.T) {
	var waits []time.Duration
	var uploadAttempts int
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/releases"):
			writeReleaseJSON(t, w, http.StatusOK, []any{map[string]any{
				"id": 7, "tag_name": "v1", "upload_url": server.URL + "/repos/acme/tools/releases/7/assets{?name,label}",
				"draft": true, "assets": []map[string]string{},
			}})
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/releases/7/assets"):
			uploadAttempts++
			w.WriteHeader(http.StatusForbidden)
			if _, err := io.WriteString(w, `{"message":"You have exceeded a secondary rate limit"}`); err != nil {
				t.Errorf("write rate-limit response: %v", err)
			}
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	publisher := newReleaseTestPublisher(t, server, 3, func(ctx context.Context, delay time.Duration) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		waits = append(waits, delay)
		return nil
	})

	err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "Source: commit", []string{writeReleaseAsset(t, "asset.bin")})
	if err == nil || !strings.Contains(err.Error(), "after 3 attempts") {
		t.Fatalf("publish error = %v, want bounded retry error", err)
	}
	if uploadAttempts != 3 {
		t.Fatalf("upload attempts = %d, want 3", uploadAttempts)
	}
	if want := []time.Duration{60 * time.Second, 60 * time.Second}; !reflect.DeepEqual(waits, want) {
		t.Fatalf("retry waits = %v, want %v", waits, want)
	}
}

func TestReleasePublisherUploadsAssetsSequentiallyAndSkipsExisting(t *testing.T) {
	var mu sync.Mutex
	var uploads []string
	firstSucceeded := false
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/releases"):
			writeReleaseJSON(t, w, http.StatusOK, []any{map[string]any{
				"id": 7, "tag_name": "v1", "upload_url": server.URL + "/repos/acme/tools/releases/7/assets{?name,label}",
				"draft": true, "assets": releaseAssetNames("already.bin"),
			}})
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/releases/7/assets"):
			name := r.URL.Query().Get("name")
			mu.Lock()
			if name == "second.bin" && !firstSucceeded {
				t.Errorf("second asset started before first upload succeeded")
			}
			uploads = append(uploads, name)
			mu.Unlock()
			writeReleaseJSON(t, w, http.StatusCreated, map[string]string{"name": name})
			if name == "first.bin" {
				mu.Lock()
				firstSucceeded = true
				mu.Unlock()
			}
		case r.Method == http.MethodPatch && strings.HasSuffix(r.URL.Path, "/releases/7"):
			writeReleaseJSON(t, w, http.StatusOK, map[string]bool{"draft": false})
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	publisher := newReleaseTestPublisher(t, server, 5, func(ctx context.Context, delay time.Duration) error {
		return fmt.Errorf("unexpected retry delay %s: %w", delay, ctx.Err())
	})
	first := writeReleaseAsset(t, "first.bin")
	already := writeReleaseAsset(t, "already.bin")
	second := writeReleaseAsset(t, "second.bin")

	if err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "Source: commit", []string{already, first, second}); err != nil {
		t.Fatal(err)
	}
	if want := []string{"first.bin", "second.bin"}; !reflect.DeepEqual(uploads, want) {
		t.Fatalf("uploaded names = %v, want %v", uploads, want)
	}
}

func TestReleasePublisherRecoversFromUploadBadGateway(t *testing.T) {
	tests := []struct {
		name          string
		assetState    string
		maxAttempts   int
		wantCalls     []string
		wantWaits     []time.Duration
		wantErrorText string
	}{
		{
			name:       "delete incomplete asset before retry",
			assetState: "open",
			wantCalls:  []string{"lookup", "upload", "refresh", "delete", "wait", "upload", "publish"},
			wantWaits:  []time.Duration{secondaryRateLimitWait},
		},
		{
			name:       "delete starter asset before retry",
			assetState: "starter",
			wantCalls:  []string{"lookup", "upload", "refresh", "delete", "wait", "upload", "publish"},
			wantWaits:  []time.Duration{secondaryRateLimitWait},
		},
		{
			name:       "uploaded asset means ambiguous request succeeded",
			assetState: "uploaded",
			wantCalls:  []string{"lookup", "upload", "refresh", "publish"},
		},
		{
			name:      "missing asset retries upload",
			assetState: "missing",
			wantCalls: []string{"lookup", "upload", "refresh", "wait", "upload", "publish"},
			wantWaits: []time.Duration{secondaryRateLimitWait},
		},
		{
			name:          "missing asset retries stop at configured bound",
			assetState:    "missing",
			maxAttempts:   2,
			wantCalls:     []string{"lookup", "upload", "refresh", "wait", "upload", "refresh"},
			wantWaits:     []time.Duration{secondaryRateLimitWait},
			wantErrorText: "after 2 attempts",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var calls []string
			var uploads int
			var server *httptest.Server
			server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch {
				case r.Method == http.MethodGet && r.URL.Path == "/repos/acme/tools/releases":
					calls = append(calls, "lookup")
					writeReleaseJSON(t, w, http.StatusOK, []map[string]any{{
						"id": 7, "tag_name": "v1", "upload_url": server.URL + "/repos/acme/tools/releases/7/assets{?name,label}",
						"draft": true, "assets": []map[string]string{},
					}})
				case r.Method == http.MethodGet && r.URL.Path == "/repos/acme/tools/releases/7":
					calls = append(calls, "refresh")
					assets := []map[string]any{}
					if tt.assetState == "open" || tt.assetState == "starter" || tt.assetState == "uploaded" {
						assets = append(assets, map[string]any{
							"id": 42, "name": "asset.bin", "state": tt.assetState,
						})
					}
					writeReleaseJSON(t, w, http.StatusOK, map[string]any{
						"id": 7, "tag_name": "v1", "upload_url": server.URL + "/repos/acme/tools/releases/7/assets{?name,label}",
						"draft": true, "assets": assets,
					})
				case r.Method == http.MethodDelete && r.URL.Path == "/repos/acme/tools/releases/assets/42":
					calls = append(calls, "delete")
					w.WriteHeader(http.StatusNoContent)
				case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/releases/7/assets"):
					calls = append(calls, "upload")
					uploads++
					if uploads == 1 || tt.wantErrorText != "" {
						w.WriteHeader(http.StatusBadGateway)
						return
					}
					writeReleaseJSON(t, w, http.StatusCreated, map[string]string{"name": r.URL.Query().Get("name")})
				case r.Method == http.MethodPatch && r.URL.Path == "/repos/acme/tools/releases/7":
					calls = append(calls, "publish")
					writeReleaseJSON(t, w, http.StatusOK, map[string]bool{"draft": false})
				default:
					http.NotFound(w, r)
				}
			}))
			defer server.Close()

			var waits []time.Duration
			publisher := newReleaseTestPublisher(t, server, tt.maxAttempts, func(ctx context.Context, delay time.Duration) error {
				calls = append(calls, "wait")
				waits = append(waits, delay)
				return ctx.Err()
			})
			err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "notes", []string{writeReleaseAsset(t, "asset.bin")})
			if tt.wantErrorText == "" {
				if err != nil {
					t.Fatal(err)
				}
			} else if err == nil || !strings.Contains(err.Error(), tt.wantErrorText) {
				t.Fatalf("publish error = %v, want error containing %q", err, tt.wantErrorText)
			}
			if !reflect.DeepEqual(calls, tt.wantCalls) {
				t.Fatalf("release operations = %v, want %v", calls, tt.wantCalls)
			}
			if !reflect.DeepEqual(waits, tt.wantWaits) {
				t.Fatalf("retry waits = %v, want %v", waits, tt.wantWaits)
			}
		})
	}
}

func TestReleasePublisherFailsClosedWhenRefreshingAssetsAfterBadGateway(t *testing.T) {
	var uploads, refreshes, waits int
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/repos/acme/tools/releases":
			writeReleaseJSON(t, w, http.StatusOK, []map[string]any{{
				"id": 7, "tag_name": "v1", "upload_url": server.URL + "/repos/acme/tools/releases/7/assets{?name,label}",
				"draft": true, "assets": []map[string]string{},
			}})
		case r.Method == http.MethodGet && r.URL.Path == "/repos/acme/tools/releases/7":
			refreshes++
			w.WriteHeader(http.StatusInternalServerError)
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/releases/7/assets"):
			uploads++
			w.WriteHeader(http.StatusBadGateway)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	publisher := newReleaseTestPublisher(t, server, 5, func(context.Context, time.Duration) error {
		waits++
		return nil
	})

	err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "notes", []string{writeReleaseAsset(t, "asset.bin")})
	if err == nil || !strings.Contains(err.Error(), "refresh GitHub release") {
		t.Fatalf("publish error = %v, want refresh failure", err)
	}
	if uploads != 1 || refreshes != 1 || waits != 0 {
		t.Fatalf("uploads = %d, refreshes = %d, waits = %d; want 1, 1, 0", uploads, refreshes, waits)
	}
}


func TestReleasePublisherReplacesIncompleteAssetAndSkipsUploadedAsset(t *testing.T) {
	var calls []string
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/releases"):
			writeReleaseJSON(t, w, http.StatusOK, []map[string]any{{
				"id": 7, "tag_name": "v1", "upload_url": server.URL + "/repos/acme/tools/releases/7/assets{?name,label}",
				"draft": true,
				"assets": []map[string]any{
					{"id": 42, "name": "partial.bin", "state": "open"},
					{"id": 43, "name": "already.bin", "state": "uploaded"},
				},
			}})
		case r.Method == http.MethodDelete && r.URL.Path == "/repos/acme/tools/releases/assets/42":
			calls = append(calls, "delete:42")
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/releases/7/assets"):
			name := r.URL.Query().Get("name")
			calls = append(calls, "upload:"+name)
			writeReleaseJSON(t, w, http.StatusCreated, map[string]string{"name": name})
		case r.Method == http.MethodPatch && strings.HasSuffix(r.URL.Path, "/releases/7"):
			calls = append(calls, "publish")
			writeReleaseJSON(t, w, http.StatusOK, map[string]bool{"draft": false})
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	publisher := newReleaseTestPublisher(t, server, 5, nil)

	paths := []string{writeReleaseAsset(t, "partial.bin"), writeReleaseAsset(t, "already.bin")}
	if err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "notes", paths); err != nil {
		t.Fatal(err)
	}
	if want := []string{"delete:42", "upload:partial.bin", "publish"}; !reflect.DeepEqual(calls, want) {
		t.Fatalf("release operations = %v, want %v", calls, want)
	}
}

func TestReleasePublisherDoesNotPublishDraftWithUnrelatedIncompleteAsset(t *testing.T) {
	var calls []string
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/releases"):
			writeReleaseJSON(t, w, http.StatusOK, []map[string]any{{
				"id": 7, "tag_name": "v1", "upload_url": server.URL + "/repos/acme/tools/releases/7/assets{?name,label}",
				"draft":  true,
				"assets": []map[string]any{{"id": 44, "name": "unrelated.bin", "state": "open"}},
			}})
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/releases/7/assets"):
			calls = append(calls, "upload:"+r.URL.Query().Get("name"))
			writeReleaseJSON(t, w, http.StatusCreated, map[string]string{"name": r.URL.Query().Get("name")})
		case r.Method == http.MethodPatch && strings.HasSuffix(r.URL.Path, "/releases/7"):
			calls = append(calls, "publish")
			writeReleaseJSON(t, w, http.StatusOK, map[string]bool{"draft": false})
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	publisher := newReleaseTestPublisher(t, server, 5, nil)

	err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "notes", []string{writeReleaseAsset(t, "planned.bin")})
	if err == nil || !strings.Contains(err.Error(), `release asset "unrelated.bin" is incomplete`) {
		t.Fatalf("publish error = %v, want unrelated incomplete asset error", err)
	}
	if want := []string{"upload:planned.bin"}; !reflect.DeepEqual(calls, want) {
		t.Fatalf("release operations = %v, want %v", calls, want)
	}
}

func TestReleasePublisherResumesDraftFromPaginatedReleaseList(t *testing.T) {
	var pages []string
	var creates int
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/repos/acme/tools/releases":
			pages = append(pages, r.URL.Query().Get("page"))
			if got, want := r.URL.Query().Get("per_page"), strconv.Itoa(releasePageSize); got != want {
				t.Errorf("per_page = %q, want %q", got, want)
			}
			switch r.URL.Query().Get("page") {
			case "1":
				releases := make([]map[string]string, releasePageSize)
				for i := range releases {
					releases[i] = map[string]string{"tag_name": fmt.Sprintf("other-%d", i)}
				}
				writeReleaseJSON(t, w, http.StatusOK, releases)
			case "2":
				writeReleaseJSON(t, w, http.StatusOK, []map[string]any{{
					"id": 7, "tag_name": "v1", "upload_url": server.URL + "/repos/acme/tools/releases/7/assets{?name,label}",
					"draft": true, "assets": []map[string]string{},
				}})
			default:
				t.Errorf("unexpected releases page %q", r.URL.Query().Get("page"))
				http.Error(w, "unexpected page", http.StatusInternalServerError)
			}
		case r.Method == http.MethodPost && r.URL.Path == "/repos/acme/tools/releases":
			creates++
			http.Error(w, "draft should have been resumed", http.StatusInternalServerError)
		case r.Method == http.MethodPatch && r.URL.Path == "/repos/acme/tools/releases/7":
			writeReleaseJSON(t, w, http.StatusOK, map[string]bool{"draft": false})
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	publisher := newReleaseTestPublisher(t, server, 5, func(ctx context.Context, delay time.Duration) error {
		return fmt.Errorf("unexpected retry delay %s: %w", delay, ctx.Err())
	})

	if err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "notes", nil); err != nil {
		t.Fatal(err)
	}
	if want := []string{"1", "2"}; !reflect.DeepEqual(pages, want) {
		t.Fatalf("release pages = %v, want %v", pages, want)
	}
	if creates != 0 {
		t.Fatalf("release create requests = %d, want 0", creates)
	}
}
func TestReleasePublisherStopsAtDraftOnFirstPage(t *testing.T) {
	var pages []string
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/repos/acme/tools/releases" {
			http.NotFound(w, r)
			return
		}
		pages = append(pages, r.URL.Query().Get("page"))
		if got, want := r.URL.Query().Get("per_page"), strconv.Itoa(releasePageSize); got != want {
			t.Errorf("per_page = %q, want %q", got, want)
		}
		writeReleaseJSON(t, w, http.StatusOK, []map[string]any{{
			"id": 7, "tag_name": "v1", "upload_url": server.URL + "/releases/7/assets{?name,label}",
			"draft": true,
		}})
	}))
	defer server.Close()
	publisher := newReleaseTestPublisher(t, server, 5, nil)

	release, found, err := publisher.findDraft(t.Context(), server.URL+"/repos/acme/tools/releases", "v1")
	if err != nil {
		t.Fatalf("find draft: %v", err)
	}
	if !found || release.ID != 7 {
		t.Fatalf("find draft = (%v, %t), want release 7", release, found)
	}
	if want := []string{"1"}; !reflect.DeepEqual(pages, want) {
		t.Fatalf("release pages = %v, want %v", pages, want)
	}
}

func TestReleasePublisherDecodesReleaseListLargerThanOneMiB(t *testing.T) {
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/repos/acme/tools/releases" {
			http.NotFound(w, r)
			return
		}
		writeReleaseJSON(t, w, http.StatusOK, []map[string]any{{
			"id": 7, "tag_name": "v1", "upload_url": server.URL + "/repos/acme/tools/releases/7/assets{?name,label}",
			"draft": true, "body": strings.Repeat("x", 1<<20), "assets": []map[string]string{},
		}})
	}))
	defer server.Close()
	publisher := newReleaseTestPublisher(t, server, 5, nil)

	release, found, err := publisher.findDraft(t.Context(), server.URL+"/repos/acme/tools/releases", "v1")
	if err != nil {
		t.Fatalf("find draft: %v", err)
	}
	if !found || release.ID != 7 {
		t.Fatalf("find draft = (%v, %t), want release 7", release, found)
	}
}
func TestReleasePublisherStopsAfterReleasePageBound(t *testing.T) {
	var pages int
	var creates int
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/repos/acme/tools/releases":
			pages++
			if got, want := r.URL.Query().Get("per_page"), strconv.Itoa(releasePageSize); got != want {
				t.Errorf("per_page = %q, want %q", got, want)
			}
			releases := make([]map[string]string, releasePageSize)
			for i := range releases {
				releases[i] = map[string]string{"tag_name": fmt.Sprintf("other-%d", i)}
			}
			writeReleaseJSON(t, w, http.StatusOK, releases)
		case r.Method == http.MethodPost && r.URL.Path == "/repos/acme/tools/releases":
			creates++
			http.Error(w, "unexpected release create", http.StatusInternalServerError)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	publisher := newReleaseTestPublisher(t, server, 5, nil)

	err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "notes", nil)
	if err == nil {
		t.Fatal("publish error = nil, want release page bound error")
	}
	if pages != maxReleasePages {
		t.Fatalf("release pages = %d, want bounded at %d", pages, maxReleasePages)
	}
	if creates != 0 {
		t.Fatalf("release create requests = %d, want 0", creates)
	}
}
func TestReleasePublisherDoesNotCreateReleaseWhenListIsTruncated(t *testing.T) {
	var lists int
	var creates int
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/repos/acme/tools/releases":
			lists++
			if _, err := io.WriteString(w, `[{"id":7,"tag_name":"v1"`); err != nil {
				t.Errorf("write truncated release list: %v", err)
			}
		case r.Method == http.MethodPost && r.URL.Path == "/repos/acme/tools/releases":
			creates++
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	publisher := newReleaseTestPublisher(t, server, 5, nil)

	err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "notes", nil)
	if err == nil || !strings.Contains(err.Error(), "decode GitHub releases: unexpected EOF") {
		t.Fatalf("publish error = %v, want truncated release-list error", err)
	}
	if lists != 1 || creates != 0 {
		t.Fatalf("release requests = (%d list, %d create), want (1, 0)", lists, creates)
	}
}
func TestDecodeReleasesRejectsTruncatedResponse(t *testing.T) {
	releases, err := decodeReleases(strings.NewReader(`[{"id":7,"tag_name":"v1"`))
	if err == nil {
		t.Fatalf("decodeReleases() = %v, nil; want truncation error", releases)
	}
}

func TestDecodeReleasesRejectsResponseOverSizeLimit(t *testing.T) {
	body := `[{}]` + strings.Repeat(" ", maxReleaseListBytes)
	releases, err := decodeReleases(strings.NewReader(body))
	if err == nil {
		t.Fatalf("decodeReleases() = %v, nil; want size-limit error", releases)
	}
	want := fmt.Sprintf("release list exceeds %d bytes", maxReleaseListBytes)
	if !strings.Contains(err.Error(), want) {
		t.Fatalf("decodeReleases() error = %v, want %q", err, want)
	}
}

func TestReleasePublisherReturnsReleaseListErrors(t *testing.T) {
	var creates int
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/releases") {
			http.Error(w, "release list unavailable", http.StatusInternalServerError)
			return
		}
		if r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/releases") {
			creates++
		}
		http.NotFound(w, r)
	}))
	defer server.Close()
	publisher := newReleaseTestPublisher(t, server, 5, nil)

	err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "notes", nil)
	if err == nil || !strings.Contains(err.Error(), "500") {
		t.Fatalf("publish error = %v, want release list HTTP 500", err)
	}
	if creates != 0 {
		t.Fatalf("release create requests = %d, want 0", creates)
	}
}

func TestReleasePublisherReturnsNonSecondaryErrorsImmediately(t *testing.T) {
	var attempts int
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/releases"):
			writeReleaseJSON(t, w, http.StatusOK, []any{map[string]any{
				"id": 7, "tag_name": "v1", "upload_url": server.URL + "/repos/acme/tools/releases/7/assets{?name,label}",
				"draft": true, "assets": []map[string]string{},
			}})
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/releases/7/assets"):
			attempts++
			w.WriteHeader(http.StatusForbidden)
			if _, err := io.WriteString(w, `{"message":"API rate limit exceeded"}`); err != nil {
				t.Errorf("write rate-limit response: %v", err)
			}
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	publisher := newReleaseTestPublisher(t, server, 5, func(ctx context.Context, delay time.Duration) error {
		t.Errorf("non-secondary response triggered wait of %s", delay)
		return ctx.Err()
	})

	err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "Source: commit", []string{writeReleaseAsset(t, "asset.bin")})
	if err == nil || !strings.Contains(err.Error(), "403") {
		t.Fatalf("publish error = %v, want immediate HTTP 403 error", err)
	}
	if attempts != 1 {
		t.Fatalf("upload attempts = %d, want 1", attempts)
	}
}

func TestReleasePublisherCreatesReleaseBeforeUploadingAssets(t *testing.T) {
	var calls []string
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/releases"):
			calls = append(calls, "get")
			writeReleaseJSON(t, w, http.StatusOK, []any{})
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/releases"):
			calls = append(calls, "create")
			writeReleaseJSON(t, w, http.StatusCreated, map[string]any{
				"id": 7, "tag_name": "v1", "upload_url": server.URL + "/repos/acme/tools/releases/7/assets{?name,label}",
				"draft": true, "assets": []map[string]string{},
			})
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/releases/7/assets"):
			calls = append(calls, "upload")
			writeReleaseJSON(t, w, http.StatusCreated, map[string]string{"name": r.URL.Query().Get("name")})
		case r.Method == http.MethodPatch && strings.HasSuffix(r.URL.Path, "/releases/7"):
			calls = append(calls, "publish")
			writeReleaseJSON(t, w, http.StatusOK, map[string]bool{"draft": false})
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	publisher := newReleaseTestPublisher(t, server, 5, func(ctx context.Context, delay time.Duration) error {
		return fmt.Errorf("unexpected retry delay %s: %w", delay, ctx.Err())
	})

	if err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "Source: commit", []string{writeReleaseAsset(t, "asset.bin")}); err != nil {
		t.Fatal(err)
	}
	if want := []string{"get", "create", "upload", "publish"}; !reflect.DeepEqual(calls, want) {
		t.Fatalf("release API sequence = %v, want %v", calls, want)
	}
}

func TestReleasePublisherRetriesSecondaryRateLimitsForControlRequests(t *testing.T) {
	fixedNow := time.Date(2026, 12, 8, 0, 0, 0, 0, time.UTC)
	tests := []struct {
		name       string
		action     string
		retryAfter string
		wantCalls  []string
		wantWait   time.Duration
	}{
		{
			name:       "lookup uses Retry-After seconds",
			action:     "lookup",
			retryAfter: "23",
			wantCalls:  []string{"lookup", "lookup"},
			wantWait:   23 * time.Second,
		},
		{
			name:      "creation uses fallback",
			action:    "create",
			wantCalls: []string{"lookup", "create", "create", "publish"},
			wantWait:  secondaryRateLimitWait,
		},
		{
			name:       "publish uses Retry-After date",
			action:     "publish",
			retryAfter: fixedNow.Add(30 * time.Second).Format(http.TimeFormat),
			wantCalls:  []string{"lookup", "publish", "publish"},
			wantWait:   30 * time.Second,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var calls []string
			var lookupAttempts, createAttempts, publishAttempts int
			var server *httptest.Server
			server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {

				switch r.Method {
				case http.MethodGet:
					calls = append(calls, "lookup")
					lookupAttempts++
					if tt.action == "lookup" && lookupAttempts == 1 {
						writeSecondaryRateLimit(t, w, tt.retryAfter)
						return
					}
					if tt.action == "create" {
						writeReleaseJSON(t, w, http.StatusOK, []any{})
						return
					}
					writeReleaseJSON(t, w, http.StatusOK, []any{map[string]any{
						"id": 7, "tag_name": "v1", "upload_url": server.URL + "/releases/7/assets{?name,label}",
						"draft": tt.action == "publish", "assets": []map[string]string{},
					}})
				case http.MethodPost:
					calls = append(calls, "create")
					createAttempts++
					if tt.action == "create" && createAttempts == 1 {
						writeSecondaryRateLimit(t, w, tt.retryAfter)
						return
					}
					var request struct {
						TagName         string `json:"tag_name"`
						TargetCommitish string `json:"target_commitish"`
						Name            string `json:"name"`
						Body            string `json:"body"`
						Draft           bool   `json:"draft"`
					}
					if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
						t.Errorf("decode create request: %v", err)
					}
					if request.TagName != "v1" || request.TargetCommitish != "commit" || request.Name != "Release v1" || request.Body != "release notes" || !request.Draft {
						t.Errorf("create request = %+v, want original release fields", request)
					}
					writeReleaseJSON(t, w, http.StatusCreated, map[string]any{
						"id": 7, "tag_name": "v1", "upload_url": server.URL + "/releases/7/assets{?name,label}",
						"draft": true, "assets": []map[string]string{},
					})
				case http.MethodPatch:
					calls = append(calls, "publish")
					publishAttempts++
					if tt.action == "publish" && publishAttempts == 1 {
						writeSecondaryRateLimit(t, w, tt.retryAfter)
						return
					}
					writeReleaseJSON(t, w, http.StatusOK, map[string]bool{"draft": false})
				default:
					http.NotFound(w, r)
				}
			}))
			defer server.Close()

			var waits []time.Duration
			publisher := newReleaseTestPublisher(t, server, 3, func(ctx context.Context, delay time.Duration) error {
				if err := ctx.Err(); err != nil {
					return err
				}
				waits = append(waits, delay)
				return nil
			})
			publisher.now = func() time.Time { return fixedNow }

			err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "Release v1", "release notes", nil)
			if err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(calls, tt.wantCalls) {
				t.Fatalf("control requests = %v, want %v", calls, tt.wantCalls)
			}
			if want := []time.Duration{tt.wantWait}; !reflect.DeepEqual(waits, want) {
				t.Fatalf("retry waits = %v, want %v", waits, want)
			}
		})
	}
}

func TestReleasePublisherBoundsControlRequestRetries(t *testing.T) {
	var attempts int
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		attempts++
		writeSecondaryRateLimit(t, w, "")
	}))
	defer server.Close()
	var waits []time.Duration
	publisher := newReleaseTestPublisher(t, server, 3, func(ctx context.Context, delay time.Duration) error {
		waits = append(waits, delay)
		return ctx.Err()
	})
	err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "notes", nil)
	if err == nil || !strings.Contains(err.Error(), "after 3 attempts") {
		t.Fatalf("publish error = %v, want bounded control retry error", err)
	}
	if attempts != 3 {
		t.Fatalf("lookup attempts = %d, want 3", attempts)
	}
	if want := []time.Duration{secondaryRateLimitWait, secondaryRateLimitWait}; !reflect.DeepEqual(waits, want) {
		t.Fatalf("retry waits = %v, want %v", waits, want)
	}
}

func TestReleasePublisherCapsConfiguredControlAttemptsAtDefault(t *testing.T) {
	var attempts int
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		attempts++
		writeSecondaryRateLimit(t, w, "")
	}))
	defer server.Close()
	var waits int
	publisher := newReleaseTestPublisher(t, server, defaultReleaseAttempts+10, func(context.Context, time.Duration) error {
		waits++
		return nil
	})
	err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "notes", nil)
	if err == nil || !strings.Contains(err.Error(), "after 5 attempts") {
		t.Fatalf("publish error = %v, want five-attempt bound", err)
	}
	if attempts != defaultReleaseAttempts || waits != defaultReleaseAttempts-1 {
		t.Fatalf("control attempts = %d, retry waits = %d, want %d and %d", attempts, waits, defaultReleaseAttempts, defaultReleaseAttempts-1)
	}
}

func TestReleasePublisherReturnsNonSecondaryControlErrorsImmediately(t *testing.T) {
	for _, response := range []struct {
		name   string
		status int
		body   string
	}{
		{
			name:   "non-secondary forbidden",
			status: http.StatusForbidden,
			body:   `{"message":"API rate limit exceeded"}`,
		},
		{
			name:   "server error",
			status: http.StatusInternalServerError,
			body:   `{"message":"server failure"}`,
		},
	} {
		t.Run(response.name, func(t *testing.T) {
			var attempts int
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				attempts++
				w.WriteHeader(response.status)
				if _, err := io.WriteString(w, response.body); err != nil {
					t.Errorf("write failure response: %v", err)
				}
			}))
			defer server.Close()
			waits := 0
			publisher := newReleaseTestPublisher(t, server, 5, func(context.Context, time.Duration) error {
				waits++
				return nil
			})
			err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "notes", nil)
			if err == nil || !strings.Contains(err.Error(), fmt.Sprint(response.status)) {
				t.Fatalf("publish error = %v, want HTTP %d", err, response.status)
			}
			if attempts != 1 || waits != 0 {
				t.Fatalf("control attempts = %d, retry waits = %d, want 1 and 0", attempts, waits)
			}
		})
	}
}

func TestReleasePublisherReturnsControlNetworkErrorsWithoutRetry(t *testing.T) {
	expectedErr := errors.New("network unavailable")
	var attempts, waits int
	publisher := releasePublisher{
		client: &http.Client{
			Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
				attempts++
				return nil, expectedErr
			}),
		},
		apiURL:      "https://api.github.com",
		token:       "test-token",
		maxAttempts: 5,
		now:         time.Now,
		sleep: func(context.Context, time.Duration) error {
			waits++
			return nil
		},
	}
	err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "notes", nil)
	if !errors.Is(err, expectedErr) {
		t.Fatalf("publish error = %v, want network error", err)
	}
	if attempts != 1 || waits != 0 {
		t.Fatalf("control attempts = %d, retry waits = %d, want 1 and 0", attempts, waits)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(request *http.Request) (*http.Response, error) {
	return f(request)
}

func writeSecondaryRateLimit(t *testing.T, w http.ResponseWriter, retryAfter string) {
	t.Helper()
	if retryAfter != "" {
		w.Header().Set("Retry-After", retryAfter)
	}
	w.WriteHeader(http.StatusForbidden)
	if _, err := io.WriteString(w, `{"message":"You have exceeded a secondary rate limit"}`); err != nil {
		t.Errorf("write secondary rate-limit response: %v", err)
	}
}

func TestReleasePublisherReturnsUploadNetworkErrorsWithoutRetry(t *testing.T) {
	expectedErr := errors.New("network unavailable")
	var uploadAttempts, waits int
	client := &http.Client{
		Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
			if request.Method == http.MethodGet {
				body, err := json.Marshal([]map[string]any{{
					"id": 7, "tag_name": "v1", "upload_url": "https://api.github.com/releases/7/assets{?name,label}",
					"draft": true, "assets": []map[string]string{},
				}})
				if err != nil {
					return nil, err
				}
				return &http.Response{
					StatusCode: http.StatusOK,
					Header:     make(http.Header),
					Body:       io.NopCloser(strings.NewReader(string(body))),
				}, nil
			}
			uploadAttempts++
			return nil, expectedErr
		}),
	}
	publisher := releasePublisher{
		client:      client,
		apiURL:      "https://api.github.com",
		token:       "test-token",
		maxAttempts: 5,
		now:         time.Now,
		sleep: func(context.Context, time.Duration) error {
			waits++
			return nil
		},
	}
	err := publisher.publish(t.Context(), "acme/tools", "v1", "commit", "v1", "notes", []string{writeReleaseAsset(t, "asset.bin")})
	if !errors.Is(err, expectedErr) {
		t.Fatalf("publish error = %v, want upload network error", err)
	}
	if uploadAttempts != 1 || waits != 0 {
		t.Fatalf("upload attempts = %d, retry waits = %d, want 1 and 0", uploadAttempts, waits)
	}
}
