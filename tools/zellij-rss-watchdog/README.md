# zellij-rss-watchdog

Captures diagnostics when a zellij server exceeds its rolling RSS baseline. It samples one server, identified by the user that owns it and its session name. `--journal-unit` names the user systemd unit whose journal goes into each capture. `--client-tmpdir` names an existing directory, writable by that user, used as `TMPDIR` for the zellij client-list command; the tool exits 2 if it is missing. All four are required flags with no default.

## Usage

```bash
zellij-rss-watchdog --user <account> --session <session-name> --journal-unit <unit> --client-tmpdir <dir>
```

The tool runs as root. The zellij log directory (`/tmp/zellij-<uid>/zellij-log`) and the default runtime directory (`/run/user/<uid>`) use the uid of `--user`. Set `XDG_RUNTIME_DIR` when the runtime directory differs. Set `WAVE_SUPERVISOR_RELAUNCH` to an absolute path of the relaunch tool; without it, restart requests are logged and skipped.

The watchdog resolves the server from the user systemd unit's MainPID and confirms its process start time. `--server-unit` selects that unit and defaults to `zellij-server.service`; it is independent of `--journal-unit`. If MainPID is zero, the watchdog checks the session list and treats a live session or a failed lookup as an unavailable identity, not an absent server.

Captures are written under `/var/lib/zellij-rss-watchdog` and the newest three are kept. The tool creates directories with mode 0700 and files with mode 0600, so only root can read them. It does not change the mode of a path that already exists.

When `VmRSS + VmSwap` stays above 10 GiB for 10 minutes on one server identity, the watchdog requests a relaunch as the configured user. It retries every 30 minutes while usage stays high.

Each capture includes bounded recent zellij logs, server smaps and status, the server's `ss -xp` rows and peer process details, the user journal for the `--journal-unit` unit, the zellij client list for the session, sampled RSS, and `errors.txt` when a step fails. The tool never reads the server's memory.

- **Logs:** read from `/tmp/zellij-<uid>/zellij-log` with `O_NOFOLLOW` on every path component; only regular files are read.
- **User commands:** run as the configured user through `runuser` under `timeout`, because the watchdog holds no `CAP_KILL`.
- **Timeouts:** a timed-out command's process group gets one SIGKILL while its leader is unreaped, and the command settles within a second even if an escaped process holds its output.

The file-descriptor log, `setsid`, and `/proc`-based process-group death tests run only on Linux.
