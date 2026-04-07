# Edit this configuration file to define what should be installed on
# your system.  Help is available in the configuration.nix(5) man page
# and in the NixOS manual (accessible by running ‘nixos-help’).

{ config, pkgs, pkgs-unstable, ... }:

{
  imports = [
    # Include the results of the hardware scan.
    ./hardware-configuration.nix
    # (import "${sources.home-manager}/nixos")
    # "${sources.sops-nix}/modules/sops"
  ];

  # sops.defaultSopsFile = ./secrets/secrets.yaml;
  # sops.age.keyFile = "/var/lib/sops-nix/key.txt";
  # Bootloader.
  boot.loader.systemd-boot.enable = true;
  boot.loader.efi.canTouchEfiVariables = true;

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

  # Enable networking
  # networking.networkmanager.enable = true;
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
  networking.firewall.trustedInterfaces = [ "wlp7s0" "mesh" ];
  services.dnsmasq.enable = true;
  services.dnsmasq.settings = {
    "server" = [ "/#/" ]; # Forward everything not matched to the default DNS
    "address" = [ "/enei.si/192.168.64.69" ];
  };

  networking.wireguard.interfaces = {
    mesh = {
      listenPort = 23568;
      ips = ["10.2.2.1/24"];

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


  # Set your time zone.
  time.timeZone = "Europe/Ljubljana";

  # Select internationalisation properties.
  i18n.defaultLocale = "en_US.UTF-8";

  i18n.extraLocaleSettings = {
    LC_ADDRESS = "sl_SI.UTF-8";
    LC_IDENTIFICATION = "sl_SI.UTF-8";
    LC_MEASUREMENT = "sl_SI.UTF-8";
    LC_MONETARY = "sl_SI.UTF-8";
    LC_NAME = "sl_SI.UTF-8";
    LC_NUMERIC = "sl_SI.UTF-8";
    LC_PAPER = "sl_SI.UTF-8";
    LC_TELEPHONE = "sl_SI.UTF-8";
    LC_TIME = "sl_SI.UTF-8";
  };

  # Enable the X11 windowing system.
  services.xserver.enable = true;

  # Enable the GNOME Desktop Environment.
  services.displayManager = {
    gdm.enable = true;
    autoLogin = {
      enable = true;
      user = "enei";
    };
  };
  services.desktopManager.gnome.enable = true;
  xdg.portal.enable = true;

  environment.gnome.excludePackages = with pkgs; [
    # baobab      # disk usage analyze
    cheese # photo booth
    # eog         # image viewer
    # epiphany    # web browser
    gedit # text editor
    simple-scan # document scanner
    # totem       # video player
    yelp # help viewer
    # evince      # document viewer
    # file-roller # archive manager
    geary # email client
    # seahorse    # password manager
    gnome-console
    gnome-software
    # these should be self explanatory
    # gnome-calculator gnome-calendar gnome-characters gnome-clocks gnome-contacts
    # gnome-font-viewer gnome-logs gnome-maps gnome-music gnome-photos gnome-screenshot
    # gnome-system-monitor gnome-weather gnome-disk-utility pkgs.gnome-connections
  ];
  hardware.graphics.enable = true;
  services.xserver.videoDrivers = [ "nvidia" ];
  hardware.nvidia.open = false;
  hardware.nvidia-container-toolkit.enable = true;
  hardware.nvidia.modesetting.enable = true;

  # Configure keymap in X11
  services.xserver.xkb = {
    layout = "us";
    variant = "";
  };

  # Enable CUPS to print documents.
  # services.printing.enable = true;

  # Enable sound with pipewire.
  services.pulseaudio.enable = false;
  security.rtkit.enable = true;
  services.pipewire = {
    enable = true;
    alsa.enable = true;
    alsa.support32Bit = true;
    pulse.enable = true;
    # If you want to use JACK applications, uncomment this
    # jack.enable = true;

    # use the example session manager (no others are packaged yet so this is enabled by default,
    # no need to redefine it in your config for now)
    #media-session.enable = true;
  };

  # Enable touchpad support (enabled default in most desktopManager).
  services.libinput.enable = true;

  # Define a user account. Don't forget to set a password with ‘passwd’.
  users.users.enei = {
    isNormalUser = true;
    description = "enei";
    extraGroups = [
      "networkmanager"
      "wheel"
      "uinput"
      "podman"
    ];
    packages = with pkgs; [
      nixfmt-rfc-style
      nil
    ];
    openssh.authorizedKeys.keys = [
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIE8krEw+sa/srDzKfrj/IR1WzFS+XNgEs/FLz5G6xu9L"
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINDIHvsKpMOlk3ZnAK+9ehLZjfxkiJFCCTN0wupcGh1g"
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAILX6hvpNTtCU+Ie0UB3ZjKOinIqgsyTPoxFMB3Wbq+eR"
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGWm9eZNZxBWCncMxJiLYRsjFo4vZAQu0HYZDOWIILMo"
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

  services.flatpak.enable = true;
  programs.nix-index-database.comma.enable = true;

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
      defaultNetwork.settings.dns_enabled = true; # Required for containers under podman-compose to be able to talk to each other.
    };
  };

  # Allow unfree packages
  nixpkgs.config.allowUnfree = true;
  nixpkgs.config.cudaCapabilities = [ "6.1" ];

  nix.settings = {
    substituters = [ "https://cache.nixos-cuda.org" ];
    trusted-public-keys = [ "cache.nixos-cuda.org:74DUi4Ye579gUqzH4ziL9IyiJBlDpMRn9MBN8oNan9M=" ];
    experimental-features = [
      "nix-command"
      "flakes"
    ];
  };
  # nixpkgs.flake.source = sources.nixpkgs;
  # List packages installed in system profile. To search, run:
  # $ nix search wget
  environment.systemPackages = with pkgs; [
    cudatoolkit
    git
    helix
    gnome-terminal
    distrobox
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
  networking.firewall.allowedTCPPorts = [ 80 443 1666 23568 ];
  networking.firewall.allowedUDPPorts = [ 1666 23568 ];
  # Or disable the firewall altogether.
  # networking.firewall.enable = false;

  hardware.uinput.enable = true;
  services.udev.extraRules = ''
    KERNEL=="uinput", MODE="0660", GROUP="uinput", SYMLINK+="uinput"
  '';

  programs.nix-ld.enable = true;

  services.ollama = {
    enable = true;
    acceleration = "cuda";
    package = pkgs-unstable.ollama-cuda;
    environmentVariables = {
      OLLAMA_CONTEXT_LENGTH = "64000";
    };
    loadModels = [ "olmo-3:7b-think" "deepseek-coder:6.7b" ];
  };
  services.fwupd.enable = true;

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
  
  services.caddy = {
    enable = true;
    package = pkgs.caddy.withPlugins {
      plugins = [ "github.com/mholt/caddy-webdav@v0.0.0-20260127042217-fa2f366b0d75" ];
      hash = "sha256-iChHzH1OEiLD6nscDBVLYp4dOBiLpK/wIEvd71S0EDI=";
    };
    globalConfig = ''
      order webdav before file_server
    '';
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
    virtualHosts."dav.enei.si" = {
      extraConfig = ''
        basic_auth {
            # Use the hash generated by 'caddy hash-password'
            # enei REDACTED_PASSWORD_HASH
            disk REDACTED_PASSWORD_HASH
        }

        # Serve the disk via WebDAV
        webdav {
            root /data/dav
        }
      '';
    };
  };
  systemd.services.caddy.serviceConfig.ReadWritePaths = [ "/data/dav" ];

  # This value determines the NixOS release from which the default
  # settings for stateful data, like file locations and database versions
  # on your system were taken. It‘s perfectly fine and recommended to leave
  # this value at the release version of the first install of this system.
  # Before changing this value read the documentation for this option
  # (e.g. man configuration.nix or on https://nixos.org/nixos/options.html).
  system.stateVersion = "25.11"; # Did you read the comment?

}
