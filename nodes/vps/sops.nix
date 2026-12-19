{ ... }:

{
  # Decrypt sops secrets with vps's persisted SSH host key. Its age recipient
  # is registered in keys/machines.nix and .sops.yaml.
  sops = {
    defaultSopsFile = ../../secrets/secrets.yaml;
    age.sshKeyPaths = [ "/etc/ssh/ssh_host_ed25519_key" ];
  };
}
