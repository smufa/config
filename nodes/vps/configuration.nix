# vps — Hetzner Cloud CX23 (x86_64) running Headscale/Forgejo/Caddy. Entry
# point; disk layout and tmpfs-root impermanence are declared in disko.nix and
# impermanence.nix.
{
  machines,
  modulesPath,
  nca,
  sshKeysFor,
  ...
}:

let
  authorizedKeys = sshKeysFor machines.vps.ssh.authorizedFrom;
in
{
  imports = [
    # Hetzner Cloud instances run under QEMU/KVM with virtio devices.
    (modulesPath + "/profiles/qemu-guest.nix")
    ./disko.nix
    ./impermanence.nix
    ./containers.nix
    ./services.nix
    ./sops.nix
    ./headscale.nix
    ./headplane.nix
    ./pocket-id.nix
    ./scratchpad.nix
    ./backup.nix
    ./forgejo.nix
    # services.nca-playground (the Growing-NCA playground static site) lives in
    # the nca flake; served at https://nca.enei.si (see services.nix).
    nca.nixosModules.playground
    ../../modules/tailscale.nix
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

  systemd.services.tailscaled.unitConfig.RequiresMountsFor = "/var/lib/tailscale";

  system.stateVersion = "26.11";
}
