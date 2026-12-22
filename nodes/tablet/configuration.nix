{
  config,
  lib,
  pkgs,
  ...
}:

{
  imports = [
    ./hardware-configuration.nix
    ./sops.nix
    ../../modules/desktop.nix
    ../../modules/tailscale.nix
    # Out-of-tree 8812eu WiFi driver; opt-in, disabled by default.
    ../../modules/rtl88x2eu.nix
  ];

  # modules.rtl88x2eu.enable = true;

  networking.hostName = "tablet";

  powerManagement.enable = true;

  # Hibernation (suspend-to-disk). The swap partition (nvme0n1p3, 17Gi) is
  # larger than RAM (16Gi), so it can hold the hibernation image. Setting
  # boot.resumeDevice makes NixOS add the `resume=` kernel parameter so the
  # kernel knows where to find the image on boot.
  boot.resumeDevice = "/dev/disk/by-uuid/a6e6a9fa-d020-45ca-b2e6-7e420364d575";

  # Suspend-then-hibernate: after 30 minutes suspended to RAM, hibernate to
  # disk (the image is written to the swap partition above).
  systemd.sleep.settings.Sleep.HibernateDelaySec = "30min";

  # Make every "suspend" action (GNOME menu, lid close, power/suspend key,
  # idle suspend) do suspend-then-hibernate instead of plain RAM suspend, so
  # the system always ends up hibernating after the delay above.
  systemd.services.systemd-suspend = {
    serviceConfig.ExecStart = lib.mkForce [
      # Empty entry resets systemd's inherited ExecStart from the base unit;
      # without it the drop-in appends to `systemd-sleep suspend` instead of
      # replacing it.
      ""
      "${config.systemd.package}/lib/systemd/systemd-sleep suspend-then-hibernate"
    ];
  };

  virtualisation = {
    containers.enable = true;
    # Android in an LXC container. Requires a Wayland session (GNOME/GDM
    # default). The nftables package is REQUIRED: the 6.18 kernel ships no
    # legacy ip_tables module, yet pkgs.iptables still provides an
    # iptables-legacy shim that the default (iptables) Waydroid net script
    # prefers and then dies on ("Table does not exist"). Do not rely on the
    # module's auto-selection - it only picks the nft package when
    # networking.nftables.enable is true, which this host does not set.
    # Also brings up waydroid-container, the binder kernel-config assertion
    # and `psi=1`. Android images are fetched imperatively with
    # `sudo waydroid init` (see agents.md).
    waydroid = {
      enable = true;
      package = pkgs.waydroid-nftables;
    };
    podman = {
      enable = true;
      dockerCompat = true;
      defaultNetwork.settings.dns_enabled = true; # Required for containers under podman-compose to be able to talk to each other.
    };
  };

  services.printing.enable = true;

  # User-level packages live in home/enei (home-manager).
  users.users.enei = {
    extraGroups = [
      "networkmanager"
      "wheel"
      "dialout"
    ];
  };

  services.udev.extraRules = ''
    SUBSYSTEMS=="usb", ATTRS{idVendor}=="303a", ATTRS{idProduct}=="1001", MODE="0666", GROUP="dialout"
    SUBSYSTEMS=="usb", ATTRS{idVendor}=="10c4", ATTRS{idProduct}=="ea60", MODE="0666", GROUP="dialout"
    SUBSYSTEMS=="usb", ATTRS{idVendor}=="1a86", ATTRS{idProduct}=="7523", MODE="0666", GROUP="dialout"
  '';

  programs.firefox.enable = true;

  # Clipboard sharing between the host and the Waydroid container.
  environment.systemPackages = [ pkgs.wl-clipboard ];

  programs.nix-ld.enable = true;

  boot.binfmt.emulatedSystems = [ "aarch64-linux" ];

  services.keyd = {
    enable = true;
    keyboards = {
      default = {
        ids = [ "*" ];
        settings = {
          main = {
            rightalt = "noop";
          };
        };
      };
    };
  };

  networking.firewall.enable = false;
}
