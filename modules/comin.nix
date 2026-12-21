{
  config,
  lib,
  pkgs,
  ...
}:

{
  # Comin polls this Forgejo repository and deploys
  # nixosConfigurations.${networking.hostName} (main -> switch,
  # testing-<hostname> -> test).
  #
  # For a private repository, add a Forgejo access token with read-only
  # repository access as a sops secret and set:
  #   auth.access_token_path = config.sops.secrets."forgejo/comin-token".path;
  services.comin = {
    enable = true;
    remotes = [
      {
        name = "origin";
        url = "https://git.enei.si/enei/config.git";
        # Fail a stalled fetch quickly (default is 300s) so a queued fetch
        # from the network dispatcher hook below runs soon after reconnect.
        timeout = 20;
      }
    ];
  };

  # Trigger an immediate fetch when NetworkManager reports connectivity or a
  # new DHCP lease. If a previous fetch is still timing out, TriggerFetch
  # queues this one and it runs as soon as the old request is cancelled
  # (bounded by the 20s timeout above).
  networking.networkmanager.dispatcherScripts = [
    {
      type = "basic";
      source = pkgs.writeShellScript "comin-network-reconnect" ''
        case "$2" in
          up|connectivity-change|dhcp4-change|dhcp6-change)
            ${lib.getExe config.services.comin.package} fetch >/dev/null 2>&1 || true
            ;;
        esac
      '';
    }
  ];
}
