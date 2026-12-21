# Deploying Shoppinher on the Linux VM

Shoppinher runs on one Linux VM at the shop: PostgreSQL + Nginx + Next.js (`next start`) + Cloudflare Tunnel (`cloudflared`). There is no Docker, no Supabase and no Vercel.

```
Browser → Cloudflare edge (https://shoppinher.app, https://rider.shoppinher.app)
        → cloudflared tunnel (outbound from VM)
        → Nginx 127.0.0.1:80
        → Next.js 127.0.0.1:3000 (host-routes rider.* to /rider/*)
        → PostgreSQL 127.0.0.1:5432
```

The VM needs **no inbound firewall ports, no static public IP and no port forwarding** — only outbound HTTPS (443) for the tunnel and normal package updates. See [DESIGN.md §12.1.1](DESIGN.md#1211-environments--hosting).

## Quick start (fresh Debian 13 VM)

One script provisions the whole server and runs the first deploy:

```bash
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/sudo-jays/shoppinher.git /tmp/shoppinher
sudo bash /tmp/shoppinher/scripts/provision.sh
```

`scripts/provision.sh` is idempotent and covers:

- system packages (`git`, `curl`, PostgreSQL, Nginx, `unattended-upgrades`), Node 24 (NodeSource) and `cloudflared`;
- the `shoppinher` system user plus `/opt/shoppinher`, `/var/lib/shoppinher/files` and `/var/backups/shoppinher`;
- cloning the repo into `/opt/shoppinher`;
- generating `/opt/shoppinher/.env.local` with a strong database password (an existing `.env.local` is kept on re-run);
- creating the PostgreSQL role/database and syncing the role password to `DATABASE_URL`;
- Nginx (removes the default site; binds loopback only), the `shoppinher` systemd unit, backup service/timer and the deploy sudoers rule;
- `scripts/deploy.sh` (pull → `npm ci` → migrate → build → restart → health checks), a backup smoke test, and local health checks on `127.0.0.1:3000` and through Nginx on `127.0.0.1:80`.

Options: `--no-deploy`, `--no-backup`, `--lan`. After it finishes, the only remaining step is the Cloudflare Tunnel (§6, needs the owner's browser login), then verify `https://shoppinher.app/api/health` and `https://rider.shoppinher.app/`. Tested 2026-12-20 on Debian 13.8 (Node 24.24.0). Sections 1–13 below document the same steps manually for troubleshooting or custom layouts.

### Local LAN testing (before Cloudflare)

Until the domain/Tunnel is ready, expose Nginx on the VM's LAN IP for testing from the local network:

```bash
sudo bash /opt/shoppinher/scripts/provision.sh --lan --no-deploy --no-backup
```

(or pass `--lan` to the fresh-VM quick start). This adds `listen <LAN_IP>:80;` to the installed Nginx site; Next.js (`127.0.0.1:3000`) and PostgreSQL (`127.0.0.1:5432`) stay loopback-only. Open `http://<VM-LAN-IP>/` from a device on the same LAN. To restore the production loopback-only config, re-run without `--lan` (which reinstalls the repo config and restarts Nginx):

```bash
sudo bash /opt/shoppinher/scripts/provision.sh --no-deploy --no-backup
```

## 1. Prerequisites

- Ubuntu/Debian Linux VM with a UPS (see DESIGN §12.6) and outbound internet. The current target is **Debian 13 (trixie)**.
- Domain `shoppinher.app` added to a Cloudflare account (nameservers pointed at Cloudflare).
- Git access to the `shoppinher` repository (deploy key or HTTPS token).
- Packages: `git`, `curl`, `postgresql`, `nginx`, `cloudflared`, Node.js 22.12+ (CI and production use 24).

**Debian 13 notes:** use the NodeSource 24.x repository below — Debian's packaged `nodejs` may be older than the Next.js minimum (22.12+); confirm with `node -v`. Install `postgresql`/`nginx` from Debian repositories and check `psql --version`; keep `pg_dump`/`pg_restore` from the same PostgreSQL major version as the server. The `cloudflared` apt repository below works on Debian 13. The VM is provisioned natively; do not install Docker (see §14).

```bash
# Node.js (NodeSource example; adjust for your distro)
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs git curl postgresql nginx

# cloudflared (Cloudflare apt repo)
sudo mkdir -p --mode=0755 /usr/share/keyrings
curl -fsSL https://pkg.cloudflare.com/cloudflare-public-v2.gpg | sudo tee /usr/share/keyrings/cloudflare-public-v2.gpg >/dev/null
echo 'deb [signed-by=/usr/share/keyrings/cloudflare-public-v2.gpg] https://pkg.cloudflare.com/cloudflared any main' | sudo tee /etc/apt/sources.list.d/cloudflared.list
sudo apt-get update && sudo apt-get install -y cloudflared
```

## 2. App user, directories, repository

```bash
sudo useradd --system --create-home --shell /bin/bash shoppinher
sudo mkdir -p /opt/shoppinher /var/lib/shoppinher/files /var/backups/shoppinher
sudo chown -R shoppinher:shoppinher /opt/shoppinher /var/lib/shoppinher /var/backups/shoppinher

sudo -iu shoppinher
git clone https://github.com/sudo-jays/shoppinher.git /opt/shoppinher
cd /opt/shoppinher
```

## 3. PostgreSQL

```bash
sudo -u postgres psql <<'SQL'
CREATE USER shoppinher WITH PASSWORD 'choose-a-strong-password';
CREATE DATABASE shoppinher OWNER shoppinher;
SQL
```

Keep PostgreSQL bound to `localhost` (the default on Debian/Ubuntu). Do **not** open port 5432 in the firewall.

## 4. Environment file

```bash
cd /opt/shoppinher
cp .env.example .env.local
nano .env.local   # set DATABASE_URL, NEXT_PUBLIC_SITE_URL=https://shoppinher.app, SMTP_*, FILES_DIR, BACKUP_*
chmod 600 .env.local
```

Never commit `.env.local`.

## 5. Nginx reverse proxy

Nginx listens only on loopback; the tunnel is the only way in.

```bash
sudo rm -f /etc/nginx/sites-enabled/default
sudo cp /opt/shoppinher/deploy/nginx/shoppinher.app.conf /etc/nginx/sites-available/shoppinher.app.conf
sudo ln -sf /etc/nginx/sites-available/shoppinher.app.conf /etc/nginx/sites-enabled/shoppinher.app.conf
sudo nginx -t
sudo systemctl enable nginx
sudo systemctl restart nginx
```

The site config serves both `shoppinher.app` and `rider.shoppinher.app` (and redirects `www` to the apex). The rider server block maps its paths to `/rider/*` before proxying to Next.js; the same app process serves both hosts. Both app server blocks set `client_max_body_size 25m` to match Next's Server Action upload limit (delivery proof photos / payment proofs, D-53); keep these values in sync if upload limits change.

## 6. Cloudflare Tunnel

Run these once as the `shoppinher` user (or any user on the VM). `cloudflared tunnel login` works over SSH: it prints a URL you can open in a browser on another device and authorize the `shoppinher.app` zone.

```bash
cloudflared tunnel login                                  # prints a URL; authorize the shoppinher.app zone in any browser
cloudflared tunnel create shoppinher                      # prints the TUNNEL-ID
cloudflared tunnel route dns shoppinher shoppinher.app
cloudflared tunnel route dns shoppinher www.shoppinher.app
cloudflared tunnel route dns shoppinher rider.shoppinher.app
```

Install the tunnel config and enable the service (idempotent; the tunnel ID is saved in `/opt/shoppinher/.env.local` so later runs need no flags):

```bash
cd /opt/shoppinher
sudo bash scripts/cloudflare-tunnel.sh \
  --tunnel-id <TUNNEL-ID> \
  --credentials ~/.cloudflared/<TUNNEL-ID>.json
sudo systemctl status cloudflared
```

The script renders `/etc/cloudflared/config.yml` from `deploy/cloudflared/config.yml`, copies the credentials to `/etc/cloudflared/<TUNNEL-ID>.json` (root-only 600), validates ingress with `cloudflared tunnel --config … ingress validate`, installs/enables the systemd service, and restarts it only when config or credentials change. `scripts/provision.sh` calls it automatically on re-runs when `CLOUDFLARE_TUNNEL_ID` is set in `.env.local`; `scripts/deploy.sh` never touches the tunnel config.

Verify the DNS records exist in the Cloudflare dashboard (`CNAME shoppinher.app`, `www.shoppinher.app` and `rider.shoppinher.app` → `<TUNNEL-ID>.cfargotunnel.com`, proxied) and that both `https://shoppinher.app` and `https://rider.shoppinher.app` reach Nginx. `shoppinher.app` is the canonical host; the `www.shoppinher.app` route stays in the tunnel config and Nginx 301-redirects it to the apex. `NEXT_PUBLIC_RIDER_URL` is optional (derived as `rider.<domain>` or `/rider` for local dev).

## 7. systemd services

```bash
sudo cp /opt/shoppinher/deploy/systemd/shoppinher.service /etc/systemd/system/
sudo cp /opt/shoppinher/deploy/systemd/shoppinher-backup.service /etc/systemd/system/
sudo cp /opt/shoppinher/deploy/systemd/shoppinher-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now shoppinher.service
sudo systemctl enable --now shoppinher-backup.timer
```

Allow the deploy user to restart the app without a password:

```bash
echo 'shoppinher ALL=(root) NOPASSWD: /usr/bin/systemctl restart shoppinher' | sudo tee /etc/sudoers.d/shoppinher-deploy
sudo chmod 440 /etc/sudoers.d/shoppinher-deploy
```

## 8. First deploy

```bash
cd /opt/shoppinher
bash scripts/deploy.sh
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS -H 'Host: shoppinher.app' http://127.0.0.1:80/api/health
curl -fsS -H 'Host: rider.shoppinher.app' http://127.0.0.1:80/api/health
curl -fsS https://shoppinher.app/api/health
curl -fsS https://rider.shoppinher.app/api/health
```

`scripts/deploy.sh` runs: `git fetch/checkout/pull origin main` → `npm ci` → `npm run db:migrate` → `npm run build` → `sudo systemctl restart shoppinher` → waits for `/api/health`. Options: `--no-pull`, `--no-migrate`.

## 9. Everyday deploys and rollback

```bash
# On the VM, after merging to main:
sudo -iu shoppinher
cd /opt/shoppinher && bash scripts/deploy.sh
```

Rollback (migrations are forward-only — restore a backup if the rollback is schema-incompatible):

```bash
cd /opt/shoppinher
git log --oneline -5
git checkout <good-commit>
bash scripts/deploy.sh --no-pull --no-migrate
# return to main when ready:
git checkout main && bash scripts/deploy.sh --no-pull
```

## 10. Backups and restore

`shoppinher-backup.timer` runs `scripts/backup.sh` nightly at 02:00 Asia/Manila: `pg_dump --format=custom` into `BACKUP_DIR`, optional GPG encryption (`BACKUP_GPG_RECIPIENT`), optional off-machine copy (`BACKUP_RCLONE_REMOTE` e.g. `remote:shoppinher-backups`), then prunes files older than `BACKUP_RETENTION_DAYS` (default 30).

Manual run:

```bash
cd /opt/shoppinher && bash scripts/backup.sh
```

Restore (test this before go-live, per NFR-06). Run as the `shoppinher` user with `DATABASE_URL` exported (e.g. from `.env.local`) — the backup directory is `750 shoppinher:shoppinher`. If restoring as `postgres`, pipe the file (`sudo cat /var/backups/shoppinher/<file> | sudo -u postgres pg_restore ...`) because the postgres user cannot read the backup directory.

```bash
sudo systemctl stop shoppinher
cd /opt/shoppinher
# plain custom-format dump:
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$DATABASE_URL" /var/backups/shoppinher/shoppinher-YYYYMMDD-HHMMSS.dump
# encrypted dump:
gpg --decrypt /var/backups/shoppinher/shoppinher-YYYYMMDD-HHMMSS.dump.gpg | pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$DATABASE_URL"
sudo systemctl start shoppinher
```

Store an encrypted copy off the VM (e.g. `rclone` to cloud storage or a USB drive kept off-site).

## 11. Scheduled jobs

Scheduled jobs (DESIGN §12.4) are systemd timers in `deploy/systemd/` calling secured `/api/cron/*` endpoints with `CRON_SECRET`, or `psql` for pure SQL jobs. No `pg_cron`/`pg_net` extensions are used. Add a timer + service pair, copy them to `/etc/systemd/system/`, then `sudo systemctl daemon-reload && sudo systemctl enable --now <name>.timer`.

## 12. Troubleshooting

| Symptom | Check |
|---|---|
| 502 from Cloudflare | `sudo systemctl status cloudflared nginx shoppinher`, `sudo nginx -t`, `journalctl -u shoppinher -n 100 --no-pager` |
| App fails to start | `journalctl -u shoppinher -n 100 --no-pager`; confirm `.env.local` has `DATABASE_URL`; run `npm run db:migrate` |
| Build fails on VM | Confirm Node version (`node -v`, 22.12+); `npm ci` must succeed |
| Tunnel down | `sudo systemctl status cloudflared`, Cloudflare dashboard → Zero Trust → Tunnels |
| Backup fails | Run `bash scripts/backup.sh` manually; check `BACKUP_DIR` permissions and `pg_dump` availability |
| Site unreachable right after tunnel/DNS setup | Check public DNS (`nslookup shoppinher.app 1.1.1.1`) — local resolvers may cache a prior NXDOMAIN; verify `sudo systemctl status cloudflared`, `cloudflared tunnel list`, and `sudo cloudflared tunnel --config /etc/cloudflared/config.yml ingress validate` |
| Database connection refused | `sudo systemctl status postgresql`; confirm `DATABASE_URL` host is `localhost` |

## 13. Security checklist

- [ ] Firewall default-deny inbound; no ports 80/443/5432/3000 exposed publicly (SSH restricted to trusted IPs/LAN). During temporary `--lan` testing, port 80 answers only on the VM's LAN IP; remove the LAN listener (re-run provisioning without `--lan`) before go-live.
- [ ] PostgreSQL bound to `localhost` only.
- [ ] Next.js bound to `127.0.0.1:3000`, Nginx bound to `127.0.0.1:80`.
- [ ] `.env.local` and `/etc/cloudflared/*.json` are `chmod 600`, owned by the app/root respectively.
- [ ] `https://shoppinher.app` serves TLS from Cloudflare; HTTP redirects to HTTPS (Cloudflare "Always Use HTTPS").
- [ ] Nightly backup timer active and at least one restore tested.
- [ ] System packages updated (`unattended-upgrades`).

## 14. Docker evaluation (2026-12-20)

Containerizing the stack was evaluated at the start of MVP-0 and **not adopted for the MVP**. The native Debian/systemd layout above remains the deployment design (DESIGN D-02, [STACK.md](STACK.md)).

**What Docker would give us**
- Reproducible Node/PostgreSQL versions across the Windows dev machine and the Debian VM.
- Image-based rollback and isolated dependency upgrades.
- Easier onboarding if we later run multiple services or move to another host.

**Why it complicates this project now**
- One small VM runs a single Next.js process, one local PostgreSQL, Nginx and cloudflared. systemd already manages all four, and native packages leave fewer moving parts to debug.
- Persistent state lives in three places (PostgreSQL data directory, `FILES_DIR`, `BACKUP_DIR`). Containers would require named volumes/bind mounts, added ownership/permission care for the `shoppinher` user, and rewritten restore steps.
- `scripts/deploy.sh`, `scripts/backup.sh` and the systemd timers already target the native layout. Containerizing means adding image builds to every deploy and re-testing backups/restores.
- The shop has no dedicated ops person; a Docker daemon + Compose + image pulls + volume backups add a second layer to learn and troubleshoot during peak season.
- Local Windows dev would need Docker Desktop, while Node + local PostgreSQL is already close enough to production.

**Revisit if** we need multiple app services, exact dev/prod parity, or a move to another host. If adopted later, keep the boundary clean: app image + PostgreSQL image with named volumes, keep Nginx/cloudflared host-level (or as their own compose services), keep the deploy/backup entry points the same, and record the decision in DESIGN's Decision Log and STACK.md first.
