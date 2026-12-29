# Running the server

How to put the game online, look after it, and take it down again. The commands are run from this folder on your own computer, unless it says "on the server".

## The short version

| I want to | Command |
| --- | --- |
| Try it on this computer first | `npm run serve`, then http://localhost:8080 |
| Put it on a new server | `npm run deploy -- root@ADDRESS` |
| Send my latest changes to it | `npm run deploy` |
| Open the admin page | `npm run admin` |
| Turn on https | `npm run deploy -- --domain ride.example.com` |
| Read its log | `ssh root@ADDRESS journalctl -u dualsport -n 100` |

## 1. Get a server

Any small cloud server ("VPS") will do. Hetzner, DigitalOcean, Vultr and Linode all sell one for a few dollars a month. Choose:

- **System:** Ubuntu 22.04 or later, or Debian 12 or later. Use a fresh one with nothing else on it.
- **Size:** the smallest with 1 GB of memory. Each rider's own computer does the physics, so the server only passes positions around.
- **Place:** near the people who'll ride.
- **Firewall:** ports 22, 80 and 443 open, if the provider asks.
- **ssh key:** paste in your public key, which this prints:

```bash
cat ~/.ssh/id_ed25519.pub
```

If there's no such file, make one first with `ssh-keygen -t ed25519`, pressing Return at each question.

Google Cloud Run and similar services don't suit this. They stop when idle, may run several copies that can't see each other, and don't keep files.

## 2. Put the game on it

Check that you can log in (type `exit` to leave), then deploy, using your server's address:

```bash
ssh root@203.0.113.7
```

```bash
npm run deploy -- root@203.0.113.7
```

That builds the game, sends it over, installs what it needs and starts it. At the end it prints the link to send to friends. It restarts by itself after a crash or a reboot.
The address is remembered in `server/data/server.json`, which stays out of git.

## 3. A name and https (optional, but worth it)

1. At whoever sells you the domain, add an **A record** for, say, `ride.example.com` that points at the server's address.
2. Wait until `ping ride.example.com` shows that address.
3. Run this once. The certificate is fetched and renewed for you:

```bash
npm run deploy -- --domain ride.example.com
```

Browsers only allow some things on https pages, and controllers can be one of them, so do this if a controller works at home but not on the server.

## 4. The admin page

```bash
npm run admin
```

This goes through ssh, so it's safe without https. Keep the window open while you use the page. With https it's also at `https://ride.example.com/admin`, which asks for the key. To see the key:

```bash
ssh root@203.0.113.7 cat /var/lib/dualsport/admin.key
```

There you can change the daily challenge, see and remove riders, delete times and set the welcome message.

## 5. Looking after it

- **Update:** `npm run deploy`. Riders drop out for a few seconds and reconnect by themselves. Times, ghosts and settings are kept.
- **Restart** (on the server): `systemctl restart dualsport`
- **Watch the log live** (on the server): `journalctl -u dualsport -f`
- **Go back to the version before** (on the server). Deploying again replaces it:

```bash
cd /opt/dualsport && mv game game.bad && mv game.old game && systemctl restart dualsport
```

- **Back up** times, ghosts and settings to this computer. The copy includes the admin key, so keep it private:

```bash
scp -r root@203.0.113.7:/var/lib/dualsport ~/dualsport-backup
```

- **Take it all off** (on the server). This deletes times and ghosts too:

```bash
systemctl disable --now dualsport; rm -r /opt/dualsport /var/lib/dualsport /etc/systemd/system/dualsport.service
```

If you log in as someone other than root, put `sudo` in front of the commands on the server.

## When something's wrong

| What you see | What to do |
| --- | --- |
| "Could not reach …" | Try `ssh root@ADDRESS` by itself. Fix that first. |
| Runs, but the link doesn't answer | Open ports 80 and 443 in the provider's firewall. |
| https doesn't work | The name must point at the server before you deploy with `--domain`. Then see `journalctl -u caddy` on the server. |
| "Something else … uses port 80" | The server already runs a website. Use a fresh one. |
| Friends see an old version | Reload the page. |

## How it fits together

- **caddy** answers on ports 80 and 443, handles https, and passes everything on to the game at `127.0.0.1:8080`.
- **dualsport** is a system service that runs `server/host.ts --open` with its own copy of Node, as a user that can do nothing else.
- The game is in `/opt/dualsport`. Everything it has to remember is in `/var/lib/dualsport`.
- `server/deploy.ts` runs on your computer, and `server/setup.sh` is what it runs on the server.
- `server/ride.ts` passes riders' positions around, `races.ts` keeps times and ghosts, `admin.ts` is behind the admin page, and `src/net/rooms.ts` decides who sees whom.

Private rides from your own computer or a Raspberry Pi use `npm run host` instead. See "Riding together" in the README.
