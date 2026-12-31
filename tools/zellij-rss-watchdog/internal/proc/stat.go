package proc

import (
	"fmt"
	"strings"
)

// IdentityUnavailable is the server identity when /proc is unreadable or ambiguous.
const IdentityUnavailable = "unavailable"

// IsDigits reports whether text is a non-empty run of ASCII digits.
func IsDigits(text string) bool {
	if text == "" {
		return false
	}
	for _, r := range text {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

// StatStartTime returns field 22 (starttime) of a /proc/<pid>/stat line; comm may contain ")".
func StatStartTime(stat string) string {
	idx := strings.LastIndex(stat, ")")
	if idx < 0 || idx+2 > len(stat) {
		return ""
	}
	fields := strings.Split(stat[idx+2:], " ")
	if len(fields) < 20 {
		return ""
	}
	return fields[19]
}

// IdentityPid returns the pid half of "<pid>:<starttime>".
func IdentityPid(identity string) (string, error) {
	separator := strings.Index(identity, ":")
	if separator < 1 || !IsDigits(identity[:separator]) {
		return "", fmt.Errorf("invalid server identity: %s", identity)
	}
	return identity[:separator], nil
}

// MaxSafeInteger is the largest integer a JSON number can carry exactly, 2^53-1.
const MaxSafeInteger int64 = 1<<53 - 1
