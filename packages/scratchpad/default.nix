{
  lib,
  buildNpmPackage,
}:

buildNpmPackage rec {
  pname = "scratchpad";
  version = "0.1.0";

  src = ../../scratchpad;
  npmDepsHash = "sha256-dbRYAnoxzytlVf6s0k6dlYMxwxZ8kKshfqtXCuQE4jE=";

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
