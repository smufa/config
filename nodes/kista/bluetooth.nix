{ ... }:

{
  # Bluetooth adapter on kista — used as an A2DP receiver (phone -> speakers).
  # Pair once from GNOME Settings -> Bluetooth; trust/reconnect state persists
  # in /var/lib/bluetooth.
  hardware.bluetooth = {
    enable = true;
    powerOnBoot = true;
  };
}
