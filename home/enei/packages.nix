{
  pkgs,
  ...
}:

{
  # Desktop-only user packages (vscodium is installed via programs.vscode).
  home.packages = with pkgs; [
    gnome-terminal
    gnome-tweaks
  ];
}
