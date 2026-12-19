{ lib }:

let
  machines = {
    bc250 = {
      homeVariant = "headless";
    };

    kista = {
      homeVariant = "gui";
      ssh = {
        # Public keys stored on kista (the machine that owns the key).
        userKeys = [
          "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKB7piUC0mjzZyOjtgL2dZR4p8rCdM0HtsL4s4zx+GgX kista"
        ];
        # Machines whose userKeys may SSH into kista.
        authorizedFrom = [ "tablet" ];
      };
      age = {
        # Derived from kista's /etc/ssh/ssh_host_ed25519_key.pub (ssh-to-age).
        recipient = "age1hedw7ameh8hc9ah0uxf7k99wm2xljpnr385qs74xcw599ltqscaqk5zvfn";
        # User age key on kista (~/.config/sops/age/keys.txt), for sops editing.
        userRecipient = "age12uw9dsxrmt45ga6s928q0g9uqvpngsk2y0x6zr8wfdkkac334v3sxtawgl";
      };
    };

    l14 = {
      homeVariant = "gui";
    };

    tablet = {
      homeVariant = "gui";
      ssh = {
        userKeys = [
          "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEzwOMX+4V9RWto4kBmzRsAT4N5j4PnOlar08rfGo85M tablet"
        ];
      };
      age = {
        # Admin recipient in .sops.yaml — tablet's user age key.
        recipient = "age1rl8h2murgvgkrmj04g57hl7whqqaxhg65kr076xpuflv30zgquesgwxpsq";
        # Derived from tablet's /etc/ssh/ssh_host_ed25519_key.pub (ssh-to-age).
        hostRecipient = "age1l83q4tu3w86yrd8t2jcwqsclp4s2ljewrl7gz6h25rpwczgtzc9qh4yxyy";
      };
    };

    vps = {
      homeVariant = "headless";
      ssh = {
        authorizedFrom = [
          "tablet"
          "kista"
        ];
      };
      # Derived from vps's /etc/ssh/ssh_host_ed25519_key.pub (ssh-to-age).
      age.recipient = "age1uk864fgqp2pwv57pzt4my5ygah53e8weeflzjcd37fsrmu53vsaq2nn0en";
    };
  };

  sshKeysFor = names: lib.concatMap (name: machines.${name}.ssh.userKeys or [ ]) names;
in
{
  inherit machines sshKeysFor;
}
