{
  lib,
  stdenv,
  fetchFromGitHub,
  kernel,
  bc,
}:

let
  kernelBuildDir = "${kernel.dev}/lib/modules/${kernel.modDirVersion}/build";
  # filteredMakeFlags = lib.filter
  #   (f: !(lib.hasPrefix "O=" f) && f != "--eval=undefine modules")
  #   kernel.makeFlags;
in
stdenv.mkDerivation rec {
  pname = "rtl88x2eu";
  version = "20230815";
  name = "${pname}-${kernel.version}";

  src = fetchFromGitHub {
    owner = "libc0607";
    repo = "rtl88x2eu-20230815";
    rev = "main";
    hash = "sha256-DlUEW5EqpLCgPC+KghY6ivNtFyLDMbEeEcVPvuEeACo="; # keep your working hash
  };

  hardeningDisable = [
    "pic"
    "format"
  ];
  nativeBuildInputs = [ bc ] ++ kernel.moduleBuildDependencies;

  postPatch = lib.optionalString stdenv.hostPlatform.isAarch64 ''
    sed -i 's/CONFIG_PLATFORM_I386_PC = y/CONFIG_PLATFORM_I386_PC = n/g' Makefile
    sed -i 's/CONFIG_PLATFORM_ARM64_RPI = n/CONFIG_PLATFORM_ARM64_RPI = y/g' Makefile
  '';

  # Let the driver's OWN Makefile invoke the kernel build system
  # RTL drivers use KSRC/KDIR internally — do NOT use make -C kerneldir M=...
  buildPhase = ''
    runHook preBuild
    make KSRC=${kernelBuildDir} modules
    ls *.ko || (echo "ERROR: no .ko files produced!" && exit 1)
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall
    mkdir -p $out
    make KSRC=${kernelBuildDir} INSTALL_MOD_PATH=$out modules_install
    runHook postInstall
  '';

  meta = with lib; {
    description = "RTL8812EU/RTL8822EU FPV-focused Linux WiFi driver";
    homepage = "https://github.com/libc0607/rtl88x2eu-20230815";
    license = licenses.gpl2Only;
    platforms = platforms.linux;
  };
}
