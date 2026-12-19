{
  ...
}:

{
  virtualisation = {
    containers.enable = true;
    podman = {
      enable = true;
      dockerCompat = true;
    };

    # AliasVault — all-in-one image (postgres + api + client + admin + nginx +
    # smtp). Caddy terminates TLS at https://aliasvault.enei.si and proxies to
    # the container's HTTP port.
    oci-containers.containers.aliasvault = {
      image = "ghcr.io/aliasvault/aliasvault:latest";
      pull = "newer";

      volumes = [
        "/var/lib/aliasvault/database:/database"
        "/var/lib/aliasvault/logs:/logs"
        "/var/lib/aliasvault/secrets:/secrets"
        "/var/lib/aliasvault/certificates:/certificates"
      ];

      # Web/API on loopback only (Caddy proxies); SMTP published for inbound mail.
      ports = [
        "127.0.0.1:8080:80"
        "25:25"
        "587:587"
      ];

      environment = {
        FORCE_HTTPS_REDIRECT = "false";
        PUBLIC_REGISTRATION_ENABLED = "false"; # new users need an admin invite link
        PRIVATE_EMAIL_DOMAINS = "aliasvault.enei.si";
        SMTP_ADVERTISED_HOSTNAME = "aliasvault.enei.si";
      };
    };
  };

  # Podman (unlike docker compose) does not create bind-mount source dirs, so
  # create them before the container starts. Also wait for impermanence mounts.
  systemd.services.podman-aliasvault.unitConfig.RequiresMountsFor =
    "/var/lib/aliasvault /var/lib/containers";
  systemd.services.podman-aliasvault.preStart = ''
    mkdir -p /var/lib/aliasvault/database /var/lib/aliasvault/logs \
      /var/lib/aliasvault/secrets /var/lib/aliasvault/certificates
  '';
}
