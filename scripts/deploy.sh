#!/usr/bin/env bash
# Compatibility wrapper: deploy is manual-only via the canonical ops CLI.
# Usage: sudo shoppinher-ops deploy [--no-pull] [--no-migrate] [--dry-run]
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OPS_BIN="${SHOPPINHER_OPS_BIN:-/usr/local/bin/shoppinher-ops}"

if [ -x "$OPS_BIN" ]; then
  exec "$OPS_BIN" deploy "$@"
fi
exec bash "$SCRIPT_DIR/ops.sh" deploy "$@"
