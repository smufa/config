{
  lib,
  buildNpmPackage,
}:

buildNpmPackage rec {
  pname = "scratchpad";
  version = "0.1.0";

  src = ../../scratchpad;
  npmDepsHash = "sha256-qTSOoLCqMdmkcxo3l/qmJ6iBOVXqrRh+bv6KGMy7L1Y=";

  npmBuildScript = "build";

  installPhase = ''
    runHook preInstall

    mkdir -p $out/share/scratchpad/web $out/share/scratchpad/server $out/bin
    cp -r dist/. $out/share/scratchpad/web/
    install -m0644 dist-server/server.mjs $out/share/scratchpad/server/server.mjs
    install -m0755 scripts/snapshot.sh $out/bin/scratchpad-snapshot
    patchShebangs $out/bin

    runHook postInstall
  '';

  meta = {
    description = "Anonymous collaborative plain-text scratchpad";
    license = lib.licenses.mit;
    platforms = lib.platforms.linux;
  };
}
