{
  ...
}:

{
  imports = [
    ./hardware-configuration.nix
    ../../modules/desktop.nix
  ];

  networking.hostName = "l14";

  powerManagement.enable = true;
  services.logind.settings.Login = {
    HandleLidSwitch = "suspend-then-hibernate";
    HandlePowerKey = "suspend-then-hibernate";
    IdleAction = "suspend-then-hibernate";
  };

  services.gnome.tinysparql.enable = true;
  services.gnome.localsearch.enable = true;

  virtualisation = {
    containers.enable = true;
    podman = {
      enable = true;
      dockerCompat = true;
      defaultNetwork.settings.dns_enabled = true; # Required for containers under podman-compose to be able to talk to each other.
    };
  };

  services.printing.enable = true;

  # User-level packages live in home/enei (home-manager).
  users.users.enei = {
    extraGroups = [
      "networkmanager"
      "wheel"
      "dialout"
    ];
  };

  programs.firefox.enable = true;
  programs.nix-ld.enable = true;

  boot.binfmt.emulatedSystems = [ "aarch64-linux" ];

  networking.firewall.enable = false;
}
