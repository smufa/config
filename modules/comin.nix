{ ... }:

{
  # Comin polls this GitHub repository and deploys
  # nixosConfigurations.${networking.hostName} (main -> switch,
  # testing-<hostname> -> test).
  #
  # For a private repository, add a fine-grained GitHub PAT with read-only
  # Contents access as a sops secret and set:
  #   auth.access_token_path = config.sops.secrets."github/comin-token".path;
  services.comin = {
    enable = true;
    remotes = [
      {
        name = "origin";
        url = "https://github.com/smufa/config.git";
      }
    ];
  };
}
