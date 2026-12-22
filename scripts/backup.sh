#!/usr/bin/env bash
# Compatibility wrapper: canonical backup command lives in ops.sh.
# Usage: sudo shoppinher-ops backup
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OPS_BIN="${SHOPPINHER_OPS_BIN:-/usr/local/bin/shoppinher-ops}"

if [ -x "$OPS_BIN" ]; then
  exec "$OPS_BIN" backup "$@"
fi
exec bash "$SCRIPT_DIR/ops.sh" backup "$@"
