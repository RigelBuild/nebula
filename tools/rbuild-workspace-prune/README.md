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

Each candidate must have no recently modified entry anywhere in its tree. The tool checks process working directories and open files, stages each candidate by renaming it, and scans processes again before deletion. It then rechecks the staged tree for recent changes. Staged leftovers are also rescanned and rechecked for idleness. The second process scan matches the staged name as a path component, including when a parent moves outside the root; duplicate staged names can therefore keep an otherwise idle candidate. A process can be missed during or after the last scan, and renaming the staged directory itself defeats detection. If the original name is recreated before a restore, the staged copy is kept and the restore returns an error. A held slot lock does not block pruning; a run that has acquired a slot but has not yet opened or entered an idle tree is not visible to the process scan.

Busy or non-idle candidates are restored; restoration works only on Linux.
If both names are busy, the staged copy stays and no error is returned.
A kept staged copy can be deleted by a later run once it is idle.
A process in another mount namespace can be missed.

`--home` selects the fleet home layout instead of `--root`. A home tree whose
idle walk exceeds its depth or time bound is kept. Repeat `--keep-home NAME`
to preserve additional top-level names; names starting with `.prune-` are
refused. Top-level staged leftovers matching a kept name are also kept. Keeping a
container such as `work` still prunes its idle children. Symlinked containers
and `.cache` are skipped and reported. Keeping a symlink does not protect its
target.
