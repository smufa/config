{
  config,
  lib,
  pkgs,
  ...
}:

let
  storageboxHost = "u755766.your-storagebox.de";
  storageboxShare = "u755766-sub1";
  storageboxUser = "u755766-sub1";
  stagingDir = "/run/restic-backup-stage";
in
{
  boot.supportedFilesystems = [ "cifs" ];

  environment.systemPackages = [
    pkgs.cifs-utils
    pkgs.sqlite
  ];

  sops.secrets = {
    "storagebox/password" = {
      sopsFile = ../../secrets/storagebox.yaml;
      key = "password";
      mode = "0400";
    };
    "backup/restic_password" = {
      sopsFile = ../../secrets/backup.yaml;
      key = "restic_password";
      mode = "0400";
    };
  };

  sops.templates."storagebox-credentials" = {
    content = ''
      username=${storageboxUser}
      password=${config.sops.placeholder."storagebox/password"}
    '';
  };

  fileSystems."/mnt/storagebox" = {
    device = "//${storageboxHost}/${storageboxShare}";
    fsType = "cifs";
    options = [
      "noauto"
      "_netdev"
      "vers=3.0"
      "iocharset=utf8"
      "file_mode=0600"
      "dir_mode=0700"
      "credentials=${config.sops.templates."storagebox-credentials".path}"
    ];
  };

  services.restic.backups.vps = {
    repository = "/mnt/storagebox/vps-restic";
    passwordFile = config.sops.secrets."backup/restic_password".path;
    initialize = true;
    noCache = true;

    paths = [
      stagingDir
      "/persist/var/lib/aliasvault"
      "/persist/var/lib/caddy"
      "/persist/var/lib/forgejo"
      "/persist/var/lib/scratchpad"
      "/persist/home/enei"
      "/persist/var/lib/nixos"
      "/persist/etc/ssh"
      "/persist/var/lib/comin"
    ];

    exclude = [
      "/persist/home/enei/.cache"
      "/persist/home/enei/.local/share/Trash"
      # Forgejo's live SQLite DB is staged consistently in backupPrepareCommand.
      "/persist/var/lib/forgejo/data/forgejo.db"
      "/persist/var/lib/forgejo/data/forgejo.db-shm"
      "/persist/var/lib/forgejo/data/forgejo.db-wal"
    ];

    timerConfig = {
      OnCalendar = "03:30";
      Persistent = true;
      RandomizedDelaySec = "30min";
    };

    pruneOpts = [
      "--keep-daily 7"
      "--keep-weekly 4"
      "--keep-monthly 6"
    ];

    checkOpts = [ "--read-data-subset=5%" ];

    backupPrepareCommand = ''
      set -euo pipefail

      # Stage consistent copies of the SQLite databases instead of backing up
      # live database files and WAL files.
      mkdir -p ${stagingDir}
      ${pkgs.sqlite}/bin/sqlite3 /persist/var/lib/headscale/db.sqlite \
        ".backup '${stagingDir}/headscale.sqlite'"
      ${pkgs.sqlite}/bin/sqlite3 /persist/var/lib/headplane/hp_persist.db \
        ".backup '${stagingDir}/headplane.sqlite'"
      ${pkgs.sqlite}/bin/sqlite3 /persist/var/lib/pocket-id/data/pocket-id.db \
        ".backup '${stagingDir}/pocket-id.sqlite'"
      if [ -f /persist/var/lib/forgejo/data/forgejo.db ]; then
        ${pkgs.sqlite}/bin/sqlite3 /persist/var/lib/forgejo/data/forgejo.db \
          ".backup '${stagingDir}/forgejo.sqlite'"
      fi

      # Pause AliasVault so its data directory is quiescent during the copy.
      ${pkgs.systemd}/bin/systemctl stop podman-aliasvault.service
      ${pkgs.coreutils}/bin/mkdir -p /mnt/storagebox/vps-restic
    '';

    backupCleanupCommand = ''
      ${pkgs.systemd}/bin/systemctl start podman-aliasvault.service || true
      ${pkgs.coreutils}/bin/rm -rf ${stagingDir}
    '';
  };

  systemd.services.restic-backups-vps = {
    after = [ "sops-install-secrets.service" ];
    unitConfig.RequiresMountsFor = "/mnt/storagebox";
  };

  systemd.timers.restic-backups-vps = {
    wantedBy = [ "timers.target" ];
  };
}
