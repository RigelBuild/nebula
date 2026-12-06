// The nebula CI workflow. .github/workflows/ci.yaml is rendered from this file.
//
// Edit this file, then run `go run . -out ../../.github/workflows/ci.yaml` in
// tools/ci-workflow. The test fails when the checked-in ci.yaml is not the
// render of this file, so a hand edit to ci.yaml fails it.
//
// Rendering rules (render.go):
//   - A string without newlines is a plain scalar. An empty or number-like
//     string ('1.27.4', '0') is single-quoted.
//   - A multi-line string that ends in one newline is a literal block (|).
//     CUE drops the newline before a closing """, so a blank line before the
//     closing """ keeps it.
//   - A multi-line string without a trailing newline is a folded block (>-).
//   - A #comment field becomes comment lines above its mapping's first key,
//     or above its list item's dash.
//   - A list of plain strings is flow style, as in [main].
//   - Top-level keys are separated by one blank line.

#Permissions: close({[string]: string})

#Env: close({
	#comment?: string
	[string]:  string
})

#Step: close({
	#comment?: string
	name:      string
	"if"?:     string
	uses?:     string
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

#Job: close({
	#comment?:    string
	name:         string
	"if"?:        string
	environment?: string
	"runs-on":    string
	strategy?: close({
		"fail-fast"?: bool
		matrix:       #Matrix
	})
	permissions: #Permissions
	env?:        #Env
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
		pull_request:        null
		pull_request_target: null
		push: branches: ["main"]
	}
	permissions: {}
	jobs: {
		ci: #Job & {
			name: "CI (${{ matrix.system }})"
			"if": "github.event_name == 'pull_request' &&\ngithub.event.pull_request.head.repo.full_name == github.repository"
			environment: "ci"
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
						extra-substituters = ${{ env.NIX_CACHE_SUBSTITUTER }} https://devenv.cachix.org
						extra-trusted-public-keys = cache.nixos.org-1:6NCHdD59X431o0gWypbMrAURkbJ16ZPMQFGspcDShjY= ${{ env.NIX_CACHE_PUBLIC_KEY }} devenv.cachix.org-1:w1cLUi8dv3hnoSPGAuibQv+f9TZLr6cv/Hm9XgU50cw=
						connect-timeout = 5
						fallback = true

						"""
				},
				{
					name: "Set up Go"
					uses: "actions/setup-go@b7ad1dad31e06c5925ef5d2fc7ad053ef454303e"
					with: {
						"go-version": "1.27.4"
						cache:        true
					}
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
					name: "Connect to shared tailnet caches"
					"if": "vars.TS_OIDC_CLIENT_ID != ''"
					uses: "tailscale/github-action@064b10558093f38325e838ddea35486bdc6b1d5c"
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
					name: "Build packages"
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
					name: "Build release nix sub-flakes"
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
					name: "Set up Moon"
					run:  "nix develop --command moon --version"
				},
				{
					name: "Run affected projects"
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
			name: "CI (${{ matrix.system }})"
			"if": "github.event_name == 'pull_request_target' &&\ngithub.event.pull_request.head.repo.full_name != github.repository"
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
						ref:                        "${{ github.event.pull_request.head.sha }}"
						"allow-unsafe-pr-checkout": true
						"persist-credentials":      false
						"fetch-depth":              0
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
						"go-version": "1.27.4"
						cache:        false
					}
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
			name: "CI (${{ matrix.system }})"
			"if": "github.event_name == 'push' && github.ref == 'refs/heads/main'"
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
						extra-substituters = ${{ env.NIX_CACHE_SUBSTITUTER }} https://devenv.cachix.org
						extra-trusted-public-keys = cache.nixos.org-1:6NCHdD59X431o0gWypbMrAURkbJ16ZPMQFGspcDShjY= ${{ env.NIX_CACHE_PUBLIC_KEY }} devenv.cachix.org-1:w1cLUi8dv3hnoSPGAuibQv+f9TZLr6cv/Hm9XgU50cw=
						connect-timeout = 5
						fallback = true

						"""
				},
				{
					name: "Set up Go"
					uses: "actions/setup-go@b7ad1dad31e06c5925ef5d2fc7ad053ef454303e"
					with: {
						"go-version": "1.27.4"
						cache:        true
					}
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
					name: "Connect to shared tailnet caches"
					"if": "vars.TS_OIDC_CLIENT_ID != ''"
					uses: "tailscale/github-action@064b10558093f38325e838ddea35486bdc6b1d5c"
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
					name: "Build packages"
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
					name: "Run affected projects"
					env: MOON_CACHE_BASIC: "${{ secrets.MOON_CACHE_BASIC }}"
					run: #"""
						mkdir -p ~/.moon
						if [ -n "$MOON_REMOTE_HOST" ]; then test -n "$MOON_CACHE_BASIC" || { echo '::error::missing secret'; exit 1; }; fi
						git remote add origin "https://github.com/${GITHUB_REPOSITORY}.git" || true
						git fetch origin main
						nix develop --command moon ci --base origin/main

						"""#
				},
			]
		}
		"ref-gate": #Job & {
			name: "ref-gate"
			"if": "github.event_name == 'pull_request' ||\n(github.event_name == 'push' && github.ref == 'refs/heads/main')"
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
						"go-version": "1.27.4"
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
	}
}
