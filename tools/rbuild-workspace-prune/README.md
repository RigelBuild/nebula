# rbuild-workspace-prune

Prune idle workspace trees. Repeat `--root` for each root. A bare root selects the existing seat/workspace layout. A `DIR=GLOB` root selects directories at the exact level matched by the glob, relative to `DIR`.

```sh
rbuild-workspace-prune \
  --root /home/rbuild/rbuild \
  --root '/home/rbuild/agents=workspaces/*/*' \
  --root '/home/rbuild/agents=rigel/clones/*' \
  --root '/home/rbuild/agents=rigel/fix-6766b-run/*' \
  --root '/home/rbuild/rjc-hook=RigelBuild/*/w[0-9]*'
```

The exact-level patterns leave bare `*.git` caches and the rjc-hook `tools`, `slots`, and `queue` directories untouched. Use `--dry-run` to inspect candidates. `--max-idle` defaults to 24 hours.

Each candidate must have no recently modified entry anywhere in its tree. The tool checks process working directories and open files, stages each candidate by renaming it, and scans processes again before deletion. It then rechecks the staged tree for recent changes. Staged leftovers are also rescanned and rechecked for idleness. The second process scan matches the staged name as a path component, including when a parent moves outside the root; duplicate staged names can therefore keep an otherwise idle candidate. A process can be missed during or after the last scan, and renaming the staged directory itself defeats detection. If the original name is recreated before a restore, the staged copy is kept and the restore returns an error.

## Trees under `rbuild/`

rbuild takes a slot before it creates or fills the slot's folder, so a process scan alone can miss a live run. For a tree under `rbuild/`, a real run does its first folder and Git checks without a lock. Then it takes rbuild's `rbuild/.locks/queue.lock`. It never creates the lock or `.locks`; if either is missing, the tree is skipped.

Only these run under the lock:

- a check that the locked file is still the file at that path; if it was replaced or removed, the tree is skipped;
- the held-slot check;
- one rename: a candidate to its staged name, or a leftover to its approved name.

The tool waits up to 30 seconds to get the lock, then skips the tree. Under the lock, the held-slot check lists folders no deeper than `<lane>/<repo>/sN`; if that listing passes 30 seconds, the tree is kept. The identity check and the rename are single filesystem operations with no time limit of their own.

A tree is kept when:

- `.locks/slot-N` or `.locks/slot-N.reclaim` exists and the tree is an `sN` folder, is inside one or contains one;
- it holds a `.rbuild-keep` file anywhere;
- a mount is inside it;
- a clone under `rbuild/` borrows its Git objects through `objects/info/alternates`;
- any process, idle-age, Git or unsaved-work check fails.

The checks after the rename run without the lock, so a new build can create a folder at the original path meanwhile. The tool never overwrites it. If a check then says to put the old tree back, the old tree stays under its staged name and the run returns an error.

A dry run takes no lock, changes nothing and reports these skips. To keep a folder, create an empty `.rbuild-keep` file in it. Borrowers are only searched for under `rbuild/`, as deep as `<lane>/<repo>/sN`.

## Leftover names

- `.prune-<name>-<pid>` is staged: checks were not finished. A later run repeats every check.
- `.prune-delete-<name>-<pid>.approved` passed every check under `rbuild/`. A later real run finishes deleting it without the Git and idle checks, unless a process uses it or a mount is inside it. A dry run only lists it.

Busy or non-idle candidates are restored; restoration works only on Linux.
If both names are busy, the staged copy stays and no error is returned.
A kept staged copy can be deleted by a later run once it is idle.

Jujutsu trees are always kept. Git trees are kept when they are dirty, have local tags or a stash, have no remote refs, contain unpushed commits, have a rebase, `git am` or merge autostash in progress, use reftable ref storage, make `git status` print a warning, or have another or incomplete worktree registration. Git must be on `PATH`.

An rbuild candidate may contain slots named `s` followed by digits. A slot is pruned only if it has the expected clean two-commit rbuild history and no extra refs or remotes. Slots under `rjc-hook` are always kept. Configure `--patch-dir` to save each slot's full binary patch before the candidate is deleted; without it, candidates containing slots are kept. The directory must already exist, be absolute, contain no symlink components, have no group or world permissions, and be outside every prune root. All roots are checked before pruning starts.

Each patch is limited to 64 MiB and the patch directory to 2 GiB. Recognized patches older than 30 days are expired before saving. If inspection, patch generation, expiry or saving fails, the candidate is kept. A dry run reports patch sizes without saving or expiring patches. Saved patches include the original slot path and revision. Protect the patch directory: patches can contain workspace changes.
A process in another mount namespace can be missed.

`--home` selects the fleet home layout instead of `--root`. A home tree whose
idle walk exceeds its depth or time bound is kept. Repeat `--keep-home NAME`
to preserve additional top-level names; names starting with `.prune-` are
refused. Top-level staged leftovers matching a kept name are also kept. Keeping a
container such as `work` still prunes its idle children. Symlinked containers
and `.cache` are skipped and reported. Keeping a symlink does not protect its
target.
