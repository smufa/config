{
  ...
}:

{
  environment.persistence."/persist" = {
    hideMounts = true;

    directories = [
      # User home (home-manager files, shell history, SSH config).
      {
        directory = "/home/enei";
        user = "enei";
        group = "users";
        mode = "0700";
      }
      # AliasVault data volume (database, logs, secrets, certificates).
      "/var/lib/aliasvault"
      # Podman image and container storage.
      "/var/lib/containers"
      # Headscale coordination state (SQLite DB, Noise/DERP keys).
      {
        directory = "/var/lib/headscale";
        user = "headscale";
        group = "headscale";
        mode = "0750";
      }
      # Headplane database and session/agent state.
      {
        directory = "/var/lib/headplane";
        user = "headscale";
        group = "headscale";
        mode = "0750";
      }
      # Pocket ID (authentication/OIDC) SQLite data.
      {
        directory = "/var/lib/pocket-id";
        user = "pocket-id";
        group = "pocket-id";
        mode = "0750";
      }
      # Scratchpad current Yjs state and daily plain-text snapshots.
      {
        directory = "/var/lib/scratchpad";
        user = "scratchpad";
        group = "scratchpad";
        mode = "0750";
      }
      # Forgejo database, repositories, LFS, secrets, dumps and SSH keys.
      {
        directory = "/var/lib/forgejo";
        user = "git";
        group = "git";
        mode = "0750";
      }
      # Tailscale node identity/state for vps itself.
      "/var/lib/tailscale"
      # Caddy ACME account key and TLS certificates.
      {
        directory = "/var/lib/caddy";
        user = "caddy";
        group = "caddy";
        mode = "0700";
      }
      # comin deployment state and GC roots.
      "/var/lib/comin"
      # Stable UID/GID allocation for declaratively declared users/groups.
      "/var/lib/nixos"
      # NetworkManager DHCP leases/connection state.
      "/var/lib/NetworkManager"
      # Persistent logs.
      "/var/log"
    ];

    files = [
      "/etc/machine-id"
      "/etc/ssh/ssh_host_ed25519_key"
      "/etc/ssh/ssh_host_ed25519_key.pub"
      "/etc/ssh/ssh_host_mldsa44_ed25519_key"
      "/etc/ssh/ssh_host_mldsa44_ed25519_key.pub"
      "/etc/ssh/ssh_host_rsa_key"
      "/etc/ssh/ssh_host_rsa_key.pub"
    ];
  };

  # Keep the 12 GiB /nix partition from filling up with old generations.
  nix.gc = {
    automatic = true;
    dates = "weekly";
    options = "--delete-older-than 14d";
  };
}
