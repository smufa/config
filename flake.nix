{
  description = "My flake";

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
    pi = {
      url = "github:lukasl-dev/pi.nix";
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
  };

  outputs =
    {
      self,
      nixpkgs,
      nixpkgs-unstable,
      home-manager,
      nix-index-database,
      pi,
      copyparty,
      sops-nix,
      nca,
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

      mkSystem =
        host:
        nixpkgs.lib.nixosSystem {
          inherit system;
          specialArgs = {
            inherit pi copyparty nca;
            pkgs-unstable = unstable;
          };
          modules = [
            nix-index-database.nixosModules.default
            # Secrets are opt-in per host (declare sops.secrets + a host key);
            # the module is inert on hosts that declare none.
            sops-nix.nixosModules.sops
            ./modules/common.nix
            ./nodes/${host}/configuration.nix
          ];
        };

      mkHome =
        variant:
        home-manager.lib.homeManagerConfiguration {
          pkgs = import nixpkgs { inherit system; };
          extraSpecialArgs = {
            pkgs-unstable = unstable;
          };
          modules = [
            ./home/enei/default.nix
            ./home/enei/${variant}.nix
          ];
        };
    in
    {
      formatter.${system} = nixpkgs.legacyPackages.${system}.nixfmt;

      nixosConfigurations = {
        bc250 = mkSystem "bc250";
        kista = mkSystem "kista";
        l14 = mkSystem "l14";
        tablet = mkSystem "tablet";
      };

      homeConfigurations = {
        "enei-gui" = mkHome "gui";
        "enei-headless" = mkHome "headless";
      };

      # `nix flake check` never descends into homeConfigurations, so expose the
      # activation packages as checks. Build one component at a time with
      #   nix build .#checks.x86_64-linux.home-enei-gui
      checks.${system} = {
        home-enei-gui = self.homeConfigurations."enei-gui".activationPackage;
        home-enei-headless = self.homeConfigurations."enei-headless".activationPackage;
      };
    };
}
