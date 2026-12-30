package seat

import (
	"context"
	"errors"
	"net"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

// shortSocketPath returns a socket path short enough for sun_path, which t.TempDir may exceed.
func shortSocketPath(t *testing.T) string {
	t.Helper()
	dir, err := os.MkdirTemp("", "seat") //nolint:usetesting // t.TempDir can exceed the sun_path limit.
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := os.RemoveAll(dir); err != nil {
			t.Errorf("removing socket dir: %v", err)
		}
	})
	return filepath.Join(dir, "s.sock")
}

func listenUnix(t *testing.T, path string) *net.UnixListener {
	t.Helper()
	listener, err := net.ListenUnix("unix", &net.UnixAddr{Name: path, Net: "unix"})
	if err != nil {
		t.Fatal(err)
	}
	return listener
}

func closeListener(t *testing.T, listener *net.UnixListener) {
	t.Helper()
	if err := listener.Close(); err != nil {
		t.Errorf("closing listener: %v", err)
	}
}

func TestConnectSocketAcceptedConnectionIsLive(t *testing.T) {
	path := shortSocketPath(t)
	listener := listenUnix(t, path)
	defer closeListener(t, listener)
	if live, err := connectSocket(t.Context(), path); !live || err != nil {
		t.Fatalf("connectSocket = %t, %v; want live", live, err)
	}
}

func TestConnectSocketMissingSocketIsAbsent(t *testing.T) {
	if live, err := connectSocket(t.Context(), shortSocketPath(t)); live || err != nil {
		t.Fatalf("connectSocket = %t, %v; want absent", live, err)
	}
}

func TestConnectSocketRefusedConnectionIsAbsent(t *testing.T) {
	path := shortSocketPath(t)
	listener := listenUnix(t, path)
	// Leave the socket file behind with nothing listening on it.
	listener.SetUnlinkOnClose(false)
	closeListener(t, listener)
	if live, err := connectSocket(t.Context(), path); live || err != nil {
		t.Fatalf("connectSocket = %t, %v; want absent", live, err)
	}
}

func TestConnectSocketTimeoutIsUnknown(t *testing.T) {
	path := shortSocketPath(t)
	listener := listenUnix(t, path)
	defer closeListener(t, listener)
	ctx, cancel := context.WithDeadline(t.Context(), time.Unix(0, 0))
	defer cancel()
	live, err := connectSocket(ctx, path)
	var netErr net.Error
	if live || !errors.As(err, &netErr) || !netErr.Timeout() {
		t.Fatalf("connectSocket = %t, %v; want a timeout error", live, err)
	}
}

// The error is built by hand because file modes do not stop a root test user.
func TestProbeFailurePermissionDeniedIsUnknown(t *testing.T) {
	denied := &net.OpError{Op: "dial", Net: "unix", Err: os.NewSyscallError("connect", syscall.EACCES)}
	if live, err := probeFailure(denied); live || !errors.Is(err, syscall.EACCES) {
		t.Fatalf("probeFailure = %t, %v; want EACCES", live, err)
	}
}

func unknownConnect(context.Context, string) (bool, error) { return false, syscall.EACCES }

func TestListFailsNamingASocketItCannotJudge(t *testing.T) {
	fake := fakeDeps(fakeOptions{socketNames: []string{"seat.sock"}})
	fake.deps.Files.Connect = unknownConnect
	assertDeepEqual(t, Run(t.Context(), []string{"list", "--json"}, fake.deps), 1)
	assertDeepEqual(t, fake.output, []string(nil))
	got := strings.Join(fake.errors, "")
	if !strings.Contains(got, testSocket) || !strings.Contains(got, syscall.EACCES.Error()) {
		t.Fatalf("errors = %q, want the socket and the probe error", got)
	}
}

func TestStartDoesNotStartOverASocketItCannotJudge(t *testing.T) {
	fake := testStartFake(fakeOptions{})
	fake.deps.Files.Connect = unknownConnect
	assertDeepEqual(t, Run(t.Context(), []string{"start", "--name", "seat", "--", "omp"}, fake.deps), 1)
	assertDeepEqual(t, fake.calls, []recordedCall(nil))
	assertContainsLine(t, fake.errors, testSocket)
}

func TestWaitForSocketReportsTheProbeErrorAtTheDeadline(t *testing.T) {
	fake := fakeDeps(fakeOptions{})
	fake.deps.Files.Connect = unknownConnect
	err := waitForSocket(t.Context(), testSocket, fake.deps)
	if !errors.Is(err, syscall.EACCES) || !strings.Contains(err.Error(), "timed out waiting for socket") {
		t.Fatalf("waitForSocket = %v, want the timeout and the probe error", err)
	}
}
