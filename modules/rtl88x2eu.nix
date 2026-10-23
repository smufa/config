{
  config,
  lib,
  ...
}:

{
  # Out-of-tree RTL8812EU/RTL8822EU ("8812eu") WiFi driver.
  #
  # Kept as an opt-in module: enable it with
  #   modules.rtl88x2eu.enable = true;
  # in a host configuration. The driver is currently NOT enabled anywhere, so
  # the default does not change any host's build.
  options.modules.rtl88x2eu.enable = lib.mkEnableOption "out-of-tree rtl88x2eu (8812eu) WiFi driver";

  config = lib.mkIf config.modules.rtl88x2eu.enable {
    boot.extraModulePackages = [
      (config.boot.kernelPackages.callPackage ./rtl88x2eu-package.nix { })
    ];
    boot.kernelModules = [ "8812eu" ];
  };
}
