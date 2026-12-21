{
  cominPackage,
  pkgs,
  ...
}:

let
  cominStatusExtension = pkgs.callPackage ../../modules/gnome-extensions/comin-status {
    comin = cominPackage;
  };
  hotReloadExtension = pkgs.callPackage ../../modules/gnome-extensions/hot-reload { };
in
{
  # GUI variant: full desktop user environment.
  imports = [
    ./packages-base.nix
    ./packages.nix
    ./dconf.nix
  ];

  programs.chromium = {
    enable = true;
    package = pkgs.ungoogled-chromium;
    commandLineArgs = [
      "--enable-features=MatchSourceAudioChannelLayout"
      # Expose WebGPU without forcing a Vulkan/ANGLE backend; forcing Vulkan
      # breaks Chromium's Wayland display path.
      "--enable-unsafe-webgpu"
    ];
  };

  programs.vscodium = {
    enable = true;
    package = pkgs.vscodium;
    profiles.default.extensions = with pkgs.vscode-extensions; [
      jnoortheen.nix-ide
      ms-python.python
      detachhead.basedpyright
    ];
    profiles.default.userSettings = {
      # Let basedpyright be the only Python language server (no Pylance/Jedi).
      "python.languageServer" = "None";
      "basedpyright.importStrategy" = "useBundled";
      "basedpyright.analysis.typeCheckingMode" = "standard";
      "basedpyright.analysis.autoImportCompletions" = true;
    };
  };

  programs.gnome-shell = {
    enable = true;
    extensions =
      with pkgs.gnomeExtensions;
      [
        { package = appindicator; }
        { package = launch-new-instance; }
        { package = gsconnect; }
      ]
      ++ [
        {
          id = "comin-status@enei.si";
          package = cominStatusExtension;
        }
        {
          id = "hot-reload@thesalaty.github.io";
          package = hotReloadExtension;
        }
      ];
  };
}
