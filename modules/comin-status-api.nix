{
  pkgs,
  config,
  lib,
  ...
}:

let
  port = 8092;
in
{
  # Read-only JSON status API bound to the tailnet IPv4 address, used by the
  # comin-status GNOME extension to inspect other tailnet machines.
  systemd.services.comin-status-api = {
    description = "Comin status JSON API (tailnet only)";
    wantedBy = [ "multi-user.target" ];
    after = [ "tailscaled.service" ];
    wants = [ "tailscaled.service" ];

    serviceConfig = {
      ExecStart = "${lib.getExe pkgs.python3} ${./comin-status-api.py} --comin ${lib.getExe config.services.comin.package} --journalctl ${lib.getExe' pkgs.systemd "journalctl"} --systemctl ${lib.getExe' pkgs.systemd "systemctl"} --tailscale ${lib.getExe' pkgs.tailscale "tailscale"} --port ${toString port}";
      DynamicUser = true;
      SupplementaryGroups = [ "systemd-journal" ];
      Restart = "always";
      RestartSec = 5;

      NoNewPrivileges = true;
      PrivateTmp = true;
      ProtectSystem = "strict";
      ProtectHome = true;
      ProtectKernelTunables = true;
      ProtectKernelModules = true;
      ProtectControlGroups = true;
      RestrictAddressFamilies = [
        "AF_INET"
        "AF_INET6"
        "AF_UNIX"
        "AF_NETLINK"
      ];
      LockPersonality = true;
    };
  };
}
