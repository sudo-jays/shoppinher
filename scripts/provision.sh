#!/usr/bin/env bash
# Compatibility wrapper: canonical provisioning command lives in ops.sh.
# Usage: sudo shoppinher-ops bootstrap [--no-deploy] [--no-backup] [--lan]
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OPS_BIN="${SHOPPINHER_OPS_BIN:-/usr/local/bin/shoppinher-ops}"

if [ -x "$OPS_BIN" ]; then
  exec "$OPS_BIN" bootstrap "$@"
fi
exec bash "$SCRIPT_DIR/ops.sh" bootstrap "$@"
