{
  pkgs,
  ...
}:

{
  # Shared desktop (GNOME) configuration for GUI hosts.

  # Enable the X11 windowing system.
  services.xserver.enable = true;

  # Enable the GNOME Desktop Environment.
  services.displayManager.gdm.enable = true;
  services.desktopManager.gnome.enable = true;

  xdg.portal.enable = true;

  environment.gnome.excludePackages = with pkgs; [
    # baobab      # disk usage analyze
    # cheese # photo booth
    # eog         # image viewer
    # epiphany    # web browser
    gedit # text editor
    # simple-scan # document scanner
    # totem       # video player
    yelp # help viewer
    # evince      # document viewer
    # file-roller # archive manager
    geary # email client
    # seahorse    # password manager
    gnome-console
    gnome-software
    # these should be self explanatory
    # gnome-calculator gnome-calendar gnome-characters gnome-clocks gnome-contacts
    # gnome-font-viewer gnome-logs gnome-maps gnome-music gnome-photos gnome-screenshot
    # gnome-system-monitor gnome-weather gnome-disk-utility pkgs.gnome-connections
  ];

  # Enable sound with pipewire.
  services.pulseaudio.enable = false;
  security.rtkit.enable = true;
  services.pipewire = {
    enable = true;
    alsa.enable = true;
    alsa.support32Bit = true;
    pulse.enable = true;
    # If you want to use JACK applications, uncomment this
    # jack.enable = true;

    # use the example session manager (no others are packaged yet so this is enabled by default,
    # no need to redefine it in your config for now)
    # media-session.enable = true;
  };

  services.flatpak.enable = true;

  # Firmware updates (desktop/laptop hosts).
  services.fwupd.enable = true;
}
