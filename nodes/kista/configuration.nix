# kista — NVIDIA desktop / home server. Entry point: host identity, users,
# root filesystem layout and nix-level settings. The rest is split into
# networking.nix, graphics.nix, desktop.nix, audio.nix, containers.nix,
# services.nix and sops.nix; attic.nix holds commented-out reference
# configuration (not imported).

{
  pkgs,
  copyparty,
  nca,
  ...
}:

{
  imports = [
    # Include the results of the hardware scan.
    ./hardware-configuration.nix
    ./networking.nix
    ./graphics.nix
    ./desktop.nix
    ./audio.nix
    ./bluetooth.nix
    ./containers.nix
    ./services.nix
    ./sops.nix
    ../../modules/desktop.nix
    # services.copyparty lives in the copyparty flake, not nixpkgs.
    # copyparty.nixosModules.default
    # services.nca-playground (the Growing-NCA playground static site) lives in
    # the nca flake; served at https://nca.enei.si (see services.nix).
    # nca.nixosModules.playground
  ];

  fileSystems."/data" = {
    device = "/dev/disk/by-uuid/450a34c0-e875-4fd4-8d2b-d14e1a75b1dd";
    fsType = "btrfs";
    options = [
      "nofail"
      "x-systemd.device-timeout=5s"
      "x-systemd.automount"
      "x-systemd.idle-timeout=5min"
    ];
  };

  networking.hostName = "kista"; # Define your hostname.

  # Define a user account. Don't forget to set a password with ‘passwd’.
  # User-level packages now live in home/enei (home-manager).
  users.users.enei = {
    isNormalUser = true;
    description = "enei";
    extraGroups = [
      "networkmanager"
      "wheel"
      "uinput"
      "podman"
    ];
    openssh.authorizedKeys.keys = [
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIE8krEw+sa/srDzKfrj/IR1WzFS+XNgEs/FLz5G6xu9L"
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINDIHvsKpMOlk3ZnAK+9ehLZjfxkiJFCCTN0wupcGh1g"
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAILX6hvpNTtCU+Ie0UB3ZjKOinIqgsyTPoxFMB3Wbq+eR"
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGWm9eZNZxBWCncMxJiLYRsjFo4vZAQu0HYZDOWIILMo"
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEzwOMX+4V9RWto4kBmzRsAT4N5j4PnOlar08rfGo85M" # laptop
    ];
  };

  # Temporary local root access for VPS/AliaVault migration; remove afterwards.
  users.users.root.openssh.authorizedKeys.keys = [
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKB7piUC0mjzZyOjtgL2dZR4p8rCdM0HtsL4s4zx+GgX"
  ];

  # GTX 1070 (Pascal, compute 6.1) — keep CUDA targets in sync with the driver.
  # nixpkgs 26.11 defaults to CUDA 13, which dropped Pascal support; stay on 12.x.
  nixpkgs.config.cudaCapabilities = [ "6.1" ];
  nixpkgs.overlays = [
    (_final: prev: {
      cudaPackages = prev.cudaPackages_12_9;
    })
  ];

  nix.settings = {
    substituters = [ "https://cache.nixos-cuda.org" ];
    trusted-public-keys = [ "cache.nixos-cuda.org:74DUi4Ye579gUqzH4ziL9IyiJBlDpMRn9MBN8oNan9M=" ];
  };

  # List packages installed in system profile. To search, run:
  # $ nix search wget
  environment.systemPackages = with pkgs; [
    cudatoolkit
    git
    #  vim # Do not forget to add an editor to edit configuration.nix! The Nano editor is also installed by default.
    #  wget
  ];

  programs.nix-ld.enable = true;
}
