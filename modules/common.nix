{
  lib,
  pkgs,
  ...
}:

{
  # Minimal configuration shared by every host (desktop and headless).

  # Bootloader (hosts override this when they boot via legacy BIOS).
  boot.loader.systemd-boot.enable = lib.mkDefault true;
  boot.loader.efi.canTouchEfiVariables = lib.mkDefault true;

  # Enable networking by default; hosts with custom networking (e.g. kista)
  # override this to false.
  networking.networkmanager.enable = lib.mkDefault true;

  # Set your time zone.
  time.timeZone = "Europe/Ljubljana";

  # Select internationalisation properties.
  i18n.defaultLocale = "en_US.UTF-8";

  i18n.extraLocaleSettings = {
    LC_ADDRESS = "sl_SI.UTF-8";
    LC_IDENTIFICATION = "sl_SI.UTF-8";
    LC_MEASUREMENT = "sl_SI.UTF-8";
    LC_MONETARY = "sl_SI.UTF-8";
    LC_NAME = "sl_SI.UTF-8";
    LC_NUMERIC = "sl_SI.UTF-8";
    LC_PAPER = "sl_SI.UTF-8";
    LC_TELEPHONE = "sl_SI.UTF-8";
    LC_TIME = "sl_SI.UTF-8";
  };

  # Configure keymap in X11 (harmless without X, e.g. on headless hosts).
  services.xserver.xkb = {
    layout = "us";
    variant = "";
  };

  # Unfree packages are needed on some hosts (e.g. NVIDIA drivers). Hosts may
  # still override this; the stable package set used by home-manager does not
  # inherit it, so avoid unfree packages in home/.
  nixpkgs.config.allowUnfree = lib.mkDefault true;

  nix.settings = {
    experimental-features = [
      "nix-command"
      "flakes"
    ];
    trusted-users = [
      "root"
      "@wheel"
    ];
    extra-substituters = [
      "https://nix-community.cachix.org"
      "https://cache.numtide.com"
    ];
    extra-trusted-public-keys = [
      "nix-community.cachix.org-1:mB9FSh9qf2dCimDSUo8Zy7bkq5CX+/rkCWyvRCYg3Fs="
      "niks3.numtide.com-1:DTx8wZduET09hRmMtKdQDxNNthLQETkc/yaX7M4qK0g="
    ];
  };

  programs.nix-index-database.comma.enable = true;

  # fish as the default shell (nix PATH integration required by the
  # users.users.enei.shell assertion; user config comes from home-manager).
  programs.fish.enable = true;

  # Base user account; hosts add their own extraGroups/packages.
  users.users.enei = {
    isNormalUser = true;
    description = "enei";
    # fish as the login shell (configured by home-manager).
    shell = pkgs.fish;
  };

  # Home Manager is integrated through home-manager.nixosModules.home-manager
  # in flake.nix, so the user configuration is activated together with the
  # system generation. Keep the CLI available for manual inspection/rollback.
  environment.systemPackages = [
    pkgs.home-manager
  ];

  system.stateVersion = lib.mkDefault "25.11";
}
