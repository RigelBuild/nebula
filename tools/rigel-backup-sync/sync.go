// SPDX-License-Identifier: MIT OR Apache-2.0

package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"net/url"
	"os"
	"os/exec" //nolint:depguard // This tool invokes Git directly without a shell.
	"slices"
	"strings"
	"unicode"
)

const successPrefix = "rigel-backup-sync: ok"

const canonicalRef = "refs/heads/main"

const fetchedRef = "refs/rigel-backup-sync/main"

const gitDirFlag = "--git-dir"

const (
	keyFileVariable    = "RIGEL_BACKUP_KEY_FILE"
	knownHostsVariable = "RIGEL_BACKUP_KNOWN_HOSTS"
	loginFileVariable  = "RIGEL_BACKUP_TOKEN_FILE"
	upstreamVariable   = "RIGEL_BACKUP_UPSTREAM"
)

// helperVariable carries the token from this process to the credential helper.
const helperVariable = "RIGEL_BACKUP_HELPER_LOGIN"

// helperScript answers Git's "get" request. It names the token's variable, never its value.
const helperScript = `!f() { if test "$1" = get; then ` +
	`printf 'username=rigel\npassword=%s\n' "$` + helperVariable + `"; fi; }; f`

type syncConfig struct {
	mirror   string
	upstream string
	env      map[string]string
	// tokenFile selects the HTTPS token login; it is empty for the SSH login.
	tokenFile string
	// origin is the scheme and host of an HTTPS upstream, the only place the token goes.
	origin string
}

type syncResult struct {
	code int
	line string
}

type commandResult struct {
	code int
	out  string
	err  string
}

func git(ctx context.Context, args []string, env map[string]string) commandResult {
	return gitWithEnvironment(ctx, args, env, os.Environ())
}

func gitWithoutLogin(ctx context.Context, args []string, env map[string]string) commandResult {
	base := slices.DeleteFunc(os.Environ(), func(entry string) bool {
		name, _, ok := strings.Cut(entry, "=")
		return ok && name == helperVariable
	})
	return gitWithEnvironment(ctx, args, env, base)
}

func gitWithEnvironment(ctx context.Context, args []string, env map[string]string, base []string) commandResult {
	command := exec.CommandContext(ctx, "git", args...) //nolint:gosec // G204: Git arguments come from this tool's fixed internal calls.
	command.Env = mergedEnvironment(base, env)
	if _, tokenMode := env[helperVariable]; tokenMode {
		// Git disables TLS checks when this is present, whatever its value.
		command.Env = slices.DeleteFunc(command.Env, func(entry string) bool {
			return strings.HasPrefix(entry, "GIT_SSL_NO_VERIFY=")
		})
	}
	var stdout, stderr bytes.Buffer
	command.Stdout = &stdout
	command.Stderr = &stderr
	err := command.Run()
	code := 0
	if err != nil {
		code = 1
		if exitErr, ok := errors.AsType[*exec.ExitError](err); ok && exitErr.ExitCode() >= 0 {
			code = exitErr.ExitCode()
		}
	}
	return commandResult{code: code, out: strings.TrimSpace(stdout.String()), err: strings.TrimSpace(stderr.String())}
}

func mergedEnvironment(base []string, overrides map[string]string) []string {
	values := make(map[string]string, len(base)+len(overrides))
	for _, entry := range base {
		key, value, ok := strings.Cut(entry, "=")
		if ok {
			values[key] = value
		}
	}
	maps.Copy(values, overrides)
	env := make([]string, 0, len(values))
	for key, value := range values {
		env = append(env, key+"="+value)
	}
	return env
}
func sync(ctx context.Context, config syncConfig) syncResult {
	fetch, err := fetchUpstreamMain(ctx, config)
	if err != nil {
		return failure("fetch failed", err)
	}
	current := git(ctx, []string{
		gitDirFlag, config.mirror, "rev-parse", "--verify", "--quiet", canonicalRef,
	}, config.env)
	localRefMissing := current.code == 1
	if current.code != 0 && !localRefMissing {
		return failure("cannot read local main", fmt.Errorf("(%d): %s", current.code, current.err))
	}
	if localRefMissing {
		return initializeLocalMain(ctx, config, fetch.out)
	}
	if current.out == fetch.out {
		return success(current.out)
	}
	if err := verifyFastForward(ctx, config, current.out, fetch.out); err != nil {
		return failure("fast-forward check failed", err)
	}
	return updateLocalMain(ctx, config, fetch.out, current.out)
}

func fetchUpstreamMain(ctx context.Context, config syncConfig) (commandResult, error) {
	fetch, err := fetchRef(ctx, config)
	if err != nil {
		return commandResult{}, err
	}
	if fetch.code != 0 {
		return commandResult{}, gitFailure(fetch)
	}
	fetched := git(ctx, []string{
		gitDirFlag, config.mirror, "rev-parse", "--verify", "--quiet", fetchedRef,
	}, config.env)
	if fetched.code != 0 {
		return commandResult{}, fmt.Errorf("cannot read fetched main (%d): %s", fetched.code, fetched.err)
	}
	return fetched, nil
}

// fetchRef fetches upstream main with the configured login.
func fetchRef(ctx context.Context, config syncConfig) (commandResult, error) {
	fetch := []string{gitDirFlag, config.mirror, "fetch", "--no-tags"}
	source := []string{config.upstream, "+" + canonicalRef + ":" + fetchedRef}
	if config.tokenFile == "" {
		return git(ctx, append(fetch, source...), config.env), nil
	}
	// Auto maintenance would inherit the login and can outlive the fetch.
	return fetchWithToken(ctx, config, slices.Concat(fetch, []string{"--no-auto-maintenance"}, source))
}

func fetchWithToken(ctx context.Context, config syncConfig, args []string) (commandResult, error) {
	token, err := readToken(config.tokenFile)
	if err != nil {
		return commandResult{}, err
	}
	env := maps.Clone(config.env)
	env[helperVariable] = token
	// Traces can print request headers, so switch off any the caller inherited.
	env["GIT_TRACE_REDACT"] = "1"
	for _, name := range []string{
		"GIT_TRACE", "GIT_TRACE_CURL", "GIT_TRACE_PACKET",
		"GIT_TRACE2", "GIT_TRACE2_EVENT", "GIT_TRACE2_PERF",
	} {
		env[name] = "0"
	}
	// The empty helper drops every system, user and repository helper before ours.
	// The full upstream URL is the most specific scope, so no inherited setting outranks it.
	result := git(ctx, append([]string{
		"-c", "core.hooksPath=/dev/null",
		"-c", "credential.helper=",
		"-c", "credential." + config.origin + ".helper=" + helperScript,
		"-c", "http." + config.upstream + ".followRedirects=false",
		"-c", "http." + config.upstream + ".sslVerify=true",
	}, args...), env)
	if result.code == 0 {
		// Best effort, as in Git's own fetch: a maintenance failure leaves the fetch valid.
		gitWithoutLogin(ctx, []string{gitDirFlag, config.mirror, "maintenance", "run", "--auto"}, config.env)
	}
	// The server controls part of Git's output and could echo the login back.
	redact := strings.NewReplacer(
		token, "[redacted]",
		base64.StdEncoding.EncodeToString([]byte("rigel:"+token)), "[redacted]",
	)
	result.out = redact.Replace(result.out)
	result.err = redact.Replace(result.err)
	return result, nil
}

func readToken(path string) (string, error) {
	content, err := readPrivateFile(path)
	if err != nil {
		// The path stays out of the message: a token pasted in its place would be printed.
		if pathErr, ok := errors.AsType[*fs.PathError](err); ok {
			err = pathErr.Err
		}
		return "", fmt.Errorf("cannot read token file from %s: %w", loginFileVariable, err)
	}
	token := strings.TrimRight(string(content), "\r\n")
	if token == "" {
		return "", fmt.Errorf("token file from %s is empty", loginFileVariable)
	}
	// Git warns about a malformed credential line by quoting it, which redaction would miss.
	if strings.ContainsFunc(token, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }) {
		return "", fmt.Errorf("token file from %s must hold one token without whitespace or control characters",
			loginFileVariable)
	}
	return token, nil
}

// readPrivateFile checks the mode on the open handle, so the file checked is the file read.
func readPrivateFile(path string) ([]byte, error) {
	file, err := os.Open(path) //nolint:gosec // G304: the operator names the token file.
	if err != nil {
		return nil, err
	}
	info, statErr := file.Stat()
	if statErr != nil {
		return nil, errors.Join(statErr, file.Close())
	}
	if mode := info.Mode().Perm(); mode&0o077 != 0 {
		modeErr := fmt.Errorf("mode %#o allows group or other access", mode)
		return nil, errors.Join(modeErr, file.Close())
	}
	content, readErr := io.ReadAll(file)
	if closeErr := file.Close(); closeErr != nil {
		return nil, errors.Join(readErr, closeErr)
	}
	return content, readErr
}

func verifyFastForward(ctx context.Context, config syncConfig, current, fetched string) error {
	ancestor := git(ctx, []string{
		gitDirFlag, config.mirror, "merge-base", "--is-ancestor", current, fetched,
	}, config.env)
	if ancestor.code == 1 {
		return fmt.Errorf("refusing non-fast-forward update: local main %s is not an ancestor of upstream main %s",
			current, fetched)
	}
	if ancestor.code != 0 {
		return fmt.Errorf("cannot verify fast-forward (%d): %s", ancestor.code, ancestor.err)
	}
	return nil
}

func initializeLocalMain(ctx context.Context, config syncConfig, fetched string) syncResult {
	update := git(ctx, []string{
		gitDirFlag, config.mirror, "update-ref", canonicalRef, fetched, strings.Repeat("0", len(fetched)),
	}, config.env)
	if update.code != 0 {
		return failure("cannot initialize local main", gitFailure(update))
	}
	return success(fetched)
}

func updateLocalMain(ctx context.Context, config syncConfig, fetched, current string) syncResult {
	update := git(ctx, []string{
		gitDirFlag, config.mirror, "update-ref", canonicalRef, fetched, current,
	}, config.env)
	if update.code != 0 {
		return failure("local main update failed", gitFailure(update))
	}
	return success(fetched)
}
func gitFailure(result commandResult) error {
	message := result.err
	if message == "" {
		message = result.out
	}
	return fmt.Errorf("(%d): %s", result.code, message)
}

func failure(message string, detail error) syncResult {
	return syncResult{code: 1, line: fmt.Sprintf("rigel-backup-sync: %s: %v", message, detail)}
}

func success(revision string) syncResult {
	return syncResult{line: fmt.Sprintf("%s main=%s", successPrefix, revision)}
}

func required(getenv func(string) string, name string) (string, error) {
	value := getenv(name)
	if value == "" {
		return "", fmt.Errorf("%s is not set", name)
	}
	return value, nil
}

func readSyncConfig(getenv func(string) string) (syncConfig, error) {
	tokenFile := getenv(loginFileVariable)
	keyFile := getenv(keyFileVariable)
	knownHosts := getenv(knownHostsVariable)
	useToken := tokenFile != "" && keyFile == "" && knownHosts == ""
	useSSH := tokenFile == "" && keyFile != "" && knownHosts != ""
	if !useToken && !useSSH {
		return syncConfig{}, fmt.Errorf("set exactly one login: %s, or both %s and %s",
			loginFileVariable, keyFileVariable, knownHostsVariable)
	}
	mirror, err := required(getenv, "RIGEL_BACKUP_MIRROR")
	if err != nil {
		return syncConfig{}, err
	}
	upstream, err := required(getenv, upstreamVariable)
	if err != nil {
		return syncConfig{}, err
	}
	config := syncConfig{
		mirror:   mirror,
		upstream: upstream,
		env:      map[string]string{"GIT_TERMINAL_PROMPT": "0"},
	}
	if useSSH {
		config.env["GIT_SSH_COMMAND"] = "ssh -i " + keyFile +
			" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes" +
			" -o UserKnownHostsFile=" + knownHosts + " -o BatchMode=yes"
		return config, nil
	}
	parsed, err := url.Parse(upstream)
	// The parse error and the URL can hold a secret, so neither is reported.
	// Git splits "-c key=value" at the first "=", which would drop the URL-scoped settings.
	if err != nil || parsed.Scheme != "https" || parsed.Host == "" || parsed.User != nil ||
		strings.ContainsAny(upstream, "=?#") {
		return syncConfig{}, fmt.Errorf("%s must be an https:// URL without user info, query, fragment or %q when %s is set",
			upstreamVariable, "=", loginFileVariable)
	}
	config.tokenFile = tokenFile
	config.origin = "https://" + parsed.Host
	// An empty askpass stops Git from running any configured prompt program.
	config.env["GIT_ASKPASS"] = ""
	return config, nil
}
