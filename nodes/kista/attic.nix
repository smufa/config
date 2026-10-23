# Commented-out reference configuration for kista — NOT imported by any module.
# It keeps the old home-manager/authelia experiments recoverable without
# cluttering the live configuration.

{
  ...
}:

{
  # home-manager.users.enei =
  #   { pkgs, ... }:
  #   {
  #     imports = [
  #       "${sources.nix-flatpak}/modules/home-manager.nix"
  #     ];
  #     services.flatpak = {
  #       update.auto.enable = false;
  #       uninstallUnmanaged = true;
  #       packages = [
  #         "io.itch.itch"
  #         "com.github.tchx84.Flatseal"
  #         "com.heroicgameslauncher.hgl"
  #         "com.spotify.Client"
  #         "com.stremio.Stremio"
  #         "com.usebottles.bottles"
  #         "com.valvesoftware.Steam"
  #         "io.github.kolunmi.Bazaar"
  #         "io.github.nozwock.Packet"
  #         "org.mozilla.firefox"
  #         "org.qbittorrent.qBittorrent"
  #       ];
  #     };
  #     programs.fish.enable = true;
  #     programs.vscode = {
  #       enable = true;
  #       package = pkgs.vscodium;
  #       profiles.default = {
  #         extensions = with pkgs.vscode-extensions; [
  #         	jnoortheen.nix-ide
  #         ];
  #       };
  #     };
  #     # programs.nix-index.enable = true;
  #     # programs.television = {
  #     # 	enable = true;
  #     # 	channels = {
  #     # 		nix = {
  #     # 			metadata = {
  #     # 				name = "nix";
  #     # 				requirements = [ "nix-search-tv" ];
  #     # 			};
  #     # 			source = {
  #     # 				command = "nix-search-tv print";
  #     # 			};
  #     # 			preview = {
  #     # 				command = "nix-search-tv preview {}";
  #     # 			};
  #     # 		};
  #     # 	};
  #     # };

  #     dconf = {
  #       enable = true;
  #       settings."org/gnome/shell" = {
  #         disable-user-extensions = false;
  #       };
  #     };

  #     programs.gnome-shell = {
  #       enable = true;
  #       extensions = with pkgs.gnomeExtensions; [
  #         { package = appindicator; }
  #         { package = launch-new-instance; }
  #         { package = gsconnect; }
  #       ];
  #     };

  #     # programs.nix-search-tv.enable = true;
  #     home.packages = [
  #     	(pkgs.writeShellScriptBin "nixos" ''
  #     	    #!/usr/bin/env bash
  #     	    set -euo pipefail

  #     	    # Use absolute path to npins so this runs from anywhere
  #     	    NPINS_FILE="/home/enei/Configuration/npins/default.nix"

  #     	    # Check if the file exists to avoid confusing errors
  #     	    if [ ! -f "$NPINS_FILE" ]; then
  #     	        echo "Error: Could not find npins file at $NPINS_FILE"
  #     	        exit 1
  #     	    fi

  #     	    # Resolve nixpkgs path
  #     	    NIXPKGS_PATH=$(nix eval --raw -f "$NPINS_FILE" nixpkgs)

  #     	    # Run rebuild
  #     	    # "$@" passes arguments like 'switch', 'boot', etc.
  #     	    run0 nixos-rebuild "$@" \
  #     	      -I nixos-config=/home/enei/Configuration/configuration.nix \
  #     	      -I nixpkgs="$NIXPKGS_PATH" \
  #     	      --no-reexec \
  #     	  '')
  #     ];
  #     home.sessionVariables = {
  #       DBX_CONTAINER_HOME_PREFIX = "~/Distroboxes";
  #     };
  #     home.stateVersion = "25.11";

  # sops.secrets = {
  #   "authelia/jwt_secret" = { owner = "authelia-main"; };
  #   "authelia/session_secret" = { owner = "authelia-main"; };
  #   "authelia/storage_key" = { owner = "authelia-main"; };
  # };

  # services.authelia.instances.main = {
  #   enable = true;
  #   secrets = {
  #     jwtSecretFile = config.sops.secrets."authelia/jwt_secret".path;
  #     sessionSecretFile = config.sops.secrets."authelia/session_secret".path;
  #     storageEncryptionKeyFile = config.sops.secrets."authelia/storage_key".path;
  #   };
  #   settings = {
  #     theme = "dark";
  #     session.cookies = [{
  #       domain = "enei.si";
  #       authelia_url = "https://auth.enei.si";
  #     }];
  #     access_control = {
  #       default_policy = "deny";
  #       rules = [
  #         {
  #           domain = ["auth.enei.si"];
  #           policy = "bypass"; # Essential: prevents an infinite login loop
  #         }
  #         {
  #           domain = ["*.enei.si"];
  #           policy = "one_factor";
  #         }
  #       ];
  #     };
  #     default_2fa_method = "totp";
  #     authentication_backend.file = {
  #       path = pkgs.writeText "users.yml" ''
  #         users:
  #           enei:
  #             displayname: "enei"
  #             password: "REDACTED_PASSWORD_HASH"
  #             email: "enei.sluga@gmail.com"
  #       '';
  #       watch = false;
  #     };
  #     storage.local.path = "/var/lib/authelia-main/db.sqlite3";
  #     notifier.filesystem.filename = "/var/lib/authelia-main/notification.txt";
  #   };
}
