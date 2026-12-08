package transfer

import (
	"archive/tar"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/sys/unix"
)

// incomingJournalName returns the staging name for a journal the archive carries.
// It refuses an existing entry at name that is not a regular file.
func incomingJournalName(rootFD int, name string) (string, error) {
	parent, leaf, err := openParent(rootFD, name, true)
	if err != nil {
		return "", fmt.Errorf("open parent of %s: %w", name, err)
	}
	var stat unix.Stat_t
	statErr := unix.Fstatat(parent, leaf, &stat, unix.AT_SYMLINK_NOFOLLOW)
	closeErr := unix.Close(parent)
	if closeErr != nil {
		return "", closeErr
	}
	if statErr == nil && stat.Mode&unix.S_IFMT != unix.S_IFREG {
		return "", fmt.Errorf("existing journal is not a regular file: %s", name)
	}
	if statErr != nil && !errors.Is(statErr, unix.ENOENT) {
		return "", fmt.Errorf("inspect existing journal %s: %w", name, statErr)
	}
	return name + ".incoming", nil
}

// rewriteManifestFile rewrites one file entry's content and records its rewritten
// manifest entry. It sets header.Size to the rewritten size and returns the temp file
// that now holds the content.
func rewriteManifestFile(archive io.Reader, root string, header *tar.Header, entry ManifestEntry, manifest *Manifest, opts Options) (*os.File, error) {
	rewritten, expected, err := rewriteFile(archive, entry, rewriteFilePath(entry.Path), filepath.Join(root, filepath.FromSlash(rewriteTempRoot)), opts.SourceHome, opts.Layout)
	if err != nil {
		return nil, fmt.Errorf("rewrite %s: %w", entry.Path, err)
	}
	header.Size = expected.Size
	for i := range manifest.Entries {
		if manifest.Entries[i].Path == entry.Path {
			manifest.Entries[i] = expected
			break
		}
	}
	return rewritten, nil
}

// rewriteManifestSymlink rewrites one symlink's target to its destination form and records
// the new target and size in the matching manifest entry.
func rewriteManifestSymlink(header *tar.Header, entry ManifestEntry, manifest *Manifest, opts Options) error {
	target, err := rewriteLink(header.Linkname, opts.SourceHome, opts.Layout)
	if err != nil {
		return err
	}
	header.Linkname = target
	for i := range manifest.Entries {
		if manifest.Entries[i].Path == entry.Path {
			manifest.Entries[i].Target = target
			manifest.Entries[i].Size = int64(len(target))
			break
		}
	}
	return nil
}

// extractArchiveEntry writes one archive entry under the transfer root. A file's content is
// rewritten first, and its temp copy is removed afterwards.
func extractArchiveEntry(archive *tar.Reader, root string, header *tar.Header, entry ManifestEntry, manifest *Manifest, rootFD int, opts Options) error {
	var content io.Reader = archive
	var rewritten *os.File
	if entry.Type == fileType {
		var err error
		rewritten, err = rewriteManifestFile(archive, root, header, entry, manifest, opts)
		if err != nil {
			return err
		}
		content = rewritten
	}
	extractErr := extractEntry(content, header, rootFD)
	if rewritten != nil {
		extractErr = errors.Join(extractErr, rewritten.Close(), os.Remove(rewritten.Name()))
	}
	return extractErr
}

// prepareArchiveEntry checks one archive header against the manifest and rewrites its
// name or link target to the destination form. It removes the entry from remaining so
// that each manifest entry is seen once.
func prepareArchiveEntry(header *tar.Header, remaining map[string]ManifestEntry, manifest *Manifest, rootFD int, opts Options) (ManifestEntry, error) {
	if err := validateRelativePath(header.Name); err != nil {
		return ManifestEntry{}, err
	}
	entry, ok := remaining[header.Name]
	if !ok {
		return ManifestEntry{}, fmt.Errorf("unexpected or duplicate archive path %s", header.Name)
	}
	if err := matchExtractHeader(header, entry); err != nil {
		return ManifestEntry{}, err
	}
	delete(remaining, header.Name)
	if entry.Type == symlinkType {
		if err := rewriteManifestSymlink(header, entry, manifest, opts); err != nil {
			return ManifestEntry{}, err
		}
	}
	if entry.Type == fileType && strings.HasPrefix(entry.Path, pageRoot+"/") {
		name, err := incomingJournalName(rootFD, header.Name)
		if err != nil {
			return ManifestEntry{}, err
		}
		header.Name = name
	}
	return entry, nil
}
