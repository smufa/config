#!/usr/bin/env bash
set -euo pipefail

DEV_UUID="comin-status-dev@enei.si"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/../../../.." && pwd)"
SRC_DIR="$REPO_ROOT/modules/gnome-extensions/comin-status"
EXT_BASE="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions"
DEST_DIR="$EXT_BASE/$DEV_UUID"

if [[ ${1:-} == "--clean" ]]; then
  gnome-extensions disable "$DEV_UUID" >/dev/null 2>&1 || true
  rm -rf "$DEST_DIR"
  echo "Removed dev extension $DEV_UUID"
  exit 0
fi

if [[ $# -gt 0 ]]; then
  echo "Usage: $(basename "$0") [--clean]" >&2
  exit 2
fi

COMIN="${COMIN:-$(command -v comin || true)}"
COMIN="${COMIN:-/run/current-system/sw/bin/comin}"
JOURNALCTL="${JOURNALCTL:-$(command -v journalctl || true)}"
JOURNALCTL="${JOURNALCTL:-/run/current-system/sw/bin/journalctl}"
SYSTEMCTL="${SYSTEMCTL:-$(command -v systemctl || true)}"
SYSTEMCTL="${SYSTEMCTL:-/run/current-system/sw/bin/systemctl}"

for bin in "$COMIN" "$JOURNALCTL" "$SYSTEMCTL"; do
  if [[ ! -x $bin ]]; then
    echo "error: required executable not found: $bin" >&2
    exit 1
  fi
done

mkdir -p "$EXT_BASE"
stage="$(mktemp -d "$EXT_BASE/.${DEV_UUID}.XXXXXX")"
trap 'rm -rf "$stage"' EXIT

install -m 0644 \
  "$SRC_DIR/metadata.json" \
  "$SRC_DIR/extension.js" \
  "$SRC_DIR/stylesheet.css" \
  "$stage/"

sed -i \
  -e "s|\"uuid\": *\"[^\"]*\"|\"uuid\": \"$DEV_UUID\"|" \
  -e "s|\"name\": *\"[^\"]*\"|\"name\": \"Comin Status (dev)\"|" \
  "$stage/metadata.json"

sed -i \
  -e "s|@COMIN@|$COMIN|g" \
  -e "s|@JOURNALCTL@|$JOURNALCTL|g" \
  -e "s|@SYSTEMCTL@|$SYSTEMCTL|g" \
  "$stage/extension.js"

rm -rf "$DEST_DIR"
mv "$stage" "$DEST_DIR"
trap - EXIT

echo "Synced $SRC_DIR -> $DEST_DIR"

if command -v gnome-extensions >/dev/null 2>&1; then
  if ! gnome-extensions list --enabled 2>/dev/null | grep -qxF "$DEV_UUID"; then
    hot_reload_active=false
    if gnome-extensions info hot-reload@thesalaty.github.io 2>/dev/null | grep -q '^  State: ACTIVE'; then
      hot_reload_active=true
    fi

    if $hot_reload_active; then
      for _ in {1..10}; do
        if gnome-extensions enable "$DEV_UUID" >/dev/null 2>&1; then
          break
        fi
        sleep 0.3
      done
    fi

    if ! gnome-extensions list --enabled 2>/dev/null | grep -qxF "$DEV_UUID"; then
      echo "Dev extension is not enabled yet. Activate hot-reload@thesalaty.github.io (log out/in once after installing it), then run:"
      echo "  gnome-extensions enable $DEV_UUID"
    fi
  fi
fi
