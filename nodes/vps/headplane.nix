{ config, ... }:

{
  services.headplane = {
    enable = true;
    settings = {
      server = {
        host = "127.0.0.1";
        port = 3000;
        base_url = "https://headplane.enei.si";
        cookie_secret_path = config.sops.secrets."headplane/cookie_secret".path;
        cookie_secure = true;
      };

      headscale = {
        url = "http://127.0.0.1:8081";
        public_url = "https://headscale.enei.si";
        api_key_path = config.sops.secrets."headplane/api_key".path;
        config_path = config.services.headscale.configFile;
      };

      # Headscale's config is a read-only Nix store file; don't let Headplane
      # try to rewrite it or restart the service.
      integration.proc.enabled = false;

      oidc = {
        enabled = true;
        issuer = "https://auth.enei.si";
        client_id = "940f5ac9-043b-47e1-b394-bec72fb58735";
        client_secret_path = config.sops.secrets."headscale/oidc_client_secret".path;
        use_pkce = true;
      };
    };
  };

  systemd.services.headplane = {
    unitConfig.RequiresMountsFor = "/var/lib/headplane";
    wants = [ "pocket-id.service" ];
    after = [ "pocket-id.service" ];
  };
}
