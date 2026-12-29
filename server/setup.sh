#!/bin/sh
# Run ON THE SERVER by `npm run deploy`, never by hand. Puts in what the game needs and starts it. Safe to run again.
# The game: /opt/dualsport   Times, ghosts and admin settings: /var/lib/dualsport   Its log: journalctl -u dualsport
# To take it all out: sudo systemctl disable --now dualsport; sudo rm -r /opt/dualsport /var/lib/dualsport /etc/systemd/system/dualsport.service
set -eu
zone=$1; domain=${2:-}; new=$HOME/.dualsport-new; owner=$(id -un); app=/opt/dualsport; data=/var/lib/dualsport
stop() { echo "$1" >&2; exit 1; }
if [ "$(id -u)" = 0 ]; then sudo() { "$@"; }; else command -v sudo > /dev/null || stop "Log in as root, or as someone who can use sudo."; fi
command -v apt-get > /dev/null && command -v systemctl > /dev/null || stop "This needs an Ubuntu or Debian server."
case $(uname -m) in x86_64) cpu=x64 ;; aarch64) cpu=arm64 ;; *) stop "No Node build for $(uname -m)." ;; esac

# ---- the web server in front, which also gets the https certificate
if ! command -v caddy > /dev/null; then
  if command -v ss > /dev/null && [ -n "$(sudo ss -Hltn '( sport = :80 or sport = :443 )')" ]; then stop "Something else on this server already uses port 80 or 443. Use a fresh server."; fi
  echo "Installing the web server"; sudo apt-get update -q; sudo env DEBIAN_FRONTEND=noninteractive apt-get install -yq caddy curl ca-certificates
elif ! sudo grep -q '^# dualsport' /etc/caddy/Caddyfile 2> /dev/null && ! grep -q 'The Caddyfile is an easy way' /etc/caddy/Caddyfile 2> /dev/null; then stop "Caddy on this server already serves something else. Use a fresh server."; fi
command -v curl > /dev/null || sudo apt-get install -yq curl ca-certificates

# ---- Node, checked against the list nodejs.org publishes with it
if ! "$app/node/bin/node" -e 'process.exit(+process.versions.node.split(".")[0] >= 24 ? 0 : 1)' 2> /dev/null; then
  echo "Installing Node"; tmp=$(mktemp -d); from=https://nodejs.org/dist/latest-v24.x
  curl -fsSL "$from/SHASUMS256.txt" -o "$tmp/sums"; file=$(awk '{print $2}' "$tmp/sums" | grep "^node-v24\..*-linux-$cpu\.tar\.gz$" || true); [ -n "$file" ] || stop "Could not find Node to download."
  curl -fsSL "$from/$file" -o "$tmp/$file"; (cd "$tmp" && grep " $file\$" sums | sha256sum -c - > /dev/null) || stop "The Node download was damaged. Try again."
  sudo mkdir -p "$app/node"; sudo tar -xzf "$tmp/$file" -C "$app/node" --strip-components=1 --no-same-owner; rm -r "$tmp"
fi

# ---- the game, run by a user who can do nothing else
id dualsport > /dev/null 2>&1 || sudo useradd --system --home-dir "$data" --shell /usr/sbin/nologin dualsport
sudo mkdir -p "$data"; sudo chown dualsport:"$(id -gn "$owner")" "$data"; sudo chmod 2750 "$data" # you can read the admin key, nobody else can
sudo rm -rf "$app/game.new"; sudo cp -R "$new" "$app/game.new"; sudo chown -R root:root "$app/game.new"; sudo chmod -R u=rwX,go=rX "$app/game.new"
sudo rm -rf "$app/game.old"; if [ -d "$app/game" ]; then sudo mv "$app/game" "$app/game.old"; fi; sudo mv "$app/game.new" "$app/game"; rm -rf "$new"
sudo tee /etc/systemd/system/dualsport.service > /dev/null << END
[Unit]
Description=Dual Sport
After=network.target

[Service]
User=dualsport
Environment=TZ=$zone
Environment=NODE_ENV=production
ExecStart=$app/node/bin/node $app/game/server/host.ts --open --port 8080 --listen 127.0.0.1 --data $data
Restart=always
RestartSec=2
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$data

[Install]
WantedBy=multi-user.target
END
sudo tee /etc/caddy/Caddyfile > /dev/null << END
# dualsport: written by npm run deploy
${domain:-:80} {
	encode gzip
	reverse_proxy 127.0.0.1:8080
}
END
if command -v ufw > /dev/null && sudo ufw status | grep -q '^Status: active'; then sudo ufw allow 80/tcp > /dev/null; sudo ufw allow 443/tcp > /dev/null; fi
sudo systemctl daemon-reload; sudo systemctl enable -q dualsport caddy; sudo systemctl restart dualsport; sudo systemctl reload-or-restart caddy
n=0; until curl -fs http://127.0.0.1:8080/ping > /dev/null; do n=$((n + 1)); if [ "$n" -gt 20 ]; then sudo journalctl -u dualsport -n 20 --no-pager; stop "The game did not start."; fi; sleep 0.5; done
echo "The game is running on the server"
