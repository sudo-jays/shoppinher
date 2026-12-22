# Deploying Shoppinher on the Linux VM

Shoppinher runs natively on one Linux VM at the shop: PostgreSQL + Nginx + Next.js (`next start`) + Cloudflare Tunnel (`cloudflared`), all managed by systemd and one root-owned operations CLI. There is no Docker, no Supabase and no Vercel.

```
Browser → Cloudflare edge (https://shoppinher.app, https://rider.shoppinher.app, https://tracker.shoppinher.app)
        → cloudflared tunnel (outbound from VM)
        → Nginx 127.0.0.1:80
        → Next.js 127.0.0.1:3000 (host-routes rider.* to /rider/*; tracker.* to Find my orders / tracker)
        → PostgreSQL 127.0.0.1:5432
```

The VM needs **no public inbound ports, no static public IP and no port forwarding** — only outbound HTTPS (443) for the tunnel and package updates. Remote administration is intended to go through **Cloudflare Access SSH** (`ssh.shoppinher.app` → `ssh://127.0.0.1:22`) or a trusted LAN SSH allowlist. See [DESIGN.md §12.1.1](DESIGN.md#1211-environments--hosting), [DESIGN.md D-74](DESIGN.md#17-decision-log), and the quick daily/emergency reference in [OPERATIONS.md](OPERATIONS.md).

## Quick start (fresh Debian 13 bare metal)

One thin entrypoint provisions the whole machine, runs the first release deploy, takes the first backup and verifies it:

```bash
# On the fresh Debian 13 VM (as a sudo-capable admin):
sudo apt-get update && sudo apt-get install -y git curl ca-certificates
sudo git clone --branch main https://github.com/sudo-jays/shoppinher.git /tmp/shoppinher
sudo bash /tmp/shoppinher/scripts/bootstrap.sh
```

`scripts/bootstrap.sh` is deliberately minimal: it installs `git`/`curl`/`ca-certificates` if missing, clones or updates the repository into `/opt/shoppinher/repo`, then executes `/opt/shoppinher/repo/scripts/ops.sh bootstrap`. `ops.sh bootstrap` is the single idempotent provisioning path and repeats safely, preserving the existing database, `/var/lib/shoppinher/files`, `/etc/shoppinher/app.env` secrets and `/etc/shoppinher/ops.env` config. It covers:

- system packages (`git`, `curl`, `gnupg`, `openssl`, `sudo`, `openssh-server`, PostgreSQL + client, Nginx, `unattended-upgrades`, `ufw`), Node.js 24 (NodeSource) and `cloudflared`;
- the `shoppinher` runtime user (system, nologin, owns only data files/cache — never code or ops scripts) and root-owned directories/release layout;
- cloning/updating `/opt/shoppinher/repo` (root-owned);
- generating `/etc/shoppinher/app.env` (mode 600) with a strong database password and `CRON_SECRET`/`OTP_SECRET` without printing them, and `/etc/shoppinher/ops.env` (mode 640) with non-secret operational defaults; missing secrets are appended to an existing `app.env`, never overwritten; a legacy `/opt/shoppinher/.env.local` is migrated into `app.env`;
- creating/syncing the PostgreSQL role and database (`shoppinher`) and starting PostgreSQL;
- installing the Nginx site (loopback only; apex/www/rider/tracker hosts);
- installing all systemd units/timers and the root-owned `/usr/local/bin/shoppinher-ops` CLI; removing the old passwordless-restart sudoers rule;
- configuring UFW default-deny inbound (SSH only from trusted LAN CIDRs + cloudflared loopback), SSH key-only authentication, and security-only `unattended-upgrades`;
- configuring the Cloudflare Tunnel when `CLOUDFLARE_TUNNEL_ID` is present (including `ssh.shoppinher.app` → `ssh://127.0.0.1:22`);
- running the first manual-style release deploy (separate release directory, pre-deploy backup, migrations, atomic `current` switch, health check including DB connectivity);
- taking the first 12-hour-class database backup and running a scratch-database restore test;
- printing the remaining manual steps (Cloudflare login/tunnel/DNS/Access, owner account, SMTP credentials).

Options: `--no-deploy`, `--no-backup`, `--lan` (temporary Nginx listener on the VM LAN IP), `--no-pull`, `--dry-run`. After it finishes, complete the Cloudflare Tunnel/Access steps (§6), create the owner account, and set SMTP credentials (§4). Verify with `sudo shoppinher-ops status` and `sudo shoppinher-ops doctor`.

### Local LAN testing (before Cloudflare)

Until the domain/Tunnel is ready, expose Nginx on the VM's LAN IP for testing from the local network:

```bash
sudo shoppinher-ops bootstrap --no-deploy --no-backup --lan
```

This adds `listen <LAN_IP>:80;` to the installed Nginx site; Next.js (`127.0.0.1:3000`) and PostgreSQL (`127.0.0.1:5432`) stay loopback-only. Open `http://<VM-LAN-IP>/` from a device on the same LAN. To restore the production loopback-only config, re-run without `--lan`:

```bash
sudo shoppinher-ops bootstrap --no-deploy --no-backup
```

The old `scripts/provision.sh` remains as a thin compatibility wrapper around `shoppinher-ops bootstrap`.

## Release layout and ownership

```
/opt/shoppinher/                         root:root 0755
├── repo/                                root-owned git clone (source of truth for builds)
├── releases/<short-sha>-<timestamp>/    built release (source + node_modules + .next, root-owned)
├── current -> releases/<id>             atomic symlink used by systemd
├── previous -> releases/<id>            previous release for rollback
└── state/                               root-only 0700
    ├── deploy.json                      last deploy/rollback state (release, commit, backup, status)
    ├── deploy.log                       append-only deploy/rollback history
    ├── audit.log                        privileged action audit (deploy/rollback/backup/restore/update)
    └── restore-test.log                 backup restore-test results

/etc/shoppinher/                         root:root 0750
├── ops.env                              non-secret operational config (root:root 0640)
└── app.env                              app secrets (root:root 0600)

/usr/local/bin/shoppinher-ops            root-owned 0755 canonical CLI
/var/lib/shoppinher/files/               shoppinher:shoppinher 0750 persistent uploads (FILES_DIR)
/var/backups/shoppinher/                 root-only 0700 regular 12-hour backups
/var/backups/shoppinher/pre-deploy/      root-only 0700 separate pre-deploy backups
/etc/cloudflared/config.yml              root:root 0644 (tunnel ingress)
/etc/cloudflared/<tunnel-id>.json        root:root 0600 (tunnel credentials)
/etc/nginx/sites-available/shoppinher.app.conf  installed from deploy/nginx/
/etc/systemd/system/shoppinher-*.service|.timer installed from deploy/systemd/
```

- The app runtime user `shoppinher` can write only `/var/lib/shoppinher` (uploads) and the per-release `.next/cache`; it cannot edit releases, repo, ops script, env files or backups. Deploy stays manual as root (`sudo shoppinher-ops deploy`).
- **Never commit or print secrets.** `/etc/shoppinher/app.env` holds `DATABASE_URL`, `NEXT_PUBLIC_SITE_URL`, `FILES_DIR`, SMTP credentials, `CRON_SECRET`, `OTP_SECRET`, optional Turnstile keys. `/etc/shoppinher/ops.env` holds only non-secret operational settings.
- `ops.sh` is a single self-contained CLI; `scripts/deploy.sh`, `scripts/backup.sh`, `scripts/provision.sh` and `scripts/cloudflare-tunnel.sh` are thin compatibility wrappers around `shoppinher-ops` / `scripts/ops.sh`. `scripts/load-env.mjs` lets standalone scripts (`create-owner.mjs`, migrations, seeds) read `/etc/shoppinher/app.env` on the VM while keeping `.env.local` for local development.

### `/etc/shoppinher/ops.env` operational defaults

| Key | Default | Purpose |
|---|---|---|
| `BACKUP_RETENTION_DAYS` / `BACKUP_KEEP_COUNT` | `7` / `14` | Regular 12-hour backups: at most 7 days and 14 files |
| `DEPLOY_BACKUP_RETENTION_DAYS` / `DEPLOY_BACKUP_KEEP_COUNT` | `14` / `5` | Separate pre-deploy backup retention |
| `RELEASES_TO_KEEP` | `3` | Number of release directories retained (current/previous always kept) |
| `SSH_ALLOWED_CIDRS` | current SSH client `/32` or `192.168.0.0/16` | Source CIDRs allowed to reach port 22; comma/space separated |
| `SSH_KEY_ONLY` / `ENABLE_UFW` | `1` / `1` | Enable key-only SSH / UFW configuration |
| `ENABLE_UPDATE_TIMER` | `0` | Opt in to the optional weekly OS update timer |
| `UPDATE_REBOOT_POLICY` | `never` | `never` reports reboot-required; `auto` reboots after `ops update` if required |
| `CLOUDFLARE_TUNNEL_ID` | empty | Tunnel ID for rendering `/etc/cloudflared/config.yml` |
| `BACKUP_GPG_RECIPIENT` / `BACKUP_RCLONE_REMOTE` | empty | Optional GPG encryption and off-machine rclone copy |
| `NODE_MAJOR` | `24` | NodeSource major version installed if Node is missing/too old |
| `APP_HOST`, `HEALTH_URL`, `NGINX_HEALTH_URL` | `shoppinher.app`, loopback health URLs | Health check targets |

Edit with `sudoedit /etc/shoppinher/ops.env`; rerun `sudo shoppinher-ops bootstrap --no-deploy --no-backup` to apply host-level config changes (Nginx/systemd/firewall/SSH/timers/tunnel template).

## 1. Prerequisites

- Debian 13 (trixie) VM with a UPS (see DESIGN §12.6) and outbound internet.
- Domain `shoppinher.app` on Cloudflare (nameservers pointed at Cloudflare).
- Git access to the `shoppinher` repository (HTTPS deploy or public clone; root-owned clone lives at `/opt/shoppinher/repo`).
- Packages installed by bootstrap: `git`, `curl`, `ca-certificates`, `openssh-server`, `postgresql`, `postgresql-client`, `nginx`, `cloudflared`, Node.js 24 (CI and production use Node 24), `unattended-upgrades`, `ufw`.
- `pg_dump`/`pg_restore` come from the same PostgreSQL major version as the server (Debian repo package).

## 2. Runtime user, directories, repository

Bootstrap creates the runtime user `shoppinher` (system user, `/usr/sbin/nologin`) and the root-owned layout shown above. Manual equivalent (only if you need a custom layout):

```bash
sudo useradd --system --home-dir /opt/shoppinher --shell /usr/sbin/nologin shoppinher
sudo install -d -o root -g root -m 0755 /opt/shoppinher /opt/shoppinher/releases /opt/shoppinher/repo
sudo install -d -o root -g root -m 0700 /opt/shoppinher/state /var/backups/shoppinher /var/backups/shoppinher/pre-deploy
sudo install -d -o shoppinher -g shoppinher -m 0750 /var/lib/shoppinher /var/lib/shoppinher/files
sudo install -d -o root -g root -m 0750 /etc/shoppinher
```

The repository is cloned/updated by `scripts/bootstrap.sh` (or `ops bootstrap`) into `/opt/shoppinher/repo`; builds export committed files into `/opt/shoppinher/releases/<id>` with `git archive`.


### Passwordless sudo (optional, admin convenience)

The bootstrap CLI and `shoppinher-ops` run as root via `sudo`. For manual SSH administration, either enter your sudo password interactively or grant passwordless sudo on the single-admin VM:

Least privilege (only the ops CLI, recommended):

```bash
echo 'jbunda ALL=(root) NOPASSWD: /usr/local/bin/shoppinher-ops' | sudo tee /etc/sudoers.d/99-jbunda-ops >/dev/null
sudo chmod 0440 /etc/sudoers.d/99-jbunda-ops
sudo visudo -cf /etc/sudoers.d/99-jbunda-ops
sudo -n shoppinher-ops status
```

Full passwordless sudo (same as the old VM, only if explicitly desired):

```bash
printf 'jbunda ALL=(ALL:ALL) NOPASSWD: ALL\n' | sudo tee /etc/sudoers.d/jbunda >/dev/null
sudo chmod 0440 /etc/sudoers.d/jbunda
sudo visudo -cf /etc/sudoers.d/jbunda
sudo visudo -c
```

Always validate with `visudo -c`; an invalid line such as `ALL NOPASSWD:` disables the rule. Replace `jbunda` if the admin username differs. Never grant passwordless sudo to the `shoppinher` runtime user.

## 3. PostgreSQL

Bootstrap starts PostgreSQL, creates/updates the `shoppinher` role password from `DATABASE_URL` in `app.env`, creates the `shoppinher` database if missing and ensures the role owns it.

Keep PostgreSQL bound to `localhost`/loopback only (Debian default). **Do not** open port 5432 in the firewall. `DATABASE_URL` must point at `localhost:5432`.

## 4. Configuration files

`/etc/shoppinher/app.env` (root:root 0600) holds app runtime secrets/config and is loaded by `shoppinher.service` via `EnvironmentFile=`. Key variables (see `.env.example`):

- `DATABASE_URL` — local PostgreSQL URL with generated password.
- `NEXT_PUBLIC_SITE_URL=https://shoppinher.app` — invite links, QR codes and email links.
- `FILES_DIR=/var/lib/shoppinher/files` — persistent uploads (never inside a release or public directory).
- `CRON_SECRET` — required by `/api/cron/*` (`x-cron-secret` header; timers read it from `app.env`). Generated by bootstrap if missing.
- `OTP_SECRET` — HMAC secret for OTP hashes and verified-email cookies. Generated by bootstrap if missing.
- `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` — required for customer OTP and order emails. Without them `/api/cron/email` leaves mail queued and checkout OTP shows a clear unavailable message (never faked); the owner can temporarily disable `Require email OTP` in `/admin/storefront` or set credentials.
- `NEXT_PUBLIC_TRACKER_URL` / `NEXT_PUBLIC_RIDER_URL` — optional; derived as `tracker.<domain>`/`rider.<domain>` (or `/t`, `/rider` locally) when unset.
- `NEXT_PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` — optional Cloudflare Turnstile; DB rate limits always protect checkout/OTP/lookups/payments.
- `CLOUDFLARE_TUNNEL_ID` — non-secret; also read from `ops.env` and persisted there by `cloudflare-tunnel.sh`/bootstrap.

Edit safely with `sudoedit /etc/shoppinher/app.env`, then `sudo systemctl restart shoppinher`. Never print the file or commit values. Never keep a `.env.local` in the release/repo on the VM.

Operator helper scripts (`create-owner.mjs`, `db-migrate.mjs`, seeds) load `/etc/shoppinher/app.env` through `scripts/load-env.mjs` when present, or `.env.local` for local development. Create or reset the glassbreak owner superuser on the VM (prints a generated password once; owner role, all active branches):

```bash
sudo shoppinher-ops glassbreak
# optional custom identity/branch:
# sudo shoppinher-ops glassbreak owner@example.com "Owner Name" --branch MAIN
```

The underlying `node scripts/create-owner.mjs <email> "<name>" [password] [--branch CODE] [--all-branches]` remains available from `/opt/shoppinher/current`.

## 5. Nginx reverse proxy

Nginx listens only on loopback (`127.0.0.1:80`); the tunnel is the only way in. Bootstrap installs `$REPO_DIR/deploy/nginx/shoppinher.app.conf` to `/etc/nginx/sites-available/shoppinher.app.conf`, enables it, removes the `default` site, tests and (re)starts Nginx.

The site serves `shoppinher.app`, `www` (301 to apex), `rider.shoppinher.app` and `tracker.shoppinher.app`. Nginx stays **exclusively** for the shop app/rider/tracker; do not add other services to it (see §16 for the deferred dev portal). The rider block maps its paths to `/rider/*`; the tracker block proxies paths as-is and the Next proxy routes the tracker host. All app blocks use `client_max_body_size 25m` to match Next's Server Action upload limit (delivery proof photos/payment proofs, D-53).

Host-template changes are applied by `sudo shoppinher-ops bootstrap --no-deploy --no-backup`, not by app deploys. If an app deploy reports template drift, run that command.

## 6. Cloudflare Tunnel

Run these once as an admin on the VM. `cloudflared tunnel login` works over SSH: it prints a URL you open in a browser on another device and authorize for the `shoppinher.app` zone.

```bash
cloudflared tunnel login
cloudflared tunnel create shoppinher
cloudflared tunnel route dns shoppinher shoppinher.app
cloudflared tunnel route dns shoppinher www.shoppinher.app
cloudflared tunnel route dns shoppinher rider.shoppinher.app
cloudflared tunnel route dns shoppinher tracker.shoppinher.app
cloudflared tunnel route dns shoppinher ssh.shoppinher.app
```

Then install/refresh the tunnel config (idempotent; saves the tunnel ID in `/etc/shoppinher/ops.env`):

```bash
sudo bash /opt/shoppinher/repo/scripts/cloudflare-tunnel.sh \
  --tunnel-id <TUNNEL-ID> \
  --credentials ~/.cloudflared/<TUNNEL-ID>.json
# or:
#   set CLOUDFLARE_TUNNEL_ID=<TUNNEL-ID> in /etc/shoppinher/ops.env and run
#   sudo shoppinher-ops bootstrap --cloudflare-only
```

The script renders `/etc/cloudflared/config.yml` from `deploy/cloudflared/config.yml` (hosts: `shoppinher.app`, `www`, `rider`, `tracker`, `ssh` → `ssh://127.0.0.1:22`, 404 fallback), copies credentials root-only to `/etc/cloudflared/<TUNNEL-ID>.json` (600), validates ingress with `cloudflared tunnel --config … ingress validate`, installs/enables the service, and restarts it only when config/credentials change. `ops bootstrap` also calls it when `CLOUDFLARE_TUNNEL_ID` is configured; `ops deploy` never touches the tunnel config.

Verify DNS in the Cloudflare dashboard (proxied CNAMEs for `shoppinher.app`, `www`, `rider`, `tracker`, `ssh` → `<TUNNEL-ID>.cfargotunnel.com`) and public health:

```bash
curl -fsS https://shoppinher.app/api/health
curl -fsS https://rider.shoppinher.app/api/health
curl -fsS https://tracker.shoppinher.app/api/health
```

Health returns JSON with `status`, `db`, `version`, `commit`, `release`, `node` and HTTP 200 only when PostgreSQL connectivity succeeds (503 otherwise).

### Recommended remote SSH via Cloudflare Access

`ssh.shoppinher.app` forwards through the tunnel to local sshd (`127.0.0.1:22`). No public port 22 is opened; UFW allows port 22 only on loopback and from trusted LAN CIDRs.

1. Cloudflare Zero Trust → Access → Applications → Add self-hosted application for `ssh.shoppinher.app`.
2. Add an Allow policy for the owner/admin email(s) (and MFA as desired).
3. Connect from the admin device (Cloudflare Access authenticates in the browser):
   ```bash
   cloudflared access ssh --hostname ssh.shoppinher.app
   # or an SSH config entry:
   #   Host shoppinher-vm
   #     HostName ssh.shoppinher.app
   #     User <admin-user>
   #     ProxyCommand cloudflared access ssh --hostname %h
   ```
4. SSH server authentication is key-only (`PubkeyAuthentication yes`, `PasswordAuthentication no`); the admin account still needs an SSH public key. Cloudflare Access is the recommended remote path; the LAN allowlist is the fallback.


### Testing Cloudflare Access SSH from an admin PC

`openssh-server` must be installed and active on the server (`bootstrap` installs it; verify `sudo systemctl is-active ssh` and that `/etc/cloudflared/config.yml` maps `ssh.shoppinher.app` → `ssh://127.0.0.1:22`). On the admin PC:

```sshconfig
Host shoppinher-access
  HostName ssh.shoppinher.app
  User jbunda
  IdentityFile ~/.ssh/id_ed25519_shoppinher
  IdentitiesOnly yes
  ProxyCommand cloudflared access ssh --hostname %h
  ServerAliveInterval 30
```

```bash
ssh shoppinher-access
# verify the server host key fingerprint if prompted:
#   server: ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

Do **not** run `ssh ssh.shoppinher.app` directly — Cloudflare does not expose public TCP port 22; the `cloudflared` ProxyCommand is required. If the server was replaced, remove the old pinned key (`ssh-keygen -R ssh.shoppinher.app`), verify and accept the new fingerprint. If a stale Access token causes `websocket: bad handshake`, delete the cached token files (`~/.cloudflared/ssh.shoppinher.app-*`) and retry the browser Access login. `sudo -n shoppinher-ops status` should work once passwordless sudo is configured.

If `tracker.shoppinher.app` DNS is missing, create the proxied CNAME with `cloudflared tunnel route dns shoppinher tracker.shoppinher.app` or in the dashboard.

## 7. systemd services and timers

Templates live in `deploy/systemd/` and are installed by `ops bootstrap` into `/etc/systemd/system/`:

| Unit | Purpose / schedule |
|---|---|
| `shoppinher.service` | Next.js app (`/usr/bin/node /opt/shoppinher/current/node_modules/next/dist/bin/next start` on `127.0.0.1:3000`), `WorkingDirectory=/opt/shoppinher/current`, `EnvironmentFile=/etc/shoppinher/app.env` + optional `release.env`, strict filesystem hardening, `User=shoppinher` |
| `shoppinher-backup.service` + `.timer` | `shoppinher-ops backup` at **00:00 and 12:00 Asia/Manila** (2×/day), `Persistent=true` |
| `shoppinher-backup-verify.service` + `.timer` | `shoppinher-ops restore-test` daily at **04:00 Asia/Manila** (scratch DB only) |
| `shoppinher-update.service` + `.timer` | Optional weekly full package update Sunday **05:00 Asia/Manila**; disabled unless `ENABLE_UPDATE_TIMER=1` |
| `shoppinher-email.service` + `.timer` | Every 5 min: `POST /api/cron/email` (outbox sender; no-op/skipped if SMTP missing) |
| `shoppinher-expire-unpaid.service` + `.timer` | Every 15 min: `POST /api/cron/expire-unpaid` |
| `shoppinher-expire-quotes.service` + `.timer` | Every 15 min: `POST /api/cron/expire-quotes` (expires past-due sent custom quotes → cancelled) |
| `shoppinher-cleanup-otps.service` + `.timer` | Hourly: `POST /api/cron/cleanup-otps` |

**Server power/sleep hardening (D-79):** `appserver` is a GNOME desktop machine on Wi-Fi; Debian's default GNOME idle power setting suspended the whole server after 15 minutes idle (Cloudflare returned `1033`/HTTP `530` for ~20 minutes until resume). `sudo shoppinher-ops bootstrap --no-deploy --no-backup` now applies host hardening automatically: masks `sleep.target`/`suspend.target`/`hibernate.target`/`hybrid-sleep.target`, writes `/etc/systemd/sleep.conf.d/10-shoppinher-no-sleep.conf` (`AllowSuspend=no` etc.), `/etc/systemd/logind.conf.d/10-shoppinher-server.conf` (ignore lid/power/suspend keys + idle), GNOME system dconf policy + locks (`sleep-inactive-ac/battery-timeout=0`, `type='nothing'`, `idle-dim=false`) then `dconf update`, and NetworkManager `/etc/NetworkManager/conf.d/99-shoppinher-wifi-powersave.conf` (`wifi.powersave = 2`) + `nmcli general reload`. The cloudflared systemd drop-in `/etc/systemd/system/cloudflared.service.d/10-shoppinher.conf` adds `StartLimitIntervalSec=0`, `TimeoutStartSec=120`, `Restart=always`, `RestartSec=5s`. `shoppinher-ops doctor` checks all of these; if public hostnames return `530`/`1033` or SSH shows `websocket: bad handshake`, first check whether the machine suspended: `sudo journalctl -b | grep -iE "suspend|sleep|PM:"` (there should be no new suspend entries after hardening).

All cron services read `CRON_SECRET` from `/etc/shoppinher/app.env`, call `127.0.0.1:3000` with `x-cron-secret`, and run with systemd hardening. **There is no auto-deploy timer and no failed-deploy retry service** — deploys are always manually triggered.

Verify: `systemctl list-timers 'shoppinher-*'`, `sudo shoppinher-ops status`, `sudo shoppinher-ops doctor`. Manual cron test:
```bash
sudo bash -c 'set -a; . /etc/shoppinher/app.env; set +a; curl -fsS -X POST -H "x-cron-secret: $CRON_SECRET" http://127.0.0.1:3000/api/cron/expire-unpaid'
sudo bash -c 'set -a; . /etc/shoppinher/app.env; set +a; curl -fsS -X POST -H "x-cron-secret: $CRON_SECRET" http://127.0.0.1:3000/api/cron/expire-quotes'
```

## 8. First deploy and smoke checks

Bootstrap runs the first deploy automatically; to run/verify manually:

```bash
sudo shoppinher-ops deploy --dry-run   # show plan, no mutations
sudo shoppinher-ops deploy             # manual deploy (pulls main, backup, build, migrate, switch, health)
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS -H 'Host: shoppinher.app' http://127.0.0.1:80/api/health
curl -fsS -H 'Host: rider.shoppinher.app' http://127.0.0.1:80/api/health
curl -fsS -H 'Host: tracker.shoppinher.app' http://127.0.0.1:80/api/health
```

A deploy performs, in order:

1. **Lock** (`/run/shoppinher/ops.lock.d`) — refuses concurrent ops commands.
2. `git fetch/checkout/pull --ff-only origin main` in `/opt/shoppinher/repo` (skip with `--no-pull`).
3. **Pre-deploy database backup** into `/var/backups/shoppinher/pre-deploy/` (atomic dump + `pg_restore --list` verification). **Abort immediately if backup fails** — no build/cutover.
4. Export the commit into `/opt/shoppinher/releases/<short-sha>-<timestamp>/`, run `npm ci` and `npm run build` there; write `release.env` (`SHOPPINHER_COMMIT`, `SHOPPINHER_RELEASE`, `SHOPPINHER_VERSION`). Existing release keeps serving.
5. Stop `shoppinher` briefly (maintenance/cutover), apply `npm run db:migrate` from the new release (skip with `--no-migrate`; forward-only migrations).
6. Atomically switch `/opt/shoppinher/current` to the new release (temp symlink + `mv -Tf`), set `previous` to the old release.
7. Start `shoppinher`, wait for `http://127.0.0.1:3000/api/health` **and** Nginx host health to return `status=ok`, `db=ok` (and matching commit when reported). Retries default 30 × 2s.
8. On failure after cutover: automatic rollback to the previous release and restart; if migrations were applied (or may have changed schema) the pre-deploy DB backup is restored automatically during the brief cutover window. Health is rechecked on the old release.
9. On success: prune release directories (keep newest 3, never current/previous), prune pre-deploy backups separately, write `/opt/shoppinher/state/deploy.json`, `deploy.log` and `audit.log`.

Options: `--no-pull`, `--no-migrate`, `--dry-run`. Host config templates (Nginx/systemd/cloudflared) are not silently changed by deploy; if they differ, run `sudo shoppinher-ops bootstrap --no-deploy --no-backup`.

## 9. Everyday manual deploys and rollback

Deploys are **manual only** — run over SSH (preferably Cloudflare Access SSH) after merging to `main`:

```bash
# 1) Dry run (optional but recommended for large changes)
sudo shoppinher-ops deploy --dry-run

# 2) Real deploy (automatic pre-deploy backup, build, migrate, switch, health, rollback on failure)
sudo shoppinher-ops deploy

# 3) Apply host-template changes (Nginx/systemd/timers) if needed
sudo shoppinher-ops bootstrap --no-deploy --no-backup
```

Rollback (migrations are forward-only; prefer expand-contract/backward-compatible migrations so code-only rollback works after live traffic):

```bash
# Roll back to the previous release (code only; DB untouched)
sudo shoppinher-ops rollback
sudo shoppinher-ops rollback --dry-run

# Roll back to a specific release
sudo shoppinher-ops rollback --to <release-id> --dry-run
sudo shoppinher-ops rollback --to <release-id>

# Schema-incompatible rollback: restore the pre-deploy DB backup too (explicit confirmation required)
sudo shoppinher-ops rollback --restore-db --confirm
#   optional: --backup /var/backups/shoppinher/pre-deploy/<file>.dump
```

`rollback --restore-db` refuses to run without `--confirm`; it stops the app, restores the pre-deploy dump with `--single-transaction`, switches to the target release, starts and health-checks. Use `sudo shoppinher-ops backups list` and `ls /opt/shoppinher/releases` to inspect available releases/backups. Every deploy and rollback is recorded in `/opt/shoppinher/state/deploy.json`, `deploy.log` and `audit.log`.

Release prerequisites (Phase 2 storefront & demo data, unchanged):

- **SMTP** (I-02): set `SMTP_USER`/`SMTP_PASS` in `/etc/shoppinher/app.env` and restart `shoppinher`, then confirm `/api/cron/email` sends queued mail. Until then OTP is unavailable by design; the owner can disable `Require email OTP` in `/admin/storefront` or keep ordering in `catalog_only`.
- **Demo products**: `sudo bash -c 'cd /opt/shoppinher/current && node scripts/seed-demo-storefront.mjs --publish'` copies sample photos into `FILES_DIR/products`, creates demo products/add-ons only when slugs are missing, and with `--publish` switches `storefront_mode` to `ordering`.
- **Turnstile** (optional): set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` in `app.env` and redeploy/rebuild; DB rate limits are always active.
- **Official Facebook URL** (I-15): set in `/admin/settings` Shop profile when confirmed.

### Valentine's rehearsal (D-72)

`scripts/seed-valentine-rehearsal.mjs` seeds 200 orders across MAIN + POP1 and 4 batches and exercises the real SQL workflow. **Never run it against the live database**; use a fresh scratch database restored from the latest backup:

```bash
# On the VM (as root; no secrets printed)
sudo -u postgres psql -c "drop database if exists shoppinher_rehearsal" -c "create database shoppinher_rehearsal owner shoppinher"
sudo bash -c '
  cd /opt/shoppinher/current
  set -a; . /etc/shoppinher/app.env; set +a
  SCRATCH_URL="${DATABASE_URL%/*}/shoppinher_rehearsal"
  pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$SCRATCH_URL" /var/backups/shoppinher/shoppinher-YYYYMMDD-HHMMSS.dump
  DATABASE_URL="$SCRATCH_URL" npm run db:migrate
  DATABASE_URL="$SCRATCH_URL" npm run rehearsal:valentine -- --confirm --rollback
  DATABASE_URL="$SCRATCH_URL" npm run rehearsal:valentine -- --confirm
'
# optional: temporary Next server on another port against the scratch DB for page/print checks
sudo -u postgres psql -c "drop database if exists shoppinher_rehearsal"
```

The script refuses to run without `--confirm` and refuses a database that already contains the same rehearsal marker. (Bootstrap's `restore-test` is the automated scratch-DB verification; the rehearsal is a full workflow drill.)

## 10. Backups, restore, off-site and restore drill

### Schedule and retention

- **Regular backups:** `shoppinher-backup.timer` runs `shoppinher-ops backup` at **00:00 and 12:00 Asia/Manila** (every 12 hours, 2/day).
- **Retention:** at most **7 days** and **14 files** (`BACKUP_RETENTION_DAYS=7`, `BACKUP_KEEP_COUNT=14`). Files live in `/var/backups/shoppinher/` (root-only 0700/600).
- **Pre-deploy backups:** kept separately in `/var/backups/shoppinher/pre-deploy/` with `DEPLOY_BACKUP_RETENTION_DAYS=14` / `DEPLOY_BACKUP_KEEP_COUNT=5`; regular prune never touches them.
- **Atomic + verified:** `pg_dump --format=custom` writes to a hidden temp file; `pg_restore --list` verifies it; only then is it atomically renamed to the final name (mode 600). Partial/failed dumps are removed. An ops lock prevents overlapping backups/deploys/restores.
- **Optional encryption/off-site:** `BACKUP_GPG_RECIPIENT` encrypts with GPG before the final atomic move; `BACKUP_RCLONE_REMOTE` copies the final encrypted file off-machine via `rclone`. Both are configured in `/etc/shoppinher/ops.env`. Store the GPG private key safely off the VM; test decryption.
- **Verification timer:** `shoppinher-backup-verify.timer` runs `shoppinher-ops restore-test` daily at **04:00 Asia/Manila**: picks the latest regular backup, verifies TOC, restores into scratch database `shoppinher_restore_test` (never the live DB), checks public table count > 0, drops the scratch DB, records `/opt/shoppinher/state/restore-test.log`.

Manual commands:

```bash
sudo shoppinher-ops backup
sudo shoppinher-ops backups list
sudo shoppinher-ops restore-test                       # latest regular backup, scratch DB
sudo shoppinher-ops restore-test --file /var/backups/shoppinher/<file>.dump
sudo shoppinher-ops restore /var/backups/shoppinher/<file>.dump --confirm
```

`restore <file> --confirm` verifies the dump, stops `shoppinher`, runs `pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction --exit-on-error`, restarts and health-checks. Encrypted `.dump.gpg` files are decrypted via GPG automatically.

### Restore drill (test before go-live and periodically)

1. `sudo shoppinher-ops restore-test` — proves the latest backup restores into a scratch DB and drops it.
2. Check `/opt/shoppinher/state/restore-test.log` and `sudo shoppinher-ops doctor`.
3. At least once before go-live and after major schema changes, restore a backup into a **separate scratch database** (the rehearsal procedure above or `restore-test --file`), start a temporary Next server against it on another port, and verify staff login/tracker/print pages read correctly.
4. Confirm at least one encrypted off-machine copy exists and can be decrypted/restored.

**Uploads are not inside `pg_dump`.** `/var/lib/shoppinher/files` (payment proofs, delivery proofs, product images, receipts, checklist photos) must be copied off-site separately (e.g. `rsync`/encrypted tar to the owner's off-site storage on a schedule). Record the latest file-sync time; DB backups alone cannot recover uploads.

## 11. Scheduled jobs and OS updates

Scheduled automation is limited to predictable jobs: the **12-hour backup timer**, the **daily backup verification/restore-test timer**, the secured cron jobs (below) and the **optional OS update timer**. No deploy or retry-deploy timers.

| Timer | Every | Action |
|---|---|---|
| `shoppinher-backup.timer` | 00:00 and 12:00 Asia/Manila | `shoppinher-ops backup` (`pg_dump`, verify, retention, optional GPG/rclone) |
| `shoppinher-backup-verify.timer` | daily 04:00 Asia/Manila | `shoppinher-ops restore-test` (scratch DB; never live) |
| `shoppinher-update.timer` | Sunday 05:00 Asia/Manila (optional, disabled by default) | `shoppinher-ops update` full package upgrade |
| `shoppinher-email.timer` | every 5 min | `POST /api/cron/email` |
| `shoppinher-expire-unpaid.timer` | every 15 min | `POST /api/cron/expire-unpaid` |
| `shoppinher-expire-quotes.timer` | every 15 min | `POST /api/cron/expire-quotes` |
| `shoppinher-cleanup-otps.timer` | hourly | `POST /api/cron/cleanup-otps` |

- **Security updates:** `unattended-upgrades` is configured for Debian security origins only, with automatic reboot disabled (`/etc/apt/apt.conf.d/20auto-upgrades` and `52shoppinher-security-upgrades`).
- **Explicit full package updates:** `sudo shoppinher-ops update` runs `apt-get update`, `full-upgrade` and `autoremove`, reports whether `/var/run/reboot-required` exists and which packages request a reboot. Reboot policy is `UPDATE_REBOOT_POLICY` in `ops.env`: `never` (default; report only, operator runs `sudo reboot`) or `auto` (reboot automatically after a scheduled/`ops update` when required). `--no-reboot` overrides for one run; `--dry-run` prints the plan.
- **Opt in to weekly updates:** set `ENABLE_UPDATE_TIMER=1` and choose `UPDATE_REBOOT_POLICY` in `/etc/shoppinher/ops.env`, then `sudo shoppinher-ops bootstrap --no-deploy --no-backup`. Opt out with `ENABLE_UPDATE_TIMER=0`.
- Verify with `systemctl list-timers 'shoppinher-*'`, `journalctl -u shoppinher-update -n 50 --no-pager`.

## 12. Security

### Firewall (UFW)

`ops bootstrap` resets UFW to a known default-deny inbound policy:

- default incoming **deny**, outgoing allow;
- allow loopback (`lo`) and `127.0.0.1` → port 22 so `cloudflared` can reach local sshd;
- allow port 22 only from `SSH_ALLOWED_CIDRS` in `ops.env` (default: the current SSH client `/32` if bootstrapped over SSH, else `192.168.0.0/16`);
- **no** public allow rules for 22, 80, 443, 5432 or 3000. Web traffic arrives only through the outbound Cloudflare Tunnel → Nginx on `127.0.0.1:80`.

Review/change the SSH allowlist:

```bash
sudoedit /etc/shoppinher/ops.env     # e.g. SSH_ALLOWED_CIDRS="192.168.254.0/24 203.0.113.10/32"
sudo shoppinher-ops bootstrap --no-deploy --no-backup
sudo ufw status numbered
```

If you manage SSH only through Cloudflare Access, you can leave `SSH_ALLOWED_CIDRS` empty (loopback + tunnel only). Keep at least one working access path before tightening; if locked out, use the VM console.

### SSH key-only

When at least one non-empty `authorized_keys` exists for root or a `/home` user, bootstrap writes `/etc/ssh/sshd_config.d/99-shoppinher.conf`:

```
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
AuthenticationMethods publickey
```

It validates with `sshd -t` before reloading. If no key is found it leaves password auth unchanged and warns — install a key first, then rerun bootstrap.

### Loopback binds and systemd hardening

- PostgreSQL: loopback only; Nginx: `127.0.0.1:80`; Next.js: `127.0.0.1:3000`; no Docker.
- `shoppinher.service` runs as `shoppinher` with `ProtectSystem=strict`, `ProtectHome=true`, `NoNewPrivileges=true`, `PrivateTmp=true`, `RestrictAddressFamilies`, `SystemCallArchitectures=native`, and `ReadWritePaths=/var/lib/shoppinher /opt/shoppinher/current/.next/cache`. Code, releases, repo, env files, backups and `/usr/local/bin/shoppinher-ops` are root-owned; the app user cannot edit them.
- Backup/restore services run as root with restricted `ReadWritePaths`; cron units run as `shoppinher` with hardening and `CapabilityBoundingSet=`.
- Privileged actions (deploy, rollback, backup, restore, restore-test, update) append to `/opt/shoppinher/state/audit.log`; deploy/rollback also update `deploy.log`/`deploy.json`.
- Secrets live only in `/etc/shoppinher/app.env` (600 root) and `/etc/cloudflared/<id>.json` (600 root); `ops.env` is non-secret (640 root). Never echo or commit them; `doctor` checks presence/permissions without printing values.

Security checklist:

- [ ] UFW active, default deny incoming, no public 22/80/443/5432/3000, SSH restricted to trusted LAN/loopback.
- [ ] Cloudflare Access protects `ssh.shoppinher.app` (recommended) and admin connects via it; `PasswordAuthentication no` active.
- [ ] PostgreSQL/Nginx/Next.js loopback-only.
- [ ] `app.env` 600 root, tunnel credentials 600 root, ops binary/repo/releases root-owned.
- [ ] `shoppinher-backup.timer` + `shoppinher-backup-verify.timer` active, at least one restore test passed.
- [ ] Off-site encrypted DB backup + off-site uploads copy confirmed.
- [ ] `unattended-upgrades` active; reboot-required reviewed; optional update timer configured if desired.
- [ ] `https://shoppinher.app` always HTTPS (Cloudflare "Always Use HTTPS"); health returns `db=ok`.
- [ ] `sudo shoppinher-ops doctor` passes with no FAIL items.

## 13. Troubleshooting

Run `sudo shoppinher-ops doctor` first; it checks config permissions, env keys (without printing values), release symlinks, services, health/DB, loopback listeners, UFW, SSH hardening, unattended-upgrades, backups, restore-test, Node version, reboot flag and disk usage. Useful commands: `sudo shoppinher-ops status`, `sudo shoppinher-ops logs app 100`, `sudo shoppinher-ops logs deploy`, `sudo shoppinher-ops backups list`, `sudo shoppinher-ops deploy --dry-run`.

| Symptom | Check / fix |
|---|---|
| 502 from Cloudflare | `sudo systemctl status cloudflared nginx shoppinher`, `sudo nginx -t`, `sudo shoppinher-ops logs app 100` |
| Health returns 503 / `db: error` | `sudo systemctl status postgresql`, check `DATABASE_URL` host is `localhost`, `sudo shoppinher-ops logs app 100`; verify role/db with `sudo shoppinher-ops bootstrap --no-deploy --no-backup` (idempotent) |
| App fails to start | `sudo shoppinher-ops logs app 100`; confirm `/etc/shoppinher/app.env` has `DATABASE_URL`; run `sudo shoppinher-ops deploy --no-pull` |
| Deploy failed / rolled back | Read `sudo shoppinher-ops logs deploy 50` and `/opt/shoppinher/state/deploy.json`; fix the issue and redeploy. If health failed after migrations, automatic rollback restored the pre-deploy DB backup when migrations were applied |
| `another shoppinher ops command is running` | Wait for the active backup/deploy/restore; if a previous process died, the stale lock (`/run/shoppinher/ops.lock.d/pid`) is recovered automatically on the next run |
| Build fails on VM | Confirm `node -v` is 24.x (`ops bootstrap` installs it), `npm ci` succeeds, disk space (`df -h`), and recent deploy logs |
| Migration failed | Migration runner is transactional per file; old release restarts automatically. Fix the migration, redeploy. Do not edit `schema_migrations` manually |
| Backup fails | `sudo shoppinher-ops backup` manually; check `pg_dump`/`pg_restore`, `BACKUP_DIR` permissions, disk space, GPG recipient/rclone config |
| `restore-test` fails | `sudo shoppinher-ops restore-test --file <older backup>`; check `/opt/shoppinher/state/restore-test.log`; ensure PostgreSQL role/DB exists and no stale scratch DB (`shoppinher_restore_test`) |
| Health commit mismatch / old code serving | Confirm `readlink -f /opt/shoppinher/current` matches `/opt/shoppinher/releases/...` and `sudo systemctl restart shoppinher`; check `release.env` in the release |
| Tunnel down | `sudo systemctl status cloudflared`, `sudo cloudflared tunnel --config /etc/cloudflared/config.yml ingress validate`, Cloudflare Zero Trust → Tunnels |
| Site unreachable right after DNS/tunnel setup | Public DNS may be cached; check `nslookup shoppinher.app 1.1.1.1`, Cloudflare DNS CNAMEs, tunnel service |
| SSH locked out | Use VM console; check `sudo ufw status`, `SSH_ALLOWED_CIDRS`, `/etc/ssh/sshd_config.d/99-shoppinher.conf`, and that an authorized key exists. Cloudflare Access SSH can recover remote access if tunnel is up |
| Firewall blocks web from LAN | Expected in production: Nginx listens on loopback and is reached via Tunnel. For temporary LAN testing use `--lan` (§Quick start) |
| Disk > 80% | Check old releases/backups (`ops doctor` warns), logs (`journalctl --disk-usage`), uploads; backups prune automatically to 7 days/14 files |
| Nginx/systemd template drift | Run `sudo shoppinher-ops bootstrap --no-deploy --no-backup` |
| Host changed / lost | Follow the disaster recovery runbook (§15) |
| `cloudflared tunnel route dns` fails `1003 record with that host already exists` | Old DNS records still exist after recreating a tunnel; rerun with `--overwrite-dns` (`cloudflared tunnel route dns --overwrite-dns <tunnel> <host>`) or edit DNS → Records in Cloudflare dashboard |
| `ssh shoppinher-access` → `websocket: bad handshake` | Check `ssh`/`sshd` is active on server (`openssh-server` installed) and `/etc/cloudflared/config.yml` has `ssh.shoppinher.app` → `ssh://127.0.0.1:22`; if the tunnel uses a dashboard `--token` service, add SSH public hostname in Zero Trust dashboard or switch to the file config wrapper; clear cached local token `~/.cloudflared/ssh.shoppinher.app-*` and retry |
| `ssh shoppinher-access` → host key changed / `Could not resolve hostname` | `shoppinher-access` is a local SSH config alias, not DNS; ensure the `Host shoppinher-access` block exists. After replacing a server run `ssh-keygen -R ssh.shoppinher.app`, verify the new fingerprint and accept it |
| `ssh`/`sshd` service not found after fresh bootstrap | `openssh-server` was missing (fixed in bootstrap `ea6ee5c`); `sudo apt-get install -y openssh-server && sudo systemctl enable --now ssh`, add the admin public key to `~/.ssh/authorized_keys`, then `sudo shoppinher-ops bootstrap --no-deploy --no-backup` |

## 14. Docker evaluation (2026-12-20)

Containerizing the stack was evaluated at the start of MVP-0 and **not adopted for the MVP**. The native Debian/systemd layout above remains the deployment design (DESIGN D-02, [STACK.md](STACK.md)).

**What Docker would give us**
- Reproducible Node/PostgreSQL versions across the Windows dev machine and the Debian VM.
- Image-based rollback and isolated dependency upgrades.
- Easier onboarding if we later run multiple services or move to another host.

**Why it complicates this project now**
- One small VM runs a single Next.js process, one local PostgreSQL, Nginx and cloudflared. systemd already manages all of them, and native packages leave fewer moving parts to debug.
- Persistent state lives in three places (PostgreSQL data directory, `FILES_DIR`, `BACKUP_DIR`). Containers would require named volumes/bind mounts, added ownership/permission care for the `shoppinher` user, and rewritten restore steps.
- `shoppinher-ops` (deploy, backup, restore-test, bootstrap) and the systemd timers already target the native layout. Containerizing means adding image builds to every deploy and re-testing backups/restores.
- The shop has no dedicated ops person; a Docker daemon + Compose + image pulls + volume backups add a second layer to learn and troubleshoot during peak season.
- Local Windows dev would need Docker Desktop, while Node + local PostgreSQL is already close enough to production.

**Revisit if** we need multiple app services, exact dev/prod parity, or a move to another host. If adopted later, keep the boundary clean: app image + PostgreSQL image with named volumes, keep Nginx/cloudflared host-level (or as their own compose services), keep the deploy/backup entry points the same, and record the decision in DESIGN's Decision Log and STACK.md first.

## 15. Disaster recovery runbook (fresh server)

Use this when the VM disk/host is lost or corrupted. You need: a fresh Debian 13 VM, the repo, the latest off-site **encrypted DB backup**, the latest off-site copy of `FILES_DIR` uploads, and (ideally) `/etc/shoppinher/app.env` + `/etc/shoppinher/ops.env` + Cloudflare tunnel credentials from a secure password manager/offline copy. **RPO:** DB up to 12 hours (or latest pre-deploy/manual backup); uploads per your file-sync cadence. **RTO:** typically 30–60 minutes.

1. **Fresh VM baseline.** Install Debian 13, set hostname/timezone (UTC is fine; business dates use Asia/Manila in app/SQL), update packages, install git/curl/ca-certificates. Keep it on the same LAN/UPS/ISP arrangement.
2. **Clone + bootstrap (config only first, no first deploy/backup yet).**
   ```bash
   sudo git clone --branch main https://github.com/sudo-jays/shoppinher.git /tmp/shoppinher
   sudo bash /tmp/shoppinher/scripts/bootstrap.sh --no-deploy --no-backup --no-pull
   ```
   This creates the runtime user, layout, `ops.env`, `app.env` (new DB password/CRON/OTP secrets), PostgreSQL role/db, Nginx, systemd units, firewall/SSH, `shoppinher-ops`. (If you have the old `app.env`/`ops.env` backup, you may restore them now over `/etc/shoppinher/*` with root:root 600/640 and then re-run `--no-deploy --no-backup --no-pull` so PostgreSQL is synced to the restored `DATABASE_URL`; otherwise keep the generated `app.env` and copy secrets/SMTP/tunnel ID into it.)
3. **Restore database.**
   ```bash
   sudo shoppinher-ops restore /path/to/shoppinher-YYYYMMDD-HHMMSS.dump --confirm
   # encrypted off-site copy: decrypt to a root-only temp file first or pass the .gpg file
   #   gpg --batch --decrypt backup.dump.gpg > /root/restore.dump
   #   sudo shoppinher-ops restore /root/restore.dump --confirm && sudo shred -u /root/restore.dump
   ```
   If the database is still empty and deploy has not run yet, you can instead restore after the first deploy (step 5) — either way `restore` stops/starts the app and verifies DB health.
4. **Restore uploads.** Copy the off-site `FILES_DIR` snapshot into `/var/lib/shoppinher/files`, then `sudo chown -R shoppinher:shoppinher /var/lib/shoppinher` and `chmod -R go-rwx`-appropriate permissions (directories 750, files 640/600). Verify product images and a proof file load through the app.
5. **Deploy the app.**
   ```bash
   sudo shoppinher-ops deploy --no-pull
   ```
   (If step 3 restored DB before any app release existed, this applies no-op/latest migrations and starts the app; if the restored DB is older than current migrations, `db:migrate` upgrades it forward.)
6. **Restore Cloudflare Tunnel + Access.** Install tunnel credentials to `/etc/cloudflared/<TUNNEL-ID>.json` (600 root) or re-run `cloudflared tunnel login`/`create`, route DNS CNAMEs for `shoppinher.app`, `www`, `rider`, `tracker`, `ssh`, set `CLOUDFLARE_TUNNEL_ID` in `ops.env` and run:
   ```bash
   sudo shoppinher-ops bootstrap --cloudflare-only
   ```
   Recreate the Cloudflare Access application for `ssh.shoppinher.app` if needed. `www` remains 301 → apex in Nginx.
7. **Accounts/SMTP.** If DB was restored, staff/riders/orders/settings come with it; confirm SMTP secrets in `app.env` and test `/api/cron/email`. If starting with a fresh DB, run `sudo shoppinher-ops glassbreak` (§4), then seed/configure as needed (staff password resets are available from `/admin/staff/[userId]`).
8. **Smoke tests.**
   - `sudo shoppinher-ops status` and `sudo shoppinher-ops doctor` (no FAIL).
   - Local + public `/api/health` on apex, `rider.shoppinher.app`, `tracker.shoppinher.app` return 200 with `db: ok` and current commit.
   - Owner login → `/admin`, staff portal `/staff`, storefront `/`, tracker lookup, rider portal `/rider`, print a tag/order form, upload/read a file.
   - `sudo shoppinher-ops backup` then `sudo shoppinher-ops restore-test`; confirm timers active (`systemctl list-timers 'shoppinher-*'`).
   - Verify UFW/SSH (`sudo ufw status`, key-only SSH via Cloudflare Access/LAN) and off-site backup cron/file sync on the new host.
9. **Post-recovery.** Rotate the DB password if `app.env` was recreated: update `app.env` `DATABASE_URL`, rerun `bootstrap --no-deploy --no-backup` (syncs role password), restart app/verify health. Rotate tunnel credentials if lost. Record the incident and update this runbook.

### Rehearsal note

The Valentine's rehearsal script and backup restore drill must only run against scratch databases/backups, never live data. See §9 and `docs/OPERATIONS.md`.

## 16. Optional next phase — `dev.shoppinher.app` ops portal (not implemented)

Nginx is intentionally kept exclusively for the shop app/rider/tracker. The following is **not part of this slice** and is deferred as an optional next phase:

- A tiny loopback-only internal ops/dev service (e.g. `127.0.0.1:4000`) exposing read-only status/log/deploy-plan views (no secret display, no unauthenticated actions), if the owner wants a browser UI.
- A `dev.shoppinher.app` Cloudflare Tunnel hostname → `http://127.0.0.1:4000` protected by **Cloudflare Access** (owner email + MFA). Nginx stays unchanged for the shop.
- Any write action (deploy/rollback) must still map to the audited root-owned `shoppinher-ops` CLI with explicit confirmation; the web UI must never bypass the manual-deploy/confirmation rules.

Until approved, use SSH + `shoppinher-ops` and [OPERATIONS.md](OPERATIONS.md).


## 17. Replacing the production VM (parallel cutover and old-VM cleanup)

Use this when moving production to a new VM while keeping the old one as rollback/local-test hardware:

1. **Prepare the new VM with a separate tunnel.** Fresh bootstrap, then `cloudflared tunnel login` + `cloudflared tunnel create shoppinher-new` as the admin user. Install credentials/config with `sudo bash /opt/shoppinher/repo/scripts/cloudflare-tunnel.sh --tunnel-id <NEW-ID> --credentials /home/<admin>/.cloudflared/<NEW-ID>.json` (do not copy the old VM's credential JSON to run both at once; two connectors on one tunnel split traffic). Keep DNS on the old tunnel while testing locally (`curl -H 'Host: shoppinher.app' http://127.0.0.1:80/api/health`).
2. **Choose data state.** Either restore the final old backup + `/var/lib/shoppinher/files` + `app.env` onto the new VM (§2 step and `restore --confirm`), or start with a fresh empty database and create the owner/accounts. Do not run both VMs as live writers for the same shop.
3. **Cut over DNS.** Stop writes on the old VM (stop `shoppinher`, pause cron timers, take final `sudo shoppinher-ops backup`), restore final dump/files on the new VM, verify local health, then overwrite DNS records to the new tunnel:
   ```bash
   cloudflared tunnel route dns --overwrite-dns shoppinher-new shoppinher.app
   cloudflared tunnel route dns --overwrite-dns shoppinher-new www.shoppinher.app
   cloudflared tunnel route dns --overwrite-dns shoppinher-new rider.shoppinher.app
   cloudflared tunnel route dns --overwrite-dns shoppinher-new tracker.shoppinher.app
   cloudflared tunnel route dns --overwrite-dns shoppinher-new ssh.shoppinher.app
   ```
   Existing records cause Cloudflare `1003` without `--overwrite-dns`. Cloudflare Access policies are hostname-based and carry over.
4. **Verify and retire old VM.** Verify public health on all three hosts, tracker/rider smoke tests, `shoppinher-ops status && doctor`, and Cloudflare Access SSH. Keep the old VM untouched as rollback for a few days before cleanup. For its cleanup/repurposing as a local-testing VM:
   - Stop and disable the tunnel: `sudo systemctl disable --now cloudflared cloudflared-update.timer`, remove the custom cloudflared unit/drop-in/timer files from `/etc/systemd/system/`, `systemctl daemon-reload`, then delete **both** `/etc/cloudflared/` (tunnel config + tunnel credentials JSON) and `/home/<admin>/.cloudflared/` (`cert.pem` + credential JSON). Both locations must be removed — the admin user directory is easy to miss.
   - Disable production timers: `sudo systemctl disable --now shoppinher-backup.timer shoppinher-backup-verify.timer shoppinher-email.timer shoppinher-expire-unpaid.timer shoppinher-expire-quotes.timer shoppinher-cleanup-otps.timer` and `shoppinher-update.timer` if enabled.
   - Rotate/remove old secrets on the old VM: remove `SMTP_*` and `CLOUDFLARE_TUNNEL_ID` from `/etc/shoppinher/app.env` (and tunnel ID from `ops.env`), regenerate `CRON_SECRET`/`OTP_SECRET`, restart `shoppinher`, and rotate any provider password that was shared (e.g. SMTP password) at the provider. Never print env values while doing this.
   - Preserve/archive or scrub the old local DB, files and backups **only with explicit owner approval**; until then leave them intact and inaccessible from production.
   - Verify isolation: old VM `cloudflared` inactive/removed, production timers disabled, public `https://shoppinher.app|rider|tracker/api/health` still show the new host's release/commit, and the old VM cannot reach production app/DB ports (LAN SSH only). It must never serve the production hostnames again.
