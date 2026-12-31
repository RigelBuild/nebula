/*
Copyright 2025 The Kubernetes Authors.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

package plugins

import (
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"

	"github.com/fsnotify/fsnotify"
	"github.com/kubernetes-sigs/headlamp/backend/pkg/logger"
	"github.com/stretchr/testify/assert"
)

// Watch must not return while its goroutines can still touch watched files:
// callers delete the plugin directory as soon as it does.
func TestStopWatcherJoinsGoroutines(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var (
			scanner                  sync.WaitGroup
			closed, returned         atomic.Bool
			events                   = make(chan fsnotify.Event)
			releaseScan, releaseRead = make(chan struct{}), make(chan struct{})
		)

		scanner.Go(func() { <-releaseScan })

		go func() {
			stopWatcher(&scanner, func() error {
				closed.Store(true)

				go func() {
					<-releaseRead
					close(events)
				}()

				return nil
			}, events)
			returned.Store(true)
		}()

		synctest.Wait()
		assert.False(t, closed.Load(), "closed while the scanner was running")

		close(releaseScan)
		synctest.Wait()
		assert.True(t, closed.Load())
		assert.False(t, returned.Load(), "returned while the reader was running")

		close(releaseRead)
		synctest.Wait()
		assert.True(t, returned.Load())
	})
}

// stopWatcher logs a close error but still waits for the fsnotify reader to exit.
func TestStopWatcherWaitsForEventsAfterCloseError(t *testing.T) {
	closeErr := errors.New("close failed")
	var loggedCloseErr atomic.Bool

	originalLogFunc := logger.SetLogFunc(func(_ uint, _ map[string]string, err interface{}, msg string) {
		if msg == "closing plugin watcher" && err == closeErr {
			loggedCloseErr.Store(true)
		}
	})
	t.Cleanup(func() { logger.SetLogFunc(originalLogFunc) })

	synctest.Test(t, func(t *testing.T) {
		var scanner sync.WaitGroup
		events := make(chan fsnotify.Event)
		releaseReader := make(chan struct{})
		returned := make(chan struct{})

		go func() {
			<-releaseReader
			close(events)
		}()
		go func() {
			stopWatcher(&scanner, func() error { return closeErr }, events)
			close(returned)
		}()

		synctest.Wait()
		assert.True(t, loggedCloseErr.Load(), "close error was not logged")
		select {
		case <-returned:
			t.Fatal("stopWatcher returned before Events closed after a close error")
		default:
		}

		close(releaseReader)
		synctest.Wait()
		select {
		case <-returned:
		default:
			t.Fatal("stopWatcher did not return after Events closed")
		}
	})
}
