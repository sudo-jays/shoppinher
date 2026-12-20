#!/usr/bin/env bash
# Nightly PostgreSQL backup with retention. Optional GPG encryption and rclone off-site copy.
# Usage: bash scripts/backup.sh
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

# Read a value from the environment or .env.local without sourcing it.
env_value() {
  node --input-type=module -e '
    import { loadEnvConfig } from "@next/env";
    const silent = { error() {}, warn() {}, info() {} };
    loadEnvConfig(process.cwd(), true, silent);
    process.stdout.write(process.env[process.argv[1]] ?? "");
  ' "$1"
}

DATABASE_URL="${DATABASE_URL:-$(env_value DATABASE_URL)}"
BACKUP_DIR="${BACKUP_DIR:-$(env_value BACKUP_DIR)}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/shoppinher}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-$(env_value BACKUP_RETENTION_DAYS)}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
GPG_RECIPIENT="${BACKUP_GPG_RECIPIENT:-$(env_value BACKUP_GPG_RECIPIENT)}"
RCLONE_REMOTE="${BACKUP_RCLONE_REMOTE:-$(env_value BACKUP_RCLONE_REMOTE)}"

if [ -z "$DATABASE_URL" ]; then
  echo "Missing DATABASE_URL. Set it in .env.local or the environment." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
FILE="$BACKUP_DIR/shoppinher-$STAMP.dump"

echo "==> Dumping database to $FILE"
pg_dump --dbname="$DATABASE_URL" --format=custom --no-owner --no-privileges --file="$FILE"

if [ -n "$GPG_RECIPIENT" ]; then
  echo "==> Encrypting for $GPG_RECIPIENT"
  gpg --batch --yes --encrypt --recipient "$GPG_RECIPIENT" --output "$FILE.gpg" "$FILE"
  rm -f "$FILE"
  FILE="$FILE.gpg"
fi

if [ -n "$RCLONE_REMOTE" ]; then
  echo "==> Copying off-machine to $RCLONE_REMOTE"
  rclone copy "$FILE" "$RCLONE_REMOTE"
fi

echo "==> Pruning backups older than ${RETENTION_DAYS} days"
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'shoppinher-*' -mtime +"$RETENTION_DAYS" -delete

echo "==> Backup complete: $FILE"
