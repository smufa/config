{
  ...
}:

{
  imports = [ ./hardware-configuration.nix ];

  networking.hostName = "bc250";

  users.users.enei = {
    extraGroups = [
      "networkmanager"
      "wheel"
    ];
  };

  services.openssh.enable = true;
  networking.firewall.enable = false;
}
