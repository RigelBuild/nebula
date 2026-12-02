{
  description = "Read-only Trunk merge queue MCP server";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { nixpkgs, ... }:
    let
      # Per-system fixed-output hash of the bun dependency install. The aarch64
      # entries come from a real build on each system, never a guessed value.
      depsHash = {
        x86_64-linux = "sha256-jhpg8JFpqB+MDuTGEvcPEcv33lcHNGkVeHY8AhBaM1g=";
        aarch64-linux = "sha256-kBlFEdLTUifdKxj+Wf5U0YkU267E0XgAYWLrRdD2Z1E=";
        aarch64-darwin = "sha256-P1sCvsyd94LUTX1of7Wyq9UC+4iYS81MgC58QBqOTRg=";
      };
      # Released on all three release systems.
      systems = [ "x86_64-linux" "aarch64-linux" "aarch64-darwin" ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
    in
    {
      packages = forAllSystems (
        system:
        let
          pkgs = import nixpkgs { inherit system; };
          # Dependencies are a fixed-output derivation pinned by outputHash.
          # Installs with the frozen lockfile and no lifecycle scripts, so the output is reproducible.
          deps = pkgs.stdenvNoCC.mkDerivation {
            pname = "trunk-mq-mcp-deps";
            version = "0.1.0";
            src = ./.;
            outputHash = depsHash.${system};
            outputHashMode = "recursive";
            outputHashAlgo = "sha256";
            nativeBuildInputs = [ pkgs.bun ];
            buildPhase = ''
              export HOME="$TMPDIR"
              bun install --frozen-lockfile --ignore-scripts
            '';
            installPhase = ''
              mkdir -p "$out"
              cp -R node_modules "$out/"
            '';
          };
          # bun build --compile appends its payload to a copy of bun's runtime.
          # On Linux this is an ELF that links glibc and names a /nix/store
          # interpreter. Point it at the standard loader for the target architecture
          # and drop the RPATH. Darwin outputs are Mach-O; rewrite Bun's ICU load
          # command to the system library so the release does not depend on the store.
          # patchelf and install_name_tool preserve the appended payload; dontStrip
          # prevents strip from rewriting it. Ad-hoc signing runs after the rewrite.
          trunk-mq-mcp = pkgs.stdenvNoCC.mkDerivation {
            pname = "trunk-mq-mcp";
            version = "0.1.0";
            src = ./.;
            nativeBuildInputs =
              [ pkgs.bun ]
              ++ pkgs.lib.optionals pkgs.stdenv.hostPlatform.isLinux [ pkgs.patchelf ]
              ++ pkgs.lib.optionals pkgs.stdenv.hostPlatform.isDarwin [ pkgs.cctools pkgs.darwin.autoSignDarwinBinariesHook ];
            dontStrip = true;
            buildPhase = ''
              export HOME="$TMPDIR"
              cp -R ${deps}/node_modules ./node_modules
              bun build --compile --outfile trunk-mq-mcp bin/server.ts
            '';
            postFixup =
              pkgs.lib.optionalString pkgs.stdenv.hostPlatform.isLinux ''
                patchelf --set-interpreter ${
                  if pkgs.stdenv.hostPlatform.isAarch64 then
                    "/lib/ld-linux-aarch64.so.1"
                  else
                    "/lib64/ld-linux-x86-64.so.2"
                } --remove-rpath "$out/bin/trunk-mq-mcp"
              ''
              + pkgs.lib.optionalString pkgs.stdenv.hostPlatform.isDarwin ''
                install_name_tool -change "${pkgs.darwin.ICU}/lib/libicucore.A.dylib" \
                  /usr/lib/libicucore.A.dylib "$out/bin/trunk-mq-mcp"
                otool_output="$(otool -L "$out/bin/trunk-mq-mcp")"
                printf '%s\n' "$otool_output"
                if ! printf '%s\n' "$otool_output" | grep -Fq '/usr/lib/libicucore.A.dylib'; then
                  echo "trunk-mq-mcp does not link the system ICU library" >&2
                  exit 1
                fi
                if printf '%s\n' "$otool_output" | grep -Eiq '/nix/store/[^[:space:]]*icu[^[:space:]]*'; then
                  echo "trunk-mq-mcp still links an ICU library from the Nix store" >&2
                  exit 1
                fi
              '';
            installPhase = ''
              install -Dm755 trunk-mq-mcp "$out/bin/trunk-mq-mcp"
            '';
          };
        in
        {
          inherit trunk-mq-mcp;
          default = trunk-mq-mcp;
        }
      );
    };
}
