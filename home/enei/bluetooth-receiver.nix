{
  lib,
  hostName,
  pkgs,
  ...
}:
let
  receiverScript = pkgs.writeShellApplication {
    name = "bluetooth-receiver";
    runtimeInputs = with pkgs; [
      pipewire
      jq
      coreutils
    ];
    text = ''
      set -euo pipefail
      sink="alsa_output.pci-0000_0a_00.4.analog-surround-51"

      while true; do
        source="$(
          pw-dump | jq -r '
            .[]
            | select(.type == "PipeWire:Interface:Node")
            | .info.props["node.name"]? // empty
            | select(startswith("bluez_input."))
          ' | head -n 1
        )"

        if [ -n "$source" ]; then
          echo "Starting Bluetooth receiver loopback: $source -> $sink"
          pw-loopback --capture "$source" --playback "$sink" || true
          echo "Bluetooth loopback ended; waiting for a source..."
        fi

        sleep 2
      done
    '';
  };
in
{
  config = lib.mkIf (hostName == "kista") {
    systemd.user.services.bluetooth-receiver = {
      Unit = {
        Description = "Route Bluetooth A2DP input to kista's analog 5.1 speakers";
        After = [
          "pipewire.service"
          "wireplumber.service"
        ];
        PartOf = [ "pipewire.service" ];
      };
      Service = {
        ExecStart = lib.getExe receiverScript;
        Restart = "always";
        RestartSec = 2;
      };
      Install.WantedBy = [ "default.target" ];
    };
  };
}
