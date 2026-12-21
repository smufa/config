#!/usr/bin/env bash
set -euo pipefail

data_dir="${DATA_DIR:-/var/lib/scratchpad}"
current="$data_dir/current.txt"
snapshots="$data_dir/snapshots"

mkdir -p "$snapshots"

if [[ -f "$current" ]]; then
  today="$(date -u +%F)"
  dest="$snapshots/$today.txt"
  if [[ ! -f "$dest" ]] || ! cmp -s "$current" "$dest"; then
    tmp="$dest.tmp.$$"
    install -m 0600 -- "$current" "$tmp"
    mv -- "$tmp" "$dest"
  fi
fi

shopt -s nullglob
files=("$snapshots"/[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9].txt)
count=${#files[@]}
if (( count > 30 )); then
  for (( i = 0; i < count - 30; i++ )); do
    rm -f -- "${files[i]}"
  done
fi
