# billion-context-pi — model-driven context compression (ACP) for pi.
#
# Packaged from the prebuilt npm tarball: upstream bundles the whole engine
# (acp-kernel) into dist/index.js and declares zero runtime dependencies, so
# there is nothing to build and nothing to resolve at runtime. The resulting
# store path is a pi package root (package.json "pi" manifest), which
# `programs.pi.coding-agent.extensions` passes to pi as `--extension`.
{
  lib,
  stdenvNoCC,
  fetchurl,
}:
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "billion-context-pi";
  version = "0.1.83";

  src = fetchurl {
    url = "https://registry.npmjs.org/${finalAttrs.pname}/-/${finalAttrs.pname}-${finalAttrs.version}.tgz";
    hash = "sha256-K4GFIzpciC/fB+PDBopJk3HHrHm9Yw3sQrSnlvjsMNI=";
  };

  # npm tarballs unpack into ./package.
  sourceRoot = "package";

  dontConfigure = true;
  dontBuild = true;
  dontStrip = true;

  installPhase = ''
        runHook preInstall
        pkgdir="$out/share/pi-extensions/${finalAttrs.pname}"
        mkdir -p "$pkgdir"
        cp -r . "$pkgdir"

        # pi labels a `--extension` entry after its parent directory. Upstream's
        # entry sits in dist/, which would show up as "dist" in the startup
        # banner, so expose a root-level re-export that pi is pointed at instead.
        # dist/ stays untouched: the extension resolves its own package.json from
        # import.meta.url, and its chunk imports are relative to dist/.
        cat > "$pkgdir/index.js" <<'EOF'
    export * from "./dist/index.js";
    export { default } from "./dist/index.js";
    EOF
        runHook postInstall
  '';

  meta = {
    description = "Model-driven context compression (ACP) extension for the pi coding agent";
    homepage = "https://github.com/ranxianglei/billion-context-pi";
    license = lib.licenses.mit;
    platforms = lib.platforms.all;
  };
})
