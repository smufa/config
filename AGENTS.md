# AGENTS.md — Project Overview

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
| `copyparty` | `9001/copyparty` | Ships the in-tree `services.copyparty` module (follows `nixpkgs`) |
| `sops-nix` | `Mic92/sops-nix` | Secrets module (follows `nixpkgs`) |
| `nca` | `smufa/nca` | Growing-NCA playground (static site) + `services.nca-playground` module (follows `nixpkgs`) |

**Outputs:**

- `formatter` — `nixfmt` (enforced by the flake-gate extension).
- `nixosConfigurations` — `bc250`, `kista`, `l14`, `tablet` (alphabetical).
- `homeConfigurations` — `enei-gui` (desktop), `enei-headless` (servers).

Note: `nix flake check` only *evaluates* `nixosConfigurations`; it does not look
inside `homeConfigurations` at all (the output is listed but never descended
into). Validate home configs explicitly — see the validation loop below.

**Key convention — `unstable` package set:** `flake.nix` builds one
`unstable = import nixpkgs-unstable { config.allowUnfree = true; cudaCapabilities = ["6.1"]; }`
set that is threaded into every host as the `pkgs-unstable` special arg and
into home-manager via `extraSpecialArgs.pkgs-unstable`. Use `pkgs-unstable`
for cutting-edge packages; `pkgs` stays on the stable channel.

## Directory layout

```
flake.nix                  # inputs + nixosConfigurations + homeConfigurations + checks
modules/
  common.nix               # shared by all hosts (boot, locale, nix settings, user, fish, allowUnfree)
  desktop.nix              # shared GNOME/X11 desktop (imported by GUI hosts)
  rtl88x2eu.nix            # opt-in out-of-tree 8812eu WiFi driver module (disabled)
  rtl88x2eu-package.nix    # the driver derivation, built by the module above
nodes/<host>/
  configuration.nix        # per-host entry point (imports the files below)
  hardware-configuration.nix  # nixos-generate-config output (hardware)
  networking.nix           # (kista) interfaces, dnsmasq, wireguard/wgautomesh, firewall
  graphics.nix             # (kista) NVIDIA driver + CUDA-relevant hardware bits
  desktop.nix              # (kista) autologin, GNOME excludes, uinput/udev
  containers.nix           # (kista) podman + the AliasVault container
  services.nix             # (kista) sunshine, openssh, copyparty, caddy
  sops.nix                 # (kista) sops secrets
  attic.nix                # (kista) commented-out reference config, NOT imported
home/enei/
  default.nix              # username/home/stateVersion + imports programs.nix, dotfiles.nix
  gui.nix                  # desktop variant (imports packages, dconf, vscodium)
  headless.nix             # shell-only variant (imports packages-base)
  programs.nix             # git, fish, ssh configs
  packages-base.nix        # packages on every host (git, distrobox, nil, nixfmt, helix)
  packages.nix             # desktop-only packages (gnome-terminal, gnome-tweaks)
  dconf.nix                # GNOME dconf settings
  dotfiles.nix             # placeholder for home-manager-managed dotfiles
.pi/extensions/nix/        # project-local pi extension (auto-discovered)
  index.ts                 # nix_check + nix_rebuild tools, /check + /switch commands
  lib.ts                   # shared helpers (not an extension entry point)
AGENTS.md                  # this file (uppercase: pi only discovers
                           # AGENTS.md / AGENTS.override.md / CLAUDE.md)
.sops.yaml                 # sops recipients (age: admin + kista)
secrets/secrets.yaml       # encrypted secrets (sops)
.gitignore                 # result*, .direnv
```

## Hosts

### `tablet` — Intel 2-in-1 laptop (desktop)
- GNOME desktop (`modules/desktop.nix`).
- sops secrets decrypted with the **user's** age key
  (`/home/enei/.config/sops/age/keys.txt`); `llmkeys/opencode` and
  `llmkeys/deepseek` are handed to pi as `OPENCODE_API_KEY` /
  `DEEPSEEK_API_KEY` via `programs.pi.coding-agent.environment.<VAR>.file`.
- Runs pi coding-agent **system-wide** via `programs.pi.coding-agent` +
  `pi.nixosModules.default`; no system-wide extensions are wired (the nix
  tooling is project-local in `.pi/extensions/nix/`).
- podman, printing, firefox, keyd, `aarch64-linux` binfmt, USB serial udev rules.
- **Waydroid** (`virtualisation.waydroid`, `package = pkgs.waydroid-nftables`,
  `pkgs.wl-clipboard` for clipboard sharing). Requires a Wayland session.
  `waydroid-nftables` is mandatory: the 6.18 kernel has no legacy `ip_tables`
  module, but `pkgs.iptables` still ships `iptables-legacy`, which the default
  iptables-based net script prefers and fails on. Android images are *not*
  declarative — after the first switch run `sudo waydroid init` (add
  `-s GAPPS -f` for Play Store), then `sudo systemctl restart
  waydroid-container` and `waydroid session start`.
- Out-of-tree `rtl88x2eu` (8812eu) WiFi driver lives in `modules/rtl88x2eu.nix`
  (+ `modules/rtl88x2eu-package.nix`) as an **opt-in module**: the tablet imports
  it, but `modules.rtl88x2eu.enable` stays `false`, so the module is a no-op.
  Enable it per host if that radio is needed.

### `kista` — NVIDIA desktop / "home server" (desktop)
- Kista's configuration is split by concern: `networking.nix`, `graphics.nix`,
  `desktop.nix`, `containers.nix`, `services.nix`, `sops.nix`; `configuration.nix`
  is the entry point and `attic.nix` holds commented-out reference config
  (not imported).
- GNOME desktop; **GeForce GTX 1070 (Pascal, compute 6.1)**.
- **NVIDIA driver pinned to `hardware.nvidia.branch = "legacy_580"`** — newer
  production drivers (595.x) dropped Pascal, so keep it on the 580 LTSB branch.
  `cudaCapabilities = ["6.1"]` is set accordingly.
- Custom networking: no NetworkManager; static IP on `enp6s0` + wpa_supplicant
  on `wlp7s0`; `dnsmasq` for `.enei.si` LAN resolution.
- WireGuard mesh hub: `mesh` (10.2.2.1) + `wgautomesh`, peers `l14`
  (10.2.2.2), `bc250` (10.2.2.3) and a device at 10.2.2.4 that is **not**
  managed by this repo.
- Services: sunshine (CUDA build), caddy (reverse proxy), openssh, podman,
  nix-ld. Ollama is **commented out** in `services.nix` (it needs
  `pkgs-unstable.ollama-cuda` from the flake's specialArgs when re-enabled).
- **AliasVault** (`virtualisation.oci-containers.containers.aliasvault`): the
  all-in-one podman container served at https://aliasvault.enei.si, with Caddy
  terminating TLS and proxying to `127.0.0.1:8080`. Data lives on
  `/data/aliasvault` (bind mounts for `database/logs/secrets/certificates`);
  ports 25/587 are published for private-domain email aliases
  (`aliasvault.enei.si`, MX → same name). The admin password is set after first
  start with `podman exec -it aliasvault aliasvault reset-admin-password -y`.
- **copyparty** (`services.copyparty`, module comes from the `copyparty` flake
  input): file server on `127.0.0.1:3923`, reverse-proxied by Caddy at
  https://datoteke.enei.si; shares `/data/datoteke` read-only to everyone,
  read-write for `enei`. The `enei` account password is the sops secret
  `copyparty/enei` (`restartUnits = [ "copyparty.service" ]`).
- **nca playground** (`services.nca-playground`, module comes from the `nca`
  flake input): the Growing-NCA static site (frontend + baked-in ONNX models,
  built by `buildNpmPackage` — npm deps are a fixed-output derivation) on
  `127.0.0.1:8090` (8080 is AliasVault), reverse-proxied by Caddy at
  https://nca.enei.si. `nix flake update nca` + rebuild is the whole update
  procedure.
- sops secrets here decrypt with the **SSH host key**, not the user's age key.
- Uses the `cache.nixos-cuda.org` substituter.

### `l14` — AMD laptop (desktop)
- GNOME desktop; suspend-then-hibernate on lid/power/idle.
- WireGuard mesh node (10.2.2.2) + `wgautomesh`; firewall **disabled**.
- podman, printing, firefox, tinysparql/localsearch, `aarch64-linux` binfmt, nix-ld.

### `bc250` — AMD headless server
- No GUI (does **not** import `modules/desktop.nix`).
- WireGuard mesh node (10.2.2.3) + `wgautomesh`.
- openssh enabled; firewall disabled.
- The only host using `enei-headless`; every other host imports `modules/desktop.nix`
  and so gets `enei-gui` (`nix_rebuild` derives its default this way).

## home-manager

Two profiles, both for user `enei` (`/home/enei`, `stateVersion 25.11`):

- **`enei-gui`** (`home/enei/gui.nix`) — desktop: base + extra packages,
  dconf, vscodium (nix-ide + `ms-python.python` + `detachhead.basedpyright`,
  with `python.languageServer = "None"` so basedpyright is the only Python LSP),
  gnome-shell extensions (appindicator, launch-new-instance, gsconnect).
- **`enei-headless`** (`home/enei/headless.nix`) — shell tools only.

Apply with `home-manager switch --flake .#enei-gui` / `.#enei-headless`
(or the `nix_rebuild` tool with `target=home`).

## pi coding-agent extension

`.pi/extensions/nix/` is loaded only inside this repo (project trust, hot
reload with `/reload`). It provides:

| Item | What it does |
|------|--------------|
| `nix_check` tool / `/check` | Targeted validation: `nix fmt --check` on the changed `.nix` files, then evaluates only the affected components (`git status` → hosts/homes; `scope=all\|host\|home` to override). `build=true` additionally builds them, behind a TUI confirmation. |
| `nix_rebuild` tool / `/switch` | One tool for both targets: `target=system` → `nixos-rebuild`, `target=home` → `home-manager`. Always confirms in the TUI; system `switch/boot/test` escalate through `run0` (polkit prompt, falls back to `sudo`); `targetHost` adds `--target-host` + `--use-remote-sudo`. |
| post-edit hook | Runs `nix fmt` on every `.nix` file `edit`/`write` touches and reports the reformat in the tool result. There is no blocking pre-edit gate. |

`lib.ts` holds the shared helpers (`run`, `flakeAttrs`, `changedFiles`,
`escalate`, …). Keep tool descriptions free of hardcoded host names — they are
read from the flake with `nix eval .#nixosConfigurations --apply builtins.attrNames`.

## Conventions & gotchas

- **Unfree packages** are required (NVIDIA, ollama, …) — `nixpkgs.config.allowUnfree`
  is `lib.mkDefault true` in `modules/common.nix` and on in the `unstable` set.
  The home-manager `pkgs` (`import nixpkgs`) does **not** set it, so avoid
  unfree packages in `home/`.
- **Formatting** is enforced with `nixfmt`; run `nix fmt` before committing.
  The `nix_check` tool formats/checks only the changed files; `nix fmt --
  --check <files>` (not `.`) avoids nix 2.34's deprecation warning.
- **Secrets (sops-nix):** the module is imported for every host but inert until
  a host declares `sops.*`. `kista` decrypts with its SSH host key
  (`/etc/ssh/ssh_host_ed25519_key`), `tablet` with the user's age key.
  `.sops.yaml` currently lists only the `admin` and `kista` recipients, so new
  secrets must include every host that needs to read them.
- **Validation:** prefer the `nix_check` tool (changed components only).
  `nix flake check` is the all-or-nothing variant: it evaluates every
  `nixosConfigurations` host **and builds the `checks` outputs** (both home
  activation packages). It takes ~40 s cold. A single check can be built with
  `nix build .#checks.x86_64-linux.home-enei-gui`. Avoid system builds unless
  needed — kista's NVIDIA/CUDA closure is large.
- **Deployment:** `nixos-rebuild switch --flake .#<host>` (or the
  `nix_rebuild` tool); remote targets via `--target-host enei@<host>`.
- `services.xserver.videoDrivers = [ "nvidia" ]` is set on kista only; the
  other hosts use the default modesetting driver.
- Build artifacts (`result`, `result-*`) and `.direnv` are gitignored; keep it
  that way — never commit a `result` symlink.

## Minimal validation loop

```sh
# changed components only (fmt on the changed files + per-component eval)
pi  # then: /check          (or the nix_check tool with scope="auto")

# everything: fmt, eval all hosts, build both home activation packages
nix flake check
nix build --no-link .#checks.x86_64-linux.home-enei-gui

# optional, targeted (heavy):
nix build --no-link .#nixosConfigurations.kista.config.system.build.toplevel
```
