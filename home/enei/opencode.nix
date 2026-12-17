{ config, opencode-browse, ... }:

{
  home.packages = [ opencode-browse ];

  xdg.configFile."opencode/opencode.jsonc" = {
    # The pre-existing unmanaged file only contained the schema line.
    force = true;
    text = builtins.toJSON {
      "$schema" = "https://opencode.ai/config.json";
      mcp.servers.browse = {
        type = "local";
        command = [
          "${opencode-browse}/bin/browse"
          "mcp"
        ];
        cwd = config.home.homeDirectory;
        pool = true;
        environment.OPENCODE_BROWSER_AUTO_UPDATE = "off";
      };
    };
  };
}
