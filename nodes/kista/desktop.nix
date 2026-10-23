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
  '';
}
