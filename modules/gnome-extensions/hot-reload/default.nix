{
  lib,
  stdenvNoCC,
  fetchzip,
}:

stdenvNoCC.mkDerivation rec {
  pname = "gnome-shell-extension-hot-reload";
  version = "0.2.0";

  src = fetchzip {
    url = "https://github.com/TheSalaty/gnome-extension-hot-reload/releases/download/v${version}/hot-reload%40thesalaty.github.io.shell-extension.zip";
    stripRoot = false;
    hash = "sha256-AynWGbUVy1WC3Q7W02TWHKRuuokOyv0RrE43mtDTlNM=";
  };

  dontBuild = true;

  installPhase = ''
    runHook preInstall
    extensionDir="$out/share/gnome-shell/extensions/hot-reload@thesalaty.github.io"
    mkdir -p "$extensionDir"
    cp -r ./. "$extensionDir/"
    # The v0.2.0 zip predates the GNOME Shell 51 compatibility metadata commit.
    substituteInPlace "$extensionDir/metadata.json" \
      --replace-fail '"45", "46", "47", "48", "49", "50"' \
        '"45", "46", "47", "48", "49", "50", "51"'
    runHook postInstall
  '';

  meta = {
    description = "GNOME Shell extension that hot-reloads other extensions when their files change";
    homepage = "https://github.com/TheSalaty/gnome-extension-hot-reload";
    license = lib.licenses.mit;
    platforms = lib.platforms.linux;
  };
}
