#!/usr/bin/env bash
# Deploy Shoppinher on the Linux VM: pull, install, migrate, build, restart, health check.
# Usage: bash scripts/deploy.sh [--no-pull] [--no-migrate]
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

BRANCH="${BRANCH:-main}"
SERVICE="${SERVICE:-shoppinher}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/api/health}"
HEALTH_RETRIES="${HEALTH_RETRIES:-30}"
SUDO="${SUDO:-sudo}"
DO_PULL=1
DO_MIGRATE=1

for arg in "$@"; do
  case "$arg" in
    --no-pull) DO_PULL=0 ;;
    --no-migrate) DO_MIGRATE=0 ;;
    -h|--help)
      sed -n '2,3p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

if [ ! -f .env.local ]; then
  echo "Missing $APP_DIR/.env.local. Copy .env.example and fill it in first." >&2
  exit 1
fi

if [ "$DO_PULL" -eq 1 ]; then
  echo "==> Pulling $BRANCH"
  git fetch --prune origin
  git checkout "$BRANCH"
  git pull --ff-only origin "$BRANCH"
fi

echo "==> Installing dependencies"
npm ci

if [ "$DO_MIGRATE" -eq 1 ]; then
  echo "==> Applying database migrations"
  npm run db:migrate
fi

echo "==> Building"
npm run build

echo "==> Restarting $SERVICE"
$SUDO systemctl restart "$SERVICE"

echo "==> Health check: $HEALTH_URL"
ok=0
for _ in $(seq 1 "$HEALTH_RETRIES"); do
  if curl -fsS --max-time 5 "$HEALTH_URL" >/dev/null 2>&1; then
    ok=1
    break
  fi
  sleep 2
done

if [ "$ok" -ne 1 ]; then
  echo "Health check failed after $((HEALTH_RETRIES * 2))s." >&2
  echo "Inspect logs with: journalctl -u $SERVICE -n 100 --no-pager" >&2
  exit 1
fi

echo "==> Deployed $(git rev-parse --short HEAD) ($(git log -1 --pretty=%s))"

# Remind when host/systemd templates changed (installing them needs root).
if [ -r /etc/nginx/sites-available/shoppinher.app.conf ] && \
   ! cmp -s deploy/nginx/shoppinher.app.conf /etc/nginx/sites-available/shoppinher.app.conf; then
  echo "NOTE: Nginx config template differs from the installed site."
  echo "      Run: sudo bash scripts/provision.sh --no-deploy --no-backup"
fi
if [ -d /etc/systemd/system ]; then
  units_differ=0
  for unit in deploy/systemd/*; do
    name="$(basename "$unit")"
    if [ -r "/etc/systemd/system/$name" ] && ! cmp -s "$unit" "/etc/systemd/system/$name"; then
      units_differ=1
    elif [ ! -e "/etc/systemd/system/$name" ]; then
      units_differ=1
    fi
  done
  if [ "$units_differ" -eq 1 ]; then
    echo "NOTE: systemd unit/timer templates differ from installed units."
    echo "      Run: sudo bash scripts/provision.sh --no-deploy --no-backup"
  fi
fi
