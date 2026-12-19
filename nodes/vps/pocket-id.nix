{ config, ... }:

{
  sops.secrets."pocket-id/encryption_key" = {
    sopsFile = ../../secrets/pocket-id.yaml;
    key = "encryption_key";
    owner = config.services.pocket-id.user;
    group = config.services.pocket-id.group;
    mode = "0400";
  };

  services.pocket-id = {
    enable = true;
    dataDir = "/var/lib/pocket-id";
    settings = {
      APP_URL = "https://auth.enei.si";
      HOST = "127.0.0.1";
      PORT = 1411;
      TRUST_PROXY = true;
      ANALYTICS_DISABLED = true;
    };
    credentials.ENCRYPTION_KEY = config.sops.secrets."pocket-id/encryption_key".path;
  };

  systemd.services.pocket-id.unitConfig.RequiresMountsFor = "/var/lib/pocket-id";
}
