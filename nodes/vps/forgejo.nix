{
  config,
  lib,
  pkgs,
  ...
}:

let
  cfg = config.services.forgejo;
  # "admin" is a reserved username in Forgejo; use a distinct break-glass account.
  adminUsername = "forgejo-admin";
  # Keep the local break-glass admin distinct from the PocketID identity
  # (which shares enei.sluga@gmail.com) so OIDC never links to it.
  adminEmail = "forgejo-admin@enei.si";
  oidcName = "PocketID";
  oidcDiscoveryUrl = "https://auth.enei.si/.well-known/openid-configuration";

  forgejoInitDirs = pkgs.writeShellScript "forgejo-init-dirs" ''
    set -euo pipefail
    ${pkgs.coreutils}/bin/install -d -o "${cfg.user}" -g "${cfg.group}" -m 0750 \
      "${cfg.stateDir}" \
      "${cfg.stateDir}/custom" \
      "${cfg.stateDir}/custom/conf" \
      "${cfg.stateDir}/data" \
      "${cfg.stateDir}/data/lfs" \
      "${cfg.stateDir}/log" \
      "${cfg.stateDir}/repositories" \
      "${cfg.stateDir}/dump"
    ${pkgs.coreutils}/bin/install -d -o "${cfg.user}" -g "${cfg.group}" -m 0700 "${cfg.stateDir}/.ssh"
  '';

  forgejoBootstrap = pkgs.writeShellApplication {
    name = "forgejo-bootstrap";
    runtimeInputs = [
      cfg.package
      pkgs.coreutils
      pkgs.sqlite
    ];
    text = ''
      set -euo pipefail
      export HOME="${cfg.stateDir}"
      export FORGEJO_WORK_DIR="${cfg.stateDir}"
      export FORGEJO_CUSTOM="${cfg.customDir}"

      admin_password="$(cat "${config.sops.secrets."forgejo/admin_password".path}")"
      oidc_client_id="$(cat "${config.sops.secrets."forgejo/oidc_client_id".path}")"
      oidc_client_secret="$(cat "${config.sops.secrets."forgejo/oidc_client_secret".path}")"

      if [ "$(sqlite3 "${cfg.database.path}" "SELECT 1 FROM user WHERE lower_name='${adminUsername}' LIMIT 1;")" != "1" ]; then
        forgejo admin user create \
          --username "${adminUsername}" \
          --email "${adminEmail}" \
          --password "$admin_password" \
          --admin \
          --must-change-password=false
      else
        forgejo admin user change-password \
          --username "${adminUsername}" \
          --password "$admin_password" \
          --must-change-password=false
      fi

      admin_id="$(sqlite3 "${cfg.database.path}" "SELECT id FROM user WHERE lower_name='${adminUsername}' LIMIT 1;")"
      sqlite3 "${cfg.database.path}" <<SQL
        BEGIN;
        UPDATE user
          SET email='${adminEmail}', avatar_email='${adminEmail}'
          WHERE id=''${admin_id};
        UPDATE email_address
          SET email='${adminEmail}', lower_email=lower('${adminEmail}')
          WHERE uid=''${admin_id};
        DELETE FROM external_login_user WHERE user_id=''${admin_id};
        COMMIT;
      SQL

      if [ "$oidc_client_id" = "REPLACE_WITH_POCKETID_CLIENT_ID" ] || [ "$oidc_client_secret" = "REPLACE_WITH_POCKETID_CLIENT_SECRET" ]; then
        echo "PocketID OIDC client is still a placeholder; skipping authentication source setup."
        exit 0
      fi

      auth_id="$(sqlite3 "${cfg.database.path}" "SELECT id FROM login_source WHERE name='${oidcName}' ORDER BY id LIMIT 1;")"
      auth_args=(
        --name "${oidcName}"
        --provider openidConnect
        --key "$oidc_client_id"
        --secret "$oidc_client_secret"
        --auto-discover-url "${oidcDiscoveryUrl}"
        --skip-local-2fa
        --scopes openid
        --scopes email
        --scopes profile
        --group-claim-name groups
        --admin-group admins
      )

      if [ -z "$auth_id" ]; then
        forgejo admin auth add-oauth "''${auth_args[@]}"
      else
        forgejo admin auth update-oauth --id "$auth_id" "''${auth_args[@]}"
      fi
    '';
  };
in
{
  # Forgejo runs as the system `git` user so system OpenSSH serves
  # git@git.enei.si clones (Forgejo writes ~/.ssh/authorized_keys).
  users.groups.git = { };
  users.users.git = {
    isSystemUser = true;
    group = "git";
    home = cfg.stateDir;
    useDefaultShell = true;
  };

  sops.secrets = {
    "forgejo/admin_password" = {
      sopsFile = ../../secrets/forgejo.yaml;
      key = "admin_password";
      owner = cfg.user;
      group = cfg.group;
      mode = "0400";
      restartUnits = [ "forgejo-bootstrap.service" ];
    };
    "forgejo/oidc_client_id" = {
      sopsFile = ../../secrets/forgejo.yaml;
      key = "oidc_client_id";
      owner = cfg.user;
      group = cfg.group;
      mode = "0400";
      restartUnits = [ "forgejo-bootstrap.service" ];
    };
    "forgejo/oidc_client_secret" = {
      sopsFile = ../../secrets/forgejo.yaml;
      key = "oidc_client_secret";
      owner = cfg.user;
      group = cfg.group;
      mode = "0400";
      restartUnits = [ "forgejo-bootstrap.service" ];
    };
    "forgejo/runner_secret" = {
      sopsFile = ../../secrets/forgejo-runner.yaml;
      key = "secret";
      owner = cfg.user;
      group = cfg.group;
      mode = "0400";
      restartUnits = [ "forgejo-runner-register.service" ];
    };
  };

  services.forgejo = {
    enable = true;
    user = "git";
    group = "git";
    database.type = "sqlite3";

    lfs.enable = true;
    dump = {
      enable = true;
      interval = "03:00";
    };

    settings = {
      server = {
        DOMAIN = "git.enei.si";
        ROOT_URL = "https://git.enei.si/";
        HTTP_ADDR = "127.0.0.1";
        # 3000 is used by Headplane on loopback.
        HTTP_PORT = 3003;
        SSH_DOMAIN = "git.enei.si";
        SSH_PORT = 22;
      };
      service = {
        DISABLE_REGISTRATION = true;
      };
      oauth2_client = {
        ENABLE_AUTO_REGISTRATION = true;
        # Never link a PocketID login to the local break-glass admin.
        # New PocketID users register as separate Forgejo accounts.
        ACCOUNT_LINKING = "disabled";
        USERNAME = "preferred_username";
      };
    };
  };

  systemd.services.forgejo-init-dirs = {
    description = "Create Forgejo state directories on the persistent volume";
    wantedBy = [ "multi-user.target" ];
    before = [
      "forgejo-secrets.service"
      "forgejo.service"
      "forgejo-bootstrap.service"
    ];
    unitConfig.RequiresMountsFor = "/var/lib/forgejo";
    serviceConfig = {
      Type = "oneshot";
      RemainAfterExit = true;
      ExecStart = "${forgejoInitDirs}";
    };
  };

  systemd.services.forgejo.unitConfig.RequiresMountsFor = "/var/lib/forgejo";
  systemd.services.forgejo.after = [ "forgejo-init-dirs.service" ];
  systemd.services.forgejo.requires = [ "forgejo-init-dirs.service" ];

  systemd.services.forgejo-secrets.unitConfig.RequiresMountsFor = "/var/lib/forgejo";
  systemd.services.forgejo-secrets.after = [ "forgejo-init-dirs.service" ];
  systemd.services.forgejo-secrets.requires = [ "forgejo-init-dirs.service" ];

  systemd.services.forgejo-dump.unitConfig.RequiresMountsFor = "/var/lib/forgejo";

  # Declaratively (re)register kista's Forgejo Actions runner from the shared
  # secret. Idempotent; the UUID is derived from the secret's first 16 hex
  # characters, matching nodes/kista/forgejo-runner.nix.
  systemd.services.forgejo-runner-register = {
    description = "Register kista Forgejo Actions runner";
    wantedBy = [ "multi-user.target" ];
    after = [
      "forgejo-init-dirs.service"
      "forgejo.service"
      "forgejo-secrets.service"
      "sops-install-secrets.service"
    ];
    wants = [
      "forgejo.service"
      "forgejo-secrets.service"
    ];
    requires = [ "forgejo-init-dirs.service" ];
    unitConfig.RequiresMountsFor = "/var/lib/forgejo";
    serviceConfig = {
      Type = "oneshot";
      RemainAfterExit = true;
      User = cfg.user;
      Group = cfg.group;
      UMask = "0027";
      WorkingDirectory = cfg.stateDir;
      ExecStart = "${cfg.package}/bin/forgejo --work-path ${cfg.stateDir} --custom-path ${cfg.customDir} forgejo-cli actions register --secret-file ${
        config.sops.secrets."forgejo/runner_secret".path
      } --name kista";
    };
  };

  systemd.services.forgejo-bootstrap = {
    description = "Declaratively bootstrap Forgejo admin user and PocketID OIDC source";
    wantedBy = [ "multi-user.target" ];
    after = [
      "forgejo-init-dirs.service"
      "forgejo.service"
      "forgejo-secrets.service"
      "sops-install-secrets.service"
    ];
    wants = [
      "forgejo.service"
      "forgejo-secrets.service"
    ];
    requires = [ "forgejo-init-dirs.service" ];
    unitConfig.RequiresMountsFor = "/var/lib/forgejo";
    serviceConfig = {
      Type = "oneshot";
      RemainAfterExit = true;
      User = cfg.user;
      Group = cfg.group;
      UMask = "0027";
      WorkingDirectory = cfg.stateDir;
      ExecStart = lib.getExe forgejoBootstrap;
      # Forgejo caches authentication sources in memory. Restart it after the
      # bootstrap updates the DB so OIDC client changes take effect.
      ExecStartPost = "+${pkgs.systemd}/bin/systemctl try-restart forgejo.service";
    };
  };
}
