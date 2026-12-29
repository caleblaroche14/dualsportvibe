#!/bin/sh
# Run once ON THE RASPBERRY PI, as the user your laptop logs in as:  sh pi-setup.sh
# Lets that one user's ssh connection open a port on the Pi that other machines can reach.
# To undo it: sudo rm /etc/ssh/sshd_config.d/dualsport.conf && sudo systemctl reload ssh
set -e
user=$(id -un)
conf=/etc/ssh/sshd_config.d/dualsport.conf
if ! sudo grep -Eq '^[[:space:]]*Include[[:space:]]+/etc/ssh/sshd_config.d/' /etc/ssh/sshd_config; then
  echo "This Pi's ssh does not read /etc/ssh/sshd_config.d. Add these lines to the end of /etc/ssh/sshd_config yourself:"
  printf 'Match User %s\n    GatewayPorts clientspecified\n' "$user"; exit 1
fi
printf 'Match User %s\n    GatewayPorts clientspecified\nMatch all\n' "$user" | sudo tee "$conf" > /dev/null
if ! sudo sshd -t; then sudo rm "$conf"; echo "ssh did not accept the setting, so it was taken out again."; exit 1; fi
sudo systemctl reload ssh
echo "Done. On your laptop: npm run host -- --pi $user@$(hostname).local"
