{ config, hostName, ... }:

{
  imports = [ ./comin-status-api.nix ];

  sops.secrets."tailscale/authkey" = {
    sopsFile = ../secrets/tailscale/${hostName}.yaml;
    key = "authkey";
    mode = "0400";
  };

  services.tailscale = {
    enable = true;
    authKeyFile = config.sops.secrets."tailscale/authkey".path;
    extraUpFlags = [
      "--login-server"
      "https://headscale.enei.si"
    ];
  };
}
