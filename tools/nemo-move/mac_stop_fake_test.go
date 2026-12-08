package main

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

type macStopFake struct {
	loaded               map[string]bool
	disabled             map[string]bool
	sudoAvailable        bool
	failSystemInspection bool
	processes            string
	bootouts             int
	disables             int
	quietWrites          int
	quietExists          bool
}

func newMacStopFake(sudoAvailable bool) *macStopFake {
	fake := &macStopFake{
		loaded:        make(map[string]bool, len(testLaunchdJobs)),
		disabled:      make(map[string]bool, len(testLaunchdJobs)),
		sudoAvailable: sudoAvailable,
	}
	for _, job := range testLaunchdJobs {
		fake.loaded[job.label] = true
	}
	return fake
}

func (fake *macStopFake) run(_ context.Context, name string, args ...string) (string, error) {
	if name != testSSHPath {
		return "", fmt.Errorf("SSH executable = %q, want %q", name, testSSHPath)
	}
	command := args[len(args)-1]
	switch {
	case command == "/usr/bin/id -u":
		return "501\n", nil
	case strings.Contains(command, "printf reachable"):
		return "reachable", nil
	case command == "sudo -n true":
		return fake.sudoResult()
	case strings.HasPrefix(command, "/bin/launchctl print-disabled gui/"):
		return formatDisabledJobs(fake.disabled, guiDomain), nil
	case command == "/bin/launchctl print-disabled system":
		return formatDisabledJobs(fake.disabled, systemDomain), nil
	case strings.Contains(command, "nemo-move/last-quiet"):
		if !fake.quietExists || strings.Contains(command, "if true;") {
			fake.quietExists = true
			fake.quietWrites++
		}
		return "", nil
	case strings.HasPrefix(command, "/bin/sh -c "):
		return fake.probe(command)
	case strings.Contains(command, "launchctl bootout "):
		return fake.applyJobState(command, true)
	case strings.Contains(command, "launchctl disable "):
		return fake.applyJobState(command, false)
	case command == "/bin/ps -axo pid=,command=":
		return fake.processes, nil
	default:
		return "", fmt.Errorf("unexpected command %q", command)
	}
}

func (fake *macStopFake) applyJobState(command string, bootout bool) (string, error) {
	job, ok := findCommandJob(command)
	if !ok {
		return "", fmt.Errorf("unrecognized launchctl command %q", command)
	}
	if bootout {
		fake.loaded[job.label] = false
		fake.bootouts++
		return "", nil
	}
	fake.disabled[job.label] = true
	fake.disables++
	return "", nil
}

func (fake *macStopFake) sudoResult() (string, error) {
	if !fake.sudoAvailable {
		return "", errors.New("sudo requires an interactive session")
	}
	return "", nil
}

func (fake *macStopFake) probe(command string) (string, error) {
	job, ok := findProbeJob(command)
	if !ok {
		return "exit:113", nil
	}
	if fake.failSystemInspection && job.domain == systemDomain {
		return "exit:1", errors.New("SSH transport failed")
	}
	if fake.loaded[job.label] {
		return "loaded", nil
	}
	return "absent", nil
}

func findProbeJob(command string) (launchdJob, bool) {
	for _, job := range testLaunchdJobs {
		if command == launchdJobProbeCommand(serviceDomain(job, 501)) {
			return job, true
		}
	}
	return launchdJob{}, false
}

func findCommandJob(command string) (launchdJob, bool) {
	var matched launchdJob
	found := false
	for _, job := range testLaunchdJobs {
		if strings.HasSuffix(command, "/"+job.label) && (!found || len(job.label) > len(matched.label)) {
			matched = job
			found = true
		}
	}
	return matched, found
}

func formatDisabledJobs(disabled map[string]bool, domain string) string {
	var lines []string
	for _, job := range testLaunchdJobs {
		if job.domain == domain && disabled[job.label] {
			lines = append(lines, fmt.Sprintf("%q => disabled", job.label))
		}
	}
	return strings.Join(lines, "\n")
}

func (fake *macStopFake) markSystemJobsStopped() {
	for _, job := range testLaunchdJobs {
		if job.domain == systemDomain {
			fake.loaded[job.label] = false
			fake.disabled[job.label] = true
		}
	}
}
