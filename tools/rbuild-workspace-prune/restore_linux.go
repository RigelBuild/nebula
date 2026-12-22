package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"golang.org/x/sys/unix"
)

// restoreStaged never replaces a name recreated after staging.
func restoreStaged(parent *os.Root, staged, base string) error {
	if err := renameNoReplace(parent, filepath.Base(staged), base); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("restore %s from staged name %s in held parent: %w", base, filepath.Base(staged), err)
		}
		return fmt.Errorf("restore %s; staged name %s remains in held parent (which may have moved): %w",
			base, filepath.Base(staged), err)
	}
	return nil
}

func stageCandidate(parent *os.Root, base, staged string) error {
	return renameNoReplace(parent, base, staged)
}

func renameNoReplace(parent *os.Root, old, dest string) error {
	dir, err := parent.Open(".")
	if err != nil {
		return fmt.Errorf("open parent: %w", err)
	}
	defer func() { _ = dir.Close() }() // The read-only directory handle has no buffered writes.
	if err := unix.Renameat2(int(dir.Fd()), old, int(dir.Fd()), dest, unix.RENAME_NOREPLACE); err != nil {
		return fmt.Errorf("rename without replacement: %w", err)
	}
	return nil
}
