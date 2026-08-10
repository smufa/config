{
  pkgs,
  ...
}:

{
  programs.git.enable = true;
  programs.git.userName = "enei";
  programs.git.userEmail = "enei.sluga@gmail.com";

  programs.fish.enable = true;

  programs.ssh.enable = true;
}
