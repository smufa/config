{
  pkgs,
  ...
}:

{
  # GUI variant: full desktop user environment.
  imports = [
    ./packages-base.nix
    ./packages.nix
    ./dconf.nix
    ./mosaicwm.nix
  ];

  programs.vscodium = {
    enable = true;
    package = pkgs.vscodium;
    profiles.default.extensions = with pkgs.vscode-extensions; [
      jnoortheen.nix-ide
    ];
  };

  programs.gnome-shell = {
    enable = true;
    extensions = with pkgs.gnomeExtensions; [
      { package = appindicator; }
      { package = launch-new-instance; }
      { package = gsconnect; }
    ];
  };
}
