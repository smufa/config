{
  description = "My flake";

  nixConfig = {
    extra-substituters = [ "https://cache.numtide.com" ];
    extra-trusted-public-keys = [
      "niks3.numtide.com-1:DTx8wZduET09hRmMtKdQDxNNthLQETkc/yaX7M4qK0g="
    ];
  };

  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs/nixos-26.11";
    nixpkgs-unstable.url = "github:NixOS/nixpkgs/nixos-unstable";
    home-manager = {
      url = "github:nix-community/home-manager/release-26.11";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    nix-index-database = {
      url = "github:nix-community/nix-index-database";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    # copyparty ships its NixOS module (services.copyparty) in-tree; nixpkgs
    # only provides the package.
    copyparty = {
      url = "github:9001/copyparty";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    sops-nix = {
      url = "github:Mic92/sops-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    # nca — the Growing-NCA playground (a static site) ships its own NixOS
    # module (services.nca-playground) and builds the frontend from npm deps.
    nca = {
      url = "github:smufa/nca";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    comin = {
      url = "github:nlewo/comin";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    disko = {
      url = "github:nix-community/disko";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    impermanence = {
      url = "github:nix-community/impermanence";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    # Keep llm-agents' own nixpkgs pin so the opencode-browse package hits the
    # Numtide binary cache instead of rebuilding from a mismatched stable pkgs.
    llm-agents.url = "github:numtide/llm-agents.nix";
  };

  outputs =
    {
      self,
      nixpkgs,
      nixpkgs-unstable,
      home-manager,
      nix-index-database,
      copyparty,
      sops-nix,
      nca,
      comin,
      disko,
      impermanence,
      llm-agents,
    }:
    let
      system = "x86_64-linux";

      # Bleeding-edge package set, shared by every host and the home config.
      unstable = import nixpkgs-unstable {
        inherit system;
        config = {
          allowUnfree = true;
          cudaCapabilities = [ "6.1" ];
        };
        overlays = [
          (_final: prev: {
            cudaPackages = prev.cudaPackages_12_9;
          })
        ];
      };

      keyData = import ./keys/machines.nix { inherit (nixpkgs) lib; };
      inherit (keyData) machines sshKeysFor;

      scratchpad = nixpkgs.legacyPackages.${system}.callPackage ./packages/scratchpad { };

      # Host registry: host name -> home-manager variant, derived from the
      # machine/key registry.
      hosts = nixpkgs.lib.mapAttrs (_: machine: machine.homeVariant) machines;

      mkSystem =
        host: homeVariant:
        nixpkgs.lib.nixosSystem {
          inherit system;
          specialArgs = {
            inherit
              copyparty
              machines
              nca
              homeVariant
              scratchpad
              sshKeysFor
              ;
            cominPackage = comin.packages.${system}.comin;
            hostName = host;
            opencode-browse = llm-agents.packages.${system}.opencode-browse;
            pkgs-unstable = unstable;
          };
          modules = [
            nix-index-database.nixosModules.default
            # Secrets are opt-in per host (declare sops.secrets + a host key);
            # the module is inert on hosts that declare none.
            sops-nix.nixosModules.sops
            home-manager.nixosModules.home-manager
            comin.nixosModules.default
            ./modules/common.nix
            ./modules/home-manager.nix
            ./modules/comin.nix
            ./nodes/${host}/configuration.nix
          ]
          ++ nixpkgs.lib.optional (host == "vps") disko.nixosModules.disko
          ++ nixpkgs.lib.optional (host == "vps") impermanence.nixosModules.impermanence;
        };
    in
    {
      formatter.${system} = nixpkgs.legacyPackages.${system}.nixfmt;

      packages.${system} = {
        inherit scratchpad;
      };

      nixosConfigurations = nixpkgs.lib.mapAttrs mkSystem hosts;
    };
}
