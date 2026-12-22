#!/usr/bin/env bash
# Fresh Debian 13 bare-metal entrypoint (thin): installs git/curl/ca-certificates,
# clones or updates the repo into /opt/shoppinher/repo, then runs `ops.sh bootstrap`.
# Usage: sudo bash scripts/bootstrap.sh [--no-deploy] [--no-backup] [--lan] [--dry-run]
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/sudo-jays/shoppinher.git}"
REPO_DIR="${REPO_DIR:-/opt/shoppinher/repo}"
BRANCH="${BRANCH:-main}"

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  echo "Run as root: sudo bash $0" >&2
  exit 1
fi

if ! command -v apt-get >/dev/null 2>&1; then
  echo "This bootstrap targets Debian/Ubuntu (apt-get not found)." >&2
  exit 1
fi

if ! command -v git >/dev/null 2>&1 || ! command -v curl >/dev/null 2>&1 || [ ! -d /etc/ssl/certs ]; then
  echo "==> Installing bootstrap prerequisites (git, curl, ca-certificates)"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y --no-install-recommends ca-certificates curl git
fi

install -d -o root -g root -m 0755 "$(dirname "$REPO_DIR")"

if [ ! -d "$REPO_DIR/.git" ]; then
  if [ -n "$(ls -A "$REPO_DIR" 2>/dev/null || true)" ]; then
    echo "ERROR: $REPO_DIR exists and is not a git clone. Move it away first." >&2
    exit 1
  fi
  echo "==> Cloning $REPO_URL into $REPO_DIR ($BRANCH)"
  git clone --branch "$BRANCH" "$REPO_URL" "$REPO_DIR"
else
  echo "==> Updating repository in $REPO_DIR ($BRANCH)"
  git -C "$REPO_DIR" fetch --prune origin
  git -C "$REPO_DIR" checkout "$BRANCH"
  git -C "$REPO_DIR" pull --ff-only origin "$BRANCH"
fi
chown -R root:root "$REPO_DIR" 2>/dev/null || true

exec bash "$REPO_DIR/scripts/ops.sh" bootstrap "$@"
