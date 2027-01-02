# rigel-backup-sync

Keeps a local bare repo as a fast-forward-only mirror of the upstream `main` branch. A user timer runs it every minute, so the mirror trails by at most one interval.

The tool fetches upstream `main` over HTTPS or SSH, then updates the local bare repo only when the fetched commit is a descendant of local `main`. Divergence makes the run fail and leaves local `main` unchanged. A local mirror with no commits is initialized from upstream; an up-to-date mirror is a clean no-op.

## Configuration

The tool has no defaults. These are always required:

| Variable | Value |
| --- | --- |
| `RIGEL_BACKUP_MIRROR` | Path to the local bare mirror repository. |
| `RIGEL_BACKUP_UPSTREAM` | Git URL of the upstream repository. |

Set exactly one login. Neither, both, or half of the SSH pair exits 2.

### HTTPS token

| Variable | Value |
| --- | --- |
| `RIGEL_BACKUP_TOKEN_FILE` | Path to a file that holds exactly one access token. Trailing newlines are ignored; other whitespace and control characters are refused. |

The token file must not be accessible by group or others (use mode `0400` or `0600`), or the run fails.

The upstream must be an `https://` URL without user info, query, fragment or `=`, for example `https://rigel.example.com/git/<codebase_id>`.

The token is read on each run. Git gets it as the HTTP Basic password, with the username `rigel`, from a credential helper that reads the tool's child environment. It is never put in arguments or Git config. Configured credential helpers, prompts and hooks are ignored for the fetch, and redirects are not followed.

### SSH key

| Variable | Value |
| --- | --- |
| `RIGEL_BACKUP_KEY_FILE` | Path to a read-only SSH deploy key for the upstream repository. |
| `RIGEL_BACKUP_KNOWN_HOSTS` | Path to a known-hosts file that pins the upstream host key. |

The upstream is an SSH URL, for example `git@example.com:example/upstream.git`.

The mirror sync never pushes to the upstream.

## Rotation

- **Token:** the file holds exactly one token. Issue a new token for the service account, replace the whole contents of the file that `RIGEL_BACKUP_TOKEN_FILE` names (never append), run the tool once to confirm, then revoke the old token. The next run reads the new file; nothing needs a restart.
- **Deploy key:** replace the deploy key on the upstream repository, write the new private key to the file that `RIGEL_BACKUP_KEY_FILE` names, then run the tool once to confirm.

## Usage

Invoke it without arguments to sync. `rigel-backup-sync --help` shows configuration without starting a sync.
