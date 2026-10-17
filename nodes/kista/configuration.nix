# Edit this configuration file to define what should be installed on
# your system.  Help is available in the configuration.nix(5) man page
# and in the NixOS manual (accessible by running ‘nixos-help’).

{
  config,
  pkgs,
  pkgs-unstable,
  copyparty,
  ...
}:

{
  imports = [
    # Include the results of the hardware scan.
    ./hardware-configuration.nix
    # (import "${sources.home-manager}/nixos")
    # "${sources.sops-nix}/modules/sops"
    ../../modules/gui.nix
    # services.copyparty lives in the copyparty flake, not nixpkgs.
    copyparty.nixosModules.default
  ];

  # sops.defaultSopsFile = ./secrets/secrets.yaml;
  # sops.age.keyFile = "/var/lib/sops-nix/key.txt";

  fileSystems."/data" = {
    device = "/dev/disk/by-uuid/450a34c0-e875-4fd4-8d2b-d14e1a75b1dd";
    fsType = "btrfs";
    options = [
      "nofail"
      "x-systemd.device-timeout=5s"
      "x-systemd.automount"
      "x-systemd.idle-timeout=5min"
    ];
  };

  networking.hostName = "kista"; # Define your hostname.
  # networking.wireless.enable = true;  # Enables wireless support via wpa_supplicant.

  # Configure network proxy if necessary
  # networking.proxy.default = "http://user:password@proxy:port/";
  # networking.proxy.noProxy = "127.0.0.1,localhost,internal.domain";

  # Custom networking (wpa_supplicant + manual interfaces) — no NetworkManager.
  networking.networkmanager.enable = false;
  networking.networkmanager.unmanaged = [
    "enp6s0"
    # "wlp7s0"
  ];
  networking = {
    wireless = {
      enable = true;
      networks.LANdalf.psk = "REDACTED_WIFI_PSK";
      interfaces = [ "wlp7s0" ];
    };
    interfaces = {
      enp6s0 = {
        ipv4.addresses = [
          {
            address = "84.255.199.103";
            prefixLength = 18;
          }
        ];
      };
      # wlp7s0 = {
      #   ipv4.addresses = [
      #     {
      #       address = "192.168.64.69";
      #       prefixLength = 24;
      #     }
      #   ];
      #   ipv4.routes = [
      #     {
      #       address = "192.168.64.0";
      #       prefixLength = 24;
      #       via = "192.168.64.1";
      #     }
      #   ];
      #   ipv6.addresses = [ ];
      #   ipv6.routes = [ ];
      # };
    };
    defaultGateway = "84.255.192.1";
    nameservers = [ "1.1.1.1" ];
  };
  networking.firewall.trustedInterfaces = [
    "wlp7s0"
    "mesh"
  ];
  services.dnsmasq.enable = true;
  services.dnsmasq.settings = {
    "server" = [ "/#/1.1.1.1" ]; # Forward everything not matched to the default DNS
    "address" = [ "/enei.si/192.168.64.69" ];
  };

  networking.wireguard.interfaces = {
    mesh = {
      listenPort = 23568;
      ips = [ "10.2.2.1/24" ];

      privateKeyFile = "/var/lib/wgautomesh/mesh.key";
    };
  };

  services.wgautomesh = {
    enable = true;
    openFirewall = true;
    enablePersistence = true;
    enableGossipEncryption = true;
    gossipSecretFile = "/var/lib/wgautomesh/gossip";
    settings = {
      interface = "mesh";
      lan_discovery = true;
      peers = [
        {
          pubkey = "MZkytHBVhrLKqyR6DMUygURqxZ3jgZntTQn/TisWEgA=";
          address = "10.2.2.2";
        }
        {
          pubkey = "4Di3gp9vWoaqGdHzeZN9J4JPLPJZGDbo7MqhVzl7FSU=";
          address = "10.2.2.3";
        }
      ];
    };
  };

  hardware.graphics.enable = true;
  services.xserver.videoDrivers = [ "nvidia" ];
  # GTX 1070 (Pascal) is no longer supported by the current production driver;
  # it needs NVIDIA's long-lived 580 (LTSB) branch.
  hardware.nvidia.branch = "legacy_580";
  hardware.nvidia.open = false;
  hardware.nvidia-container-toolkit.enable = true;
  hardware.nvidia.modesetting.enable = true;

  # Auto-login into GNOME (GNOME itself comes from modules/gui.nix).
  services.displayManager.autoLogin = {
    enable = true;
    user = "enei";
  };

  # Extra GNOME apps excluded on top of modules/gui.nix.
  environment.gnome.excludePackages = with pkgs; [
    cheese # photo booth
    simple-scan # document scanner
  ];

  # Enable touchpad support (enabled default in most desktopManager).
  services.libinput.enable = true;

  # Define a user account. Don't forget to set a password with ‘passwd’.
  # User-level packages now live in home/enei (home-manager).
  users.users.enei = {
    isNormalUser = true;
    description = "enei";
    extraGroups = [
      "networkmanager"
      "wheel"
      "uinput"
      "podman"
    ];
    openssh.authorizedKeys.keys = [
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIE8krEw+sa/srDzKfrj/IR1WzFS+XNgEs/FLz5G6xu9L"
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINDIHvsKpMOlk3ZnAK+9ehLZjfxkiJFCCTN0wupcGh1g"
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAILX6hvpNTtCU+Ie0UB3ZjKOinIqgsyTPoxFMB3Wbq+eR"
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGWm9eZNZxBWCncMxJiLYRsjFo4vZAQu0HYZDOWIILMo"
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEzwOMX+4V9RWto4kBmzRsAT4N5j4PnOlar08rfGo85M" # laptop
    ];
  };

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
  #   };

  services.sunshine = {
    enable = true;
    autoStart = true;
    capSysAdmin = true;
    openFirewall = true;
    package = pkgs.sunshine.override {
      cudaSupport = true;
    };
  };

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
        PUBLIC_REGISTRATION_ENABLED = "true"; # flip to "false" after creating accounts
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

  # Allow unfree packages
  nixpkgs.config.allowUnfree = true;
  nixpkgs.config.cudaCapabilities = [ "6.1" ];

  nix.settings = {
    substituters = [ "https://cache.nixos-cuda.org" ];
    trusted-public-keys = [ "cache.nixos-cuda.org:74DUi4Ye579gUqzH4ziL9IyiJBlDpMRn9MBN8oNan9M=" ];
  };
  # nixpkgs.flake.source = sources.nixpkgs;
  # List packages installed in system profile. To search, run:
  # $ nix search wget
  environment.systemPackages = with pkgs; [
    cudatoolkit
    git
    #  vim # Do not forget to add an editor to edit configuration.nix! The Nano editor is also installed by default.
    #  wget
  ];

  # Some programs need SUID wrappers, can be configured further or are
  # started in user sessions.
  # programs.mtr.enable = true;
  # programs.gnupg.agent = {
  #   enable = true;
  #   enableSSHSupport = true;
  # };

  # List services that you want to enable:

  # Enable the OpenSSH daemon.
  services.openssh = {
    enable = true;
    openFirewall = true;
    settings.PasswordAuthentication = false;
    settings.KbdInteractiveAuthentication = false;
  };

  # Open ports in the firewall.
  networking.firewall.allowedTCPPorts = [
    25
    80
    443
    587
    1666
    23568
  ];
  networking.firewall.allowedUDPPorts = [
    1666
    23568
  ];
  # Or disable the firewall altogether.
  # networking.firewall.enable = false;

  hardware.uinput.enable = true;
  services.udev.extraRules = ''
    KERNEL=="uinput", MODE="0660", GROUP="uinput", SYMLINK+="uinput"
  '';

  programs.nix-ld.enable = true;

  #services.ollama = {
  #  enable = true;
  #  package = pkgs-unstable.ollama-cuda;
  #  environmentVariables = {
  #    OLLAMA_CONTEXT_LENGTH = "64000";
  #  };
  #  loadModels = [
  #    "olmo-3:7b-think"
  #    "deepseek-coder:6.7b"
  #  ];
  #};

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
  # };

  # Secrets (sops-nix). Only this host declares secrets; the encrypted file
  # lives in secrets/secrets.yaml and is decrypted at activation using kista's
  # SSH host key as an age key.
  sops = {
    defaultSopsFile = ../../secrets/secrets.yaml;
    age.sshKeyPaths = [ "/etc/ssh/ssh_host_ed25519_key" ];
    secrets."copyparty/enei" = {
      owner = "copyparty";
      mode = "0400";
      restartUnits = [ "copyparty.service" ];
    };
  };

  # copyparty — web file server, reverse-proxied by Caddy at
  # https://datoteke.enei.si. Module docs / all options:
  # https://github.com/9001/copyparty/blob/hovudstraum/contrib/nixos/modules/copyparty.nix
  services.copyparty = {
    enable = true;

    # Only listen on localhost; Caddy terminates TLS and forwards to here.
    settings = {
      i = "127.0.0.1";
      p = 3923; # copyparty's default port
      no-reload = true;
      # Trust the reverse proxy for client IPs / URLs.
      rproxy = 1;
      xff-hdr = "X-Forwarded-For";
      no-robots = true;
      # name = "datoteke.enei.si"; # shown in the web UI / page title
    };

    # Password comes from sops (see the sops block above).
    accounts = {
      enei.passwordFile = config.sops.secrets."copyparty/enei".path;
    };

    # What gets shared. The attribute name is the URL path, `path` the disk
    # path (created automatically if missing).
    volumes = {
      "/" = {
        path = "/data/datoteke";
        access = {
          r = "*"; # anyone may browse/download
          rwmd = [ "enei" ]; # enei may upload / move / delete
        };
        flags = {
          e2d = true; # upload database (resumable uploads)
          scan = 60; # rescan the folder every 60s
          # nohash = "\\.iso$"; # skip hashing for large ISOs
        };
      };
    };
  };

  services.caddy = {
    enable = true;
    # package = pkgs.caddy.withPlugins {
    #   plugins = [ "github.com/mholt/caddy-webdav@v0.0.0-20260127042217-fa2f366b0d75" ];
    #   hash = "sha256-sbh4N0wFWHgoF4qR/LrHYbFQs10FcY8E1KMBO6GsbI4=";
    # };
    # globalConfig = ''
    #   order webdav before file_server
    # '';
    # virtualHosts."test.enei.si".extraConfig = ''
    #   forward_auth localhost:9091 {
    #     uri /api/authz/forward-auth?authelia_url=https://auth.enei.si
    #     copy_headers Remote-User Remote-Groups Remote-Name Remote-Email
    #   }
    #   respond "Jugando"
    # '';
    # virtualHosts."auth.enei.si".extraConfig = ''
    #   reverse_proxy localhost:9091
    # '';
    virtualHosts."rss2notif.enei.si".extraConfig = ''
      reverse_proxy localhost:3000
    '';
    # copyparty (see services.copyparty above)
    virtualHosts."datoteke.enei.si".extraConfig = ''
      reverse_proxy localhost:3923
    '';
    # AliasVault (see virtualisation.oci-containers.containers.aliasvault above)
    virtualHosts."aliasvault.enei.si".extraConfig = ''
      reverse_proxy 127.0.0.1:8080
    '';
    # virtualHosts."dav.enei.si" = {
    #   extraConfig = ''
    #     basic_auth {
    #         # Use the hash generated by 'caddy hash-password'
    #         # enei REDACTED_PASSWORD_HASH
    #         disk REDACTED_PASSWORD_HASH
    #     }

    #     # Serve the disk via WebDAV
    #     webdav {
    #         root /data/dav
    #     }
    #   '';
    # };
  };
  # systemd.services.caddy.serviceConfig.ReadWritePaths = [ "/data/dav" ];
}
