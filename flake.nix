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
  };

  outputs = { self, nixpkgs, nixpkgs-unstable, home-manager, nix-index-database }: {

    nixosConfigurations.tablet = nixpkgs.lib.nixosSystem {
      system = "x86_64-linux";
      modules = [
        nix-index-database.nixosModules.default
        ./nodes/tablet/configuration.nix
      ];
    };

    nixosConfigurations.bc250 = nixpkgs.lib.nixosSystem {
      system = "x86_64-linux";
      modules = [
        nix-index-database.nixosModules.default
        ./nodes/bc250/configuration.nix
      ];
    };

    nixosConfigurations.l14 = nixpkgs.lib.nixosSystem {
      system = "x86_64-linux";
      modules = [
        nix-index-database.nixosModules.default
        ./nodes/l14/configuration.nix
      ];
    };

    nixosConfigurations.kista = nixpkgs.lib.nixosSystem {
      system = "x86_64-linux";
      specialArgs = { pkgs-unstable = import nixpkgs-unstable { system = "x86_64-linux"; config.allowUnfree = true; config.cudaCapabilities = [ "6.1" ]; }; };
      modules = [
        nix-index-database.nixosModules.default
        ./nodes/kista/configuration.nix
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
