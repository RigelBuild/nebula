package watchdog

import (
	"context"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/RigelBuild/nebula/tools/zellij-rss-watchdog/internal/capture"
	"github.com/RigelBuild/nebula/tools/zellij-rss-watchdog/internal/command"
	"github.com/RigelBuild/nebula/tools/zellij-rss-watchdog/internal/seam"
)

func TestCaptureWritesExactFileSetWithoutReadingServerMemory(t *testing.T) {
	fake := newFakeIO()
	var written, reads []string
	record := func(path string) { written = append(written, filepath.Base(path)) }
	fake.writeTextFn = func(path, _ string) error {
		record(path)
		return nil
	}
	fake.writeBytesFn = func(path string, _ []byte) error {
		record(path)
		return nil
	}
	fake.userLogsFn = func(context.Context, int64) (seam.LogRead, error) {
		return seam.LogRead{Files: []seam.LogFile{{Name: "zellij.log", Contents: []byte("log")}}}, nil
	}
	fake.readTextFn = func(path string) (string, error) {
		reads = append(reads, path)
		// A large anonymous rw mapping: the kind of region a memory dump would pick.
		if strings.HasSuffix(path, "/smaps") {
			return "10000000-70000000 rw-p 00000000 00:00 0\nSize: 1572864 kB\n", nil
		}
		return "", nil
	}
	fake.runFn = func(_ context.Context, name string, args []string, _ time.Duration) (command.Result, error) {
		for _, arg := range args {
			if strings.HasSuffix(arg, "/mem") {
				t.Errorf("%s was given %s", name, arg)
			}
		}
		switch name {
		case "ss":
			return command.Result{Stdout: `u_str ESTAB 0 0 /run/server 11 * 12 users:(("zellij",pid=123,fd=3))`}, nil
		case "runuser":
			return command.Result{}, nil
		}
		return command.Result{}, fmt.Errorf("unexpected command: %s", name)
	}
	must(t, capture.CaptureServer(context.Background(), fake, "123:456", 2*gib))

	want := []string{
		"peers.txt",
		"sample-rss.txt",
		"smaps.txt",
		"ss.txt",
		"status.txt",
		"unit-journal.txt",
		"zellij-clients.txt",
		"zellij.log",
	}
	slices.Sort(written)
	if !slices.Equal(written, want) {
		t.Fatalf("written = %v, want %v", written, want)
	}
	for _, path := range reads {
		if strings.HasSuffix(path, "/mem") {
			t.Errorf("read %s", path)
		}
	}
}

func TestSystemIOCreatesRootOnlyFilesAndDirectories(t *testing.T) {
	host := newSystemIO(seam.Config{}, io.Discard, io.Discard)
	parent := filepath.Join(t.TempDir(), "root")
	directory := filepath.Join(parent, "capture")
	textFile := filepath.Join(directory, "text.txt")
	bytesFile := filepath.Join(directory, "bytes.log")
	must(t, host.Mkdir(directory))
	must(t, host.WriteText(textFile, "text"))
	must(t, host.WriteBytes(bytesFile, []byte("bytes")))

	for path, want := range map[string]fs.FileMode{parent: 0o700, directory: 0o700, textFile: 0o600, bytesFile: 0o600} {
		info, err := os.Stat(path)
		must(t, err)
		if got := info.Mode().Perm(); got != want {
			t.Errorf("%s mode = %o, want %o", path, got, want)
		}
	}
}
