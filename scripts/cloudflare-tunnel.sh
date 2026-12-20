#!/usr/bin/env bash
# Configure or refresh the Cloudflare Tunnel from a config file (idempotent).
# Reads CLOUDFLARE_TUNNEL_ID from --tunnel-id/env or /opt/shoppinher/.env.local.
# Usage: sudo bash scripts/cloudflare-tunnel.sh [--tunnel-id UUID] [--credentials /path/to/UUID.json]
# Run as root. If no tunnel ID is configured it skips cleanly (exit 0).
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$APP_DIR/.env.local"
TEMPLATE="$APP_DIR/deploy/cloudflared/config.yml"
CF_DIR="/etc/cloudflared"
SERVICE="cloudflared"

TUNNEL_ID="${CLOUDFLARE_TUNNEL_ID:-}"
CREDENTIALS_SRC="${CLOUDFLARE_TUNNEL_CREDENTIALS:-}"

while [ $# -gt 0 ]; do
  case "$1" in
    --tunnel-id)
      [ $# -ge 2 ] || { echo "Missing value for --tunnel-id" >&2; exit 2; }
      TUNNEL_ID="$2"
      shift 2
      ;;
    --credentials)
      [ $# -ge 2 ] || { echo "Missing value for --credentials" >&2; exit 2; }
      CREDENTIALS_SRC="$2"
      shift 2
      ;;
    --tunnel-id=*) TUNNEL_ID="${1#*=}"; shift ;;
    --credentials=*) CREDENTIALS_SRC="${1#*=}"; shift ;;
    -h|--help)
      sed -n '2,5p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
done

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  echo "Run as root: sudo bash $0" >&2
  exit 1
fi

if [ ! -f "$TEMPLATE" ]; then
  echo "Missing config template: $TEMPLATE" >&2
  exit 1
fi

if [ -z "$TUNNEL_ID" ] && [ -f "$ENV_FILE" ]; then
  TUNNEL_ID="$(grep -E '^CLOUDFLARE_TUNNEL_ID=' "$ENV_FILE" | tail -n 1 | cut -d= -f2- | tr -d '\"\r' || true)"
fi

if [ -z "$TUNNEL_ID" ]; then
  echo "==> Cloudflare Tunnel not configured (CLOUDFLARE_TUNNEL_ID empty); skipping."
  echo "    After 'cloudflared tunnel login' + 'cloudflared tunnel create shoppinher':"
  echo "    sudo bash scripts/cloudflare-tunnel.sh --tunnel-id <UUID> [--credentials /path/to/<UUID>.json]"
  exit 0
fi

if ! printf '%s' "$TUNNEL_ID" | grep -Eq '^[A-Za-z0-9-]+$'; then
  echo "ERROR: invalid tunnel id: $TUNNEL_ID" >&2
  exit 1
fi

if ! command -v cloudflared >/dev/null 2>&1; then
  echo "ERROR: cloudflared is not installed. Re-run scripts/provision.sh first." >&2
  exit 1
fi

if [ -n "$CREDENTIALS_SRC" ] && [ ! -f "$CREDENTIALS_SRC" ]; then
  echo "ERROR: credentials file not found: $CREDENTIALS_SRC" >&2
  exit 1
fi

# Persist the tunnel ID in .env.local so later runs find it without flags.
if [ -f "$ENV_FILE" ]; then
  ENV_OWNER="$(stat -c '%U:%G' "$ENV_FILE")"
  ENV_MODE="$(stat -c '%a' "$ENV_FILE")"
  if grep -qE '^CLOUDFLARE_TUNNEL_ID=' "$ENV_FILE"; then
    if ! grep -qE "^CLOUDFLARE_TUNNEL_ID=${TUNNEL_ID}$" "$ENV_FILE"; then
      sed -i "s|^CLOUDFLARE_TUNNEL_ID=.*|CLOUDFLARE_TUNNEL_ID=${TUNNEL_ID}|" "$ENV_FILE"
    fi
  else
    printf '\n# Cloudflare Tunnel (managed by scripts/cloudflare-tunnel.sh)\nCLOUDFLARE_TUNNEL_ID=%s\n' "$TUNNEL_ID" >> "$ENV_FILE"
  fi
  chown "$ENV_OWNER" "$ENV_FILE"
  chmod "$ENV_MODE" "$ENV_FILE"
fi

install -d -m 0755 "$CF_DIR"
CRED_DEST="$CF_DIR/${TUNNEL_ID}.json"
CREDS_CHANGED=0

if [ -n "$CREDENTIALS_SRC" ]; then
  install -m 0600 -o root -g root "$CREDENTIALS_SRC" "$CRED_DEST"
  CREDS_CHANGED=1
elif [ ! -f "$CRED_DEST" ]; then
  CANDIDATES=()
  if [ -n "${SUDO_USER:-}" ] && [ -f "/home/${SUDO_USER}/.cloudflared/${TUNNEL_ID}.json" ]; then
    CANDIDATES+=("/home/${SUDO_USER}/.cloudflared/${TUNNEL_ID}.json")
  fi
  if [ -f "/home/shoppinher/.cloudflared/${TUNNEL_ID}.json" ]; then
    CANDIDATES+=("/home/shoppinher/.cloudflared/${TUNNEL_ID}.json")
  fi
  if [ -f "/root/.cloudflared/${TUNNEL_ID}.json" ]; then
    CANDIDATES+=("/root/.cloudflared/${TUNNEL_ID}.json")
  fi
  if [ "${#CANDIDATES[@]}" -gt 0 ]; then
    install -m 0600 -o root -g root "${CANDIDATES[0]}" "$CRED_DEST"
    CREDS_CHANGED=1
  fi
fi

if [ ! -f "$CRED_DEST" ]; then
  echo "ERROR: credentials file not found for tunnel $TUNNEL_ID." >&2
  echo "        Expected $CRED_DEST; pass --credentials <path> or set CLOUDFLARE_TUNNEL_CREDENTIALS." >&2
  exit 1
fi
chown root:root "$CRED_DEST"
chmod 0600 "$CRED_DEST"

TMP_CONFIG="$(mktemp)"
sed "s|<TUNNEL-ID>|${TUNNEL_ID}|g" "$TEMPLATE" > "$TMP_CONFIG"
CONFIG_CHANGED=0
if [ ! -f "$CF_DIR/config.yml" ] || ! cmp -s "$TMP_CONFIG" "$CF_DIR/config.yml"; then
  install -m 0644 -o root -g root "$TMP_CONFIG" "$CF_DIR/config.yml"
  CONFIG_CHANGED=1
fi
rm -f "$TMP_CONFIG"
chown root:root "$CF_DIR/config.yml"
chmod 0644 "$CF_DIR/config.yml"

cloudflared tunnel --config "$CF_DIR/config.yml" ingress validate

if ! systemctl cat "$SERVICE.service" >/dev/null 2>&1; then
  cloudflared service install
fi
systemctl enable "$SERVICE"

if [ "$CONFIG_CHANGED" -eq 1 ] || [ "$CREDS_CHANGED" -eq 1 ] || ! systemctl is-active --quiet "$SERVICE"; then
  systemctl restart "$SERVICE"
fi

sleep 2
if ! systemctl is-active --quiet "$SERVICE"; then
  echo "ERROR: $SERVICE is not active. Inspect: journalctl -u $SERVICE -n 100 --no-pager" >&2
  exit 1
fi

echo "==> Cloudflare Tunnel configured (tunnel $TUNNEL_ID, service $SERVICE active)"
