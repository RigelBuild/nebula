# Nebula

Nebula is the public monorepo for Rigel forks and tools.
Forks live under `forks/` and first-party tools under `tools/`.

## Development

Enter the Nix development shell with `nix develop`. It provides Go, Bun, Moon,
rumdl, and Biome. Moon registers each tool project from its own `moon.yml`.
Fork project manifests live inside each fork tree at `forks/<name>/moon.yml`
and are registered by the `forks/*/moon.yml` glob in `.moon/workspace.yml`.

The flake exports `packages.<system>.rumdl`, `packages.<system>.biome`, and
`packages.<system>.rumdl-base-config`. Import `devenvModules.default` to add
rumdl and Biome to PATH and set `RUMDL_BASE_CONFIG` to the shared config file.
The opt-in `devenvModules.go` module adds the Go analysis tools and shared Go
commands, including `code-shape-gate`. Set `meissa.go.toolchain` to the Go
package used by the project; the analyzers are rebuilt with that toolchain.
The reusable `lib.goAnalysis` function takes `{ pkgs, goToolchain }` and returns
the four analyzer packages.

The exported `code-shape-gate` rejects Biome versions other than 2.6.8 when the
gate runs. Keep Nebula's `nixpkgs` input on a revision that provides this
version.

```nix
{ inputs, pkgs, ... }:
{
  imports = [ inputs.nebula.devenvModules.default inputs.nebula.devenvModules.go ];
  meissa.go.toolchain = pkgs.go;
}
```

## CI

GitHub Actions runs advisory, affected-project CI on Linux x86_64, Linux ARM64,
and Apple Silicon macOS. Same-repository pull requests use the `ci` environment.
Fork pull requests run on `pull_request` with a read-only token and no secrets.
The repository's fork approval setting requires a maintainer to approve
workflow runs from outside contributors. Because the workflow file comes from
the pull request, the `external` environment is not a security gate.

CI reads four repository variables: `NIX_CACHE_SUBSTITUTER`,
`NIX_CACHE_PUBLIC_KEY`, `MOON_REMOTE_CACHE_HOST`, and
`MOON_REMOTE_CACHE_INSTANCE_NAME`. An unset variable leaves its setting empty.

The `ref-gate` job scans every tracked file with `tools/ref-gate` and fails on
a hit. Its allowlist is `tools/ref-gate/ref-gate.config.json`.

## Layout

- `.github/workflows/ci.yaml` — advisory affected-project CI.
- `forks/<name>/` — imported upstream source; style gates exclude this tree.
- `forks/<name>/moon.yml`, `forks/<name>/upstream.json`, and
  `forks/<name>/component.cue` — nebula-owned project manifest, sync record,
  and release component inside each fork tree; `fork-sync export` leaves them
  out of upstream patches.
- `tools/<name>/` — first-party public tools, each with its own `moon.yml`.

## Fork-owned manifest fields

A fork's `upstream.json` can list top-level JSON fields that the fork owns:
`"keep": {"packages/a/package.json": ["name", "version"]}`. `fork-sync` ignores
upstream changes to those fields, so the fork's values stay. Other changes to
the file still merge.
