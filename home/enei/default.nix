{
  config,
  pkgs,
  ...
}:

{
  imports = [
    ./bluetooth-receiver.nix
    ./opencode.nix
    ./programs.nix
    ./dotfiles.nix
  ];

  home.username = "enei";
  home.homeDirectory = "/home/enei";

  home.stateVersion = "25.11";

  home.sessionVariables = {
    DBX_CONTAINER_HOME_PREFIX = "~/Distroboxes";
  };

  # Let Home Manager install and manage itself.
  programs.home-manager.enable = true;
}
