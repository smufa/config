# Edit this configuration file to define what should be installed on
# your system.  Help is available in the configuration.nix(5) man page
# and in the NixOS manual (accessible by running ‘nixos-help’).

{
  config,
  pkgs,
  ...
}:

{
  imports = [
    # Include the results of the hardware scan.
    ./hardware-configuration.nix
    ../../modules/desktop.nix
  ];

  networking.hostName = "l14"; # Define your hostname.

  networking.wireguard.interfaces = {
    mesh = {
      listenPort = 23568;
      ips = [ "10.2.2.2/24" ];

      privateKeyFile = "/var/lib/wgautomesh/mesh.key";
    };
  };

  services.wgautomesh = {
    enable = true;
    openFirewall = true;
    enablePersistence = true;
    enableGossipEncryption = true;
    gossipSecretFile = "/var/lib/wgautomesh/gossip";
    settings = {
      interface = "mesh";
      lan_discovery = true;
      peers = [
        {
          pubkey = "xw60N9Tu+zsci+lTGs367UdefeUoomyexpXOoDGM+T4=";
          address = "10.2.2.1";
          endpoint = "enei.si:23568";
        }
        {
          pubkey = "4Di3gp9vWoaqGdHzeZN9J4JPLPJZGDbo7MqhVzl7FSU=";
          address = "10.2.2.3";
          endpoint = "enei.si:23568";
        }
      ];
    };
  };

  powerManagement.enable = true;
  services.logind.settings.Login = {
    HandleLidSwitch = "suspend-then-hibernate";
    HandlePowerKey = "suspend-then-hibernate";
    IdleAction = "suspend-then-hibernate";
  };

  services.gnome.tinysparql.enable = true;
  services.gnome.localsearch.enable = true;

  virtualisation = {
    containers.enable = true;
    podman = {
      enable = true;
      dockerCompat = true;
      defaultNetwork.settings.dns_enabled = true; # Required for containers under podman-compose to be able to talk to each other.
    };
  };

  # Enable CUPS to print documents.
  services.printing.enable = true;

  # Define a user account. Don't forget to set a password with ‘passwd’.
  # User-level packages now live in home/enei (home-manager).
  users.users.enei = {
    extraGroups = [
      "networkmanager"
      "wheel"
      "dialout"
    ];
  };

  # Install firefox.
  programs.firefox.enable = true;

  programs.nix-ld.enable = true;

  boot.binfmt.emulatedSystems = [ "aarch64-linux" ];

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
