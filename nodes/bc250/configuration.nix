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
  ];

  networking.hostName = "bc250"; # Define your hostname.

  networking.wireguard.interfaces = {
    mesh = {
      listenPort = 23568;
      ips = [ "10.2.2.3/24" ];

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
          pubkey = "MZkytHBVhrLKqyR6DMUygURqxZ3jgZntTQn/TisWEgA=";
          address = "10.2.2.2";
          endpoint = "enei.si:23568";
        }
        {
          pubkey = "xw60N9Tu+zsci+lTGs367UdefeUoomyexpXOoDGM+T4=";
          address = "10.2.2.1";
          endpoint = "enei.si:23568";
        }
        {
          pubkey = "MI9UbxZfTpB35ve+8L/3JaKpldplW3sv15rXYEiQtXo=";
          address = "10.2.2.4";
          endpoint = "enei.si:23568";
        }
      ];
    };
  };

  # Define a user account. Don't forget to set a password with ‘passwd’.
  users.users.enei = {
    extraGroups = [
      "networkmanager"
      "wheel"
    ];
  };

  # Allow unfree packages
  nixpkgs.config.allowUnfree = true;

  # Enable the OpenSSH daemon.
  services.openssh.enable = true;

  # Or disable the firewall altogether.
  networking.firewall.enable = false;
}
