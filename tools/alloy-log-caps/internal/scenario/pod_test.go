package scenario

import (
	"strings"
	"testing"
	"time"
)

func TestAnchoredReplayStartsAtNowAndKeepsOffsets(t *testing.T) {
	now := time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)
	in := []string{
		"2026-10-15T17:00:00.000000000Z stderr F first",
		"2026-10-15T17:00:00.000010000Z stderr F second",
	}
	got, err := anchoredReplay(in, now)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"2026-12-06T12:00:00.000000000Z stderr F first",
		"2026-12-06T12:00:00.000010000Z stderr F second",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("anchoredReplay = %q, want %q", got, want)
	}
}

func TestAnchoredReplayRejectsUnstampedLine(t *testing.T) {
	if _, err := anchoredReplay([]string{"nostamp"}, time.Now()); err == nil {
		t.Error("anchoredReplay accepted a line with no timestamp")
	}
}

func TestQuietLinesStampAtNow(t *testing.T) {
	now := time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)
	got := quietLines(now, 2)
	want := []string{
		`2026-12-06T12:00:00.000000000Z stdout F level=info msg="reconcile 0"`,
		`2026-12-06T12:00:00.000000001Z stdout F level=info msg="reconcile 1"`,
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("quietLines = %q, want %q", got, want)
	}
}
