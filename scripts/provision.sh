#!/usr/bin/env bash
# Provision a fresh Debian/Ubuntu VM for Shoppinher and run the first deploy.
# Idempotent: safe to re-run; an existing .env.local and database are kept.
#
# On a fresh VM (as a sudo-capable user):
#   sudo apt-get update && sudo apt-get install -y git
#   git clone https://github.com/sudo-jays/shoppinher.git /tmp/shoppinher
#   sudo bash /tmp/shoppinher/scripts/provision.sh
#
# Options:
#   --no-deploy   install and configure only (skip first deploy + health checks)
#   --no-backup   skip the backup smoke test
#   --lan         also listen on the VM LAN IP (for local testing; default is loopback only)
set -euo pipefail

APP_USER="shoppinher"
APP_DIR="/opt/shoppinher"
REPO_URL="https://github.com/sudo-jays/shoppinher.git"
SITE_URL="https://shoppinher.app"
DATA_DIR="/var/lib/shoppinher"
FILES_DIR="$DATA_DIR/files"
BACKUP_DIR="/var/backups/shoppinher"
DB_NAME="shoppinher"
DB_USER="shoppinher"

DO_DEPLOY=1
DO_BACKUP=1
DO_LAN=0
for arg in "$@"; do
  case "$arg" in
    --no-deploy) DO_DEPLOY=0 ;;
    --no-backup) DO_BACKUP=0 ;;
    --lan) DO_LAN=1 ;;
    -h|--help)
      sed -n '2,13p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  echo "Run as root: sudo bash $0" >&2
  exit 1
fi

if ! command -v apt-get >/dev/null 2>&1; then
  echo "This script targets Debian/Ubuntu (apt-get)." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive

echo "==> Installing system packages"
apt-get update
apt-get install -y --no-install-recommends \
  ca-certificates curl gnupg git openssl sudo \
  postgresql postgresql-client nginx unattended-upgrades

echo "==> Ensuring Node.js 22.12+ (installs Node 24 via NodeSource if needed)"
need_node=1
if command -v node >/dev/null 2>&1; then
  major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  minor="$(node -p 'process.versions.node.split(".")[1]' 2>/dev/null || echo 0)"
  if [ "$major" -gt 22 ] || { [ "$major" -eq 22 ] && [ "$minor" -ge 12 ]; }; then
    need_node=0
  fi
fi
if [ "$need_node" -eq 1 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
echo "    node $(node -v), npm $(npm -v)"

echo "==> Ensuring cloudflared"
if ! command -v cloudflared >/dev/null 2>&1; then
  install -d -m 0755 /usr/share/keyrings
  curl -fsSL https://pkg.cloudflare.com/cloudflare-public-v2.gpg \
    -o /usr/share/keyrings/cloudflare-public-v2.gpg
  chmod 0644 /usr/share/keyrings/cloudflare-public-v2.gpg
  echo 'deb [signed-by=/usr/share/keyrings/cloudflare-public-v2.gpg] https://pkg.cloudflare.com/cloudflared any main' \
    > /etc/apt/sources.list.d/cloudflared.list
  apt-get update
  apt-get install -y cloudflared
fi

echo "==> Creating app user and directories"
if ! id -u "$APP_USER" >/dev/null 2>&1; then
  useradd --system --create-home --shell /bin/bash "$APP_USER"
fi
install -d -o "$APP_USER" -g "$APP_USER" -m 0755 "$APP_DIR"
install -d -o "$APP_USER" -g "$APP_USER" -m 0750 "$DATA_DIR" "$FILES_DIR" "$BACKUP_DIR"

echo "==> Cloning repository into $APP_DIR"
if [ ! -d "$APP_DIR/.git" ]; then
  if [ -n "$(ls -A "$APP_DIR" 2>/dev/null)" ]; then
    echo "ERROR: $APP_DIR exists and is not a git clone. Move it away or remove it first." >&2
    exit 1
  fi
  sudo -u "$APP_USER" -H git clone "$REPO_URL" "$APP_DIR"
else
  echo "    existing clone found; deploy.sh will pull the latest main"
fi
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

echo "==> Configuring environment (.env.local)"
ENV_FILE="$APP_DIR/.env.local"
if [ ! -f "$ENV_FILE" ]; then
  DB_PASS="$(openssl rand -hex 24)"
  cp "$APP_DIR/.env.example" "$ENV_FILE"
  sed -i "s|^DATABASE_URL=.*|DATABASE_URL=postgresql://${DB_USER}:${DB_PASS}@localhost:5432/${DB_NAME}|" "$ENV_FILE"
  sed -i "s|^NEXT_PUBLIC_SITE_URL=.*|NEXT_PUBLIC_SITE_URL=${SITE_URL}|" "$ENV_FILE"
  sed -i "s|^FILES_DIR=.*|FILES_DIR=${FILES_DIR}|" "$ENV_FILE"
  sed -i "s|^BACKUP_DIR=.*|BACKUP_DIR=${BACKUP_DIR}|" "$ENV_FILE"
  echo "    created $ENV_FILE with a generated database password (fill SMTP_* when needed)"
else
  echo "    keeping existing $ENV_FILE"
  DB_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" | tail -n 1 | cut -d= -f2-)"
  DB_PASS="$(DB_URL="$DB_URL" node -e 'try { const u = new URL(process.env.DB_URL); process.stdout.write(decodeURIComponent(u.password)); } catch { process.exit(1); }')"
  if [ -z "$DB_PASS" ]; then
    echo "ERROR: could not read the database password from DATABASE_URL in $ENV_FILE." >&2
    exit 1
  fi
fi
# Ensure cron/OTP secrets exist without printing or overwriting existing values.
ensure_env_secret() {
  local key="$1"
  if ! grep -qE "^${key}=.+" "$ENV_FILE"; then
    sed -i "/^${key}=$/d" "$ENV_FILE"
    printf '%s=%s\n' "$key" "$(openssl rand -hex 32)" >> "$ENV_FILE"
    echo "    generated $key in $ENV_FILE"
  fi
}
ensure_env_secret CRON_SECRET
ensure_env_secret OTP_SECRET
chown "$APP_USER:$APP_USER" "$ENV_FILE"
chmod 0600 "$ENV_FILE"

echo "==> Configuring PostgreSQL"
systemctl enable --now postgresql
DB_PASS_SQL="${DB_PASS//\'/\'\'}"
sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', '${DB_USER}', '${DB_PASS_SQL}')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${DB_USER}')\gexec
SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L', '${DB_USER}', '${DB_PASS_SQL}')\gexec
SQL
if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname = '${DB_NAME}'" | grep -q 1; then
  sudo -u postgres createdb --owner="$DB_USER" "$DB_NAME"
else
  sudo -u postgres psql -v ON_ERROR_STOP=1 -c "ALTER DATABASE \"${DB_NAME}\" OWNER TO \"${DB_USER}\";"
fi

echo "==> Configuring Nginx"
rm -f /etc/nginx/sites-enabled/default
install -m 0644 "$APP_DIR/deploy/nginx/shoppinher.app.conf" /etc/nginx/sites-available/shoppinher.app.conf
ln -sfn /etc/nginx/sites-available/shoppinher.app.conf /etc/nginx/sites-enabled/shoppinher.app.conf
if [ "$DO_LAN" -eq 1 ]; then
  LAN_IP="${LAN_IP:-$(hostname -I | awk '{print $1}')}"
  if [ -z "$LAN_IP" ]; then
    echo "ERROR: could not detect the LAN IP; set LAN_IP=<address>." >&2
    exit 1
  fi
  sed -i "s|^[[:space:]]*listen 127.0.0.1:80;|    listen 127.0.0.1:80;\n    listen ${LAN_IP}:80;|" /etc/nginx/sites-available/shoppinher.app.conf
  echo "    LAN listener enabled on ${LAN_IP}:80 (temporary local testing)"
fi
nginx -t
systemctl enable nginx
systemctl restart nginx

echo "==> Installing systemd units"
for unit in shoppinher.service shoppinher-backup.service shoppinher-backup.timer \
  shoppinher-email.service shoppinher-email.timer \
  shoppinher-expire-unpaid.service shoppinher-expire-unpaid.timer \
  shoppinher-cleanup-otps.service shoppinher-cleanup-otps.timer; do
  install -m 0644 "$APP_DIR/deploy/systemd/$unit" "/etc/systemd/system/$unit"
done
cat > /etc/sudoers.d/shoppinher-deploy <<EOF
${APP_USER} ALL=(root) NOPASSWD: /usr/bin/systemctl restart shoppinher
EOF
chmod 0440 /etc/sudoers.d/shoppinher-deploy
visudo -cf /etc/sudoers.d/shoppinher-deploy >/dev/null
systemctl daemon-reload
systemctl enable shoppinher.service
systemctl enable --now shoppinher-backup.timer shoppinher-email.timer shoppinher-expire-unpaid.timer shoppinher-cleanup-otps.timer

CLOUDFLARE_CONFIGURED=0
if [ -f "$APP_DIR/scripts/cloudflare-tunnel.sh" ]; then
  echo "==> Configuring Cloudflare Tunnel (if configured in .env.local)"
  bash "$APP_DIR/scripts/cloudflare-tunnel.sh"
  if [ -f "$APP_DIR/.env.local" ] && grep -qE '^CLOUDFLARE_TUNNEL_ID=.+' "$APP_DIR/.env.local"; then
    CLOUDFLARE_CONFIGURED=1
  fi
fi

if [ "$DO_DEPLOY" -eq 1 ]; then
  echo "==> Running first deploy as $APP_USER"
  sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && SUDO='sudo -n' bash scripts/deploy.sh"

  echo "==> Verifying local endpoints"
  curl -fsS --max-time 5 http://127.0.0.1:3000/api/health >/dev/null
  curl -fsS --max-time 5 -H 'Host: shoppinher.app' http://127.0.0.1:80/api/health >/dev/null
  curl -fsS --max-time 5 -H 'Host: rider.shoppinher.app' http://127.0.0.1:80/api/health >/dev/null
  curl -fsS --max-time 5 -H 'Host: tracker.shoppinher.app' http://127.0.0.1:80/api/health >/dev/null
  echo "    app (127.0.0.1:3000) and nginx (127.0.0.1:80, main + rider + tracker) health checks passed"
  if [ "$DO_LAN" -eq 1 ]; then
    curl -fsS --max-time 5 "http://${LAN_IP}/api/health" >/dev/null
    echo "    LAN health check passed (http://${LAN_IP}/)"
  fi
fi

if [ "$DO_BACKUP" -eq 1 ] && [ -d "$APP_DIR/node_modules" ]; then
  echo "==> Testing backup"
  sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && bash scripts/backup.sh"
fi

echo
echo "Provisioning complete."
echo
if [ "$CLOUDFLARE_CONFIGURED" -eq 1 ]; then
  echo "Cloudflare Tunnel: configured (service enabled)."
  echo "Verify from outside: curl -fsS https://shoppinher.app/api/health"
else
  cat <<'EOF'
Cloudflare Tunnel not configured yet (needs an owner browser login):
  1. cloudflared tunnel login
  2. cloudflared tunnel create shoppinher
  3. cloudflared tunnel route dns shoppinher shoppinher.app
  4. cloudflared tunnel route dns shoppinher www.shoppinher.app
  5. cloudflared tunnel route dns shoppinher rider.shoppinher.app
  6. cloudflared tunnel route dns shoppinher tracker.shoppinher.app
  7. sudo bash scripts/cloudflare-tunnel.sh --tunnel-id <TUNNEL-ID> --credentials ~/.cloudflared/<TUNNEL-ID>.json

Then verify from outside:
  curl -fsS https://shoppinher.app/api/health
EOF
fi

if [ "$DO_LAN" -eq 1 ]; then
  echo
  echo "Local LAN testing enabled: http://${LAN_IP}/"
  echo "Re-run without --lan (and restart nginx) to restore loopback-only production config."
fi
