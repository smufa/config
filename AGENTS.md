# AGENTS.md — Project Overview

This repository is a **NixOS flake** that manages five machines, with
home-manager integrated into each NixOS generation and **comin** configured for
pull-based GitOps deployment.

## Flake

**Inputs:**

| Input | Ref | Purpose |
|-------|-----|---------|
| `nixpkgs` | `nixos-26.11` | Stable channel for NixOS modules + most packages |
| `nixpkgs-unstable` | `nixos-unstable` | Bleeding-edge packages (shared `unstable` set) |
| `home-manager` | `release-26.11` | User environment (follows `nixpkgs`) |
| `nix-index-database` | — | `nix-locate` / `comma` support (follows `nixpkgs`) |
| `copyparty` | `9001/copyparty` | Ships the in-tree `services.copyparty` module (currently commented out in kista services; follows `nixpkgs`) |
| `sops-nix` | `Mic92/sops-nix` | Secrets module (follows `nixpkgs`) |
| `nca` | `smufa/nca` | Growing-NCA playground (static site) + `services.nca-playground` module, enabled on vps (follows `nixpkgs`) |
| `comin` | `nlewo/comin` | Pull-based GitOps deployment service (follows `nixpkgs`) |
| `disko` | `nix-community/disko` | Declarative disk layout for the `vps` host (follows `nixpkgs`) |
| `impermanence` | `nix-community/impermanence` | tmpfs-root persistence for the `vps` host (follows `nixpkgs`) |
| `llm-agents` | `numtide/llm-agents.nix` | Provides `opencode-browse` (own nixpkgs pin to hit Numtide's cache) |

**Outputs:**

- `formatter` — `nixfmt`.
- `nixosConfigurations` — `bc250`, `kista`, `l14`, `tablet`, `vps`.
- `packages.<system>.scratchpad` — the anonymous collaborative scratchpad
  (application source under `scratchpad/`, Nix derivation under
  `packages/scratchpad/`).
- There are **no standalone `homeConfigurations`**: home-manager is applied as
  part of each NixOS system generation.

**Key convention — `unstable` package set:** `flake.nix` builds one
`unstable = import nixpkgs-unstable { config.allowUnfree = true; cudaCapabilities = ["6.1"]; }`
set, threaded into every host as `pkgs-unstable` and into home-manager via
`home-manager.extraSpecialArgs`.

The machine/key registry is `keys/machines.nix`. Each machine record holds
`homeVariant` (`gui` or `headless`), SSH user keys owned by that machine,
who may SSH into it, and its sops age recipient. `flake.nix` derives the host
map and `sshKeysFor` helper from it; node configs never contain raw key
strings.

`mkSystem` builds each `nixosSystem` from `modules/common.nix`,
`modules/home-manager.nix`, `modules/comin.nix`, and
`nodes/<host>/configuration.nix`.

## Directory layout

```
flake.nix                  # inputs + host registry + nixosConfigurations
keys/machines.nix          # per-machine public keys (SSH user keys + age recipients)
modules/
  common.nix               # shared by all hosts (boot, locale, nix settings, user, fish, allowUnfree)
  desktop.nix              # shared GNOME/X11 desktop (imported by GUI hosts)
  home-manager.nix         # wires home-manager into NixOS, selecting the host variant
  comin.nix                # comin GitOps deployment configuration
  comin-status-api.nix     # tailnet-only JSON status service on tailscale hosts
  comin-status-api.py      # Python server for comin + host health JSON
  tailscale.nix            # Headscale client wiring (imported by kista/tablet/vps for now)
  rtl88x2eu.nix            # opt-in out-of-tree 8812eu WiFi driver module (disabled)
  rtl88x2eu-package.nix    # the driver derivation, built by the module above
  gnome-extensions/comin-status/
    default.nix            # packages the custom GNOME Shell extension
    extension.js           # polls `comin status --json` and updates panel/menu
    metadata.json          # comin-status@enei.si (GNOME Shell 51)
    stylesheet.css         # panel state colors
  gnome-extensions/hot-reload/
    default.nix            # packages hot-reload@thesalaty.github.io (live reload dev aid)
nodes/<host>/
  configuration.nix        # per-host entry point (imports the files below)
  hardware-configuration.nix  # nixos-generate-config output (hardware)
  networking.nix           # (kista) firewall and DNS config
  graphics.nix             # (kista) NVIDIA driver + CUDA-relevant hardware bits
  desktop.nix              # (kista) autologin, GNOME excludes, uinput/udev
  audio.nix                # (kista) PipeWire/ALSA 5.1 surround config
  bluetooth.nix            # (kista) Bluetooth adapter enabled as A2DP receiver
  containers.nix           # (kista) podman + Docker-compatible socket for Forgejo runner
  services.nix             # (kista) sunshine, openssh, caddy
  sops.nix                 # (kista) sops secrets
  forgejo-runner.nix       # (kista) Forgejo Actions runner for git.enei.si
  disko.nix                # (vps) disko layout (GPT, EF02, /boot, /nix, /persist, tmpfs /)
  impermanence.nix         # (vps) /persist directories/files and nix.gc
  containers.nix           # (vps) podman + the AliasVault container
  services.nix             # (vps) Caddy vhosts (aliasvault/headscale/headplane/auth/git/nca/scratchpad) + nca-playground + firewall
  sops.nix                 # (vps) sops-nix using the persistent SSH host key
  headscale.nix            # (vps) Headscale coordination server + OIDC/ACL settings
  headplane.nix            # (vps) Headplane web UI for Headscale
  pocket-id.nix            # (vps) Pocket ID OIDC provider (auth.enei.si)
  forgejo.nix              # (vps) Forgejo at git.enei.si + declarative OIDC/runner bootstrap
  backup.nix               # (vps) CIFS mount + restic backups to Hetzner Storage Box
  scratchpad.nix           # (vps) public collaborative scratchpad services/timer
  headscale-policy.hujson  # (vps) explicit flat allow-all tailnet policy
packages/
  scratchpad/default.nix   # buildNpmPackage derivation for the scratchpad app
scratchpad/                # Vite/CodeMirror/Yjs frontend + Hocuspocus server
  src/                     # browser app (plain-text editor, presence, 1 MiB limit UI)
  server/index.ts          # Yjs sync, persistence, 1 MiB server limit, restore CLI
  scripts/snapshot.sh      # daily plain-text snapshot with 30-day retention
  shared/limits.ts         # document name, text field, 1 MiB limit
home/enei/
  default.nix              # username/home/stateVersion + imports programs.nix, dotfiles.nix
  gui.nix                  # desktop variant (imports packages, dconf, vscodium, gnome-shell)
  headless.nix             # shell-only variant (imports packages-base)
  bluetooth-receiver.nix   # (kista) user service looping bluez_input to analog 5.1
  opencode.nix             # opencode-browse package + MCP server config (opencode.jsonc)
  programs.nix             # git, fish, ssh configs
  packages-base.nix        # packages on every host (git, distrobox, nil, nixfmt, helix, opencode)
  packages.nix             # desktop-only packages (gnome-terminal, gnome-tweaks)
  dconf.nix                # GNOME dconf settings
  dotfiles.nix             # placeholder for home-manager-managed dotfiles
secrets/secrets.yaml       # encrypted secrets (copyparty credential, currently unused)
secrets/forgejo.yaml       # Forgejo admin password + Pocket ID OIDC client id/secret (admin + vps)
secrets/forgejo-runner.yaml  # shared Forgejo Actions runner registration secret (admin + kista + vps)
secrets/headscale.yaml     # Headplane cookie/API key + OIDC client secret (admin + vps)
secrets/pocket-id.yaml     # Pocket ID encryption key (admin + vps)
secrets/storagebox.yaml    # Hetzner Storage Box Samba password (admin + vps)
secrets/backup.yaml        # restic repository password (admin + vps)
secrets/tailscale/<host>.yaml  # per-host Headscale pre-auth key (admin + that host)
.opencode/skills/gnome-shell-extension-dev/
  SKILL.md                 # workflow for developing/testing GNOME extensions in this repo
  scripts/sync-dev.sh      # stages a hot-reloadable dev copy of comin-status
.sops.yaml                 # sops recipients + per-file creation rules
AGENTS.md                  # this file
.gitignore                 # result*, .direnv
```

## Hosts

### `tablet` — Intel 2-in-1 laptop (desktop)
- GNOME desktop (`modules/desktop.nix`).
- podman, printing, firefox, keyd, `aarch64-linux` binfmt, USB serial udev rules.
- Joins the Headscale tailnet via `modules/tailscale.nix`; sops-nix uses its SSH
  host key (`/etc/ssh/ssh_host_ed25519_key`) as an age identity.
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
- Kista's configuration is split by concern:
  `networking.nix`, `graphics.nix`, `desktop.nix`, `audio.nix`,
  `containers.nix`, `services.nix`, `sops.nix`, `forgejo-runner.nix`;
  `configuration.nix` is the entry point.
- GNOME desktop; **GeForce GTX 1070 (Pascal, compute 6.1)**.
- **NVIDIA driver pinned to `hardware.nvidia.branch = "legacy_580"`** — newer
  production drivers (595.x) dropped Pascal, so keep it on the 580 LTSB branch.
  `cudaCapabilities = ["6.1"]` is set accordingly; nixpkgs 26.11 defaults to
  CUDA 13 which dropped Pascal, so kista overlays `cudaPackages_12_9`.
- Services: sunshine (CUDA build), caddy (reverse proxy), openssh, podman,
  nix-ld, Forgejo Actions runner. Ollama is commented out in `services.nix`
  (needs `pkgs-unstable.ollama-cuda` when re-enabled). Copyparty is currently
  commented out.
- **Forgejo Actions runner** (`forgejo-runner.nix`, nixpkgs
  `services.forgejo-runner` instance `kista`): registered globally on
  `git.enei.si`. Labels are `docker:docker://docker.io/library/fedora:latest`
  (fallback image only; workflows override it via `jobs.<id>.container.image`)
  and `native:host` (host execution). Podman's Docker-compatible socket
  (`/run/docker.sock`) is enabled in `containers.nix`. The runner token comes
  from `secrets/forgejo-runner.yaml`; its UUID is derived from the first 16
  hex characters of that secret (ASCII hex-encoded), and the matching
  registration is created/updated declaratively on the vps.
- AliasVault and its Caddy vhost moved to the `vps` host; the old
  `/data/aliasvault` data on kista is retained as a backup for now.
- sops secrets here decrypt with the **SSH host key**, not the user's age key.
- Joins the Headscale tailnet via `modules/tailscale.nix` (pre-auth key in
  `secrets/tailscale/kista.yaml`).
- Uses the `cache.nixos-cuda.org` substituter.

### `l14` — AMD laptop (desktop)
- GNOME desktop; suspend-then-hibernate on lid/power/idle.
- podman, printing, firefox, tinysparql/localsearch, `aarch64-linux` binfmt, nix-ld.

### `bc250` — AMD headless server
- No GUI (does **not** import `modules/desktop.nix`).
- openssh enabled; firewall disabled.
- Uses the `headless` home-manager variant.

### `vps` — Hetzner Cloud CX23 (x86_64 headless, impermanent root)
- Intended for Headscale/Forgejo/Caddy etc.; hostname `vps` matches `nixosConfigurations.vps`.
- **Legacy BIOS / GRUB**: Hetzner's CX (Intel) instances boot SeaBIOS, not UEFI.
  `nodes/vps/disko.nix` puts a 1 MiB `EF02` BIOS boot partition, a 1 GiB ext4
  `/boot`, a 12 GiB ext4 `/nix` and the rest ext4 `/persist` on `/dev/sda`; `/`
  is a fresh 2 GiB tmpfs on every boot. Disko derives
  `boot.loader.grub.devices` from the `EF02` partition. Do not also set
  `boot.loader.grub.device`.
- `nodes/vps/impermanence.nix` persists `/home/enei`, `/var/lib/aliasvault`,
  `/var/lib/containers`, `/var/lib/caddy`, `/var/lib/comin`,
  `/var/lib/forgejo`, `/var/lib/nixos`, `/var/lib/NetworkManager`, `/var/log`,
  `/etc/machine-id` and the SSH host keys under `/persist`; `nix.gc` runs weekly.
- Runs **Caddy** (TLS for `aliasvault.enei.si`, `headscale.enei.si`,
  `headplane.enei.si`, `auth.enei.si`, `git.enei.si`, `nca.enei.si`, and
  `scratchpad.enei.si`) and the **AliasVault** all-in-one podman container;
  firewall opens TCP 25/80/443/587. AliasVault data lives on
  `/var/lib/aliasvault` (persisted), podman storage on `/var/lib/containers`,
  Caddy ACME state on `/var/lib/caddy`. rDNS for the IPv4 is
  `aliasvault.enei.si`. Admin password reset:
  `podman exec -it aliasvault aliasvault reset-admin-password -y`.
- **NCA playground** (`nca.enei.si`, `services.nca-playground` in
  `nodes/vps/services.nix`): static Growing-NCA playground built by the `nca`
  flake, served on loopback `127.0.0.1:8090` behind Caddy. No persistent state.
- **Forgejo** (`git.enei.si`, `nodes/vps/forgejo.nix`): runs as the system
  `git` user on loopback `127.0.0.1:3003` with SQLite under
  `/var/lib/forgejo` (persisted), LFS enabled, dumps at 03:00, and system
  OpenSSH serving `git@git.enei.si` clones. Local registrations are disabled;
  Pocket ID is configured as the `PocketID` OIDC source. Break-glass admin is
  `forgejo-admin` (`forgejo-admin@enei.si`), whose password and OIDC client
  credentials live in `secrets/forgejo.yaml`. `forgejo-bootstrap.service`
  declaratively ensures the admin and OIDC source on every deploy.
  `forgejo-runner-register.service` idempotently registers kista's runner via
  `forgejo forgejo-cli actions register --name kista` using the shared
  `secrets/forgejo-runner.yaml`; keep the secret's first 16 hex chars stable to
  update the existing runner rather than create a new one.
- Runs the Headscale tailnet stack: **Headscale** on `127.0.0.1:8081`
  (`nodes/vps/headscale.nix`), **Headplane** on `127.0.0.1:3000`
  (`nodes/vps/headplane.nix`), and **Pocket ID** on `127.0.0.1:1411`
  (`nodes/vps/pocket-id.nix`). OIDC issuer is `https://auth.enei.si`; Headscale
  and Headplane share one Pocket ID client (`client_id =
  "940f5ac9-043b-47e1-b394-bec72fb58735"`), with callback URLs
  `https://headscale.enei.si/oidc/callback` and
  `https://headplane.enei.si/admin/oidc/callback`. The tailnet ACL is an
  explicit flat allow-all policy. Persist `/var/lib/headscale`,
  `/var/lib/headplane`, `/var/lib/pocket-id`, and `/var/lib/tailscale`.
- **Scratchpad** (`scratchpad.enei.si`, `nodes/vps/scratchpad.nix`): anonymous
  single shared plain-text pad with no accounts. Caddy serves the static
  CodeMirror/Yjs frontend for browser requests, proxies `/collab` to the loopback
  Hocuspocus server on `127.0.0.1:8091`, and serves `current.txt` as plain text
  for non-browser requests such as `curl` (Caddy is in the `scratchpad` group).
  Syntax highlighting is implicit and language-agnostic via the neural
  `gpu-lexer` WebGPU package, with a vendored Inkling CPU fallback in a web
  worker for browsers without a WebGPU adapter (`scratchpad/src/inkling/`,
  MIT, capped at 16k characters). The full text is always available via
  `curl`. Anyone with the URL can edit. The server enforces a
  1 MiB UTF-8 text limit, stores the current Yjs state plus a plain-text mirror
  in `/var/lib/scratchpad`, and saves a dated plain-text snapshot daily at 03:00
  (30 kept) before the restic backup. Restore with
  `sudo scratchpad-restore YYYY-MM-DD`; snapshots live in
  `/persist/var/lib/scratchpad/snapshots`. No PocketBase, Pocket ID, or sops
  secrets are involved.
- **Backups** (`nodes/vps/backup.nix`): restic snapshots daily at 03:30 to
  Hetzner Storage Box `//u755766.your-storagebox.de/u755766-sub1`, repository
  `/mnt/storagebox/vps-restic` (mounted by the backup unit via CIFS using the
  sops-rendered credentials file). Backs up staged SQLite backups of Headscale,
  Headplane, Pocket ID, and Forgejo, plus AliasVault data (container stopped
  during the backup), Caddy state, `/home/enei` (excluding caches),
  `/var/lib/nixos`, `/etc/ssh` host keys, and comin state. Retention: 7 daily /
  4 weekly / 6 monthly, with a periodic `restic check`. Restore procedure:
  1. On a fresh VPS, rebuild enough to get sops and the Storage Box credentials
     working (or restore manually using the admin age key).
  2. Mount the Storage Box Samba share and restore with
     `restic -r /mnt/storagebox/vps-restic restore latest --target /`.
  3. Restore `/persist/etc/ssh` host keys before relying on sops-nix decryption.
  4. Restore the service directories (including `/persist/var/lib/forgejo`) and
     run `nixos-rebuild switch --flake .#vps`. Forgejo's runner registration is
     re-applied automatically by `forgejo-runner-register.service`.
- Headscale/Pocket ID/Headplane bootstrap is populated in sops:
  - `secrets/headscale.yaml` holds the Pocket ID OIDC client secret, Headplane
    cookie secret, and Headplane Headscale API key.
  - `secrets/tailscale/{kista,tablet,vps}.yaml` hold single-use non-ephemeral
    pre-auth keys for the `enei` Headscale user.
  - If state is lost, repeat the bootstrap with `headscale users create`,
    `headscale preauthkeys create --user <id>`, and
    `headscale apikeys create`; in Pocket ID recreate the client with both
    callback URLs, enable PKCE, and update `client_id` in both `headscale.nix`
    and `headplane.nix` if it changes; then update sops and re-deploy.
- `modules/common.nix` sets systemd-boot as a `mkDefault`; `vps` disables it and
  `canTouchEfiVariables`.
- Uses `modulesPath + "/profiles/qemu-guest.nix"` for virtio drivers; openssh with
  key-only root/enei login (authorized keys for machines listed in
  `keys/machines.nix`); uses the `headless` home-manager variant.
- sops-nix decrypts with the persistent `/etc/ssh/ssh_host_ed25519_key`; its
  age recipient is `age1uk86…` in `keys/machines.nix` and `.sops.yaml`.
- Bootstrap **reinstalls and repartitions `/dev/sda`** via nixos-anywhere (stop
  comin first if the new config is already pushed; kexec works from the running
  system, rescue mode is not required):
  ```sh
  nix run github:nix-community/nixos-anywhere -- \
    --flake .#vps \
    --target-host root@<ipv4>
  ```
  `nodes/vps/` must be git-tracked for flake evaluation (or staged/committed when
  running the bootstrap). Once installed, comin takes over as on every host.

## home-manager

Home-manager is integrated through `home-manager.nixosModules.home-manager`
(`modules/home-manager.nix`). Every host gets user `enei` (`/home/enei`,
`stateVersion 25.11`):

- **`gui` variant** (`home/enei/gui.nix`) — desktop: base + extra packages,
  dconf, vscodium (nix-ide + `ms-python.python` + `detachhead.basedpyright`,
  with `python.languageServer = "None"`), gnome-shell extensions (appindicator,
  launch-new-instance, gsconnect, the custom `comin-status@enei.si` panel
  indicator showing live comin eval/build/deploy state, and
  `hot-reload@thesalaty.github.io` for extension development). The comin-status
  extension also polls the other tailnet hosts' read-only JSON API on port 8092
  (via `comin-status-api` on `kista`/`tablet`/`vps`) for their comin state,
  tailnet online status, and host details. Used by `kista`, `l14`, `tablet`.
- **`headless` variant** (`home/enei/headless.nix`) — shell tools only. Used by
  `bc250` and `vps`.

Apply/update with the system:

```sh
sudo nixos-rebuild switch --flake .#kista
```

(Comin performs the same activation remotely once configured.)

## comin deployment

`modules/comin.nix` enables `services.comin` on every host. It polls
`https://git.enei.si/enei/config.git` and deploys
`nixosConfigurations.<networking.hostName>`:

- `main` branch → `switch` (persistent)
- `testing-<hostname>` branch → `test` (non-persistent trial)

Before the first deployment:

1. Commit and push `main`.
2. On each host, run a manual `nixos-rebuild switch --flake .#<host>` once to
   install comin and start the service.

For a private repo, add a fine-grained Forgejo token (read-only repository
access) as a sops secret and set
`auth.access_token_path = config.sops.secrets."forgejo/comin-token".path` in
`modules/comin.nix`. `l14` and `bc250` do not currently have sops-nix
credentials configured in NixOS; configure those (or use a public repo) before
enabling private-repo auth there.

Comin only evaluates/activates system configurations; home-manager is covered
because it is part of the NixOS generation. Remote fetches time out after 20s
and a NetworkManager dispatcher hook calls `comin fetch` on `up` /
`connectivity-change` / DHCP changes so reconnects recover quickly.

## Secrets (sops-nix)

- The module is imported for every host but inert until a host declares
  `sops.*` (`kista`, `tablet`, and `vps` currently do).
- `kista`, `tablet`, and `vps` decrypt with their SSH host keys
  (`/etc/ssh/ssh_host_ed25519_key`); `tablet` also owns the admin age recipient,
  and its host recipient is derived from its generated
  `/etc/ssh/ssh_host_ed25519_key.pub` (sshd itself is still disabled).
- `.sops.yaml` lists the `tablet` admin key, `tablet-host`, `kista`,
  `kista-user` (`age12uw…` from `~/.config/sops/age/keys.txt` on kista), and
  `vps` (mapped in `keys/machines.nix`). The generic top-level rule includes all
  five; specific rules narrow `secrets/tailscale/<host>.yaml` to the admin keys
  (`tablet`, `kista-user`) + that host,
  `secrets/(headscale|pocket-id|forgejo|storagebox|backup).yaml` to the admin
  keys + `vps`, and `secrets/forgejo-runner.yaml` to the admin keys + `kista` +
  `vps`. New secrets must include every host that needs to read them. Existing
  encrypted secrets need `sops updatekeys` to wrap the data key for a newly
  added recipient (`vps`, `tablet-host`, `kista-user`, `kista`).
  `secrets/secrets.yaml` currently only holds the `copyparty/enei` password
  (unused while copyparty is commented out).

## Conventions & gotchas

- **GNOME extension development**: use the `gnome-shell-extension-dev` skill
  (`.opencode/skills/gnome-shell-extension-dev/SKILL.md`). Edit the repo source,
  stage a `-dev` copy with its `sync-dev.sh`, and let the hot-reload extension
  reload it in the live session; the production package stays immutable in Nix.
- **Unfree packages** are required on some hosts (e.g. NVIDIA drivers) — `nixpkgs.config.allowUnfree`
  is `lib.mkDefault true` in `modules/common.nix` and on in the `unstable` set.
- **Formatting**: run `nix fmt` on changed `.nix` files (or `nix fmt -- --check <files>`).
- **Validation**:
  - `nix flake check` evaluates every `nixosConfigurations` host and the formatter.
  - Targeted evaluation:
    `nix eval .#nixosConfigurations.<host>.config.system.build.toplevel.drvPath`.
  - Building a full system (especially `kista`'s NVIDIA/CUDA closure) is heavy;
    build a home-manager activation package when testing HM changes:
    `nix build --no-link .#nixosConfigurations.<host>.config.home-manager.users.enei.home.activationPackage`.
  - `nix flake check` does not build full systems; it only evaluates them.
- **Deployment**: comin is the normal path; manual bootstrapping/emergency
  switches use `nixos-rebuild switch --flake .#<host>`.
- Build artifacts (`result`, `result-*`) and `.direnv` are gitignored; keep it
  that way — never commit a `result` symlink.
- `services.xserver.videoDrivers = [ "nvidia" ]` is set on kista only; other
  hosts use the default modesetting driver.
- The `pi` coding-agent integration, its extension packages, project-local
  `.pi/` tooling, and its substituter/API-key configuration were removed.

## Minimal validation loop

```sh
nix fmt -- --check <changed .nix files>
nix flake check

# targeted eval (all hosts):
nix eval .#nixosConfigurations.kista.config.system.build.toplevel.drvPath

# home-manager activation package for one host:
nix build --no-link .#nixosConfigurations.bc250.config.home-manager.users.enei.home.activationPackage
```
