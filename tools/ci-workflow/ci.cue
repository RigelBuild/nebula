// .github/workflows/ci.yaml is rendered from this file by tools/ci-workflow.
// Regenerate with `go run . -out ../../.github/workflows/ci.yaml`; never hand-edit ci.yaml.

#Permissions: close({[string]: string})

#Env: close({
	#comment?: string
	[string]:  string
})

#Step: close({
	#comment?:            string
	name:                 string
	id?:                  string
	"if"?:                string
	"continue-on-error"?: bool
	"timeout-minutes"?:   int
	uses?:                string
	with?: {[string]: _}
	env?: #Env
	run?: string
})

#Matrix: {
	include: [
		{system: "x86_64-linux", runner: "ubuntu-latest"},
		{system: "aarch64-linux", runner: "ubuntu-24.04-arm"},
		{system: "aarch64-darwin", runner: "macos-latest"},
	]
}

#Queue: "single" | "max"

#Concurrency: close({
	group: string
	"cancel-in-progress"?: bool
	queue?: #Queue
}) & ({
	queue: "max"
	"cancel-in-progress"?: false
} | {
	queue?: "single"
	"cancel-in-progress"?: bool
})

#Job: close({
	#comment?:    string
	name:         string
	needs?:       string
	"if"?:        string
	environment?: string
	"runs-on":    string
	strategy?: close({
		"fail-fast"?: bool
		matrix:       #Matrix
	})
	permissions: #Permissions
	outputs?: {[string]: _}
	env?: #Env
	concurrency?: #Concurrency
	steps: [...#Step]
})

#Workflow: close({
	name: string
	on: close({
		pull_request?:        null
		pull_request_target?: null
		push?: close({branches: [...string]})
	})
	permissions: #Permissions
	jobs: [string]: #Job
})

workflow: #Workflow & {
	name: "CI"
	on: {
		pull_request: null
		push: branches: ["main"]
	}
	permissions: {}
	jobs: {
		ci: #Job & {
			concurrency: {
				group:                "${{ github.workflow }}-${{ github.event.pull_request.number }}-${{ matrix.system }}"
				"cancel-in-progress": true
			}
			name:        "CI (${{ matrix.system }})"
			"if":        "github.event_name == 'pull_request' &&\ngithub.event.pull_request.head.repo.full_name == github.repository"
			environment: "ci"
			"runs-on":   "${{ matrix.runner }}"
			strategy: {
				"fail-fast": false
				matrix:      #Matrix
			}
			permissions: {contents: "read", "id-token": "write"}
			env: {
				#comment:              "Repository variables. An unset variable leaves its setting empty."
				NIX_CACHE_SUBSTITUTER: "${{ vars.NIX_CACHE_SUBSTITUTER }}"
				NIX_CACHE_PUBLIC_KEY:  "${{ vars.NIX_CACHE_PUBLIC_KEY }}"
			}
			steps: [
				{
					name: "Check out approved source"
					uses: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"
					with: {
						ref:           "${{ github.sha }}"
						"fetch-depth": 0
					}
				},
				{
					name: "Install Nix"
					uses: "cachix/install-nix-action@3dc140bfc76c49fbd4dd958429132e3746bcb086"
					with: extra_nix_config: """
						extra-substituters = ${{ env.NIX_CACHE_SUBSTITUTER }} https://devenv.cachix.org?priority=40
						extra-trusted-public-keys = cache.nixos.org-1:6NCHdD59X431o0gWypbMrAURkbJ16ZPMQFGspcDShjY= ${{ env.NIX_CACHE_PUBLIC_KEY }} devenv.cachix.org-1:w1cLUi8dv3hnoSPGAuibQv+f9TZLr6cv/Hm9XgU50cw=
						connect-timeout = 5
						fallback = true

						"""
				},
				{
					name: "Set up Go"
					uses: "actions/setup-go@b7ad1dad31e06c5925ef5d2fc7ad053ef454303e"
					with: {
						"go-version": "1.27.5"
						"cache-dependency-path": {
							#comment: "This repository has no root go.mod."
							"""
							tools/**/go.sum
							forks/**/go.sum

							"""
						}
						cache: true
					}
				},
				{
					name: "Wait for published releases"
					env: GH_TOKEN: "${{ github.token }}"
					run: "go -C tools/cd run . wait-releases -repo ../.."
				},
				{
					name: "Set up Bun"
					uses: "oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6"
					with: "bun-version": "1.4.4"
				},
				{
					name: "Cache Rust builds"
					uses: "Swatinem/rust-cache@d1527c8f67ef9af357290475d4af4b0fab8f12e0"
					with: {
						"shared-key": "${{ matrix.system }}"
						workspaces: """
 							. -> target
 							tools/jj-hooks -> target
 							forks/devenv -> target

 							"""
					}
				},
				{
					name: "Cache Bun downloads"
					uses: "actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9"
					with: {
						path: "~/.cache/bun"
						key:  "bun-${{ runner.os }}-${{ runner.arch }}-${{ hashFiles('**/bun.lock') }}-${{ github.event.pull_request.head.ref || github.ref_name }}"
						"restore-keys": """
 							bun-${{ runner.os }}-${{ runner.arch }}-${{ hashFiles('**/bun.lock') }}-
 							bun-${{ runner.os }}-${{ runner.arch }}-

 							"""
					}
				},
				{
					#comment: "Without TS_OIDC_CLIENT_ID this step cannot authenticate; Nix falls back to public caches (fallback = true)."
					name:     "Connect to shared tailnet caches"
					"if":     "vars.TS_OIDC_CLIENT_ID != ''"
					uses:     "tailscale/github-action@064b10558093f38325e838ddea35486bdc6b1d5c"
					with: {
						"oauth-client-id": "${{ vars.TS_OIDC_CLIENT_ID }}"
						audience:          "api.tailscale.com/${{ vars.TS_OIDC_CLIENT_ID }}"
						tags:              "tag:gha-nebula"
					}
				},
				{
					name: "Warn when tailnet cache auth is unavailable"
					"if": "vars.TS_OIDC_CLIENT_ID == ''"
					run:  #"echo "::warning::TS_OIDC_CLIENT_ID is unset; running without the tailnet caches""#
				},
				{
					#comment:            "With max-jobs = 0 Nix downloads cached inputs and compiles nothing, so a target that\nneeds a build fails here. The build steps below still catch every real error."
					name:                "Fetch cached Nix paths"
					"if":                "vars.TS_OIDC_CLIENT_ID != ''"
					"continue-on-error": true
					run: #"""
						set -uo pipefail
						# No eval cache: a failure recorded here must not be replayed by the build steps.
						fetch() { nix build --no-link --keep-going --max-jobs 0 --option eval-cache false "$@" || echo "$*: some paths need a build"; }
						system="$(nix eval --impure --raw --expr builtins.currentSystem)"
						for output in packages checks; do
						  names="$(nix eval --raw ".#${output}.${system}" --apply 'ps: builtins.concatStringsSep "\n" (builtins.attrNames ps)')"
						  attrs=(); while IFS= read -r a; do attrs+=("$a"); done <<<"$names"
						  fetch "${attrs[@]/#/.#${output}.${system}.}"
						done
						for f in tools/*/component.cue forks/*/component.cue; do
						  grep -q 'kind: *"nix"' "$f" || continue
						  fetch "./$(dirname "$f")#$(sed -n 's/.*attr: *"\([^"]*\)".*/\1/p' "$f" | head -1)"
						done

						"""#
				},
				{
					#comment: "The OMP release build uses Cargo crates from Cargo.lock. Prefetch the locked vendor tree before macOS leaves the tailnet."
					name:     "Prefetch OMP Cargo crates"
					"if":     "runner.os == 'macOS' && vars.TS_OIDC_CLIENT_ID != ''"
					run: #"""
						set -euo pipefail
						system="$(nix eval --impure --raw --expr builtins.currentSystem)"
						nix build --no-link --option eval-cache false "./forks/oh-my-pi#packages.${system}.omp.nativeBuild.cargoVendorDir"

						"""#
				},
				{
					#comment: "Built while DNS still works: go build may need to download modules."
					name:     "Build the DNS wait helper"
					"if":     "runner.os == 'macOS'"
					run:      #"go -C tools/ci-workflow build -o "$RUNNER_TEMP/ci-workflow" ."#
				},
				{
					#comment: "Drops the tailnet cache from Nix first, so later steps never wait on a host they cannot reach."
					name:     "Leave the tailnet"
					"if":     "vars.TS_OIDC_CLIENT_ID != ''"
					run: #"""
						set -euo pipefail
						current="$(nix config show substituters)"
						public=""
						for s in $current; do
						  [ "${s%/}" = "${NIX_CACHE_SUBSTITUTER%/}" ] || public="$public $s"
						done
						echo "NIX_CONFIG=substituters =$public" >> "$GITHUB_ENV"
						# Restore macOS DNS before logout, then verify that the resolver can answer a DNS query for static.crates.io.
						if [ "$RUNNER_OS" = macOS ]; then
						  { networksetup -setdnsservers Ethernet Empty && networksetup -setsearchdomains Ethernet Empty; } ||
						    echo "::warning::could not reset macOS DNS"
						  if ! dns_answers="$(dig +time=5 +tries=1 +short static.crates.io)" || [ -z "$dns_answers" ]; then
						    echo "::warning::macOS DNS lookup for static.crates.io failed after reset"
						  fi
						fi
						sudo -E tailscale logout || echo "::warning::tailscale logout failed; the action's post step retries it"

						"""#
				},
				{
					#comment: "Builds every package so a stale vendorHash or FOD hash fails CI."
					name:     "Build packages"
					run: #"""
						set -euo pipefail
						system="$(nix eval --impure --raw --expr builtins.currentSystem)"
						# Assign first, so set -e fails the step when nix eval fails.
						names="$(nix eval --raw ".#packages.${system}" --apply 'ps: builtins.concatStringsSep "\n" (builtins.attrNames ps)')"
						if [ -z "$names" ]; then echo "no packages found for ${system}" >&2; exit 1; fi
						attrs=(); while IFS= read -r a; do attrs+=("$a"); done <<<"$names"
						nix build --no-link "${attrs[@]/#/.#packages.${system}.}"

						"""#
				},
				{
					name: "Build flake development checks"
					run: #"""
						set -euo pipefail
						system="$(nix eval --impure --raw --expr builtins.currentSystem)"
						nix build --no-link ".#checks.${system}.devenv-module"
						if [ "$system" = "x86_64-linux" ]; then
						  nix build --no-link ".#checks.${system}.go-analysis"
						fi

						"""#
				},
				{
					#comment: "Builds each nix sub-flake the CD batch leg releases, with the same command, so a\nbad hash or a missing system fails here before a release. Reads attr from component.cue."
					name:     "Build release nix sub-flakes"
					id:       "build-release-nix-sub-flakes"
					run: #"""
						set -euo pipefail
						for f in tools/*/component.cue forks/*/component.cue; do
						  grep -q 'kind: *"nix"' "$f" || continue
						  project="$(dirname "$f")"
						  attr="$(sed -n 's/.*attr: *"\([^"]*\)".*/\1/p' "$f" | head -1)"
						  [ -n "$attr" ] || { echo "no attr in $f" >&2; exit 1; }
						  nix build --no-link "./$project#$attr"
						done

						"""#
				},
				{
					#comment: "The job may have just left the tailnet. Moon setup must not start before the system resolver answers again."
					name:     "Wait for DNS"
					id:       "wait-for-dns"
					"if":     "runner.os == 'macOS'"
					run: #"""
						set -euo pipefail
						"$RUNNER_TEMP/ci-workflow" wait-dns

						"""#
				},
				{
					name: "Set up Moon"
					id:   "set-up-moon"
					run:  "nix develop --command moon --version"
				},
				{
					name:                "Diagnose macOS DNS lookup failures"
					"if":                "runner.os == 'macOS' && failure() && (steps.build-release-nix-sub-flakes.outcome == 'failure' || steps.wait-for-dns.outcome == 'failure' || steps.set-up-moon.outcome == 'failure')"
					"continue-on-error": true
					"timeout-minutes":   3
					run: #"""
						if [ "${RUNNER_OS:-}" != "macOS" ]; then
						  exit 0
						fi
						echo "UTC timestamp: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
						probe() {
						  label=$1
						  seconds=$2
						  shift 2
						  echo "--- $label (timeout ${seconds}s) ---"
						  if output="$(perl -e 'alarm shift; exec @ARGV' "$seconds" "$@" 2>&1)"; then
						    if [ -n "$output" ]; then echo "$output"; else echo "::warning::macOS DNS diagnostic returned no output: $label"; fi
						  else
						    status=$?
						    [ -z "$output" ] || echo "$output"
						    echo "::warning::macOS DNS diagnostic failed or timed out: $label (exit $status)"
						  fi
						}
						probe "scutil --dns" 10 scutil --dns
						probe "dig via default resolver: static.crates.io" 10 dig +time=5 +tries=1 +short static.crates.io
						probe "dig via 1.1.1.1: static.crates.io" 10 dig +time=5 +tries=1 +short @1.1.1.1 static.crates.io
						probe "HTTPS headers: static.crates.io" 15 curl -sSI --max-time 10 https://static.crates.io
						probe "dig via default resolver: cache.nixos.org" 10 dig +time=5 +tries=1 +short cache.nixos.org
						probe "dig via default resolver: cyberelk.net" 10 dig +time=5 +tries=1 +short cyberelk.net

						"""#
				},
				{
					#comment: "Ubuntu 24.04 runners block unprivileged user namespaces via AppArmor; the seat's\nreused-pid cell needs one to own ns_last_pid."
					name:     "Allow unprivileged user namespaces"
					"if":     "runner.os == 'Linux'"
					run:      "sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0"
				},
				{
					name: "Run affected projects"
					env: {
						#comment:         "The job has left the tailnet by now. Pull request jobs can read the remote cache\nbut not write to it, and recent runs got no hits."
						MOON_REMOTE_HOST: ""
					}
					run: #"""
						mkdir -p ~/.moon
						git remote add origin "https://github.com/${GITHUB_REPOSITORY}.git" || true
						git fetch origin main
						nix develop --command moon ci --base origin/main

						"""#
				},
			]
		}
		external: #Job & {
			concurrency: {
				group:                "${{ github.workflow }}-${{ github.event.pull_request.number }}-${{ matrix.system }}"
				"cancel-in-progress": true
			}
			name:        "CI (${{ matrix.system }})"
			"if":        "github.event_name == 'pull_request' &&\ngithub.event.pull_request.head.repo.full_name != github.repository"
			environment: "external"
			"runs-on":   "${{ matrix.runner }}"
			strategy: {
				"fail-fast": false
				matrix:      #Matrix
			}
			permissions: {contents: "read"}
			steps: [
				{
					name: "Check out approved source"
					uses: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"
					with: {
						ref:                   "${{ github.sha }}"
						"persist-credentials": false
						"fetch-depth":         0
					}
				},
				{
					name: "Install Nix"
					uses: "cachix/install-nix-action@3dc140bfc76c49fbd4dd958429132e3746bcb086"
					with: extra_nix_config: """
						connect-timeout = 5
						fallback = true

						"""
				},
				{
					name: "Set up Go"
					uses: "actions/setup-go@b7ad1dad31e06c5925ef5d2fc7ad053ef454303e"
					with: {
						"go-version": "1.27.5"
						cache:        false
					}
				},
				{
					name: "Wait for published releases"
					env: GH_TOKEN: "${{ github.token }}"
					run: "go -C tools/cd run . wait-releases -repo ../.."
				},
				{
					name: "Build flake development checks"
					run: #"""
						set -euo pipefail
						system="$(nix eval --impure --raw --expr builtins.currentSystem)"
						nix build --no-link ".#checks.${system}.devenv-module"
						if [ "$system" = "x86_64-linux" ]; then
						  nix build --no-link ".#checks.${system}.go-analysis"
						fi

						"""#
				},
				{
					name: "Set up Bun"
					uses: "oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6"
					with: {
						"bun-version": "1.4.4"
						"no-cache":    true
					}
				},
				{
					name: "Set up Moon"
					run:  "nix develop --command moon --version"
				},
				{
					#comment: "Ubuntu 24.04 runners block unprivileged user namespaces via AppArmor; the seat's\nreused-pid cell needs one to own ns_last_pid."
					name:     "Allow unprivileged user namespaces"
					"if":     "runner.os == 'Linux'"
					run:      "sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0"
				},
				{
					name: "Run affected projects"
					env: {
						#comment:         "Fork code never reaches the shared Moon remote cache."
						MOON_REMOTE_HOST: ""
					}
					run: #"""
						mkdir -p ~/.moon
						git remote add origin "https://github.com/${GITHUB_REPOSITORY}.git" || true
						git fetch origin main
						nix develop --command moon ci --base origin/main

						"""#
				},
			]
		}
		main: #Job & {
			concurrency: {
				group:                "${{ github.workflow }}-${{ github.run_id }}-${{ matrix.system }}"
				"cancel-in-progress": false
				queue:                "max"
			}
			name:        "CI (${{ matrix.system }})"
			"if":        "github.event_name == 'push' && github.ref == 'refs/heads/main'"
			environment: "main"
			"runs-on":   "${{ matrix.runner }}"
			strategy: {
				"fail-fast": false
				matrix:      #Matrix
			}
			permissions: {contents: "read", "id-token": "write"}
			env: {
				#comment:                        "Repository variables. An unset variable leaves its setting empty."
				NIX_CACHE_SUBSTITUTER:           "${{ vars.NIX_CACHE_SUBSTITUTER }}"
				NIX_CACHE_PUBLIC_KEY:            "${{ vars.NIX_CACHE_PUBLIC_KEY }}"
				MOON_REMOTE_HOST:                "${{ vars.TS_OIDC_CLIENT_ID != '' && vars.MOON_REMOTE_CACHE_HOST || '' }}"
				MOON_REMOTE_CACHE_INSTANCE_NAME: "${{ vars.MOON_REMOTE_CACHE_INSTANCE_NAME }}"
			}
			steps: [
				{
					name: "Check out approved source"
					uses: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"
					with: {
						ref:           "${{ github.sha }}"
						"fetch-depth": 0
					}
				},
				{
					name: "Install Nix"
					uses: "cachix/install-nix-action@3dc140bfc76c49fbd4dd958429132e3746bcb086"
					with: extra_nix_config: """
						extra-substituters = ${{ env.NIX_CACHE_SUBSTITUTER }} https://devenv.cachix.org?priority=40
						extra-trusted-public-keys = cache.nixos.org-1:6NCHdD59X431o0gWypbMrAURkbJ16ZPMQFGspcDShjY= ${{ env.NIX_CACHE_PUBLIC_KEY }} devenv.cachix.org-1:w1cLUi8dv3hnoSPGAuibQv+f9TZLr6cv/Hm9XgU50cw=
						connect-timeout = 5
						fallback = true

						"""
				},
				{
					name: "Set up Go"
					uses: "actions/setup-go@b7ad1dad31e06c5925ef5d2fc7ad053ef454303e"
					with: {
						"go-version": "1.27.5"
						"cache-dependency-path": """
							tools/**/go.sum
							forks/**/go.sum

							"""
						cache: true
					}
				},
				{
					name: "Wait for published releases"
					env: GH_TOKEN: "${{ github.token }}"
					run: "go -C tools/cd run . wait-releases -repo ../.."
				},
				{
					name: "Set up Bun"
					uses: "oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6"
					with: "bun-version": "1.4.4"
				},
				{
					name: "Cache Rust builds"
					uses: "Swatinem/rust-cache@d1527c8f67ef9af357290475d4af4b0fab8f12e0"
					with: {
						"shared-key": "${{ matrix.system }}"
						workspaces: """
							. -> target
							tools/jj-hooks -> target
							forks/devenv -> target

							"""
					}
				},
				{
					name: "Cache Bun downloads"
					uses: "actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9"
					with: {
						path: "~/.cache/bun"
						key:  "bun-${{ runner.os }}-${{ runner.arch }}-${{ hashFiles('**/bun.lock') }}-${{ github.event.pull_request.head.ref || github.ref_name }}"
						"restore-keys": """
							bun-${{ runner.os }}-${{ runner.arch }}-${{ hashFiles('**/bun.lock') }}-
							bun-${{ runner.os }}-${{ runner.arch }}-

							"""
					}
				},
				{
					#comment: "Without TS_OIDC_CLIENT_ID this step cannot authenticate; Nix falls back to public caches (fallback = true)."
					name:     "Connect to shared tailnet caches"
					"if":     "vars.TS_OIDC_CLIENT_ID != ''"
					uses:     "tailscale/github-action@064b10558093f38325e838ddea35486bdc6b1d5c"
					with: {
						"oauth-client-id": "${{ vars.TS_OIDC_CLIENT_ID }}"
						audience:          "api.tailscale.com/${{ vars.TS_OIDC_CLIENT_ID }}"
						tags:              "tag:gha-nebula"
					}
				},
				{
					name: "Warn when tailnet cache auth is unavailable"
					"if": "vars.TS_OIDC_CLIENT_ID == ''"
					run:  #"echo "::warning::TS_OIDC_CLIENT_ID is unset; running without the tailnet caches""#
				},
				{
					#comment: "Builds every package so a stale vendorHash or FOD hash fails CI."
					name:     "Build packages"
					run: #"""
						set -euo pipefail
						system="$(nix eval --impure --raw --expr builtins.currentSystem)"
						# Assign first, so set -e fails the step when nix eval fails.
						names="$(nix eval --raw ".#packages.${system}" --apply 'ps: builtins.concatStringsSep "\n" (builtins.attrNames ps)')"
						if [ -z "$names" ]; then echo "no packages found for ${system}" >&2; exit 1; fi
						attrs=(); while IFS= read -r a; do attrs+=("$a"); done <<<"$names"
						nix build --no-link "${attrs[@]/#/.#packages.${system}.}"

						"""#
				},
				{
					name: "Build flake development checks"
					run: #"""
						set -euo pipefail
						system="$(nix eval --impure --raw --expr builtins.currentSystem)"
						nix build --no-link ".#checks.${system}.devenv-module"
						if [ "$system" = "x86_64-linux" ]; then
						  nix build --no-link ".#checks.${system}.go-analysis"
						fi

						"""#
				},
				{
					name: "Set up Moon"
					run:  "nix develop --command moon --version"
				},
				{
					#comment: "Ubuntu 24.04 runners block unprivileged user namespaces via AppArmor; the seat's\nreused-pid cell needs one to own ns_last_pid."
					name:     "Allow unprivileged user namespaces"
					"if":     "runner.os == 'Linux'"
					run:      "sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0"
				},
				{
					name: "Run affected projects"
					env: {
						MOON_CACHE_BASIC: "${{ secrets.MOON_CACHE_BASIC }}"
						MOON_PUSH_BEFORE: "${{ github.event.before }}"
					}
					run: #"""
						set -euo pipefail
						if [ -n "${MOON_REMOTE_HOST:-}" ]; then test -n "${MOON_CACHE_BASIC:-}" || { echo '::error::missing secret'; exit 1; }; fi
						mkdir -p ~/.moon
						head="$(git rev-parse --verify 'HEAD^{commit}')"
						base=
						if [[ -n "$MOON_PUSH_BEFORE" && ! "$MOON_PUSH_BEFORE" =~ ^0+$ ]] &&
						   base="$(git rev-parse --verify "${MOON_PUSH_BEFORE}^{commit}" 2>/dev/null)" &&
						   git merge-base --is-ancestor "$base" "$head"; then
						  echo "Using push-before commit as Moon base: $base"
						else
						  if ! base="$(git rev-parse --verify 'HEAD^1^{commit}' 2>/dev/null)"; then
						    echo '::error::Cannot resolve Moon base: push-before is empty, all-zero, missing, or not an ancestor, and HEAD^1 is unavailable'
						    exit 1
						  fi
						  echo "Using first parent as Moon base: $base"
						fi
						MOON_BASE="$base" MOON_HEAD="$head" nix develop --command moon ci

						"""#
				},
			]
		}
		"ref-gate": #Job & {
			name:      "ref-gate"
			"if":      "github.event_name == 'pull_request' ||\n(github.event_name == 'push' && github.ref == 'refs/heads/main')"
			"runs-on": "ubuntu-latest"
			permissions: {contents: "read"}
			steps: [
				{
					name: "Check out approved source"
					uses: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"
					with: {
						ref:                   "${{ github.sha }}"
						"fetch-depth":         1
						"persist-credentials": false
					}
				},
				{
					name: "Set up Go"
					uses: "actions/setup-go@b7ad1dad31e06c5925ef5d2fc7ad053ef454303e"
					with: {
						"go-version": "1.27.5"
						cache:        false
					}
				},
				{
					name: "Run ref-gate over the tree"
					env: CGO_ENABLED: "0"
					run: "go -C tools/ref-gate run . --config ref-gate.config.json"
				},
			]
		}
		"fork-conflict-markers": #Job & {
			name:      "fork-conflict-markers"
			"if":      "github.event_name == 'pull_request' ||\n(github.event_name == 'push' && github.ref == 'refs/heads/main')"
			"runs-on": "ubuntu-latest"
			permissions: {contents: "read"}
			steps: [
				{
					name: "Check out approved source"
					uses: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"
					with: {
						ref:                   "${{ github.sha }}"
						"fetch-depth":         1
						"persist-credentials": false
					}
				},
				{
					#comment: "Reads tracked files only and runs no code from the tree.\n--text keeps .gitattributes from hiding a file by marking it binary."
					name: "Reject committed conflict markers under forks"
					run: #"""
						set -euo pipefail
						# This test embeds conflict markers as fixture data.
						fixture=':(exclude)forks/hermes-agent/tests/test_audit_old_updater_imports.py'
						# The post uses conflict-marker lines as an example.
						blog=':(exclude)forks/devenv/docs/src/content/docs/blog/2026/10/28/keep-the-changelog-avoid-the-conflicts.mdx'
						# This docstring underlines a seven-letter heading with =======.
						heading=':(exclude)forks/hermes-agent/tests/tools/test_mcp_oauth_metadata.py'
						# git grep exits 0 on a match, 1 on no match, and higher on an error.
						sides=0
						git grep --cached --text -nE '^(<{7}|>{7}) ' -- forks "$fixture" "$blog" || sides=$?
						separators=0
						git grep --cached --text -nE '^={7}[[:space:]]*$' -- forks "$fixture" "$blog" "$heading" || separators=$?
						if [ "$sides" -ne 1 ] || [ "$separators" -ne 1 ]; then
						  echo "::error::conflict markers found under forks/, or the scan failed (git grep exits: $sides, $separators)"
						  exit 1
						fi

						"""#
				},
			]
		}
		"cotal-changes": #Job & {
			name:      "Cotal changes"
			"if":      "github.event_name == 'pull_request'"
			"runs-on": "ubuntu-latest"
			permissions: {contents: "read"}
			outputs: run: "${{ steps.changes.outputs.run }}"
			steps: [
				{
					name: "Check out approved source"
					uses: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"
					with: {
						ref:                   "${{ github.sha }}"
						"fetch-depth":         0
						"persist-credentials": false
					}
				},
				{
					name: "Find changed Cotal paths"
					id:   "changes"
					env: BASE_SHA: "${{ github.event.pull_request.base.sha }}"
					run: #"""
						set -euo pipefail
						changed="$(git diff --name-only "$BASE_SHA" HEAD)"
						run=false
						if grep -Eq '^(forks/cotal/|tools/cotal-workflow/|\.github/workflows/(cotal\.yaml|cotal-workspace-native\.yaml)$)' <<<"$changed"; then
						  run=true
						fi
						echo "run=$run" >> "$GITHUB_OUTPUT"

						"""#
				},
			]
		}
		"cotal-generated": #Job & {
			name:      "Cotal generated workflows are current"
			needs:     "cotal-changes"
			"if":      "needs.cotal-changes.outputs.run == 'true'"
			"runs-on": "ubuntu-latest"
			permissions: {contents: "read"}
			steps: [
				{
					name: "Check out approved source"
					uses: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"
					with: {
						ref:                   "${{ github.sha }}"
						"fetch-depth":         1
						"persist-credentials": false
					}
				},
				{
					name: "Set up Go"
					uses: "actions/setup-go@b7ad1dad31e06c5925ef5d2fc7ad053ef454303e"
					with: {
						"go-version": "1.27.5"
						cache:        false
					}
				},
				{
					name: "Regenerate and compare the root Cotal workflows"
					env: CGO_ENABLED: "0"
					run: #"""
						set -euo pipefail
						go -C tools/cotal-workflow run .
						git diff --exit-code -- .github/workflows/cotal.yaml .github/workflows/cotal-workspace-native.yaml

						"""#
				},
			]
		}
	}
}
