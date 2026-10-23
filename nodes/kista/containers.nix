{
  ...
}:

{
  virtualisation = {
    containers.enable = true;
    podman = {
      enable = true;
      dockerCompat = true;
      # dnsmasq (host resolver) already binds :53 on all interfaces, which
      # collides with podman's per-network aardvark-dns on 10.88.0.1:53.
      # No container here needs podman DNS, so disable it; AliasVault gets an
      # upstream resolver explicitly via --dns below.
      defaultNetwork.settings.dns_enabled = false;
    };

    # AliasVault — password manager with built-in email aliasing. All-in-one
    # image (postgres + api + client + admin + nginx + smtp). Caddy terminates
    # TLS at https://aliasvault.enei.si and proxies to the container's HTTP port.
    oci-containers.containers.aliasvault = {
      image = "ghcr.io/aliasvault/aliasvault:latest";
      pull = "newer"; # tracks the latest tag; refreshes on rebuild / restart

      # Podman network DNS is disabled (dnsmasq owns :53); supply DNS directly.
      extraOptions = [ "--dns=1.1.1.1" ];

      volumes = [
        "/data/aliasvault/database:/database"
        "/data/aliasvault/logs:/logs"
        "/data/aliasvault/secrets:/secrets"
        "/data/aliasvault/certificates:/certificates"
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

  # /data is an automounted btrfs volume; make the container wait for it.
  systemd.services.podman-aliasvault.unitConfig.RequiresMountsFor = "/data/aliasvault";

  # Podman (unlike docker compose) does not create bind-mount source dirs, so
  # create them before the container starts.
  systemd.services.podman-aliasvault.preStart = ''
    mkdir -p /data/aliasvault/database /data/aliasvault/logs \
      /data/aliasvault/secrets /data/aliasvault/certificates
  '';
}
