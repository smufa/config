{
  disko.devices = {
    disk.main = {
      type = "disk";
      device = "/dev/sda";
      content = {
        type = "gpt";
        partitions = {
          # 1 MiB BIOS boot partition; GRUB embeds its core image here and
          # disko configures boot.loader.grub.devices from it.
          boot = {
            size = "1M";
            type = "EF02";
            priority = 1;
          };
          # Separate /boot so kernels and GRUB config survive the tmpfs root.
          bootfs = {
            size = "1G";
            priority = 2;
            content = {
              type = "filesystem";
              format = "ext4";
              mountpoint = "/boot";
            };
          };
          # Persistent Nix store, sized independently from application data.
          nix = {
            size = "12G";
            priority = 3;
            content = {
              type = "filesystem";
              format = "ext4";
              mountpoint = "/nix";
            };
          };
          # Everything else that must survive a reboot lives under /persist
          # (see impermanence.nix).
          persist = {
            size = "100%";
            priority = 4;
            content = {
              type = "filesystem";
              format = "ext4";
              mountpoint = "/persist";
            };
          };
        };
      };
    };

    # Root filesystem is a fresh tmpfs on every boot.
    nodev."/" = {
      fsType = "tmpfs";
      mountOptions = [
        "size=2G"
        "mode=755"
      ];
    };
  };
}
