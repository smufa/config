{
  ...
}:

{
  # Custom networking (wpa_supplicant + manual interfaces) — no NetworkManager.
  networking.networkmanager.enable = true;
  # networking.networkmanager.unmanaged = [
  #   "enp6s0"
  #   # "wlp7s0"
  # ];
  # networking = {
  #   interfaces = {
  #     enp6s0 = {
  #       ipv4.addresses = [
  #         {
  #           address = "84.255.199.103";
  #           prefixLength = 18;
  #         }
  #       ];
  #     };
  #     # wlp7s0 = {
  #     #   ipv4.addresses = [
  #     #     {
  #     #       address = "192.168.64.69";
  #     #       prefixLength = 24;
  #     #     }
  #     #   ];
  #     #   ipv4.routes = [
  #     #     {
  #     #       address = "192.168.64.0";
  #     #       prefixLength = 24;
  #     #       via = "192.168.64.1";
  #     #     }
  #     #   ];
  #     #   ipv6.addresses = [ ];
  #     #   ipv6.routes = [ ];
  #     # };
  #   };
  #   defaultGateway = "84.255.192.1";
  #   nameservers = [ "1.1.1.1" ];
  # };
  networking.firewall.trustedInterfaces = [ "wlp7s0" ];

  # LAN resolution for *.enei.si.
  # services.dnsmasq.enable = true;
  # services.dnsmasq.settings = {
  #   "server" = [ "/#/1.1.1.1" ]; # Forward everything not matched to the default DNS
  #   "address" = [ "/enei.si/192.168.64.69" ];
  # };

  # Open ports in the firewall.
  networking.firewall.allowedTCPPorts = [
    80
    443
  ];
  # Or disable the firewall altogether.
  # networking.firewall.enable = false;
}
