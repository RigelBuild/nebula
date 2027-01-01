package main

import (
	"context"
	"crypto/sha1" //nolint:gosec // Git object IDs are SHA-1.
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode"
)

// proveForgotten returns nil only when everything in a forgotten workspace past reclaimAge is in trunk: its files
// match the last commit its checkout recorded, and that commit and its ancestors have landed in today's trunk. jj
// cannot inspect the workspace, so disk is compared with the commit's git tree. Nothing is snapshotted or written,
// and every jj query is pinned so divergent operations are an error instead of being merged.
func proveForgotten(ctx context.Context, ws *workspace, scan treeScan, patches patchCache) error {
	if !scan.newest.Before(time.Now().Add(-reclaimAge)) {
		return fmt.Errorf("active within %s", reclaimAge)
	}
	ctx = context.WithValue(ctx, pinOpKey{}, true)
	if scan.nested {
		return errors.New("nested .jj")
	}
	// A .git directory is a repository of its own, not jj's worktree link file.
	info, err := os.Lstat(filepath.Join(ws.Root, ".git"))
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if err == nil && info.IsDir() {
		return errors.New("has its own git repository")
	}
	operation, name, err := readCheckout(ws.Root)
	if err != nil {
		return err
	}
	storeRoot, err := primaryRoot(ws.Root)
	if err != nil {
		return err
	}
	result, err := jjQuery(ctx, storeRoot, "--at-op", operation, "log", "--no-graph", "-r", `"`+name+`"@`, "-T", "commit_id")
	if err != nil {
		return fmt.Errorf("read last commit: %w", err)
	}
	commit := strings.TrimSpace(result.stdout)
	tracked, err := matchCommit(ctx, ws.Root, commit)
	if err != nil {
		return err
	}
	if extra := unclaimedFiles(scan.files, tracked); len(extra) > 0 {
		return fmt.Errorf("%d untracked or ignored file(s), first %s", len(extra), extra[0])
	}
	// No snapshot covers the trees the scan passes over, so their untracked files must be known to be ignored.
	_, reason, err := hiddenTrees(ctx, ws.Root, scan.files, tracked)
	if err != nil {
		return fmt.Errorf("check skipped trees: %w", err)
	}
	if reason != "" {
		return errors.New(reason)
	}
	landedCtx, cancel := context.WithTimeout(ctx, landedCheckLimit)
	defer cancel()
	unlanded, err := findUnlandedChanges(landedCtx, storeRoot, commit, patches)
	if err != nil {
		return fmt.Errorf("list unlanded changes: %w", err)
	}
	if len(unlanded) > 0 {
		return fmt.Errorf("%d unlanded change(s), first %s", len(unlanded), unlanded[0])
	}
	ws.Name = name
	return nil
}

// Field numbers of jj's Checkout message, stored in .jj/working_copy/checkout.
const (
	checkoutOperationField = 2
	checkoutWorkspaceField = 3
)

// readCheckout returns the operation the working copy was last updated at, as hex, and its workspace name. The
// file is a protobuf message of length-delimited fields; anything else is an error.
func readCheckout(root string) (operation, name string, err error) {
	raw, err := os.ReadFile(filepath.Join(root, jjDir, "working_copy", "checkout"))
	if err != nil {
		return "", "", fmt.Errorf("read checkout: %w", err)
	}
	for len(raw) > 0 {
		tag, tagLen := binary.Uvarint(raw)
		if tagLen <= 0 || tag&7 != 2 {
			return "", "", errors.New("malformed checkout")
		}
		size, sizeLen := binary.Uvarint(raw[tagLen:])
		start := tagLen + sizeLen
		if sizeLen <= 0 || size > uint64(len(raw)-start) {
			return "", "", errors.New("malformed checkout")
		}
		end := start + int(size) //nolint:gosec // size is bounded by len(raw) above.
		switch tag >> 3 {
		case checkoutOperationField:
			operation = hex.EncodeToString(raw[start:end])
		case checkoutWorkspaceField:
			name = string(raw[start:end])
		}
		raw = raw[end:]
	}
	// The name is quoted into a revset, so one that could end the quote is refused.
	unquotable := func(r rune) bool { return r == '"' || r == '\\' || unicode.IsControl(r) }
	if operation == "" || name == "" || strings.ContainsFunc(name, unquotable) {
		return "", "", errors.New("checkout lacks a usable operation and workspace name")
	}
	return operation, name, nil
}

// matchCommit checks that every file of commit is on disk under root with the same type, executable bit and
// content, and returns their slash-separated paths.
func matchCommit(ctx context.Context, root, commit string) (map[string]bool, error) {
	gitDir, err := storeGitDir(root)
	if err != nil {
		return nil, err
	}
	listing, err := commandRun(ctx, root, nil, "git", "--git-dir="+gitDir, "--no-replace-objects",
		"ls-tree", "-r", "-z", "--full-tree", commit)
	if err != nil {
		return nil, fmt.Errorf("list files of %s: %w", commit, err)
	}
	tracked := make(map[string]bool)
	for entry := range strings.SplitSeq(listing.stdout, "\x00") {
		if entry == "" {
			continue
		}
		meta, path, ok := strings.Cut(entry, "\t")
		fields := strings.Fields(meta)
		if !ok || len(fields) != 3 {
			return nil, fmt.Errorf("parse tree entry %q", entry)
		}
		same, err := sameAsBlob(filepath.Join(root, filepath.FromSlash(path)), fields[0], fields[2])
		if err != nil {
			return nil, fmt.Errorf("compare %s: %w", path, err)
		}
		if !same {
			return nil, fmt.Errorf("%s differs from the last commit", path)
		}
		tracked[path] = true
	}
	return tracked, nil
}

// sameAsBlob reports whether path has the type and executable bit of the git mode and hashes to the blob id.
// An unknown mode, such as a submodule, never matches. The type is checked before a file is opened.
func sameAsBlob(path, mode, id string) (bool, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return false, err
	}
	kind, executable := info.Mode().Type(), info.Mode().Perm()&0o111 != 0
	hash := sha1.New() //nolint:gosec // Git object IDs are SHA-1.
	header := func(size int64) { hash.Write([]byte("blob " + strconv.FormatInt(size, 10) + "\x00")) }
	switch {
	case mode == "120000" && kind == fs.ModeSymlink:
		target, err := os.Readlink(path)
		if err != nil {
			return false, err
		}
		header(int64(len(target)))
		hash.Write([]byte(target))
	case kind == 0 && (mode == "100644" && !executable || mode == "100755" && executable):
		file, err := os.Open(path) //nolint:gosec // A tracked path inside the workspace being judged.
		if err != nil {
			return false, err
		}
		header(info.Size())
		_, copyErr := io.Copy(hash, file)
		if err := errors.Join(copyErr, file.Close()); err != nil {
			return false, err
		}
	default:
		return false, nil
	}
	return hex.EncodeToString(hash.Sum(nil)) == id, nil
}

// removeForgotten deletes a proven forgotten workspace. It never forgets a name: the store does not list this
// directory, and another workspace may hold its name now. The marker's empty name matches no workspace. It lets a
// later run finish a tree already moved aside, while a tree not yet moved is proven again.
func removeForgotten(root, storeRoot string, out *printer) error {
	if err := os.WriteFile(filepath.Join(root, workspaceMarker), []byte(storeRoot+"\t\n"), 0o600); err != nil {
		return fmt.Errorf("write marker in %s: %w", root, err)
	}
	trash := trashPath(root)
	if err := os.Rename(root, trash); err != nil {
		return errors.Join(fmt.Errorf("move %s aside: %w", root, err), dropMarker(root))
	}
	return removeTrash(trash, out)
}
