{ pkgs, scratchpad, ... }:

let
  dataDir = "/var/lib/scratchpad";
  node = pkgs.nodejs;
  serverEntry = "${scratchpad}/share/scratchpad/server/server.mjs";

  hardening = {
    User = "scratchpad";
    Group = "scratchpad";
    UMask = "0027";
    NoNewPrivileges = true;
    PrivateTmp = true;
    ProtectHome = true;
    ProtectSystem = "strict";
    ReadWritePaths = [ dataDir ];
  };

  restoreScript = pkgs.writeShellApplication {
    name = "scratchpad-restore";
    runtimeInputs = [
      pkgs.coreutils
      pkgs.systemd
      pkgs.util-linux
    ];
    text = ''
      if [[ $# -ne 1 ]]; then
        echo "usage: scratchpad-restore YYYY-MM-DD" >&2
        echo "snapshots are kept in ${dataDir}/snapshots" >&2
        exit 2
      fi

      if [[ $(id -u) -ne 0 ]]; then
        echo "scratchpad-restore must be run as root (use sudo)" >&2
        exit 1
      fi

      systemctl stop scratchpad-collab.service
      trap 'systemctl start scratchpad-collab.service' EXIT
      runuser -u scratchpad -- env DATA_DIR=${dataDir} \
        ${node}/bin/node ${serverEntry} --restore "$1"
    '';
  };
in
{
  users.groups.scratchpad = { };
  users.users.scratchpad = {
    isSystemUser = true;
    group = "scratchpad";
    home = dataDir;
  };
  # Caddy reads current.txt to serve plain `curl` requests.
  users.users.caddy.extraGroups = [ "scratchpad" ];

  systemd.tmpfiles.rules = [
    "d ${dataDir} 0750 scratchpad scratchpad -"
    "d ${dataDir}/snapshots 0750 scratchpad scratchpad -"
  ];

  systemd.services.scratchpad-collab = {
    description = "Scratchpad collaborative text server";
    wantedBy = [ "multi-user.target" ];
    after = [ "network.target" ];
    unitConfig.RequiresMountsFor = dataDir;

    environment = {
      DATA_DIR = dataDir;
      HOST = "127.0.0.1";
      PORT = "8091";
    };

    serviceConfig = hardening // {
      Type = "simple";
      ExecStart = "${node}/bin/node ${serverEntry}";
      WorkingDirectory = dataDir;
      Restart = "on-failure";
      RestartSec = 2;
      LimitNOFILE = 4096;
    };
  };

  systemd.services.scratchpad-snapshot = {
    description = "Daily plain-text snapshot of the scratchpad";
    unitConfig.RequiresMountsFor = dataDir;

    environment.DATA_DIR = dataDir;

    serviceConfig = hardening // {
      Type = "oneshot";
      ExecStart = "${scratchpad}/bin/scratchpad-snapshot";
    };
  };

  systemd.timers.scratchpad-snapshot = {
    wantedBy = [ "timers.target" ];
    timerConfig = {
      OnCalendar = "*-*-* 03:00:00";
      Persistent = true;
      Unit = "scratchpad-snapshot.service";
    };
  };

  environment.systemPackages = [ restoreScript ];
}
