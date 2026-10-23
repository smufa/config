{
  ...
}:

{
  hardware.graphics.enable = true;
  services.xserver.videoDrivers = [ "nvidia" ];
  # GTX 1070 (Pascal) is no longer supported by the current production driver;
  # it needs NVIDIA's long-lived 580 (LTSB) branch.
  hardware.nvidia.branch = "legacy_580";
  hardware.nvidia.open = false;
  hardware.nvidia-container-toolkit.enable = true;
  hardware.nvidia.modesetting.enable = true;

  # Enable touchpad support (enabled default in most desktopManager).
  services.libinput.enable = true;
}
