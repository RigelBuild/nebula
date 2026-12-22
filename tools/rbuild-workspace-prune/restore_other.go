//go:build !linux

package main

import (
	"fmt"
	"os"
	"path/filepath"
)

func restoreStaged(_ *os.Root, staged, base string) error {
	return fmt.Errorf("restore %s unsupported on this platform; staged name %s remains in held parent (which may have moved)", base, filepath.Base(staged))
}

func stageCandidate(parent *os.Root, base, staged string) error {
	return parent.Rename(base, staged)
}
