package proc

import (
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"golang.org/x/sys/unix"
)

// openDirectoryNoFollow opens an absolute directory without following a symlink at any component.
func openDirectoryNoFollow(path string) (int, error) {
	fd, err := unix.Open("/", unix.O_RDONLY|unix.O_DIRECTORY, 0)
	if err != nil {
		return -1, err
	}
	for part := range strings.SplitSeq(path, "/") {
		if part == "" {
			continue
		}
		next, err := unix.Openat(fd, part, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW, 0)
		if closeErr := unix.Close(fd); closeErr != nil {
			return -1, errors.Join(err, closeErr)
		}
		if err != nil {
			return -1, err
		}
		fd = next
	}
	return fd, nil
}

// ReadLogTail reads the last byteCount bytes of a regular file in directory, following no symlink.
func ReadLogTail(directory, name string, byteCount int64) ([]byte, error) {
	dirFD, err := openDirectoryNoFollow(directory)
	if err != nil {
		return nil, err
	}
	fd, err := unix.Openat(dirFD, name, unix.O_RDONLY|unix.O_NOFOLLOW|unix.O_NONBLOCK, 0)
	if closeErr := unix.Close(dirFD); closeErr != nil {
		return nil, errors.Join(err, closeErr)
	}
	if err != nil {
		return nil, err
	}
	file := os.NewFile(uintptr(fd), name)
	defer file.Close() //nolint:errcheck // Read-only tail read; the bytes are already copied out.
	var stat unix.Stat_t
	if err := unix.Fstat(fd, &stat); err != nil {
		return nil, err
	}
	if stat.Mode&unix.S_IFMT != unix.S_IFREG {
		return nil, errors.New("not a regular file")
	}
	count := min(byteCount, stat.Size)
	buf := make([]byte, count)
	n, err := file.ReadAt(buf, stat.Size-count)
	if err != nil && !errors.Is(err, io.EOF) {
		return nil, fmt.Errorf("reading log tail: %w", err)
	}
	return buf[:n], nil
}
