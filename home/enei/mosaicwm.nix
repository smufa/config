{
  pkgs,
  ...
}:

let
  # MosaicWM: window manager reimagined as a GNOME Shell extension.
  # Requires GNOME Shell 50 (nixpkgs 26.05 ships 50.2).
  # Not packaged in nixpkgs, so we build it straight from upstream git.
  # Upstream: https://github.com/CleoMenezesJr/MosaicWM
  mosaicwm = pkgs.stdenv.mkDerivation {
    pname = "gnome-shell-extension-mosaicwm";
    version = "unstable-2026-08-13";

    src = pkgs.fetchFromGitHub {
      owner = "CleoMenezesJr";
      repo = "MosaicWM";
      rev = "16f14d3f5a1eac6ae87fc935d681afb91d6c21e0";
      sha256 = "13mhnv7v7fixci3dqp55hqgvgd13lh3nh84g9q2925pqhvjzn80r";
    };

    nativeBuildInputs = [ pkgs.glib ];

    # The extension itself lives in the `extension/` subdir of the repo.
    # Pre-compile its GSettings schema, mirroring nixpkgs' buildGnomeExtension.
    buildPhase = ''
      runHook preBuild
      (cd extension && glib-compile-schemas --strict schemas)
      runHook postBuild
    '';

    # Upstream logs verbosely by default; the README recommends disabling
    # DEBUG for daily use (it costs CPU). Drop this postPatch to keep it.
    postPatch = ''
      substituteInPlace extension/logger.js \
        --replace-fail 'const DEBUG = true;' 'const DEBUG = false;'
    '';

    installPhase = ''
      runHook preInstall
      mkdir -p $out/share/gnome-shell/extensions
      cp -r -T extension $out/share/gnome-shell/extensions/mosaicwm@cleomenezesjr.github.io
      runHook postInstall
    '';

    meta = with pkgs.lib; {
      description = "Rethinking window management for GNOME Shell (automatic mosaic tiling)";
      homepage = "https://github.com/CleoMenezesJr/MosaicWM";
      license = licenses.gpl2Plus;
      platforms = platforms.linux;
    };
  };
in
{
  programs.gnome-shell.extensions = [
    {
      id = "mosaicwm@cleomenezesjr.github.io";
      package = mosaicwm;
    }
  ];
}
