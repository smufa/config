{
  description = "My flake";

  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs/nixos-25.11";
    home-manager = {
      url = "github:nix-community/home-manager/release-25.11";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    nix-index-database = {
      url = "github:nix-community/nix-index-database";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs = { self, nixpkgs, home-manager, nix-index-database }: {

    nixosConfigurations.l14 = nixpkgs.lib.nixosSystem {
      system = "x86_64-linux";
      modules = [
        nix-index-database.darwinModules.nix-index
        ./configuration.nix
      ];
    };

    homeConfigurations.enei = home-manager.lib.homeManagerConfiguration {
      pkgs = import nixpkgs { system = "x86_64-linux"; };
      modules = [
        ./users/enei.nix      
      ];
    };
  };
}
