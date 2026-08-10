{
  lib,
  ...
}:

{
  # Minimal configuration shared by every host (desktop and headless).

  # Bootloader.
  boot.loader.systemd-boot.enable = true;
  boot.loader.efi.canTouchEfiVariables = true;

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

  nix.settings = {
    experimental-features = [
      "nix-command"
      "flakes"
    ];
    # Allow pi (running as user enei) to use the host nix-daemon.
    trusted-users = [
      "root"
      "@wheel"
      "enei"
    ];
    extra-substituters = [
      "https://pi.cachix.org"
      "https://nix-community.cachix.org"
    ];
    extra-trusted-public-keys = [
      "pi.cachix.org-1:lGeoGJaZ5ZDabuRzkcD5EBTNnDM4HJ1vqeOxlWk1Flk="
      "nix-community.cachix.org-1:mB9FSh9qf2dCimDSUo8Zy7bkq5CX+/rkCWyvRCYg3Fs="
    ];
  };

  programs.nix-index-database.comma.enable = true;

  # Base user account; hosts add their own extraGroups/packages.
  users.users.enei = {
    isNormalUser = true;
    description = "enei";
  };

  system.stateVersion = "25.11";
}
