{
  pkgs,
  ...
}:

{
  # Auto-login into GNOME (GNOME itself comes from modules/desktop.nix).
  services.displayManager.autoLogin = {
    enable = true;
    user = "enei";
  };

  # Extra GNOME apps excluded on top of modules/desktop.nix.
  environment.gnome.excludePackages = with pkgs; [
    cheese # photo booth
    simple-scan # document scanner
  ];

  # uinput is used by sunshine for input injection.
  hardware.uinput.enable = true;
  services.udev.extraRules = ''
    KERNEL=="uinput", MODE="0660", GROUP="uinput", SYMLINK+="uinput"

    # OverSteer (Flatpak) needs write access to the Logitech Driving Force GT's
    # hid-lg4ff sysfs attributes. Mirrors OverSteer's 99-logitech-wheel-perms.rules.
    ACTION!="remove", SUBSYSTEM=="hid", DRIVER=="logitech", ATTRS{idVendor}=="046d", ATTRS{idProduct}=="c29a", RUN+="${pkgs.bash}/bin/bash -c 'cd %S%p && ${pkgs.coreutils}/bin/chmod 0666 alternate_modes combine_pedals range 2>/dev/null || true'"
  '';
}
