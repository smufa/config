{
  pkgs,
  ...
}:

{
  programs.git.enable = true;
  programs.git.settings.user.name = "enei";
  programs.git.settings.user.email = "enei.sluga@gmail.com";

  programs.fish.enable = true;

  programs.ssh.enable = true;
  # Silence the upcoming-removal warning; we don't need the default values.
  programs.ssh.enableDefaultConfig = false;

  # ARNES HPC login; key registered at https://fido.sling.si
  # (WarnWeakCrypto: PuTTY-ism, harmless; kept because this host needs a weak kex)
  programs.ssh.settings."Host arnes" = {
    HostName = "hpc-login1.arnes.si";
    User = "es6878";
    IdentityFile = "~/.ssh/id_ed25519";
    ControlMaster = "auto";
    ControlPath = "~/.ssh/cm-%r@%h:%p";
    ControlPersist = "12h";
    ServerAliveInterval = 30;
    ServerAliveCountMax = 3;
    WarnWeakCrypto = "no-pq-kex";
  };
}
