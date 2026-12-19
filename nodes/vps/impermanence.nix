{
  ...
}:

{
  environment.persistence."/persist" = {
    hideMounts = true;

    directories = [
      # AliasVault data volume (kept under /data to match the kista config).
      "/data/aliasvault"
      # User home (home-manager files, shell history, SSH config).
      {
        directory = "/home/enei";
        user = "enei";
        group = "users";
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
  };

  # Keep the 12 GiB /nix partition from filling up with old generations.
  nix.gc = {
    automatic = true;
    dates = "weekly";
    options = "--delete-older-than 14d";
  };
}
