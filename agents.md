# agents.md — Project Overview

This repository is a **NixOS flake** that manages the author's machines and
user environment. It defines 4 NixOS hosts (`nixosConfigurations`) and 2
standalone home-manager profiles (`homeConfigurations`), plus a set of **pi
coding-agent extensions**.

## Flake

**Inputs:**

| Input | Ref | Purpose |
|-------|-----|---------|
| `nixpkgs` | `nixos-26.05` | Stable channel for NixOS modules + most packages |
| `nixpkgs-unstable` | `nixos-unstable` | Bleeding-edge packages (shared `unstable` set) |
| `home-manager` | `release-26.05` | User environment (follows `nixpkgs`) |
| `nix-index-database` | — | `nix-locate` / `comma` support (follows `nixpkgs`) |
| `pi` | `lukasl-dev/pi.nix` | pi coding-agent NixOS module (follows `nixpkgs`) |

**Outputs:**

- `formatter` — `nixfmt` (enforced by the flake-gate extension).
- `nixosConfigurations` — `tablet`, `bc250`, `l14`, `kista`.
- `homeConfigurations` — `enei-gui` (desktop), `enei-headless` (servers).

**Key convention — `unstable` package set:** `flake.nix` builds one
`unstable = import nixpkgs-unstable { config.allowUnfree = true; cudaCapabilities = ["6.1"]; }`
set that is threaded into every host as the `pkgs-unstable` special arg and
into home-manager via `extraSpecialArgs.pkgs-unstable`. Use `pkgs-unstable`
for cutting-edge packages; `pkgs` stays on the stable channel.

## Directory layout

```
flake.nix                  # inputs + nixosConfigurations + homeConfigurations
modules/
  common.nix               # shared by all hosts (boot, locale, nix settings, user, fish)
  gui.nix                  # shared GNOME/X11 desktop (imported by GUI hosts)
nodes/<host>/
  configuration.nix        # per-host config
  hardware-configuration.nix  # nixos-generate-config output (hardware)
  rtl88x2eu.nix            # (tablet) out-of-tree wifi driver pkg (8812eu, imported)
home/enei/
  default.nix              # username/home/stateVersion + imports programs.nix, dotfiles.nix
  gui.nix                  # desktop variant (imports packages, dconf, mosaicwm, vscodium)
  headless.nix             # shell-only variant (imports packages-base)
  programs.nix             # git, fish, ssh configs
  packages-base.nix        # packages on every host (git, distrobox, nil, nixfmt, helix)
  packages.nix             # desktop-only packages (gnome-terminal, gnome-tweaks)
  dconf.nix                # GNOME dconf settings
  mosaicwm.nix             # MosaicWM GNOME Shell extension built from upstream git
  dotfiles.nix             # placeholder for home-manager-managed dotfiles
.pi/extensions/            # project-local pi extensions (auto-discovered)
  flake-gate.ts, nix-rebuild.ts, home-manager.ts
pi/extensions/             # system-wide pi extension (permission-gate.ts)
agents.md                  # this file
```

## Hosts

### `tablet` — Intel 2-in-1 laptop (desktop)
- GNOME desktop (`modules/gui.nix`).
- Runs pi coding-agent **system-wide** via `programs.pi.coding-agent` +
  `pi.nixosModules.default`; the `permission-gate` extension is wired here.
- podman, printing, firefox, keyd, `aarch64-linux` binfmt, USB serial udev rules.
- **Waydroid** (`virtualisation.waydroid`, `package = pkgs.waydroid-nftables`,
  `pkgs.wl-clipboard` for clipboard sharing). Requires a Wayland session.
  `waydroid-nftables` is mandatory: the 6.18 kernel has no legacy `ip_tables`
  module, but `pkgs.iptables` still ships `iptables-legacy`, which the default
  iptables-based net script prefers and fails on. Android images are *not*
  declarative — after the first switch run `sudo waydroid init` (add
  `-s GAPPS -f` for Play Store), then `sudo systemctl restart
  waydroid-container` and `waydroid session start`.
- Out-of-tree `rtl88x2eu` wifi driver is built and loaded as `8812eu`.

### `kista` — NVIDIA desktop / "home server" (desktop)
- GNOME desktop; **GeForce GTX 1070 (Pascal, compute 6.1)**.
- **NVIDIA driver pinned to `hardware.nvidia.branch = "legacy_580"`** — newer
  production drivers (595.x) dropped Pascal, so keep it on the 580 LTSB branch.
  `cudaCapabilities = ["6.1"]` is set accordingly.
- Custom networking: no NetworkManager; static IP on `enp6s0` + wpa_supplicant
  on `wlp7s0`; `dnsmasq` for `.enei.si` LAN resolution.
- WireGuard mesh hub: `mesh` (10.2.2.1) + `wgautomesh`.
- Services: sunshine (CUDA), ollama (`pkgs-unstable.ollama-cuda`), caddy
  (reverse proxy), openssh, podman, nix-ld.
- **AliasVault** (`virtualisation.oci-containers.containers.aliasvault`): the
  all-in-one podman container served at https://aliasvault.enei.si, with Caddy
  terminating TLS and proxying to `127.0.0.1:8080`. Data lives on
  `/data/aliasvault` (bind mounts for `database/logs/secrets/certificates`);
  ports 25/587 are published for private-domain email aliases
  (`aliasvault.enei.si`, MX → same name). The admin password is set after first
  start with `podman exec -it aliasvault aliasvault reset-admin-password -y`.
- Uses the `cache.nixos-cuda.org` substituter.

### `l14` — AMD laptop (desktop)
- GNOME desktop; suspend-then-hibernate on lid/power/idle.
- WireGuard mesh node (10.2.2.2) + `wgautomesh`.
- podman, printing, firefox, tinysparql/localsearch, `aarch64-linux` binfmt, nix-ld.

### `bc250` — AMD headless server
- No GUI (does **not** import `modules/gui.nix`).
- WireGuard mesh node (10.2.2.3) + `wgautomesh`.
- openssh enabled; firewall disabled.

## home-manager

Two profiles, both for user `enei` (`/home/enei`, `stateVersion 25.11`):

- **`enei-gui`** (`home/enei/gui.nix`) — desktop: base + extra packages,
  dconf, MosaicWM GNOME Shell extension (built from upstream git, GNOME 50),
  vscodium with nix-ide, gnome-shell extensions (appindicator,
  launch-new-instance, gsconnect).
- **`enei-headless`** (`home/enei/headless.nix`) — shell tools only.

Apply with `home-manager switch --flake .#enei-gui` / `.#enei-headless`
(or the `home_manager` tool).

## pi coding-agent extensions

Split between project-local and system-wide scopes:

| Location | Files | Scope |
|----------|-------|-------|
| `.pi/extensions/` | `flake-gate.ts`, `nix-rebuild.ts`, `home-manager.ts` | Loaded only inside this repo (project trust). Auto-discovered, hot-reload via `/reload`. |
| `pi/extensions/` | `permission-gate.ts` | Loaded on every invocation; wired via `nodes/tablet/configuration.nix` → `programs.pi.coding-agent.extensions`. |

- `flake-gate.ts` — blocks `edit`/`write` on flake files that fail
  `nix fmt --check`; adds the `flake_check` tool and `/flake-check` command.
- `nix-rebuild.ts` — adds the `nixos_rebuild` tool and `/rebuild` command.
- `home-manager.ts` — adds the `home_manager` tool.
- `permission-gate.ts` — confirms/blocks destructive shell commands.

See `pi/extensions/README.md` for details and requirements.

## Conventions & gotchas

- **Unfree packages** are required (NVIDIA, vscodium, ollama, …) — `allowUnfree`
  is enabled per-host and in the `unstable` set.
- **Formatting** is enforced with `nixfmt`; run `nix fmt` before committing.
- **Validation:** `nix fmt -- --check .` and `nix flake check` (the
  `flake_check` tool). Avoid `scope="host"` builds unless specifically needed —
  a full host toplevel build compiles hundreds of derivations and needs lots of
  disk (see kista's NVIDIA/CUDA closure).
- **Deployment:** `nixos-rebuild switch --flake .#<host>` (or the
  `nixos_rebuild` tool); remote targets via `--target-host root@<host>`.
- `services.xserver.videoDrivers = [ "nvidia" ]` is set on kista only; the
  other hosts use the default modesetting driver.
- The `result` symlink at the repo root is a leftover home-manager generation
  and is not source-controlled.

## Minimal validation loop

```sh
nix fmt -- --check .          # formatting
nix flake check               # evaluate all hosts + home configs
# optional, targeted (heavy):
nix build --no-link .#nixosConfigurations.kista.config.system.build.toplevel
```
