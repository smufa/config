# pi extensions

This repo splits pi extensions between **system-wide** and **project-local**:

| Location | Extensions | Scope |
|----------|-----------|-------|
| `.pi/extensions/` (this project) | `nix-rebuild.ts`, `flake-gate.ts` | Loaded only when pi runs inside this repo (project trust required). The nix tooling — they only make sense in this flake repo. |
| `pi/extensions/` → wired via `programs.pi.coding-agent.extensions` in `nodes/tablet/configuration.nix` | `permission-gate.ts` | Loaded on every pi invocation (general safety net, not nix-specific). |

## Project-local (`.pi/extensions/`)

| File | Adds | Purpose |
|------|------|---------|
| `nix-rebuild.ts` | `nixos_rebuild` tool, `/rebuild` command | Build/deploy NixOS configurations via `nixos-rebuild --flake .#<host>` (switch/boot/test/build/dry-build/dry-run, optional `--target-host`, optional `sudo` for local activation). Prompts for confirmation. |
| `flake-gate.ts` | edit gate, `flake_check` tool, `/flake-check` command | Blocks `edit`/`write` calls on flake files that fail `nix fmt --check`; full validation (`nix fmt` + `nix flake check` + optional host toplevel build) on demand. |

These load via auto-discovery from `.pi/extensions/` (requires project trust) and
hot-reload with `/reload` — no system rebuild needed when editing them.

## System-wide (`pi/extensions/`)

### `permission-gate.ts`

Confirmation gate for destructive shell commands (`rm -rf`, `sudo`, chmod 777,
`mkfs`/`dd` to block devices, `git push --force`…). Blocks them in
non-interactive mode.

Ships via the NixOS config, so changes to it need a `nixos-rebuild
switch` (the wrapper bakes a store copy).

## Requirements

- `nix` (and `nixos-rebuild` on NixOS) on PATH.
- `flake.nix` defines a `formatter` output for `nix fmt` (already added: `nixfmt`).

## Notes

- The extensions set `NIX_REMOTE=daemon` and
  `NIX_CONFIG='experimental-features = nix-command flakes'` when invoking nix.
- The edit gate only blocks when `nix` is reachable; without it the gate
  reports once and passes everything through.
- `switch|boot|test` activate the local system and need root — pass
  `sudo: true` (requires passwordless sudo) or use `targetHost`
  (e.g. `root@other-host`) for remote deployment.
- On other machines, copy the project-local `.ts` files to `~/.pi/agent/extensions/`
  if you want them globally there.
