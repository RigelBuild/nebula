package watchdog

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/RigelBuild/nebula/tools/zellij-rss-watchdog/internal/command"
	"github.com/RigelBuild/nebula/tools/zellij-rss-watchdog/internal/proc"
)

func TestLookupIdentity(t *testing.T) {
	for _, tt := range []struct {
		name, pid, sessions, want string
		failure                   bool
		sessionError              bool
	}{
		{name: "hashed socket", pid: "123", want: "123:456"},
		{name: "absent session", pid: "0", sessions: "other (Created now)\n", want: "none"},
		{name: "live session", pid: "0", sessions: testSession + " (Created now)\n", want: proc.IdentityUnavailable},
		{name: "systemctl failure", failure: true, want: proc.IdentityUnavailable},
		{name: "no sessions exit", pid: "0", sessions: "No active zellij sessions found.\n", sessionError: true, want: "none"},
		{name: "session listing failed", pid: "0", sessions: "unexpected error", sessionError: true, want: proc.IdentityUnavailable},
	} {
		t.Run(tt.name, func(t *testing.T) {
			io := newFakeIO()
			io.cfg.ServerUnit = "custom.service"
			io.cfg.ProcRoot = t.TempDir()
			dir := filepath.Join(io.cfg.ProcRoot, "123")
			must(t, os.Mkdir(dir, 0o700))
			must(t, os.WriteFile(filepath.Join(dir, "cmdline"), []byte("zellij\x00--server\x00/run/user/1000/zellij/contract_version_1/hash123\x00"), 0o600))
			must(t, os.WriteFile(filepath.Join(dir, "stat"), []byte("123 (zellij) S "+strings.Repeat("0 ", 18)+"456"), 0o600))
			io.runFn = func(_ context.Context, name string, args []string, _ time.Duration) (command.Result, error) {
				if tt.failure {
					return command.Result{}, errors.New("systemctl failed")
				}
				if name == "systemctl" {
					if !strings.Contains(strings.Join(args, " "), "--machine="+testUser+"@ --user show -p MainPID --value custom.service") {
						t.Fatalf("args = %v", args)
					}
					return command.Result{Stdout: tt.pid}, nil
				}
				if tt.sessionError {
					return command.Result{Stderr: tt.sessions}, &command.Error{Status: "1"}
				}
				return command.Result{Stdout: tt.sessions}, nil
			}
			if got := lookupIdentity(context.Background(), io); got != tt.want {
				t.Fatalf("identity = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestPresenceTransitionLogsOnce(t *testing.T) {
	io := newFakeIO()
	identity := "none"
	io.identityFn = func() string { return identity }
	for range 2 {
		must(t, sampleOnce(context.Background(), io))
	}
	identity = "123:456"
	for range 2 {
		must(t, sampleOnce(context.Background(), io))
	}
	counts := map[string]int{}
	for _, entry := range io.logs {
		if strings.Contains(entry.message, "event=server_absent") {
			counts["absent"]++
		}
		if strings.Contains(entry.message, "event=server_appeared") {
			counts["appeared"]++
		}
	}
	if counts["absent"] != 1 || counts["appeared"] != 1 {
		t.Fatalf("transition counts = %v", counts)
	}
}

func TestOldServerStateRearmsCurrentServer(t *testing.T) {
	io := newFakeIO()
	statePath := filepath.Join(io.cfg.CaptureRoot, stateFile)
	io.files[statePath] = `{"identity":"1751:20961","armed":false,"observations":[],"overSince":1}`
	must(t, sampleOnce(context.Background(), io))
	state := loadState(io, statePath)
	if state == nil || state.Identity != "123:456" || !state.Armed {
		t.Fatalf("state = %+v", state)
	}
}

func TestPIDChangesBetweenSamples(t *testing.T) {
	io := newFakeIO()
	identity := "123:456"
	io.identityFn = func() string { return identity }
	must(t, sampleOnce(context.Background(), io))
	identity = "124:789"
	io.files["/proc/124/status"] = "VmRSS:\t2000000 kB\n"
	must(t, sampleOnce(context.Background(), io))
	state := loadState(io, filepath.Join(io.cfg.CaptureRoot, stateFile))
	if state == nil || state.Identity != identity || !state.Armed || len(state.Observations) != 1 {
		t.Fatalf("state = %+v", state)
	}
}
