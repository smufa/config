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

          pw-loopback \
            --capture "$source" \
            --capture-props '{"node.dont-fallback": true}' \
            --playback "$sink" &
          loopback_pid=$!

          while kill -0 "$loopback_pid" 2>/dev/null; do
            if ! pw-dump | jq -e --arg source "$source" '
              any(.[];
                .type == "PipeWire:Interface:Node"
                and (.info.props["node.name"]? // "") == $source
              )
            ' >/dev/null; then
              echo "Bluetooth source disappeared; stopping loopback"
              kill "$loopback_pid" 2>/dev/null || true
              break
            fi
            sleep 1
          done

          wait "$loopback_pid" 2>/dev/null || true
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
