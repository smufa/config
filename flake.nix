{
  description = "My flake";

  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs/nixos-26.05";
    nixpkgs-unstable.url = "github:NixOS/nixpkgs/nixos-unstable";
    home-manager = {
      url = "github:nix-community/home-manager/release-26.05";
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
      };

      mkSystem =
        host:
        nixpkgs.lib.nixosSystem {
          inherit system;
          specialArgs = {
            inherit pi copyparty;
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
        tablet = mkSystem "tablet";
        bc250 = mkSystem "bc250";
        l14 = mkSystem "l14";
        kista = mkSystem "kista";
      };

      homeConfigurations = {
        "enei-gui" = mkHome "gui";
        "enei-headless" = mkHome "headless";
      };
    };
}
