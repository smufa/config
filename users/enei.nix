{ config, pkgs, ... }:

{
  # Home Manager needs a bit of information about you and the
  # paths it should manage.
  home.username = "enei";
  home.homeDirectory = "/home/enei";

  # Packages that should be installed to the user profile.
  home.packages = [
  ];

  home.stateVersion = "25.11";

  # Let Home Manager install and manage itself.
  programs.home-manager.enable = true;
}
