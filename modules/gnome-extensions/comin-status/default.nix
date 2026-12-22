{
  lib,
  stdenvNoCC,
  comin,
  systemd,
}:

stdenvNoCC.mkDerivation {
  pname = "gnome-shell-extension-comin-status";
  version = "2";
  src = ./.;

  dontBuild = true;

  installPhase = ''
    runHook preInstall
    extensionDir="$out/share/gnome-shell/extensions/comin-status@enei.si"
    mkdir -p "$extensionDir"
    cp metadata.json extension.js stylesheet.css "$extensionDir/"
    substituteInPlace "$extensionDir/extension.js" \
      --replace-fail "@COMIN@" "${lib.getExe comin}" \
      --replace-fail "@JOURNALCTL@" "${lib.getExe' systemd "journalctl"}" \
      --replace-fail "@SYSTEMCTL@" "${lib.getExe' systemd "systemctl"}"
    runHook postInstall
  '';
}
