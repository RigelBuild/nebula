// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestWaitReleases(t *testing.T) {
	tests := []struct {
		name      string
		statuses  []int
		bodies    []string
		wantCalls int
		wantError string
	}{
		{name: "published immediately", statuses: []int{200}, bodies: []string{`{"tag_name":"v1","draft":false}`}, wantCalls: 1},
		{name: "published after polling", statuses: []int{404, 404, 200}, bodies: []string{"", "", `{"tag_name":"v1","draft":false}`}, wantCalls: 3},
		{name: "never published", statuses: []int{404}, wantCalls: 60, wantError: "RigelBuild/nebula/v1"},
		{name: "draft is not published", statuses: []int{200, 200}, bodies: []string{`{"tag_name":"v1","draft":true}`, `{"tag_name":"v1","draft":false}`}, wantCalls: 2},
		{name: "unauthorized", statuses: []int{401}, wantCalls: 1, wantError: "authentication or permission"},
		{name: "forbidden", statuses: []int{403}, wantCalls: 1, wantError: "authentication or permission"},
		{name: "server error then success", statuses: []int{503, 200}, bodies: []string{"", `{"tag_name":"v1","draft":false}`}, wantCalls: 2},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			calls := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/repos/RigelBuild/nebula/releases/tags/v1" {
					t.Errorf("unexpected path %s", r.URL.Path)
				}
				index := min(calls, len(tt.statuses)-1)
				calls++
				w.WriteHeader(tt.statuses[index])
				if index < len(tt.bodies) {
					fmt.Fprint(w, tt.bodies[index])
				}
			}))
			defer server.Close()
			now := time.Unix(0, 0)
			var logs bytes.Buffer
			waiter := releaseWaiter{
				client: server.Client(), apiURL: server.URL, log: &logs,
				now:   func() time.Time { return now },
				sleep: func(ctx context.Context, d time.Duration) error { now = now.Add(d); return ctx.Err() },
			}
			err := waiter.wait(t.Context(), []releaseRef{{repository: "RigelBuild/nebula", tag: "v1"}})
			if tt.wantError == "" && err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if tt.wantError != "" && (err == nil || !strings.Contains(err.Error(), tt.wantError)) {
				t.Fatalf("error = %v, want %q", err, tt.wantError)
			}
			if calls != tt.wantCalls {
				t.Errorf("calls = %d, want %d", calls, tt.wantCalls)
			}
			if tt.wantCalls > 1 && !strings.Contains(logs.String(), "v1") {
				t.Error("missing tag from waiting log")
			}
		})
	}
}

func TestWaitReleasesSharedTag(t *testing.T) {
	repo := t.TempDir()
	manifest := `{"first":{"version":"1","x":{"url":"https://github.com/RigelBuild/nebula/releases/download/v1/a"}},"second":{"version":"1","x":{"url":"https://github.com/RigelBuild/nebula/releases/download/v1/b"}}}`
	if err := os.WriteFile(filepath.Join(repo, manifestFile), []byte(manifest), 0o600); err != nil {
		t.Fatal(err)
	}
	refs, err := manifestReleases(repo)
	if err != nil {
		t.Fatal(err)
	}
	calls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if calls == 1 {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		fmt.Fprint(w, `{"tag_name":"v1","draft":false}`)
	}))
	defer server.Close()
	now := time.Unix(0, 0)
	waiter := releaseWaiter{
		client: server.Client(), apiURL: server.URL, log: &bytes.Buffer{},
		now:   func() time.Time { return now },
		sleep: func(ctx context.Context, d time.Duration) error { now = now.Add(d); return ctx.Err() },
	}
	if err := waiter.wait(t.Context(), refs); err != nil {
		t.Fatal(err)
	}
	if calls != 2 {
		t.Fatalf("calls = %d, want 2 (once per poll)", calls)
	}
}

func TestWaitReleasesCanceled(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	waiter := releaseWaiter{now: time.Now}
	err := waiter.wait(ctx, []releaseRef{{repository: "RigelBuild/nebula", tag: "v1"}})
	if err != context.Canceled {
		t.Fatalf("error = %v, want context canceled", err)
	}
}

func TestWaitReleasesTransportFailures(t *testing.T) {
	for _, kind := range []string{"network", "truncated body", "hung request"} {
		t.Run(kind, func(t *testing.T) {
			var calls atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if calls.Add(1) == 1 {
					switch kind {
					case "network":
						conn, _, err := w.(http.Hijacker).Hijack()
						if err != nil {
							t.Error(err)
							return
						}
						conn.Close()
					case "truncated body":
						w.Header().Set("Content-Length", "100")
						fmt.Fprint(w, `{"tag_name":`)
					case "hung request":
						<-r.Context().Done()
					}
					return
				}
				fmt.Fprint(w, `{"tag_name":"v1","draft":false}`)
			}))
			defer server.Close()
			now := time.Unix(0, 0)
			waiter := releaseWaiter{
				client: server.Client(), apiURL: server.URL, log: &bytes.Buffer{},
				now:   func() time.Time { return now },
				sleep: func(ctx context.Context, d time.Duration) error { now = now.Add(d); return ctx.Err() },
			}
			if kind == "hung request" {
				waiter.requestTimeout = time.Second
			}
			if err := waiter.wait(t.Context(), []releaseRef{{repository: "RigelBuild/nebula", tag: "v1"}}); err != nil {
				t.Fatal(err)
			}
			if got := calls.Load(); got != 2 {
				t.Fatalf("calls = %d, want 2", got)
			}
		})
	}
}

func TestWaitReleasesMalformedJSON(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{invalid}`)
	}))
	defer server.Close()
	waiter := releaseWaiter{client: server.Client(), apiURL: server.URL}
	_, err := waiter.published(t.Context(), releaseRef{repository: "RigelBuild/nebula", tag: "v1"})
	if err == nil || !strings.Contains(err.Error(), "decode GitHub release") {
		t.Fatalf("error = %v", err)
	}
}

func TestWaitReleasesCancelDuringSleep(t *testing.T) {
	server := httptest.NewServer(http.NotFoundHandler())
	defer server.Close()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	waiter := releaseWaiter{
		client: server.Client(), apiURL: server.URL, log: &bytes.Buffer{}, now: time.Now,
		sleep: func(ctx context.Context, d time.Duration) error { cancel(); return ctx.Err() },
	}
	err := waiter.wait(ctx, []releaseRef{{repository: "RigelBuild/nebula", tag: "v1"}})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("error = %v, want cancellation", err)
	}
}

func TestManifestReleasesInvalidURL(t *testing.T) {
	repo := t.TempDir()
	manifest := `{"component":{"version":"1","x":{"url":"https://example.com/not-a-release"}}}`
	if err := os.WriteFile(filepath.Join(repo, manifestFile), []byte(manifest), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := manifestReleases(repo); err == nil || !strings.Contains(err.Error(), "invalid release URL") {
		t.Fatalf("error = %v, want invalid release URL", err)
	}
}
