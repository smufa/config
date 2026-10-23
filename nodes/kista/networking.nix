{
  ...
}:

{
  # Custom networking (wpa_supplicant + manual interfaces) — no NetworkManager.
  networking.networkmanager.enable = false;
  networking.networkmanager.unmanaged = [
    "enp6s0"
    # "wlp7s0"
  ];
  networking = {
    wireless = {
      enable = true;
      networks.LANdalf.psk = "REDACTED_WIFI_PSK";
      interfaces = [ "wlp7s0" ];
    };
    interfaces = {
      enp6s0 = {
        ipv4.addresses = [
          {
            address = "84.255.199.103";
            prefixLength = 18;
          }
        ];
      };
      # wlp7s0 = {
      #   ipv4.addresses = [
      #     {
      #       address = "192.168.64.69";
      #       prefixLength = 24;
      #     }
      #   ];
      #   ipv4.routes = [
      #     {
      #       address = "192.168.64.0";
      #       prefixLength = 24;
      #       via = "192.168.64.1";
      #     }
      #   ];
      #   ipv6.addresses = [ ];
      #   ipv6.routes = [ ];
      # };
    };
    defaultGateway = "84.255.192.1";
    nameservers = [ "1.1.1.1" ];
  };
  networking.firewall.trustedInterfaces = [
    "wlp7s0"
    "mesh"
  ];

  # LAN resolution for *.enei.si.
  services.dnsmasq.enable = true;
  services.dnsmasq.settings = {
    "server" = [ "/#/1.1.1.1" ]; # Forward everything not matched to the default DNS
    "address" = [ "/enei.si/192.168.64.69" ];
  };

  # Open ports in the firewall.
  networking.firewall.allowedTCPPorts = [
    25
    80
    443
    587
    1666
    23568
  ];
  networking.firewall.allowedUDPPorts = [
    1666
    23568
  ];
  # Or disable the firewall altogether.
  # networking.firewall.enable = false;

  # WireGuard mesh hub (10.2.2.1).
  networking.wireguard.interfaces = {
    mesh = {
      listenPort = 23568;
      ips = [ "10.2.2.1/24" ];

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
        }
        {
          pubkey = "4Di3gp9vWoaqGdHzeZN9J4JPLPJZGDbo7MqhVzl7FSU=";
          address = "10.2.2.3";
        }
      ];
    };
  };
}
