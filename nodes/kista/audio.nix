{
  pkgs,
  ...
}:

let
  # Stereo -> 5.1 upmix settings from PipeWire's 20-upmix.conf example.
  upmix = {
    "stream.properties" = {
      "channelmix.upmix" = true;
      "channelmix.upmix-method" = "psd";
      "channelmix.lfe-cutoff" = 150;
      "channelmix.fc-cutoff" = 12000;
      "channelmix.rear-delay" = 12.0;
    };
  };
in
{
  # kista's ASUS PRIME B350M-A uses a Realtek ALC887-VD with three rear
  # jacks. The kernel supports retasking the blue line-in as surround and the
  # pink mic as center/LFE (multi-IO), but the card defaults to "2ch".
  # Switch it to "6ch" before PipeWire probes the card so the analog 5.1
  # profile becomes available.
  systemd.services.alc887-channel-mode = {
    description = "Set ALC887 analog jack retasking to 6-channel mode";
    wantedBy = [ "multi-user.target" ];
    before = [ "display-manager.service" ];
    serviceConfig = {
      Type = "oneshot";
      RemainAfterExit = true;
    };
    script = ''
      i=0
      while [ "$i" -lt 100 ]; do
        if ${pkgs.alsa-utils}/bin/amixer -c Generic cget name='Channel Mode' >/dev/null 2>&1; then
          ${pkgs.alsa-utils}/bin/amixer -c Generic cset name='Channel Mode' 2
          exit 0
        fi
        i=$((i + 1))
        ${pkgs.coreutils}/bin/sleep 0.1
      done
      echo "ALC887 audio card (Generic) not found" >&2
      exit 1
    '';
  };

  # Prefer the analog 5.1 profile on the onboard Realtek card once it is
  # exposed, keeping stereo as a fallback.
  services.pipewire.wireplumber.extraConfig."51-alc887-surround51" = {
    "device.profile.priority.rules" = [
      {
        matches = [
          {
            "device.name" = "alsa_card.pci-0000_0a_00.4";
          }
        ];
        actions = {
          update-props = {
            priorities = [
              "output:analog-surround-51"
              "output:analog-surround-51+input:analog-stereo"
              "output:analog-stereo"
            ];
          };
        };
      }
    ];
  };

  # Let stereo content use all 5.1 channels, and advertise 5.1 as the
  # PipeWire-Pulse server's default layout. Chromium asks the server for its
  # default channel map and otherwise caps Web Audio output at 2 channels,
  # even when the active sink itself is 5.1.
  services.pipewire.extraConfig = {
    pipewire."20-alc887-upmix" = upmix;
    client."20-alc887-upmix" = upmix;
    "pipewire-pulse" = {
      "20-alc887-upmix" = upmix;
      "10-alc887-surround-default" = {
        "pulse.properties" = {
          "pulse.default.position" = [
            "FL"
            "FR"
            "FC"
            "LFE"
            "RL"
            "RR"
          ];
        };
      };
    };
  };
}
