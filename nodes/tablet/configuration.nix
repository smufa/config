{
  config,
  lib,
  pkgs,
  pi,
  ...
}:

{
  imports = [
    # Include the results of the hardware scan.
    ./hardware-configuration.nix
    pi.nixosModules.default
    ../../modules/desktop.nix
    # Out-of-tree 8812eu WiFi driver; opt-in, disabled by default.
    ../../modules/rtl88x2eu.nix
  ];

  # modules.rtl88x2eu.enable = true;

  networking.hostName = "tablet"; # Define your hostname.
  # networking.wireless.enable = true;  # Enables wireless support via wpa_supplicant.

  # Configure network proxy if necessary
  # networking.proxy.default = "http://user:password@proxy:port/";
  # networking.proxy.noProxy = "127.0.0.1,localhost,internal.domain";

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

  # Enable CUPS to print documents.
  services.printing.enable = true;

  # Enable touchpad support (enabled default in most desktopManager).
  # services.xserver.libinput.enable = true;

  # Define a user account. Don't forget to set a password with ‘passwd’.
  # User-level packages now live in home/enei (home-manager).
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

  # Install firefox.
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

  # Secrets (sops-nix). Decrypted at activation with the user's age key; the
  # llmkeys are exposed to pi as provider API keys below.
  sops = {
    defaultSopsFile = ../../secrets/secrets.yaml;
    age.keyFile = "/home/enei/.config/sops/age/keys.txt";
    secrets."llmkeys/opencode" = {
      owner = "enei";
      mode = "0400";
    };
    secrets."llmkeys/deepseek" = {
      owner = "enei";
      mode = "0400";
    };
  };

  programs.pi.coding-agent = {
    enable = true;
    # No jail: pi administers this machine, so it runs with the user's own
    # permissions and uses the host nix directly (daemon, store, /etc/nix).
    # System-wide extensions, both loaded via `--extension <entry file>`.
    #   billion-context-pi   — ACP context compression
    #   pi-deepseek-search   — web_search / web_fetch tools
    # pi labels each one after the entry's parent directory, hence the
    # share/pi-extensions/<name>/ layout (a bare store path would render as
    # a hash-prefixed name). The repo's nix tooling (nix_check / nix_rebuild)
    # stays project-local in .pi/extensions/ of the config repo.
    extensions = [
      "${
        pkgs.callPackage ../../packages/billion-context-pi.nix { }
      }/share/pi-extensions/billion-context-pi/index.js"
      "${
        pkgs.callPackage ../../packages/pi-deepseek-search.nix { }
      }/share/pi-extensions/pi-deepseek-search/index.ts"
    ];
    environment = {
      OPENCODE_API_KEY.file = config.sops.secrets."llmkeys/opencode".path;
      DEEPSEEK_API_KEY.file = config.sops.secrets."llmkeys/deepseek".path;
    };
    # rules = ''Be concise.'';
    # skills = [ ./skills/my-skill ];
    # models = ./models.json;
    # settings.model = "gpt-5";
    # environment.PI_CODING_AGENT_DIR.value = "${config.home.homeDirectory}/.pi/agent";
    # environment.OPENAI_API_KEY.file = config.sops.secrets.openai-api-key.path;
  };

  # Some programs need SUID wrappers, can be configured further or are
  # started in user sessions.
  # programs.mtr.enable = true;
  # programs.gnupg.agent = {
  #   enable = true;
  #   enableSSHSupport = true;
  # };

  # List services that you want to enable:

  # Enable the OpenSSH daemon.
  # services.openssh.enable = true;

  # Open ports in the firewall.
  # networking.firewall.allowedTCPPorts = [ ... ];
  # networking.firewall.allowedUDPPorts = [ ... ];
  # Or disable the firewall altogether.
  networking.firewall.enable = false;
}
