{
  cominPackage,
  homeVariant,
  hostName,
  opencode-browse,
  pkgs-unstable,
  ...
}:

{
  # Home Manager is integrated into each NixOS generation, so comin deploys the
  # system and the user environment together.
  home-manager = {
    useGlobalPkgs = true;
    useUserPackages = true;
    extraSpecialArgs = {
      inherit
        cominPackage
        hostName
        opencode-browse
        pkgs-unstable
        ;
    };
    users.enei = {
      imports = [
        ../home/enei/default.nix
        ../home/enei/${homeVariant}.nix
      ];
    };
  };
}
