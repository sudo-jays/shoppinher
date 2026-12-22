#!/usr/bin/env bash
# Compatibility wrapper: configure/refresh Cloudflare Tunnel via the ops CLI.
# Usage: sudo bash scripts/cloudflare-tunnel.sh [--tunnel-id UUID] [--credentials /path/to/UUID.json]
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OPS_BIN="${SHOPPINHER_OPS_BIN:-/usr/local/bin/shoppinher-ops}"

while [ $# -gt 0 ]; do
  case "$1" in
    --tunnel-id)
      [ $# -ge 2 ] || { echo "Missing value for --tunnel-id" >&2; exit 2; }
      export CLOUDFLARE_TUNNEL_ID="$2"
      shift 2
      ;;
    --tunnel-id=*) export CLOUDFLARE_TUNNEL_ID="${1#*=}"; shift ;;
    --credentials)
      [ $# -ge 2 ] || { echo "Missing value for --credentials" >&2; exit 2; }
      export CLOUDFLARE_TUNNEL_CREDENTIALS="$2"
      shift 2
      ;;
    --credentials=*) export CLOUDFLARE_TUNNEL_CREDENTIALS="${1#*=}"; shift ;;
    -h|--help)
      sed -n '2,4p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
done

if [ -x "$OPS_BIN" ]; then
  exec "$OPS_BIN" bootstrap --cloudflare-only
fi
exec bash "$SCRIPT_DIR/ops.sh" bootstrap --cloudflare-only
