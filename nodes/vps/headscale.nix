{ config, ... }:

let
  headscaleUser = config.services.headscale.user;
  headscaleGroup = config.services.headscale.group;
in
{
  sops.secrets = {
    "headscale/oidc_client_secret" = {
      sopsFile = ../../secrets/headscale.yaml;
      key = "oidc_client_secret";
      owner = headscaleUser;
      group = headscaleGroup;
      mode = "0400";
      restartUnits = [ "headscale.service" ];
    };
    "headplane/cookie_secret" = {
      sopsFile = ../../secrets/headscale.yaml;
      key = "cookie_secret";
      owner = headscaleUser;
      group = headscaleGroup;
      mode = "0400";
      restartUnits = [ "headplane.service" ];
    };
    "headplane/api_key" = {
      sopsFile = ../../secrets/headscale.yaml;
      key = "api_key";
      owner = headscaleUser;
      group = headscaleGroup;
      mode = "0400";
      restartUnits = [ "headplane.service" ];
    };
  };

  services.headscale = {
    enable = true;
    address = "127.0.0.1";
    # 8080 is already used by AliasVault on the same loopback interface.
    port = 8081;

    settings = {
      server_url = "https://headscale.enei.si";
      trusted_proxies = [
        "127.0.0.1/32"
        "::1/128"
      ];

      dns = {
        magic_dns = true;
        base_domain = "tailnet.enei.si";
        override_local_dns = true;
        # IPv4-only resolvers: Android clients on IPv4-only networks can fail
        # all DNS when the advertised IPv6 resolver is unreachable.
        nameservers.global = [
          "1.1.1.1"
          "1.0.0.1"
        ];
      };

      oidc = {
        issuer = "https://auth.enei.si";
        # Same Pocket ID client as Headplane so the OIDC subject matches.
        client_id = "940f5ac9-043b-47e1-b394-bec72fb58735";
        client_secret_path = config.sops.secrets."headscale/oidc_client_secret".path;
        pkce = {
          enabled = true;
          method = "S256";
        };
      };

      policy = {
        mode = "file";
        path = ./headscale-policy.hujson;
      };
    };
  };

  systemd.services.headscale = {
    unitConfig.RequiresMountsFor = "/var/lib/headscale";
    wants = [ "pocket-id.service" ];
    after = [ "pocket-id.service" ];
  };
}
