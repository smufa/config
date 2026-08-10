# pi extensions

Extensions for the [pi](https://github.com/earendil-works/pi) coding agent,
managed by this flake (see `programs.pi.coding-agent.extensions` in
`nodes/tablet/configuration.nix`).

| File | Adds | Purpose |
|------|------|---------|
| `nix-rebuild.ts` | `nixos_rebuild` tool, `/rebuild` command | Build/deploy NixOS configurations via `nixos-rebuild --flake .#<host>` (switch/boot/test/build/dry-build/dry-run, optional `--target-host`, optional `sudo` for local activation). Prompts for confirmation. |
| `flake-gate.ts` | edit gate, `flake_check` tool, `/flake-check` command | Blocks `edit`/`write` calls on flake files that fail `nix fmt --check`; full validation (`nix fmt` + `nix flake check` + optional host toplevel build) on demand. |
| `permission-gate.ts` | bash confirmation gate | Prompts before destructive shell commands (`rm -rf`, `sudo`, chmod 777, mkfs/dd/fdisk, `git push --force`…). Blocks them in non-interactive mode. |

## Requirements

- `nix` (and `nixos-rebuild` on NixOS) on PATH. On the tablet these are
  provided by the host system since pi runs with user permissions (no jail).
- `flake.nix` must define a `formatter` output for `nix fmt` to work (already
  added: `nixfmt`).

## Notes

- The extensions set `NIX_REMOTE=daemon` and
  `NIX_CONFIG='experimental-features = nix-command flakes'` when invoking
  nix, so they also work inside sandboxed environments that hide the client
  config (e.g. the previous bwrap jail).
- The edit gate only blocks when `nix` is reachable; without it the gate
  reports once and passes everything through.
- `switch|boot|test` activate the local system and need root — pass
  `sudo: true` (requires passwordless sudo) or use `targetHost`
  (e.g. `root@other-host`) for remote deployment.
- Loading on other machines: copy the `.ts` files to `~/.pi/agent/extensions/`
  (global) or `.pi/extensions/` (project-local) for auto-discovery.
