{ scratchpad, ... }:

{
  # nca — the Growing-NCA playground: a static site (frontend + baked-in ONNX
  # models) built by the nca flake and served by its hardened systemd unit.
  # Module/options: https://github.com/smufa/nca/blob/main/docs/DEPLOY.md
  # Binds loopback only; Caddy terminates TLS at https://nca.enei.si below.
  # Port 8090 (8080 is taken by AliasVault).
  services.nca-playground = {
    enable = true;
    host = "127.0.0.1";
    port = 8090;
  };

  services.caddy = {
    enable = true;
    virtualHosts = {
      "scratchpad.enei.si".extraConfig = ''
        handle /collab* {
          reverse_proxy 127.0.0.1:8091
        }
        handle /assets/* {
          root * ${scratchpad}/share/scratchpad/web
          file_server
        }
        @browser {
          header Accept *text/html*
        }
        handle @browser {
          root * ${scratchpad}/share/scratchpad/web
          try_files {path} /index.html
          file_server
        }
        handle {
          root * /var/lib/scratchpad
          rewrite * /current.txt
          file_server
        }
      '';
      "aliasvault.enei.si".extraConfig = ''
        reverse_proxy 127.0.0.1:8080
      '';
      "headscale.enei.si".extraConfig = ''
        reverse_proxy 127.0.0.1:8081
      '';
      "headplane.enei.si".extraConfig = ''
        redir / /admin/ 302
        reverse_proxy 127.0.0.1:3000
      '';
      "auth.enei.si".extraConfig = ''
        reverse_proxy 127.0.0.1:1411
      '';
      "git.enei.si".extraConfig = ''
        reverse_proxy 127.0.0.1:3003
      '';
      "nca.enei.si".extraConfig = ''
        reverse_proxy 127.0.0.1:8090
      '';
    };
  };

  networking.firewall.allowedTCPPorts = [
    25
    80
    443
    587
  ];

  systemd.services.caddy.unitConfig.RequiresMountsFor = "/var/lib/caddy";
}
