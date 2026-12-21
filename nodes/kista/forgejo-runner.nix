{
  config,
  ...
}:

{
  # Forgejo Actions runner for git.enei.si. Registration is declarative on the
  # vps side via `forgejo forgejo-cli actions register`; both hosts share the
  # secret in secrets/forgejo-runner.yaml. The UUID below is derived from the
  # first 16 hex characters of that secret (ASCII hex-encoded).
  services.forgejo-runner.instances.kista = {
    enable = true;
    settings = {
      runner.labels = [
        # Fallback only: workflows may override the image with `container.image`.
        "docker:docker://docker.io/library/fedora:latest"
        "native:host"
      ];
      server.connections.default = {
        url = "https://git.enei.si";
        uuid = "39383165-3136-6139-6361-356633633266";
      };
    };
    secrets.server.connections.default.token_url = config.sops.secrets."forgejo-runner/secret".path;
  };

  systemd.services.forgejo-runner-kista = {
    after = [ "sops-install-secrets.service" ];
    wants = [ "sops-install-secrets.service" ];
  };
}
