{
  pkgs,
  ...
}:

{
  # User-level packages shared by every host (desktop and headless).
  home.packages = with pkgs; [
    git
    distrobox
    nil
    nixfmt
    helix
    opencode
  ];
}
