{
  config,
  lib,
  pkgs,
  modulesPath,
  ...
}:

{
  imports = [
    (modulesPath + "/installer/scan/not-detected.nix")
  ];

  boot.initrd.availableKernelModules = [
    "nvme"
    "xhci_pci"
    "usb_storage"
    "usbhid"
    "sd_mod"
    "sdhci_pci"
  ];
  boot.initrd.kernelModules = [ ];
  boot.kernelModules = [ "kvm-amd" ];
  boot.extraModulePackages = [ ];

  boot.resumeDevice = "/dev/disk/by-uuid/cb7702cb-ee6d-42c5-ae9a-279a8ed4951f";
  boot.kernelParams = [ "resume_offset=6883961" ];

  # fileSystems."/swap" = {
  #   device = "/dev/disk/by-uuid/679a975b-3da1-4bac-ada1-740692d81d78";
  #   fsType = "btrfs";
  #   options = [ "subvol=swap" "noatime" ];
  # };

  swapDevices = [ { device = "/swap/swapfile"; } ];

  fileSystems."/" = {
    device = "/dev/mapper/luks-679a975b-3da1-4bac-ada1-740692d81d78";
    fsType = "btrfs";
    options = [ "subvol=@" ];
  };

  boot.initrd.luks.devices."luks-679a975b-3da1-4bac-ada1-740692d81d78".device =
    "/dev/disk/by-uuid/679a975b-3da1-4bac-ada1-740692d81d78";

  fileSystems."/home" = {
    device = "/dev/mapper/luks-679a975b-3da1-4bac-ada1-740692d81d78";
    fsType = "btrfs";
    options = [ "subvol=@home" ];
  };

  fileSystems."/boot" = {
    device = "/dev/disk/by-uuid/21FA-D620";
    fsType = "vfat";
    options = [
      "fmask=0077"
      "dmask=0077"
    ];
  };

  # swapDevices = [ ];

  nixpkgs.hostPlatform = lib.mkDefault "x86_64-linux";
  hardware.cpu.amd.updateMicrocode = lib.mkDefault config.hardware.enableRedistributableFirmware;
}
