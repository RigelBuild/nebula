// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"net"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

// The synctest bubble supplies a fake clock, so the deadlines and pauses of
// waitDNS elapse instantly and the elapsed times are exact.
func TestWaitDNS(t *testing.T) {
	notFound := &net.DNSError{Err: "no such host", Name: "cyberelk.net", IsNotFound: true}
	answer := []string{"192.0.2.1"}

	tests := []struct {
		name    string
		lookup  func(start time.Time) lookupHost
		elapsed time.Duration
		wantErr error
		wantLog []string
	}{
		{
			name: "immediately ready",
			lookup: func(time.Time) lookupHost {
				return func(context.Context, string) ([]string, error) { return answer, nil }
			},
			wantLog: []string{`msg="DNS ready"`, "elapsed=0s"},
		},
		{
			name: "ready after delay",
			lookup: func(start time.Time) lookupHost {
				return func(context.Context, string) ([]string, error) {
					if time.Since(start) < 12*time.Second {
						return nil, notFound
					}
					return answer, nil
				}
			},
			elapsed: 15 * time.Second,
			wantLog: []string{`msg="DNS ready"`, "elapsed=15s"},
		},
		{
			name: "second host never ready",
			lookup: func(time.Time) lookupHost {
				return func(_ context.Context, host string) ([]string, error) {
					if host == "cyberelk.net" {
						return nil, notFound
					}
					return answer, nil
				}
			},
			elapsed: dnsWaitTimeout,
			wantErr: notFound,
			wantLog: []string{`msg="DNS not ready"`, "host=cyberelk.net", "elapsed=1m55s", "no such host"},
		},
		{
			name: "lookup hangs",
			lookup: func(time.Time) lookupHost {
				return func(ctx context.Context, _ string) ([]string, error) {
					<-ctx.Done()
					return nil, ctx.Err()
				}
			},
			elapsed: dnsWaitTimeout,
			wantErr: context.DeadlineExceeded,
			wantLog: []string{`msg="DNS not ready"`, "host=cache.nixos.org", "elapsed=1m55s", "context deadline exceeded"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				var logs bytes.Buffer
				start := time.Now()
				err := waitDNS(t.Context(), slog.New(slog.NewTextHandler(&logs, nil)), tt.lookup(start))
				if !errors.Is(err, tt.wantErr) {
					t.Errorf("waitDNS() error = %v, want %v", err, tt.wantErr)
				}
				if got := time.Since(start); got != tt.elapsed {
					t.Errorf("waited %s, want %s", got, tt.elapsed)
				}
				for _, want := range tt.wantLog {
					if !strings.Contains(logs.String(), want) {
						t.Errorf("log %q is missing %q", logs.String(), want)
					}
				}
			})
		})
	}
}
