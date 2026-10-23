# pi-deepseek-search — DeepSeek web search + page fetch tools for pi.
#
# Packaged from the prebuilt npm tarball: it ships plain TypeScript sources
# (index.ts / api.ts / server.ts) with a `pi` manifest and no runtime
# dependencies — pi loads and transpiles the entry point itself. The resulting
# store path is a pi package root, passed to pi via `--extension`.
{
  lib,
  stdenvNoCC,
  fetchurl,
}:
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "pi-deepseek-search";
  version = "1.2.2";

  src = fetchurl {
    url = "https://registry.npmjs.org/${finalAttrs.pname}/-/${finalAttrs.pname}-${finalAttrs.version}.tgz";
    hash = "sha256-QheryEVyMUygrAysUdbbX7PfkXgLt2qYiB5bXdGM8SI=";
  };

  # npm tarballs unpack into ./package.
  sourceRoot = "package";

  dontConfigure = true;
  dontBuild = true;

  installPhase = ''
    runHook preInstall
    pkgdir="$out/share/pi-extensions/${finalAttrs.pname}"
    mkdir -p "$pkgdir"
    cp -r . "$pkgdir"
    runHook postInstall
  '';

  meta = {
    description = "Web search and page fetch for the pi coding agent, using DeepSeek";
    homepage = "https://github.com/bxff/pi-deepseek-search";
    license = lib.licenses.mit;
    platforms = lib.platforms.all;
  };
})
