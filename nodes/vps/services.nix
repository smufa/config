{
  ...
}:

{
  services.caddy = {
    enable = true;
    virtualHosts."aliasvault.enei.si".extraConfig = ''
      reverse_proxy 127.0.0.1:8080
    '';
  };

  networking.firewall.allowedTCPPorts = [
    25
    80
    443
    587
  ];

  systemd.services.caddy.unitConfig.RequiresMountsFor = "/var/lib/caddy";
}
