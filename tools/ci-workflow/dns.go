// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"
)

const (
	// dnsWaitTimeout bounds the whole wait, across every host and lookup.
	dnsWaitTimeout = 115 * time.Second
	// dnsAttemptTimeout bounds one lookup, so a hung lookup is retried.
	dnsAttemptTimeout = 5 * time.Second
	dnsRetryPause     = 5 * time.Second
)

// lookupHost has the signature of net.Resolver.LookupHost.
type lookupHost func(ctx context.Context, host string) ([]string, error)

// waitDNS returns once lookup has answered for the Nix cache and the fallback
// source host, in that order. It logs the elapsed wait on success and failure.
// The error names the host still unresolved at the deadline and wraps that
// host's last lookup error.
func waitDNS(ctx context.Context, logger *slog.Logger, lookup lookupHost) error {
	start := time.Now()
	ctx, cancel := context.WithTimeout(ctx, dnsWaitTimeout)
	defer cancel()

	for _, host := range [...]string{"cache.nixos.org", "cyberelk.net"} {
		if err := waitHost(ctx, host, lookup); err != nil {
			logger.Error("DNS not ready", "host", host, "elapsed", time.Since(start), "err", err)
			return fmt.Errorf("resolve %s: %w", host, err)
		}
	}
	logger.Info("DNS ready", "elapsed", time.Since(start))
	return nil
}

// waitHost retries host until it resolves or ctx, which has a deadline, ends.
// It then returns the last lookup error.
func waitHost(ctx context.Context, host string, lookup lookupHost) error {
	deadline, _ := ctx.Deadline()
	for {
		attempt, cancel := context.WithTimeout(ctx, dnsAttemptTimeout)
		addrs, err := lookup(attempt, host)
		cancel()
		if err == nil {
			if len(addrs) > 0 {
				return nil
			}
			err = errors.New("lookup returned no addresses")
		}
		// No lookup starts at the deadline: it would replace err with a
		// context error.
		if time.Until(deadline) <= dnsRetryPause {
			<-ctx.Done()
			return err
		}
		select {
		case <-ctx.Done():
			return err
		case <-time.After(dnsRetryPause):
		}
	}
}
