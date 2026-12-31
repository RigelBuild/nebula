# fork-sync

The `fork-sync` command imports upstream fork trees into `forks/`, syncs recorded upstream commits into one `sync/<name>` branch and pull request, and exports nebula commit ranges to outbox branches.

## Commands

```sh
go run . import --name jj-vine --fork RigelBuild/jj-vine --ref rigel-release \
  --upstream https://codeberg.org/abrenneke/jj-vine.git --upstream-branch main

go run . sync --name jj-vine --dry-run
go run . sync --all
go run . export --name jj-vine --range <start>..<end> --topic <topic>
```

For a fork without a shared Git history, pass the upstream base explicitly with `--base <sha>`. Sync reads `GITHUB_TOKEN` for pull requests. Sync and export push through the Git credential helper configured in the environment. `GITHUB_REPOSITORY` and `GITHUB_API_URL` select the GitHub repository and API.

Each `upstream.json` `repo`, the `--upstream` value and the `--fork` URL must start with `https://`, `ssh://` or `git@`. A `RigelBuild/<repo>` fork maps to `https://` first. Any other value is refused before Git runs, so a value that starts with `-` cannot be read as a Git option. `--outbox` must not start with `-`.

Both a dry-run and a sync with no upstream changes print one plan line per fork. A no-op says the fork is up to date; an update dry-run reports the sync branch, upstream commit count, and commit range.

Sync does a three-way merge of the recorded upstream tree, the upstream tip and `forks/<name>`. A content conflict is committed with conflict markers. A file that the fork deleted stays deleted when upstream changes it, and the pull request body lists those paths, up to a size limit. Both cases add the `conflict` label. Gitlinks are skipped. Any other Git failure stops the sync before the push.

When a sync pull request is open, the next sync builds on its branch and merges from the upstream commit that branch records. The title and body still cover the whole range from `main`. Sync adds the `conflict` label when the merge conflicts, or when a fork file has more conflict marker lines than the same file on `main` and at the upstream tip. If neither holds but the whole range from `main` conflicts, sync leaves the label as it is, and a reviewer removes it once the conflict is settled. Otherwise sync removes the label.

When the open pull request's branch already records the upstream tip, sync leaves the branch and pull request untouched unless the branch conflicts with `main`. On a conflict, sync rebuilds the branch from `main` plus the upstream tip. `sync --refresh`, or the `refresh` input of a manual workflow run, rebuilds it even without a conflict, and also when the upstream tip has moved.

When `main` already records the upstream tip, sync creates no branch or pull request. An open sync pull request then has nothing left to sync. Sync leaves it untouched unless its branch conflicts with `main` or a refresh is requested. In those two cases sync resets the branch to `main` without editing the pull request, which leaves it with no changes.

Sync never rewrites a branch that holds someone else's work. Sync's own commits have `mintaka <mintaka@rigel.build>` as author and committer, exactly one parent, and the subject `sync(<name>): <old>..<new>` with two 8-character commit hashes. If any other commit is on `sync/<name>` and not on `main`, sync prints the commit and a GitHub Actions warning, leaves the branch and pull request unchanged and succeeds, even with `--refresh`. Syncing resumes once those commits are on `main` or the branch is deleted.

`.github/workflows/fork-sync.yaml` runs `sync --name <fork>` hourly, one job per `forks/<name>/upstream.json`, and on `workflow_dispatch` with an optional fork name. Each job mints a `rigelbuild-automation` App token and passes it as `GITHUB_TOKEN`, so the pull requests start CI. Each sync job fails while `vars.AUTOMATION_APP_CLIENT_ID` or `secrets.AUTOMATION_APP_PRIVATE_KEY` is unset in the `main` environment, so a missing App cannot pass as a sync. The `export` command works. Only its scheduled run is not wired yet; it is planned for a later pull request. Export reads the outbox URL from `--outbox` and pushes the `upstream/<topic>` branch there; without it, export uses `RigelBuild/<name>`.
