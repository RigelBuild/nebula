{ self, pkgs, system }:
let
  defaultModule = self.devenvModules.default { inherit pkgs; };
  expectedDefaultPackages = [ self.packages.${system}.rumdl self.packages.${system}.biome ];
  hasDefaultPackages =
    builtins.length defaultModule.packages == builtins.length expectedDefaultPackages
    && builtins.all (package: builtins.elem package defaultModule.packages) expectedDefaultPackages;
  defaultCheck = if !hasDefaultPackages then
    throw "devenvModules.default must add only the exported rumdl and biome packages"
  else pkgs.runCommand "nebula-devenv-module-check" { } ''
    test -f "${defaultModule.env.RUMDL_BASE_CONFIG}"
    touch "$out"
  '';
  goCheck = if system != "x86_64-linux" then { } else
    let
      goAnalysis = self.lib.goAnalysis { inherit pkgs; goToolchain = pkgs.go; };
      evaluated = pkgs.lib.evalModules {
        modules = [
          ({ lib, ... }: {
            options.packages = lib.mkOption {
              type = lib.types.listOf lib.types.package;
              default = [ ];
            };
          })
          ({ ... }: { _module.args.pkgs = pkgs; })
          self.devenvModules.go
          ({ ... }: { meissa.go.toolchain = pkgs.go; packages = [ pkgs.hello ]; })
        ];
      };
      packages = evaluated.config.packages;
      expectedPackages = [ pkgs.hello ]
        ++ builtins.map (name: self.packages.${system}.${name}) [
          "code-shape-gate"
          "design-ledger-gate"
          "dl-claim"
          "dl-list"
          "dl-reconcile"
          "length-gate"
          "ref-gate"
        ]
        ++ builtins.attrValues goAnalysis;
      hasExpectedPackages =
        builtins.length packages == builtins.length expectedPackages
        && builtins.all (package: builtins.elem package packages) expectedPackages;
    in
    {
      go-analysis = if !hasExpectedPackages then
        throw "devenvModules.go must add the Go analysis tools and shared Go commands"
      else pkgs.runCommand "nebula-go-analysis-check" { nativeBuildInputs = packages; } ''
        set -e
        command -v hello
        command -v golangci-lint
        command -v govulncheck
        command -v go-licenses
        command -v nilaway
        command -v code-shape-gate
        command -v design-ledger-gate
        command -v dl-claim
        command -v dl-list
        command -v dl-reconcile
        command -v length-gate
        command -v ref-gate
        touch "$out"
      '';
    };
in
{ devenv-module = defaultCheck; } // goCheck
