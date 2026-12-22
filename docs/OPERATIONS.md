# Shoppinher Operator Manual (daily & emergency)

Concise day-to-day and incident commands for the shop VM. Full rationale and setup are in [DEPLOYMENT.md](DEPLOYMENT.md); business rules are in [DESIGN.md](DESIGN.md). All privileged commands run as root via `sudo shoppinher-ops …` (preferred, canonical) or the thin compatibility wrappers in `scripts/`.

**Never** paste `.env.local` / `/etc/shoppinher/app.env` values, tunnel credentials or customer data into chat, docs, logs or commits. App secrets live in `/etc/shoppinher/app.env` (root:root 600); non-secret operational config lives in `/etc/shoppinher/ops.env` (root:root 640).

## Command reference

| Command | What it does |
|---|---|
| `sudo shoppinher-ops status` | Releases, services, health, latest backups, reboot flag, timers, last deploy state |
| `sudo shoppinher-ops doctor` | Full health/security/backup/config diagnostic (exits non-zero on FAIL) |
| `sudo shoppinher-ops glassbreak [email] [full name] [--branch CODE]` | Create/reset the glassbreak owner superuser account (owner role, all active branches); generates and prints a password once |
| `sudo shoppinher-ops deploy [--no-pull] [--no-migrate] [--dry-run]` | Manual deploy: lock → pre-deploy DB backup (mandatory) → build separate release → brief stop → migrate → atomic `current` switch → start → health check (DB included) → auto-rollback on failure |
| `sudo shoppinher-ops rollback [--to <release>] [--dry-run]` | Roll back code to previous (or named) release, health-check; DB untouched (migrations forward-only) |
| `sudo shoppinher-ops rollback --restore-db --confirm [--backup <file>]` | Schema-incompatible rollback: restore pre-deploy DB backup too (**requires explicit `--confirm`**) |
| `sudo shoppinher-ops backup` | Manual atomic `pg_dump` + `pg_restore --list` verification + retention (+ optional GPG/rclone) |
| `sudo shoppinher-ops backups list` | List regular and pre-deploy backups with size/date |
| `sudo shoppinher-ops restore <file> --confirm` | Restore a DB dump into the live database (stops/starts app, health-checks) |
| `sudo shoppinher-ops restore-test [--file <file>]` | Verify latest backup by restoring into scratch DB `shoppinher_restore_test` and dropping it (never live) |
| `sudo shoppinher-ops update [--no-reboot] [--dry-run]` | Full OS package update; reports reboot-required/packages; respects `UPDATE_REBOOT_POLICY` (`never`/`auto`) |
| `sudo shoppinher-ops logs [target] [lines]` | `app`/`shoppinher` (default 100), `nginx`, `cloudflared`, `postgresql`, `backup`, `backup-verify`, `email`, `expire-unpaid`, `expire-quotes`, `cleanup-otps`, `update`, `deploy`, `audit`, `restore-test` |
| `sudo shoppinher-ops bootstrap [--no-deploy] [--no-backup] [--lan] [--cloudflare-only] [--dry-run]` | Idempotent provisioning/host-config refresh; preserves DB/files/secrets. Use `--no-deploy --no-backup` after editing `ops.env` (Nginx/systemd/firewall/SSH/timers/tunnel template) |
| `sudo bash scripts/cloudflare-tunnel.sh --tunnel-id <UUID> --credentials <path>` | Thin wrapper to refresh Cloudflare Tunnel config (same as `bootstrap --cloudflare-only`) |
| `sudo bash scripts/bootstrap.sh` | Fresh Debian 13 entrypoint: installs git/curl/ca-certificates, clones/updates `/opt/shoppinher/repo`, runs `ops.sh bootstrap` |

Deploy is **manual only** — there is no auto-deploy timer and no failed-SHA retry service. Periodic timers are only: backups (00:00 & 12:00 Asia/Manila), backup restore-test (daily 04:00), app cron jobs (email/expire-unpaid/expire-quotes/cleanup-otps), and the optional weekly OS update timer (disabled by default).

## Daily checks (2 minutes)

```bash
sudo shoppinher-ops status
sudo shoppinher-ops doctor          # optional daily/weekly; expect 0 FAIL
sudo shoppinher-ops logs backup 30  # if the last backup time looks stale
systemctl list-timers 'shoppinher-*'
```

Expected:

- `current` points at the latest release; services `shoppinher`, `nginx`, `postgresql`, `cloudflared` active.
- Health shows `ok (db ok)`; public `https://shoppinher.app/api/health`, `rider.shoppinher.app/api/health`, `tracker.shoppinher.app/api/health` return 200 with `"db":"ok"`.
- Latest backup is ≤ ~13 hours old; `restore-test.log` has recent `status=ok`.
- No unexpected `reboot required` or disk ≥ 80%.

If `doctor` reports a FAIL, fix the listed item before customer traffic; use Troubleshooting below or [DEPLOYMENT.md §13](DEPLOYMENT.md#13-troubleshooting).

## Normal manual deploy

Run over SSH (preferably **Cloudflare Access SSH** to `ssh.shoppinher.app`; see [DEPLOYMENT.md §6](DEPLOYMENT.md#6-cloudflare-tunnel)) after merging to `main`:

```bash
sudo shoppinher-ops deploy --dry-run     # review plan (no changes)
sudo shoppinher-ops deploy               # real deploy; abort if pre-deploy backup fails
sudo shoppinher-ops bootstrap --no-deploy --no-backup   # only if Nginx/systemd/template changes
```

Deploy automatically:

- locks ops, pulls `main` into `/opt/shoppinher/repo`, takes and verifies a pre-deploy DB backup (aborts on failure),
- builds in `/opt/shoppinher/releases/<sha>-<timestamp>/` while the old release serves,
- stops the app briefly, runs forward-only migrations, atomically switches `current`, starts, and checks `/api/health` (`status=ok`, `db=ok`, commit) and Nginx host health,
- on failure after cutover: switches back to the previous release and restores the pre-deploy DB backup if migrations were applied,
- keeps the newest 3 releases and separate pre-deploy backup retention, and records state in `/opt/shoppinher/state/deploy.json`, `deploy.log`, `audit.log`.

Keep migrations backward-compatible/expand-contract so code-only rollback is safe after live traffic. If a migration is destructive/non-reversible, plan an explicit `rollback --restore-db --confirm` (data written after the pre-deploy backup will be lost).

## Rollback

```bash
sudo shoppinher-ops rollback --dry-run              # code rollback to previous release
sudo shoppinher-ops rollback
sudo shoppinher-ops rollback --to <release-id>      # specific release (ls /opt/shoppinher/releases)
# schema-incompatible rollback (explicit confirmation required):
sudo shoppinher-ops rollback --restore-db --confirm
```

Rollback switches the `current` symlink, restarts, and health-checks. If it fails health, it restores the release it came from and reports failure. `rollback --restore-db` uses the last deploy's pre-deploy backup (or `--backup <file>` / latest pre-deploy backup).

## Backups & restore

- Regular backups: `/var/backups/shoppinher/shoppinher-YYYYMMDD-HHMMSS.dump` (root-only), twice daily (00:00 and 12:00 Asia/Manila), keep **7 days / 14 files**.
- Pre-deploy backups: `/var/backups/shoppinher/pre-deploy/`, kept separately (14 days / 5 files).
- Each backup is atomic: temp dump → `pg_restore --list` verify → atomic rename. Failed dumps leave no final/temp file.
- Optional encryption/off-site: set `BACKUP_GPG_RECIPIENT` / `BACKUP_RCLONE_REMOTE` in `/etc/shoppinher/ops.env`; test decryption before relying on it. **Uploads under `/var/lib/shoppinher/files` are not in `pg_dump`** — sync them off-site separately.
- Daily `restore-test` timer restores the latest dump into scratch DB `shoppinher_restore_test`, checks table count and drops it; live DB is never touched.

```bash
sudo shoppinher-ops backup
sudo shoppinher-ops backups list
sudo shoppinher-ops restore-test
sudo shoppinher-ops restore-test --file /var/backups/shoppinher/<file>.dump
sudo shoppinher-ops restore /var/backups/shoppinher/<file>.dump --confirm
sudo shoppinher-ops logs restore-test 50
```

Check whether the latest backup is actually restorable at least before go-live and after major schema changes: `restore-test` is the quick proof; the full drill is in [DEPLOYMENT.md §10](DEPLOYMENT.md#10-backups-restore-off-site-and-restore-drill).

## Security & updates

- Firewall: UFW default-deny inbound; port 22 only on loopback (cloudflared) and from `SSH_ALLOWED_CIDRS`; no public 22/80/443/5432/3000. Review/change: edit `SSH_ALLOWED_CIDRS` in `/etc/shoppinher/ops.env` → `sudo shoppinher-ops bootstrap --no-deploy --no-backup` → `sudo ufw status numbered`.
- SSH: key-only (`PasswordAuthentication no`) once an authorized key exists; Cloudflare Access SSH via `ssh.shoppinher.app` is the recommended remote path.
- Temporarily no SMTP on production (owner decision): `SMTP_*` removed from `app.env`; customer emails/OTP stay disabled and `require_email_otp=false` for pre-SMTP testing. Re-add SMTP credentials and re-enable OTP before go-live.
- Secrets: `/etc/shoppinher/app.env` 600 root; `/etc/cloudflared/<id>.json` 600 root; never commit/print. `doctor` checks presence without printing values.
- Staff password resets: owner opens `/admin/staff/[userId]` → **Create password reset link**, then shares the single-use 48 h link manually (no SMTP needed); setting the new password signs out existing sessions. For owner lockout use `sudo shoppinher-ops glassbreak` on the server (prints a generated password once).
- Temporary production accounts (pre-go-live only): production has one temporary owner/admin account and one combined `cashier+florist` staff account; their temporary credentials are stored only in `/root/shoppinher-temp-accounts.txt` (root:root 600) on `appserver`. Remove or rotate both accounts before go-live, and rotate the SMTP provider password (the old VM previously shared it). Never copy these credentials into docs, git, chat, or logs.
- Security updates: `unattended-upgrades` (security origins only, no automatic reboot).
- Weekly/manual full update: `sudo shoppinher-ops update [--dry-run] [--no-reboot]`. Default reboot policy `never` (reports `/var/run/reboot-required` + packages; run `sudo reboot` when convenient). To opt in to weekly timer: `ENABLE_UPDATE_TIMER=1` (+ `UPDATE_REBOOT_POLICY=never|auto`) in `ops.env`, then `bootstrap --no-deploy --no-backup`.
- Audit: `sudo shoppinher-ops logs audit 50`, `sudo shoppinher-ops logs deploy 50`.

## SSH via Cloudflare Access

Admin SSH to production goes through `ssh.shoppinher.app` (key-only + Cloudflare Access), not public port 22:

```bash
# on admin PC ~/.ssh/config
# Host shoppinher-access
#   HostName ssh.shoppinher.app
#   User jbunda
#   IdentityFile ~/.ssh/id_ed25519_shoppinher
#   IdentitiesOnly yes
#   ProxyCommand cloudflared access ssh --hostname %h
ssh shoppinher-access
```

- Server must have `openssh-server` active (`sudo systemctl is-active ssh`) and tunnel ingress `ssh.shoppinher.app` → `ssh://127.0.0.1:22`.
- After replacing the VM, clear the old host key (`ssh-keygen -R ssh.shoppinher.app`), verify the new fingerprint on the server (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`), and accept it.
- `websocket: bad handshake` → check sshd/tunnel ingress (or dashboard-token tunnel missing SSH public hostname), and clear stale local Access token files `~/.cloudflared/ssh.shoppinher.app-*`.
- Passwordless sudo on the admin account is optional; see [DEPLOYMENT.md §2](DEPLOYMENT.md#passwordless-sudo-optional-admin-convenience). Validate sudoers with `visudo -c` before testing `sudo -n shoppinher-ops status`.
- Old VM `shoppinher-vm` is **not** production after cutover; it is cleaned/isolated for local testing only (cloudflared config/credentials/units removed, production timers disabled, SMTP/tunnel secrets removed, CRON/OTP rotated). Its local DB/files/backups remain only pending owner approval to archive or scrub.

## Emergency runbooks

### Site down / 502 / health FAIL

```bash
sudo shoppinher-ops status
sudo shoppinher-ops doctor
sudo systemctl status shoppinher nginx postgresql cloudflared --no-pager
sudo shoppinher-ops logs app 100
```

- App health 503 `db:error`: check `sudo systemctl status postgresql`; verify `DATABASE_URL` host is `localhost`; restart app if PostgreSQL was down (`sudo systemctl restart shoppinher`). Do not expose 5432.
- 502/Cloudflare: check `cloudflared`, `nginx -t`, and tunnel ingress validation (`sudo cloudflared tunnel --config /etc/cloudflared/config.yml ingress validate`).
- Tunnel/DNS issue: check Cloudflare Zero Trust → Tunnels and DNS CNAMEs (`shoppinher.app`, `www`, `rider`, `tracker`, `ssh`).
- Firewall/LAN confusion: production Nginx is loopback-only intentionally; use the tunnel. For temporary LAN testing: `sudo shoppinher-ops bootstrap --no-deploy --no-backup --lan`; restore without `--lan` afterwards.

### Bad deploy / partial outage

1. Check `sudo shoppinher-ops logs deploy 50` and `/opt/shoppinher/state/deploy.json`.
2. If automatic rollback did not recover health, run `sudo shoppinher-ops rollback --dry-run` then `sudo shoppinher-ops rollback`.
3. If schema changed incompatibly: `sudo shoppinher-ops rollback --restore-db --confirm` (restores last pre-deploy backup — data after backup is lost; confirm with owner).
4. Fix forward on `main`, deploy with `--dry-run` first.

### Database corruption / wrong data / need restore

```bash
sudo shoppinher-ops backups list
sudo shoppinher-ops restore-test --file /var/backups/shoppinher/<chosen>.dump
sudo shoppinher-ops restore /var/backups/shoppinher/<chosen>.dump --confirm
sudo shoppinher-ops doctor
```

`restore` stops the app, verifies the dump, restores in a single transaction, restarts and health-checks. If restore fails, transaction rolls back and the app restarts; check disk/backup verification. If the whole VM is gone, follow [DEPLOYMENT.md §15](DEPLOYMENT.md#15-disaster-recovery-runbook-fresh-server).

### Public site 530/1033 or SSH `websocket: bad handshake` (server asleep / tunnel down)
Public Cloudflare `1033` / HTTP `530` means the tunnel connector is offline. On `appserver` (GNOME desktop on Wi-Fi), GNOME idle suspend previously slept the whole server for 20 minutes; bootstrap now masks sleep targets, disables logind/lid/IDLE sleep, locks GNOME idle-suspend off and disables NetworkManager Wi-Fi power save (`sudo shoppinher-ops doctor` checks these + cloudflared `Restart=always`). Diagnose: `sudo journalctl -b --no-pager | grep -iE "suspend|sleep|PM:"`, `systemctl status cloudflared`, `sudo systemctl is-enabled sleep.target suspend.target`. If the server is awake but cloudflared is down: `sudo systemctl restart cloudflared`; if hardening checks fail: `sudo shoppinher-ops bootstrap --no-deploy --no-backup` and re-check `doctor`.

### Backup timer or restore-test failing

```bash
sudo shoppinher-ops logs backup 100
sudo shoppinher-ops logs backup-verify 100
sudo shoppinher-ops backup               # manual run to see error
sudo shoppinher-ops restore-test         # manual scratch restore
```

Common causes: disk full (`df -h`), missing `pg_dump`/`pg_restore`, backup dir permissions (root 0700), bad GPG recipient/rclone config, stale scratch DB (`DROP DATABASE shoppinher_restore_test` as postgres). Do not disable the verify timer to hide failure.

### Disk full

```bash
df -h
sudo du -sh /var/backups/shoppinher /opt/shoppinher/releases /var/lib/shoppinher/files /var/log 2>/dev/null
sudo journalctl --disk-usage
sudo journalctl --vacuum-size=200M
```

Prune is automatic (7d/14 backups, 3 releases); if uploads grew, check with owner before deleting any files. Never delete `/etc/shoppinher/*` or the current/previous releases.

### SSH locked out

Use the VM console or Cloudflare Access SSH. Check `sudo ufw status numbered`, `SSH_ALLOWED_CIDRS` in `/etc/shoppinher/ops.env`, `/etc/ssh/sshd_config.d/99-shoppinher.conf`, and that `/root/.ssh/authorized_keys` or the admin user's `authorized_keys` is non-empty. Re-run `sudo shoppinher-ops bootstrap --no-deploy --no-backup` after fixing. Keep at least one working access path at all times.

### Owner locked out / staff forgot password

- Staff: an owner creates a single-use password reset link from `/admin/staff/[userId]` and shares it manually; opening it sets a new password and signs out old sessions.
- Owner lockout: over SSH as `jbunda` (passwordless sudo), run `sudo shoppinher-ops glassbreak` to create/reset the glassbreak owner account (owner role, all active branches) and capture the generated password printed once. Use `--dry-run` to preview; custom identity with `sudo shoppinher-ops glassbreak <email> "<Full Name>" --branch MAIN`.
- Never paste generated passwords into docs, git, chat, or logs.

### Wrong host / fresh server

Follow [DEPLOYMENT.md §15](DEPLOYMENT.md#15-disaster-recovery-runbook-fresh-server): fresh Debian 13 → bootstrap → restore DB (and uploads/config) → tunnel/DNS/Access → smoke tests.

## Peak-season capacity & preflight (2026-12-22 stress test)

Full report: [STRESS_TEST_PEAK_2026-12-22.md](STRESS_TEST_PEAK_2026-12-22.md). Summary: production handled 13,206 HTTP requests + 280 full order lifecycles with **0 errors/deadlocks/5xx**; public reads saturate around **~70 rps** on the single Node process (c50 p95 ~2.8 s, c100 p95 ~8 s, still HTTP 200); mixed realistic peak (50 public + 10 staff + 3 admin with think time) was ~51 rps with p95 <1 s. Biggest avoidable risk: GNOME/Firefox on `appserver` uses ~1 GiB RAM; idle available RAM ~1.6 GiB, ~1.45 GiB swap used. App peaked ~482 MiB and settled ~214–224 MB; DB is tiny (14 MB), 0 deadlocks/temp, pool 10 vs max_connections 100.

Pre-peak checklist:
- [ ] Close Firefox/GNOME desktop apps on the VM (ideally run headless) and confirm `free -h` shows ≥2.5 GiB available.
- [ ] Change freeze during peak days: no deploy/update/reboot during selling hours (deploy briefly stops the app).
- [ ] External uptime/latency alert on `https://shoppinher.app/api/health`; during peak check `sudo shoppinher-ops status`, `doctor`, `free -h`, logs.
- [ ] Confirm latest backup + restore-test + off-site uploads/DB copy (uploads are not in `pg_dump`).
- [ ] Complete P1 cleanup (sample/demo data, temp accounts/invites) before go-live.
- [ ] Staff avoid multiple heavy admin pages/exports/bulk print bursts during the busiest hour.
- [ ] If >50 active customers or a viral spike is expected, benchmark multi-instance Next behind Nginx upstream / more RAM off-peak before adopting (a single Node process only uses ~1.5 of 4 cores).

## Coding via SSH on `appserver` (Pi coding agent)

Pi (`pi`) is installed **user-level** for `jbunda` (no root, no systemd service/daemon, no Nginx/firewall changes):
- Binary: `/home/jbunda/.local/bin/pi` → `~/.pi/agent/bin/pi`; current version `1.11.0`; update with `pi update` as `jbunda`.
- Config/auth: `/home/jbunda/.pi/agent/` (`auth.json`, `settings.json`, `models-store.json`, mode 600, dir 700). Contains the DeepSeek API credential; never commit/copy it or run Pi as root. `.pi` is outside the repo.
- Writable dev clone: `/home/jbunda/shoppinher` (cloned from GitHub `main`, local git identity `jays <jayrose.bunda@wvsu.edu.ph>`). `/opt/shoppinher/repo` is root-owned production deploy state — do not edit it directly; edit/commit/push from `~/shoppinher`, then deploy with `sudo shoppinher-ops deploy`.
- `git pull` works from the public repo; `git push` still needs GitHub auth for `jbunda` (add a PAT/credential or SSH key later).
- Install project dependencies once with `cd ~/shoppinher && npm ci` when you need local lint/typecheck/tests.
- `ssh shoppinher-access` interactive login has `pi` on PATH (also `~/.local/bin` added to `.bashrc`). For non-login `ssh shoppinher-access 'pi …'` use `$HOME/.local/bin/pi` or `bash -lc 'pi …'`.

Resource notes: Pi itself is just an on-demand Node CLI — no always-running process; disk footprint ~171 MB for the managed install. While active it uses moderate RAM/CPU, but the commands Pi runs matter: avoid `npm run build`, `next dev`, load tests, or heavy installs during shop hours; never point `db:migrate`/rehearsal/seeds at the live production DB. Production changes still follow the normal commit → push → manual deploy flow.

## Where things live

| Path | Contents |
|---|---|
| `/opt/shoppinher/current` | Symlink to active release; `previous` for rollback; `releases/` keeps newest 3 |
| `/opt/shoppinher/repo` | Root-owned git clone (`main`) |
| `/opt/shoppinher/state/` | `deploy.json`, `deploy.log`, `audit.log`, `restore-test.log` |
| `/etc/shoppinher/ops.env` | Non-secret operational config (retention, SSH CIDRs, update timer/reboot policy, tunnel ID, GPG/rclone) |
| `/etc/shoppinher/app.env` | App secrets/config (600 root) |
| `/var/lib/shoppinher/files` | Persistent uploads (`FILES_DIR`, shoppinher-owned) |
| `/var/backups/shoppinher` | Regular + `pre-deploy/` DB backups (root-only) |
| `/usr/local/bin/shoppinher-ops` | Root-owned canonical CLI |
| `/etc/cloudflared/` | Tunnel config (644) + credentials (600 root) |
| `/etc/systemd/system/shoppinher-*` | Services/timers installed from `deploy/systemd/` |

Do not edit files inside `/opt/shoppinher/releases/*` or `/opt/shoppinher/repo` by hand; change `main`, commit, and deploy.
