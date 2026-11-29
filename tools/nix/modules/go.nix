{ goAnalysis, toolchain }:
{ config, lib, pkgs, ... }:
let
  packages = goAnalysis {
    inherit pkgs;
    goToolchain = config.meissa.go.toolchain;
  };
  exports = toolchain.${pkgs.stdenv.hostPlatform.system};
  sharedTools = builtins.map (name: exports.${name}) [
    "code-shape-gate"
    "design-ledger-gate"
    "dl-claim"
    "dl-list"
    "dl-reconcile"
    "length-gate"
    "ref-gate"
  ];
in
{
  options.meissa.go.toolchain = lib.mkOption {
    type = lib.types.package;
    description = "Go toolchain used to build the Go analysis tools.";
  };

  config.packages = builtins.attrValues packages ++ sharedTools;
}
