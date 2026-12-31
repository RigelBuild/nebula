package main

import (
	"errors"
	"io/fs"
	"syscall"
	"time"
)

func changeTime(info fs.FileInfo) (time.Time, error) {
	stat, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return time.Time{}, errors.New("no change time for " + info.Name())
	}
	return time.Unix(stat.Ctimespec.Unix()), nil
}
