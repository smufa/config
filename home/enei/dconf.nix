{
  ...
}:

{
  # GNOME user settings (managed by home-manager).
  dconf.enable = true;

  dconf.settings."org/gnome/shell" = {
    disable-user-extensions = false;
  };
}
