# vps — Hetzner Cloud CX23 (x86_64) running Headscale/Caddy. Entry point;
# disk layout and tmpfs-root impermanence are declared in disko.nix and
# impermanence.nix.
{
  lib,
  modulesPath,
  ...
}:

let
  authorizedKeys = [
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIE8krEw+sa/srDzKfrj/IR1WzFS+XNgEs/FLz5G6xu9L"
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINDIHvsKpMOlk3ZnAK+9ehLZjfxkiJFCCTN0wupcGh1g"
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAILX6hvpNTtCU+Ie0UB3ZjKOinIqgsyTPoxFMB3Wbq+eR"
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGWm9eZNZxBWCncMxJiLYRsjFo4vZAQu0HYZDOWIILMo"
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEzwOMX+4V9RWto4kBmzRsAT4N5j4PnOlar08rfGo85M" # laptop
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKB7piUC0mjzZyOjtgL2dZR4p8rCdM0HtsL4s4zx+GgX" # kista
  ];
in
{
  imports = [
    # Hetzner Cloud instances run under QEMU/KVM with virtio devices.
    (modulesPath + "/profiles/qemu-guest.nix")
    ./disko.nix
    ./impermanence.nix
    ./containers.nix
    ./services.nix
  ];

  networking.hostName = "vps";

  # Required by impermanence: the tmpfs root, /nix and /persist must all be
  # available before the initrd hands over to stage 2.
  fileSystems."/".neededForBoot = true;
  fileSystems."/nix".neededForBoot = true;
  fileSystems."/persist".neededForBoot = true;

  # Hetzner's CX (Intel) instances boot legacy BIOS (SeaBIOS), not UEFI.
  # disko derives boot.loader.grub.devices from the EF02 partition in disko.nix.
  boot.loader.systemd-boot.enable = false;
  boot.loader.efi.canTouchEfiVariables = false;
  boot.loader.grub.enable = true;

  boot.initrd.availableKernelModules = [
    "sd_mod"
    "ext4"
  ];

  services.openssh = {
    enable = true;
    openFirewall = true;
    settings.PasswordAuthentication = false;
    settings.KbdInteractiveAuthentication = false;
  };

  users.users.root.openssh.authorizedKeys.keys = authorizedKeys;
  users.users.enei.openssh.authorizedKeys.keys = authorizedKeys;

  system.stateVersion = "26.11";
}
