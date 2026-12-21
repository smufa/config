{
  ...
}:

{
  # Secrets (sops-nix). Only this host declares secrets; the encrypted file
  # lives in secrets/secrets.yaml and is decrypted at activation using kista's
  # SSH host key as an age key.
  sops = {
    defaultSopsFile = ../../secrets/secrets.yaml;
    age.sshKeyPaths = [ "/etc/ssh/ssh_host_ed25519_key" ];
    secrets."forgejo-runner/secret" = {
      sopsFile = ../../secrets/forgejo-runner.yaml;
      key = "secret";
      restartUnits = [ "forgejo-runner-kista.service" ];
    };
    # secrets."copyparty/enei" = {
    #   owner = "copyparty";
    #   mode = "0400";
    #   restartUnits = [ "copyparty.service" ];
    # };
  };
}
