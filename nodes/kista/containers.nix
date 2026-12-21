{
  ...
}:

{
  virtualisation = {
    containers.enable = true;
    podman = {
      enable = true;
      dockerCompat = true;
      # dnsmasq (host resolver) already binds :53 on all interfaces, which
      # collides with podman's per-network aardvark-dns on 10.88.0.1:53.
      defaultNetwork.settings.dns_enabled = false;
      # Expose the podman socket as /run/docker.sock for the Forgejo runner.
      dockerSocket.enable = true;
    };
  };
}
