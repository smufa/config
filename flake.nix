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
  };

  outputs =
    {
      self,
      nixpkgs,
      nixpkgs-unstable,
      home-manager,
      nix-index-database,
      pi,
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
            inherit pi;
            pkgs-unstable = unstable;
          };
          modules = [
            nix-index-database.nixosModules.default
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
