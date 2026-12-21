---
name: GNOME Shell Extension Dev
description: Use when developing, debugging, or testing GNOME Shell extensions in this repo (modules/gnome-extensions), especially to hot-reload changes in the running Wayland session without logging out, and to validate the Nix-packaged build.
---

# GNOME Shell Extension Dev

Develop extensions from the repo with a writable dev copy that the
`hot-reload@thesalaty.github.io` extension reloads in the live session. The
Nix-packaged extension stays untouched under its production UUID.

## Layout

- Source: `modules/gnome-extensions/<name>/`
- Production package: `modules/gnome-extensions/<name>/default.nix`, installed via
  `programs.gnome-shell.extensions` in `home/enei/gui.nix`
- Dev copy: `~/.local/share/gnome-shell/extensions/comin-status-dev@enei.si`
- Dev helper: `.opencode/skills/gnome-shell-extension-dev/scripts/sync-dev.sh`

## One-time setup

`hot-reload@thesalaty.github.io` is packaged in
`modules/gnome-extensions/hot-reload/default.nix` and enabled on GUI hosts in
`home/enei/gui.nix`. After the first `nixos-rebuild switch` that installs it,
log out and back in once so GNOME Shell discovers it. Verify with:

```sh
gnome-extensions info hot-reload@thesalaty.github.io   # State: ACTIVE
```

## Dev loop

1. Edit the extension source in `modules/gnome-extensions/comin-status/`.
2. Stage the dev copy:

   ```sh
   .opencode/skills/gnome-shell-extension-dev/scripts/sync-dev.sh
   ```

   The script copies `metadata.json`, `extension.js`, and `stylesheet.css` to the
   `comin-status-dev@enei.si` directory, rewrites the UUID and name in
   `metadata.json`, and replaces the `@COMIN@`/`@JOURNALCTL@` build placeholders
   with the system binaries. The first run also tries to enable the dev UUID
   once hot reload has discovered the new directory.
3. Hot reload notices the directory change after ~0.4 s and reloads the
   extension in the running shell. No logout or nested shell is needed for
   normal JS and CSS edits.
4. Follow shell logs:

   ```sh
   journalctl -f -o cat /usr/bin/gnome-shell
   ```

The extension derives its status-area role from `this.metadata.uuid`, so the
same source runs under both the production and `-dev` UUIDs.

## Finishing / cleanup

When done testing, remove and disable the dev copy:

```sh
.opencode/skills/gnome-shell-extension-dev/scripts/sync-dev.sh --clean
```

Then validate and deploy the real Nix package:

```sh
nix fmt -- --check modules/gnome-extensions/comin-status/default.nix \
  modules/gnome-extensions/hot-reload/default.nix home/enei/gui.nix
nix flake check
sudo nixos-rebuild switch --flake .#<host>
```

A final logout/login is still the trustworthy validation for production
behavior; hot reload runs on a long-lived shell with its own caveats.

## Limits

- Hot reload cannot recover from code that crashes or hangs GNOME Shell; use a
  nested devkit shell (`dbus-run-session -- gnome-shell --devkit --wayland`) for
  risky shell-level changes.
- `disable()` must release timers, signal handlers, and subprocesses, or they
  accumulate on every reload. GJS never frees old modules (about 100-250 kB per
  reload stays allocated until logout).
- A failed first reload keeps the old code running from memory; subsequent
  reloads fall back to a complete copy of the previous version.
- Only top-bar item order is restored automatically; entries in menus such as
  quick settings may move until the next login.
- `prefs.js` runs in a separate process and reloads when reopened. Settings
  schema changes are not hot-reloadable; use a fresh login.
- Upstream details and internals: https://github.com/TheSalaty/gnome-extension-hot-reload
