#!/usr/bin/env bash
# Shoppinher operations CLI (single canonical entry point).
# Installed root-owned as /usr/local/bin/shoppinher-ops by `bootstrap`.
#
# Usage: sudo shoppinher-ops <command> [options]
#   bootstrap [--no-deploy] [--no-backup] [--lan] [--no-pull] [--cloudflare-only]
#   deploy [--no-pull] [--no-migrate] [--dry-run]
#   rollback [--to <release>] [--restore-db --confirm] [--backup <file>] [--dry-run]
#   backup [--dry-run]
#   backups list
#   restore <file> --confirm [--dry-run]
#   restore-test [--file <file>] [--dry-run]
#   status
#   doctor
#   glassbreak [email] [full name] [--branch CODE]
#   update [--no-reboot] [--dry-run]
#   logs [service] [lines]
#
# Deploy is MANUAL ONLY (no polling/auto-deploy timer). Periodic automation is
# limited to backups, backup verification/restore-test, cron jobs and the
# optional OS update timer.

set -u

# ---------------------------------------------------------------------------
# Global logging / helpers (strict mode is enabled only when run as a script)
# ---------------------------------------------------------------------------

log() { printf '==> %s\n' "$*"; }
warn() { printf 'WARNING: %s\n' "$*" >&2; }
err() { printf 'ERROR: %s\n' "$*" >&2; }
die() { err "$*"; exit 1; }

trim() {
  local s="$1"
  s="${s#"${s%%[![:space:]]*}"}"
  s="${s%"${s##*[![:space:]]}"}"
  printf '%s' "$s"
}

is_root() { [ "${EUID:-$(id -u)}" -eq 0 ]; }

require_root() {
  if [ "${DRY_RUN:-0}" -eq 1 ] && [ "${OPS_ALLOW_NONROOT_DRY_RUN:-1}" -eq 1 ]; then
    return 0
  fi
  if ! is_root; then
    die "Run as root: sudo shoppinher-ops ${COMMAND:-<command>} ..."
  fi
}

run() {
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    printf '[dry-run]'
    printf ' %q' "$@"
    printf '\n'
    return 0
  fi
  "$@"
}

# Parse a single KEY=VALUE env line (no shell evaluation). Sets ENV_K / ENV_V.
parse_env_line() {
  local line="${1%$'\r'}"
  line="$(trim "$line")"
  [ -z "$line" ] && return 1
  case "$line" in \#*) return 1 ;; esac
  if [[ "$line" =~ ^export[[:space:]]+ ]]; then
    line="${line#export}"
    line="$(trim "$line")"
  fi
  [[ "$line" == *=* ]] || return 1
  ENV_K="$(trim "${line%%=*}")"
  ENV_V="$(trim "${line#*=}")"
  [[ "$ENV_K" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || return 1
  if [ "${#ENV_V}" -ge 2 ]; then
    local first="${ENV_V:0:1}"
    local last="${ENV_V: -1}"
    if { [ "$first" = '"' ] && [ "$last" = '"' ]; } || { [ "$first" = "'" ] && [ "$last" = "'" ]; }; then
      ENV_V="${ENV_V:1:${#ENV_V}-2}"
    fi
  fi
  return 0
}

env_file_get() { # <file> <key>
  local file="$1" key="$2" line found=0 result="" rc=0
  [ -f "$file" ] || return 1
  while IFS= read -r line || [ -n "$line" ]; do
    if parse_env_line "$line" && [ "$ENV_K" = "$key" ]; then
      result="$ENV_V"
      found=1
    fi
  done <"$file"
  [ "$found" -eq 1 ] || return 1
  printf '%s' "$result"
  return "$rc"
}

env_file_has_nonempty() { # <file> <key>
  local value
  value="$(env_file_get "$1" "$2" 2>/dev/null || true)"
  [ -n "$value" ]
}

env_file_set() { # <file> <key> <value>  (never echoes the value)
  local file="$1" key="$2" value="$3" line tmp mode owner
  if [ ! -f "$file" ]; then
    mkdir -p "$(dirname "$file")"
    : >"$file"
    chmod 600 "$file"
  fi
  mode="$(stat -c '%a' "$file" 2>/dev/null || echo 600)"
  owner="$(stat -c '%u:%g' "$file" 2>/dev/null || true)"
  tmp="$(mktemp "${file}.tmp.XXXXXX")"
  local done=0
  while IFS= read -r line || [ -n "$line" ]; do
    if parse_env_line "$line" && [ "$ENV_K" = "$key" ]; then
      if [ "$done" -eq 0 ]; then
        printf '%s=%s\n' "$key" "$value" >>"$tmp"
        done=1
      fi
    else
      printf '%s\n' "$line" >>"$tmp"
    fi
  done <"$file"
  if [ "$done" -eq 0 ]; then
    printf '%s=%s\n' "$key" "$value" >>"$tmp"
  fi
  chmod "$mode" "$tmp" 2>/dev/null || chmod 600 "$tmp"
  if [ -n "$owner" ] && is_root; then
    chown "$owner" "$tmp" 2>/dev/null || true
  fi
  mv -f "$tmp" "$file"
}

load_env_file_into_env() { # load only variables that are not already set
  local file="$1" line
  [ -f "$file" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    if parse_env_line "$line"; then
      if [ -z "${!ENV_K+x}" ]; then
        printf -v "$ENV_K" '%s' "$ENV_V"
      fi
    fi
  done <"$file"
}

export_env_file() { # export variables, preserving existing non-empty environment overrides
  local file="$1" line
  [ -f "$file" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    if parse_env_line "$line"; then
      if [ -z "${!ENV_K:-}" ]; then
        export "$ENV_K=$ENV_V"
      fi
    fi
  done <"$file"
}

load_config() {
  OPS_ENV="${OPS_ENV:-/etc/shoppinher/ops.env}"
  if [ -f "$OPS_ENV" ]; then
    load_env_file_into_env "$OPS_ENV"
  fi

  : "${APP_USER:=shoppinher}"
  : "${APP_GROUP:=shoppinher}"
  : "${APP_ROOT:=/opt/shoppinher}"
  : "${REPO_URL:=https://github.com/sudo-jays/shoppinher.git}"
  : "${BRANCH:=main}"
  : "${SITE_URL:=https://shoppinher.app}"
  : "${APP_HOST:=shoppinher.app}"
  : "${DB_NAME:=shoppinher}"
  : "${DB_USER:=shoppinher}"
  : "${DATA_DIR:=/var/lib/shoppinher}"
  : "${FILES_DIR:=$DATA_DIR/files}"
  : "${BACKUP_DIR:=/var/backups/shoppinher}"
  : "${DEPLOY_BACKUP_DIR:=$BACKUP_DIR/pre-deploy}"
  : "${BACKUP_RETENTION_DAYS:=7}"
  : "${BACKUP_KEEP_COUNT:=14}"
  : "${DEPLOY_BACKUP_RETENTION_DAYS:=14}"
  : "${DEPLOY_BACKUP_KEEP_COUNT:=5}"
  : "${RELEASES_TO_KEEP:=3}"
  : "${BACKUP_GPG_RECIPIENT:=}"
  : "${BACKUP_RCLONE_REMOTE:=}"
  : "${HEALTH_URL:=http://127.0.0.1:3000/api/health}"
  : "${NGINX_HEALTH_URL:=http://127.0.0.1:80/api/health}"
  : "${HEALTH_HOST:=shoppinher.app}"
  : "${CHECK_NGINX_HEALTH:=1}"
  : "${HEALTH_RETRIES:=30}"
  : "${HEALTH_INTERVAL:=2}"
  : "${ETC_DIR:=$(dirname "$OPS_ENV")}"
  : "${APP_ENV:=$ETC_DIR/app.env}"
  : "${LOCK_DIR:=/run/shoppinher}"
  : "${OPS_LOCK_DIR:=$LOCK_DIR/ops.lock.d}"
  : "${OPS_BIN:=/usr/local/bin/shoppinher-ops}"
  : "${STATE_DIR:=$APP_ROOT/state}"
  : "${REPO_DIR:=$APP_ROOT/repo}"
  : "${RELEASES_DIR:=$APP_ROOT/releases}"
  : "${CURRENT_LINK:=$APP_ROOT/current}"
  : "${PREVIOUS_LINK:=$APP_ROOT/previous}"
  : "${DEPLOY_LOG:=$STATE_DIR/deploy.log}"
  : "${DEPLOY_STATE:=$STATE_DIR/deploy.json}"
  : "${AUDIT_LOG:=$STATE_DIR/audit.log}"
  : "${RESTORE_TEST_LOG:=$STATE_DIR/restore-test.log}"
  : "${NODE_MAJOR:=24}"
  : "${SSH_ALLOWED_CIDRS:=}"
  : "${SSH_KEY_ONLY:=1}"
  : "${ENABLE_UFW:=1}"
  : "${ENABLE_UPDATE_TIMER:=0}"
  : "${UPDATE_REBOOT_POLICY:=never}"
  : "${CLOUDFLARE_TUNNEL_ID:=}"
  : "${CLOUDFLARE_TUNNEL_CREDENTIALS:=}"
  : "${NGINX_SITE_NAME:=shoppinher.app.conf}"
  : "${NGINX_AVAILABLE:=/etc/nginx/sites-available/$NGINX_SITE_NAME}"
  : "${NGINX_ENABLED:=/etc/nginx/sites-enabled/$NGINX_SITE_NAME}"
  : "${CLOUDFLARED_DIR:=/etc/cloudflared}"
  : "${CLOUDFLARED_CONFIG:=$CLOUDFLARED_DIR/config.yml}"
  : "${SYSTEMD_DIR:=/etc/systemd/system}"
  : "${SSHD_DROPIN:=/etc/ssh/sshd_config.d/99-shoppinher.conf}"
  : "${UFW_ENABLED:=1}"
  : "${BOOTSTRAP_LAN:=0}"
  : "${BOOTSTRAP_NO_DEPLOY:=0}"
  : "${BOOTSTRAP_NO_BACKUP:=0}"
  : "${BOOTSTRAP_CLOUDFLARE_ONLY:=0}"
  : "${NO_PULL:=0}"
  : "${NO_MIGRATE:=0}"
  : "${NO_REBOOT:=0}"
  : "${CONFIRM:=0}"
  : "${DRY_RUN:=0}"
}

load_app_env() {
  [ -f "$APP_ENV" ] || die "Missing app env file: $APP_ENV (run: sudo shoppinher-ops bootstrap)"
  export_env_file "$APP_ENV"
  if [ -z "${DATABASE_URL:-}" ]; then
    die "DATABASE_URL is missing from $APP_ENV"
  fi
}

# ---------------------------------------------------------------------------
# Locking (atomic mkdir lock; stale pid detection; no lock inheritance issues)
# ---------------------------------------------------------------------------

LOCK_HELD=0
LOCK_PID=""

acquire_lock() {
  if [ "${LOCK_HELD:-0}" -eq 1 ]; then
    return 0
  fi
  if [ "${DRY_RUN:-0}" -eq 1 ] && [ "${OPS_DRY_RUN_LOCK:-0}" -ne 1 ]; then
    log "[dry-run] would acquire ops lock $OPS_LOCK_DIR"
    return 0
  fi
  mkdir -p "$(dirname "$OPS_LOCK_DIR")" 2>/dev/null || true
  if mkdir "$OPS_LOCK_DIR" 2>/dev/null; then
    printf '%s\n' "$$" >"$OPS_LOCK_DIR/pid"
    LOCK_HELD=1
    LOCK_PID="$$"
    return 0
  fi
  local pid=""
  if [ -f "$OPS_LOCK_DIR/pid" ]; then
    pid="$(cat "$OPS_LOCK_DIR/pid" 2>/dev/null || true)"
  fi
  if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
    rm -rf "$OPS_LOCK_DIR"
    if mkdir "$OPS_LOCK_DIR" 2>/dev/null; then
      printf '%s\n' "$$" >"$OPS_LOCK_DIR/pid"
      LOCK_HELD=1
      LOCK_PID="$$"
      return 0
    fi
  fi
  die "another shoppinher ops command is running (lock $OPS_LOCK_DIR, pid ${pid:-unknown})"
}

release_lock() {
  if [ "${LOCK_HELD:-0}" -eq 1 ]; then
    if [ -f "$OPS_LOCK_DIR/pid" ] && [ "$(cat "$OPS_LOCK_DIR/pid" 2>/dev/null || true)" = "${LOCK_PID:-$$}" ]; then
      rm -rf "$OPS_LOCK_DIR"
    fi
    LOCK_HELD=0
  fi
}

# ---------------------------------------------------------------------------
# Audit / state
# ---------------------------------------------------------------------------

audit_event() { # <action> <status> <details>
  local action="$1" status="$2" details="${3:-}"
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] audit: $action $status $details"
    return 0
  fi
  mkdir -p "$STATE_DIR"
  chmod 700 "$STATE_DIR" 2>/dev/null || true
  local ts user_now
  ts="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  user_now="${SUDO_USER:-$(id -un 2>/dev/null || echo unknown)}"
  details="${details//$'\t'/ }"
  details="${details//$'\n'/ }"
  printf '%s\t%s\t%s\t%s\t%s\n' "$ts" "$user_now" "$action" "$status" "$details" >>"$AUDIT_LOG"
  chmod 600 "$AUDIT_LOG" 2>/dev/null || true
}

state_write() { # <action> <status> <release> <commit> <previous> <backup> <message>
  local action="$1" status="$2" release="$3" commit="$4" previous="$5" backup="$6" message="$7"
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] state: $action $status release=$release commit=$commit"
    return 0
  fi
  mkdir -p "$STATE_DIR"
  chmod 700 "$STATE_DIR" 2>/dev/null || true
  local ts
  ts="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if command -v node >/dev/null 2>&1; then
    node -e '
      const fs = require("fs");
      const [file, ...v] = process.argv.slice(1);
      const keys = ["action","status","release","commit","previous","backup","message"];
      const obj = { timestamp: new Date().toISOString(), ...Object.fromEntries(keys.map((k,i) => [k, v[i] || ""])) };
      fs.writeFileSync(file, JSON.stringify(obj, null, 2) + "\n", { mode: 0o600 });
    ' "$DEPLOY_STATE" "$action" "$status" "$release" "$commit" "$previous" "$backup" "$message" || true
    chmod 600 "$DEPLOY_STATE" 2>/dev/null || true
  fi
  local safe_msg="${message//$'\t'/ }"
  safe_msg="${safe_msg//$'\n'/ }"
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$ts" "$action" "$status" "$release" "$commit" "$previous" "$safe_msg" >>"$DEPLOY_LOG"
  chmod 600 "$DEPLOY_LOG" 2>/dev/null || true
  audit_event "$action" "$status" "release=${release:-} commit=${commit:-} previous=${previous:-} backup=${backup:-} ${message}"
}

state_get() { # <key>
  local key="$1"
  [ -f "$DEPLOY_STATE" ] || return 1
  if command -v node >/dev/null 2>&1; then
    node -e 'try{const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); const v=j[process.argv[2]]; if(v!==undefined&&v!==null) process.stdout.write(String(v)); else process.exit(1);}catch{process.exit(1)}' "$DEPLOY_STATE" "$key" 2>/dev/null
    return $?
  fi
  return 1
}

# ---------------------------------------------------------------------------
# Backup / restore
# ---------------------------------------------------------------------------

backup_pattern() { # <prefix> -> find -name pattern
  case "$1" in
    shoppinher-pre-deploy) printf '%s' 'shoppinher-pre-deploy-*.dump*' ;;
    *) printf '%s' 'shoppinher-[0-9]*.dump*' ;;
  esac
}

latest_backup_file() { # <dir> <prefix>
  local dir="$1" prefix="$2" pattern line
  [ -d "$dir" ] || return 1
  pattern="$(backup_pattern "$prefix")"
  line="$(find "$dir" -maxdepth 1 -type f -name "$pattern" -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -n 1 || true)"
  [ -n "$line" ] || return 1
  printf '%s' "${line#* }"
}

prune_backup_dir() { # <dir> <retention_days> <keep_count> <prefix>
  local dir="$1" days="$2" keep="$3" prefix="$4" pattern line
  [ -d "$dir" ] || return 0
  pattern="$(backup_pattern "$prefix")"
  if [ "${days:-0}" -gt 0 ] 2>/dev/null; then
    find "$dir" -maxdepth 1 -type f -name "$pattern" -mtime +"$days" -delete 2>/dev/null || true
  fi
  if [ "${keep:-0}" -gt 0 ] 2>/dev/null; then
    local -a files=()
    while IFS= read -r line; do
      [ -n "$line" ] && files+=("${line#* }")
    done < <(find "$dir" -maxdepth 1 -type f -name "$pattern" -printf '%T@ %p\n' 2>/dev/null | sort -rn)
    local i
    for ((i = keep; i < ${#files[@]}; i++)); do
      rm -f -- "${files[$i]}"
    done
  fi
}

backup_verify_file() { # <file>
  local file="$1"
  [ -f "$file" ] || return 1
  if ! command -v pg_restore >/dev/null 2>&1; then
    return 1
  fi
  case "$file" in
    *.gpg)
      command -v gpg >/dev/null 2>&1 || return 1
      gpg --batch --quiet --decrypt "$file" | pg_restore --list >/dev/null 2>&1
      ;;
    *)
      pg_restore --list "$file" >/dev/null 2>&1
      ;;
  esac
}

backup_now() { # <regular|pre-deploy>
  local kind="${1:-regular}"
  local dir prefix retention_days keep stamp base final tmp tmp_enc
  if [ "$kind" = "pre-deploy" ]; then
    dir="$DEPLOY_BACKUP_DIR"
    prefix="shoppinher-pre-deploy"
    retention_days="$DEPLOY_BACKUP_RETENTION_DAYS"
    keep="$DEPLOY_BACKUP_KEEP_COUNT"
  else
    dir="$BACKUP_DIR"
    prefix="shoppinher"
    retention_days="$BACKUP_RETENTION_DAYS"
    keep="$BACKUP_KEEP_COUNT"
  fi
  stamp="$(TZ=Asia/Manila date +%Y%m%d-%H%M%S)"
  base="$prefix-$stamp"
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] pg_dump -> $dir/$base.dump (verify pg_restore --list, atomic move, prune days=$retention_days keep=$keep)"
    BACKUP_RESULT_FILE="$dir/$base.dump"
    return 0
  fi
  command -v pg_dump >/dev/null 2>&1 || die "pg_dump not found (install postgresql-client)"
  command -v pg_restore >/dev/null 2>&1 || die "pg_restore not found (install postgresql-client)"
  mkdir -p "$dir"
  chmod 700 "$dir" 2>/dev/null || true
  tmp="$dir/.${base}.dump.tmp.$$"
  tmp_enc="$dir/.${base}.dump.gpg.tmp.$$"
  rm -f "$tmp" "$tmp_enc"

  if ! pg_dump --dbname="$DATABASE_URL" --format=custom --no-owner --no-privileges --file="$tmp"; then
    rm -f "$tmp" "$tmp_enc"
    err "pg_dump failed; partial backup removed"
    return 1
  fi
  if ! pg_restore --list "$tmp" >/dev/null 2>&1; then
    rm -f "$tmp" "$tmp_enc"
    err "backup verification (pg_restore --list) failed; partial backup removed"
    return 1
  fi
  chmod 600 "$tmp"

  if [ -n "${BACKUP_GPG_RECIPIENT:-}" ]; then
    if ! command -v gpg >/dev/null 2>&1; then
      rm -f "$tmp" "$tmp_enc"
      err "BACKUP_GPG_RECIPIENT is set but gpg is not installed"
      return 1
    fi
    if ! gpg --batch --yes --quiet --encrypt --recipient "$BACKUP_GPG_RECIPIENT" --output "$tmp_enc" "$tmp"; then
      rm -f "$tmp" "$tmp_enc"
      err "gpg encryption failed; backup removed"
      return 1
    fi
    rm -f "$tmp"
    final="$dir/$base.dump.gpg"
    if ! mv -f "$tmp_enc" "$final"; then
      rm -f "$tmp_enc"
      err "Could not move encrypted backup into place"
      return 1
    fi
  else
    final="$dir/$base.dump"
    if ! mv -f "$tmp" "$final"; then
      rm -f "$tmp"
      err "Could not move backup into place"
      return 1
    fi
  fi
  chmod 600 "$final" 2>/dev/null || true

  if [ -n "${BACKUP_RCLONE_REMOTE:-}" ]; then
    if command -v rclone >/dev/null 2>&1; then
      if ! rclone copy "$final" "$BACKUP_RCLONE_REMOTE"; then
        warn "rclone off-site copy failed; local backup kept at $final"
      fi
    else
      warn "BACKUP_RCLONE_REMOTE is set but rclone is not installed"
    fi
  fi

  prune_backup_dir "$dir" "$retention_days" "$keep" "$prefix"
  BACKUP_RESULT_FILE="$final"
  audit_event backup success "kind=$kind file=$final"
  log "Backup complete: $final"
}

restore_dump_to_url() { # <file> <database_url>
  local file="$1" url="$2"
  backup_verify_file "$file" || { err "Backup failed verification (pg_restore --list): $file"; return 1; }
  case "$file" in
    *.gpg)
      gpg --batch --quiet --decrypt "$file" | pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction --exit-on-error --dbname="$url"
      ;;
    *)
      pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction --exit-on-error --dbname="$url" "$file"
      ;;
  esac
}

run_as_postgres() {
  if command -v runuser >/dev/null 2>&1; then
    runuser -u postgres -- "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo -n -u postgres "$@"
  else
    die "Cannot run as postgres user (runuser/sudo missing)"
  fi
}

cmd_backup() {
  while [ $# -gt 0 ]; do
    case "$1" in
      -h|--help) printf '%s\n' "Usage: sudo shoppinher-ops backup [--dry-run]"; return 0 ;;
      *) die "Unknown option for backup: $1" ;;
    esac
  done
  require_root
  load_config
  load_app_env
  acquire_lock
  backup_now regular || return 1
}

cmd_backups_list() {
  if [ "${1:-}" != "list" ]; then
    die "Usage: shoppinher-ops backups list"
  fi
  load_config
  local pattern line printed=0
  for spec in "$BACKUP_DIR|shoppinher|Regular 12-hour backups" "$DEPLOY_BACKUP_DIR|shoppinher-pre-deploy|Pre-deploy backups"; do
    local dir="${spec%%|*}"
    local rest="${spec#*|}"
    local prefix="${rest%%|*}"
    local title="${rest#*|}"
    printf '%s (%s):\n' "$title" "$dir"
    pattern="$(backup_pattern "$prefix")"
    if [ -d "$dir" ]; then
      while IFS= read -r line; do
        [ -z "$line" ] && continue
        local f="${line#* }"
        local sz ts
        sz="$(stat -c '%s' "$f" 2>/dev/null || echo 0)"
        ts="$(date -r "$f" '+%Y-%m-%d %H:%M:%S %Z' 2>/dev/null || stat -c '%y' "$f" 2>/dev/null || echo '')"
        printf '  %-44s %10s bytes  %s\n' "$(basename "$f")" "$sz" "$ts"
        printed=1
      done < <(find "$dir" -maxdepth 1 -type f -name "$pattern" -printf '%T@ %p\n' 2>/dev/null | sort -rn)
    fi
    if [ -z "$(find "$dir" -maxdepth 1 -type f -name "$pattern" 2>/dev/null | head -n 1 || true)" ]; then
      printf '  (none)\n'
    fi
  done
}

cmd_restore() {
  if [ $# -lt 1 ]; then
    die "Usage: sudo shoppinher-ops restore <file> --confirm [--dry-run]"
  fi
  local file="$1"
  [ "${CONFIRM:-0}" -eq 1 ] || die "restore overwrites the live database; pass --confirm to proceed"
  require_root
  load_config
  load_app_env
  if [ ! -f "$file" ] && [ -f "$BACKUP_DIR/$file" ]; then
    file="$BACKUP_DIR/$file"
  fi
  [ -f "$file" ] || die "Backup file not found: $file"
  acquire_lock
  backup_verify_file "$file" || die "Backup file failed verification: $file"
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] would stop shoppinher, restore $file into live database, restart and health-check"
    return 0
  fi
  log "==> Stopping shoppinher before restore"
  systemctl stop shoppinher 2>/dev/null || true
  if restore_dump_to_url "$file" "$DATABASE_URL"; then
    systemctl start shoppinher || warn "shoppinher failed to start after restore"
    audit_event restore success "file=$file"
    if wait_for_health ""; then
      log "Restore complete and health check passed: $file"
    else
      warn "Restore completed but health check failed; run: sudo shoppinher-ops doctor"
      return 1
    fi
  else
    audit_event restore failed "file=$file"
    systemctl start shoppinher 2>/dev/null || true
    err "Restore failed; database transaction rolled back (if possible)"
    return 1
  fi
}

cmd_restore_test() {
  local file=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --file)
        [ $# -ge 2 ] || die "Missing value for --file"
        file="$2"; shift 2 ;;
      --file=*) file="${1#*=}"; shift ;;
      -h|--help) printf '%s\n' "Usage: sudo shoppinher-ops restore-test [--file <backup>] [--dry-run]"; return 0 ;;
      *) die "Unknown option for restore-test: $1" ;;
    esac
  done
  require_root
  load_config
  load_app_env
  acquire_lock
  if [ -z "$file" ]; then
    file="$(latest_backup_file "$BACKUP_DIR" shoppinher || true)"
  fi
  [ -n "$file" ] && [ -f "$file" ] || die "No backup file found for restore test (expected in $BACKUP_DIR)"
  backup_verify_file "$file" || die "Latest backup failed verification: $file"
  local scratch="${RESTORE_TEST_DB:-shoppinher_restore_test}"
  [[ "$scratch" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || die "Invalid RESTORE_TEST_DB name: $scratch"
  [ "$scratch" != "$DB_NAME" ] || die "RESTORE_TEST_DB must differ from live DB_NAME ($DB_NAME)"
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] would create scratch DB $scratch, restore $file (read-only source), sanity query, drop $scratch"
    return 0
  fi
  command -v pg_restore >/dev/null 2>&1 || die "pg_restore not found"
  command -v psql >/dev/null 2>&1 || die "psql not found"

  cleanup_scratch() {
    run_as_postgres psql -q -d postgres -v ON_ERROR_STOP=0 \
      -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$scratch' AND pid <> pg_backend_pid();" \
      -c "DROP DATABASE IF EXISTS \"$scratch\";" >/dev/null 2>&1 || true
  }

  log "==> Creating scratch database $scratch (live DB $DB_NAME untouched)"
  cleanup_scratch
  if ! run_as_postgres psql -q -v ON_ERROR_STOP=1 -d postgres -c "CREATE DATABASE \"$scratch\";"; then
    die "Could not create scratch database $scratch"
  fi
  local ok=0
  if [ "${file##*.}" = "gpg" ]; then
    if gpg --batch --quiet --decrypt "$file" | run_as_postgres pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname="$scratch" >/dev/null 2>&1; then
      ok=1
    fi
  else
    if run_as_postgres pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname="$scratch" <"$file" >/dev/null 2>&1; then
      ok=1
    fi
  fi
  if [ "$ok" -ne 1 ]; then
    cleanup_scratch
    audit_event restore-test failed "file=$file scratch=$scratch"
    die "Restore test failed while restoring $file into $scratch"
  fi
  local tables
  tables="$(run_as_postgres psql -q -tA -d "$scratch" -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';" 2>/dev/null || echo 0)"
  tables="$(trim "$tables")"
  if [ "${tables:-0}" -lt 1 ]; then
    cleanup_scratch
    audit_event restore-test failed "file=$file scratch=$scratch tables=$tables"
    die "Restore test restored 0 tables; backup considered invalid"
  fi
  cleanup_scratch
  mkdir -p "$STATE_DIR"
  printf '%s\tfile=%s\tscratch=%s\ttables=%s\tstatus=ok\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$file" "$scratch" "$tables" >>"$RESTORE_TEST_LOG"
  chmod 600 "$RESTORE_TEST_LOG" 2>/dev/null || true
  audit_event restore-test success "file=$file scratch=$scratch tables=$tables"
  log "Restore test passed: $file -> $scratch ($tables public tables), scratch DB dropped"
}

# ---------------------------------------------------------------------------
# Releases / health
# ---------------------------------------------------------------------------

validate_release_id() {
  [[ "${1:-}" =~ ^[A-Za-z0-9._-]+$ ]]
}

release_id_from_link() { # <link>
  local link="$1"
  [ -L "$link" ] || return 1
  local target
  target="$(readlink "$link" 2>/dev/null || true)"
  [ -n "$target" ] || return 1
  printf '%s' "$(basename "$target")"
}

release_current_id() { release_id_from_link "$CURRENT_LINK"; }
release_previous_id() { release_id_from_link "$PREVIOUS_LINK"; }

atomic_symlink() { # <target> <link>
  local target="$1" link="$2"
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] symlink $link -> $target (atomic)"
    return 0
  fi
  mkdir -p "$(dirname "$link")"
  local tmp="${link}.tmp.$$"
  rm -f "$tmp"
  ln -s "$target" "$tmp" || return 1
  if ! mv -Tf "$tmp" "$link" 2>/dev/null; then
    rm -f "$link"
    mv -f "$tmp" "$link"
  fi
}

switch_current_release() { # <release_id>
  local id="$1"
  validate_release_id "$id" || return 1
  [ -d "$RELEASES_DIR/$id" ] || return 1
  atomic_symlink "$RELEASES_DIR/$id" "$CURRENT_LINK"
}

switch_previous_release() { # <release_id>
  local id="$1"
  validate_release_id "$id" || return 1
  [ -d "$RELEASES_DIR/$id" ] || return 1
  atomic_symlink "$RELEASES_DIR/$id" "$PREVIOUS_LINK"
}

prune_releases() {
  local keep="${RELEASES_TO_KEEP:-3}" current previous line id index=0
  [ -d "$RELEASES_DIR" ] || return 0
  current="$(release_current_id 2>/dev/null || true)"
  previous="$(release_previous_id 2>/dev/null || true)"
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    id="${line#* }"
    index=$((index + 1))
    if [ "$index" -le "$keep" ]; then
      continue
    fi
    if [ "$id" = "$current" ] || [ "$id" = "$previous" ]; then
      continue
    fi
    rm -rf -- "$RELEASES_DIR/$id"
  done < <(find "$RELEASES_DIR" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %f\n' 2>/dev/null | sort -rn)
}

write_release_metadata() { # <release_dir> <release_id> <commit>
  local dir="$1" id="$2" commit="$3" version=""
  if command -v node >/dev/null 2>&1 && [ -f "$dir/package.json" ]; then
    version="$(node -e 'try{const p=require(process.argv[1]);process.stdout.write(p.version||"")}catch{}' "$dir/package.json" 2>/dev/null || true)"
  fi
  local content
  content="$(printf 'SHOPPINHER_COMMIT=%s\nSHOPPINHER_RELEASE=%s\nSHOPPINHER_VERSION=%s\n' "$commit" "$id" "$version")"
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] write $dir/release.env (commit=$commit release=$id)"
    return 0
  fi
  printf '%s\n' "$content" >"$dir/release.env"
  chmod 644 "$dir/release.env"
  chown root:root "$dir/release.env" 2>/dev/null || true
}

update_repo() {
  [ -d "$REPO_DIR/.git" ] || die "Repository not found at $REPO_DIR (run: sudo shoppinher-ops bootstrap)"
  if [ "${NO_PULL:-0}" -eq 1 ]; then
    log "Skipping git pull (--no-pull)"
    return 0
  fi
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] git -C $REPO_DIR fetch --prune origin && checkout $BRANCH && pull --ff-only origin $BRANCH"
    return 0
  fi
  git -C "$REPO_DIR" fetch --prune origin || { err "git fetch failed"; return 1; }
  git -C "$REPO_DIR" checkout "$BRANCH" || { err "git checkout $BRANCH failed"; return 1; }
  git -C "$REPO_DIR" pull --ff-only origin "$BRANCH" || { err "git pull --ff-only failed"; return 1; }
}

ensure_release_cache_dirs() { # <release_dir>
  local dir="$1"
  [ -d "$dir/.next" ] || return 0
  mkdir -p "$dir/.next/cache" "$dir/.next/server/route-cache" || return 1
  chown -R "$APP_USER:$APP_GROUP" "$dir/.next/cache" "$dir/.next/server/route-cache" 2>/dev/null || true
  chmod 750 "$dir/.next/cache" "$dir/.next/server/route-cache" 2>/dev/null || true
  return 0
}

build_release() { # <commit> <release_id>
  local commit="$1" id="$2" dir="$RELEASES_DIR/$2"
  validate_release_id "$id" || { err "Invalid release id: $id"; return 1; }
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] git archive $commit -> $dir; npm ci; npm run build; release.env"
    return 0
  fi
  mkdir -p "$RELEASES_DIR"
  chmod 755 "$RELEASES_DIR" 2>/dev/null || true
  if [ -e "$dir" ]; then
    err "Release directory already exists: $dir"
    return 1
  fi
  mkdir -p "$dir" || return 1
  log "==> Exporting $commit into $dir"
  if ! (git -C "$REPO_DIR" archive --format=tar "$commit" | tar -x -C "$dir"); then
    rm -rf "$dir"
    err "git archive failed"
    return 1
  fi
  export_env_file "$APP_ENV"
  log "==> Installing dependencies (npm ci --include=dev)"
  # Build-time tooling (Next/Tailwind/TypeScript) lives in devDependencies; never
  # let NODE_ENV=production make npm ci omit it (the runtime still runs with NODE_ENV=production).
  if ! (cd "$dir" && npm ci --include=dev --no-audit --no-fund); then
    rm -rf "$dir"
    err "npm ci failed"
    return 1
  fi
  log "==> Building Next.js app"
  if ! (cd "$dir" && NODE_ENV=production npm run build); then
    rm -rf "$dir"
    err "npm run build failed"
    return 1
  fi
  write_release_metadata "$dir" "$id" "$commit" || true
  chown -R root:root "$dir" 2>/dev/null || true
  chmod -R a+rX "$dir" 2>/dev/null || true
  ensure_release_cache_dirs "$dir" || return 1
  return 0
}

health_check_once() { # <url> <host> <expected_commit>
  local url="$1" host="$2" expected="$3" body=""
  if [ -n "$host" ]; then
    body="$(curl -fsS --max-time 5 -H "Host: $host" "$url" 2>/dev/null)" || return 1
  else
    body="$(curl -fsS --max-time 5 "$url" 2>/dev/null)" || return 1
  fi
  if command -v node >/dev/null 2>&1; then
    printf '%s' "$body" | node -e '
      let s = "";
      process.stdin.on("data", (d) => (s += d)).on("end", () => {
        try {
          const j = JSON.parse(s);
          if (j.status !== "ok" || j.db !== "ok") process.exit(1);
          const exp = process.argv[1] || "";
          if (exp && j.commit && j.commit !== exp) process.exit(2);
          process.exit(0);
        } catch { process.exit(1); }
      });
    ' "$expected" >/dev/null 2>&1
  else
    case "$body" in
      *'"status":"ok"'*'"db":"ok"'*) return 0 ;;
      *'"db":"ok"'*'"status":"ok"'*) return 0 ;;
      *) return 1 ;;
    esac
  fi
}

wait_for_health() { # <expected_commit>
  local expected="${1:-}" attempt=1
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] would wait for health $HEALTH_URL (db=ok${expected:+ commit=$expected})"
    return 0
  fi
  while [ "$attempt" -le "$HEALTH_RETRIES" ]; do
    if health_check_once "$HEALTH_URL" "" "$expected"; then
      if [ "${CHECK_NGINX_HEALTH:-1}" -eq 0 ] || health_check_once "$NGINX_HEALTH_URL" "$HEALTH_HOST" "$expected"; then
        return 0
      fi
    fi
    sleep "$HEALTH_INTERVAL"
    attempt=$((attempt + 1))
  done
  return 1
}

stop_app_service() {
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] systemctl stop shoppinher"
    return 0
  fi
  if systemctl is-active --quiet shoppinher 2>/dev/null; then
    systemctl stop shoppinher
  fi
}

start_app_service() {
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] systemctl start shoppinher"
    return 0
  fi
  systemctl start shoppinher
}

run_migrations() { # <release_dir>
  local dir="$1"
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] (cd $dir && npm run db:migrate)"
    return 0
  fi
  (cd "$dir" && npm run db:migrate)
}

# ---------------------------------------------------------------------------
# Deploy / rollback
# ---------------------------------------------------------------------------

rollback_after_failed_deploy() { # <reason> <old_current> <old_previous> <pre_backup> <migrations_applied> <rel_id> <commit>
  local reason="$1" old_current="$2" old_previous="$3" pre_backup="$4" migrations_applied="$5" rel_id="$6" commit="$7"
  warn "Deploy failed after cutover: $reason"
  log "==> Rolling back"
  stop_app_service || true
  if [ "$migrations_applied" -eq 1 ] && [ -n "$pre_backup" ] && [ -f "$pre_backup" ]; then
    warn "Migrations were applied; restoring pre-deploy database backup $pre_backup"
    if restore_dump_to_url "$pre_backup" "$DATABASE_URL" >/dev/null 2>&1; then
      log "Pre-deploy database backup restored"
    else
      err "Database restore failed; manual recovery required from $pre_backup"
    fi
  fi
  if [ -n "$old_current" ] && [ -d "$RELEASES_DIR/$old_current" ]; then
    ensure_release_cache_dirs "$RELEASES_DIR/$old_current" || true
    switch_current_release "$old_current" || true
    if [ -n "$old_previous" ] && [ -d "$RELEASES_DIR/$old_previous" ]; then
      switch_previous_release "$old_previous" || true
    else
      rm -f "$PREVIOUS_LINK"
    fi
    if start_app_service && wait_for_health ""; then
      log "Rolled back to $old_current; health check passed"
    else
      err "Rollback to $old_current failed health check; manual intervention required"
    fi
  else
    rm -f "$CURRENT_LINK" "$PREVIOUS_LINK"
    warn "No previous release available to roll back to (first deploy)"
  fi
  state_write deploy failed "$rel_id" "$commit" "$old_current" "$pre_backup" "cutover failed: $reason; rolled back to ${old_current:-none}"
}

cmd_deploy() {
  NO_PULL="${NO_PULL:-0}"
  NO_MIGRATE="${NO_MIGRATE:-0}"
  while [ $# -gt 0 ]; do
    case "$1" in
      --no-pull) NO_PULL=1; shift ;;
      --no-migrate) NO_MIGRATE=1; shift ;;
      -h|--help) printf '%s\n' "Usage: sudo shoppinher-ops deploy [--no-pull] [--no-migrate] [--dry-run]"; return 0 ;;
      *) die "Unknown option for deploy: $1" ;;
    esac
  done
  require_root
  load_config
  load_app_env
  acquire_lock

  log "==> Deploy starting (branch $BRANCH)"
  if ! update_repo; then
    state_write deploy failed "" "" "$(release_current_id 2>/dev/null || true)" "" "git update failed"
    return 1
  fi
  local commit short stamp rel_id old_current old_previous
  commit="$(git -C "$REPO_DIR" rev-parse HEAD 2>/dev/null || true)"
  [ -n "$commit" ] || die "Could not resolve HEAD in $REPO_DIR"
  short="${commit:0:12}"
  stamp="$(TZ=Asia/Manila date +%Y%m%d-%H%M%S)"
  rel_id="$short-$stamp"
  old_current="$(release_current_id 2>/dev/null || true)"
  old_previous="$(release_previous_id 2>/dev/null || true)"

  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] release id: $rel_id (commit $commit)"
    log "[dry-run] 1) pre-deploy DB backup -> $DEPLOY_BACKUP_DIR (abort on failure)"
    log "[dry-run] 2) build release in $RELEASES_DIR/$rel_id (npm ci + npm run build)"
    log "[dry-run] 3) stop shoppinher -> run migrations -> atomic switch current -> start -> health check"
    log "[dry-run] 4) automatic rollback to ${old_current:-<none>} (and DB restore if migrations applied) on failure"
    log "[dry-run] 5) prune releases (keep $RELEASES_TO_KEEP) and record state"
    return 0
  fi

  log "==> Pre-deploy database backup"
  if ! backup_now pre-deploy; then
    state_write deploy failed "$rel_id" "$commit" "$old_current" "" "pre-deploy backup failed; deploy aborted"
    err "Pre-deploy backup failed; deploy aborted before changes"
    return 1
  fi
  local pre_backup="$BACKUP_RESULT_FILE"
  log "    pre-deploy backup: $pre_backup"

  log "==> Building release $rel_id"
  if ! build_release "$commit" "$rel_id"; then
    state_write deploy failed "$rel_id" "$commit" "$old_current" "$pre_backup" "build failed; current release untouched"
    err "Build failed; current release untouched"
    return 1
  fi

  local migrations_applied=0 migrate_log=""
  log "==> Cutover: stopping app for brief maintenance"
  if ! stop_app_service; then
    state_write deploy failed "$rel_id" "$commit" "$old_current" "$pre_backup" "could not stop service"
    return 1
  fi

  if [ "$NO_MIGRATE" -eq 0 ]; then
    log "==> Applying database migrations"
    migrate_log="$(mktemp)"
    if ! run_migrations "$RELEASES_DIR/$rel_id" >"$migrate_log" 2>&1; then
      cat "$migrate_log" >&2 || true
      if grep -q '^Applied ' "$migrate_log" 2>/dev/null; then
        migrations_applied=1
        warn "Some migrations were applied before the failure; restoring pre-deploy database backup"
        if ! restore_dump_to_url "$pre_backup" "$DATABASE_URL" >/dev/null 2>&1; then
          err "Could not restore pre-deploy database backup $pre_backup; manual recovery required"
        fi
      fi
      rm -f "$migrate_log"
      err "Migration failed; restarting previous release"
      if [ -n "$old_current" ] && [ -d "$RELEASES_DIR/$old_current" ]; then
        ensure_release_cache_dirs "$RELEASES_DIR/$old_current" || true
        start_app_service || true
      fi
      state_write deploy failed "$rel_id" "$commit" "$old_current" "$pre_backup" "migration failed; old release restarted"
      return 1
    fi
    if grep -q '^Applied ' "$migrate_log" 2>/dev/null; then
      migrations_applied=1
    fi
    rm -f "$migrate_log"
  else
    log "    skipping migrations (--no-migrate)"
  fi

  log "==> Switching current release atomically to $rel_id"
  if ! switch_current_release "$rel_id"; then
    rollback_after_failed_deploy "symlink switch failed" "$old_current" "$old_previous" "$pre_backup" "$migrations_applied" "$rel_id" "$commit"
    return 1
  fi
  if [ -n "$old_current" ] && [ -d "$RELEASES_DIR/$old_current" ]; then
    switch_previous_release "$old_current" || true
  else
    rm -f "$PREVIOUS_LINK"
  fi

  log "==> Starting shoppinher"
  if ! start_app_service; then
    rollback_after_failed_deploy "service start failed" "$old_current" "$old_previous" "$pre_backup" "$migrations_applied" "$rel_id" "$commit"
    return 1
  fi
  if ! wait_for_health "$commit"; then
    err "Health check failed after $((HEALTH_RETRIES * HEALTH_INTERVAL))s"
    journalctl -u shoppinher -n 50 --no-pager 2>/dev/null || true
    rollback_after_failed_deploy "health check failed" "$old_current" "$old_previous" "$pre_backup" "$migrations_applied" "$rel_id" "$commit"
    return 1
  fi

  prune_releases
  prune_backup_dir "$DEPLOY_BACKUP_DIR" "$DEPLOY_BACKUP_RETENTION_DAYS" "$DEPLOY_BACKUP_KEEP_COUNT" shoppinher-pre-deploy
  state_write deploy success "$rel_id" "$commit" "$old_current" "$pre_backup" "deployed and health-checked"
  log "==> Deployed $rel_id ($commit, $(git -C "$REPO_DIR" log -1 --pretty=%s 2>/dev/null || true))"
}

cmd_rollback() {
  local target="" restore_db=0 backup_file=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --to)
        [ $# -ge 2 ] || die "Missing value for --to"
        target="$2"; shift 2 ;;
      --to=*) target="${1#*=}"; shift ;;
      --restore-db) restore_db=1; shift ;;
      --backup)
        [ $# -ge 2 ] || die "Missing value for --backup"
        backup_file="$2"; shift 2 ;;
      --backup=*) backup_file="${1#*=}"; shift ;;
      -h|--help) printf '%s\n' "Usage: sudo shoppinher-ops rollback [--to <release>] [--restore-db --confirm] [--backup <file>] [--dry-run]"; return 0 ;;
      *) die "Unknown option for rollback: $1" ;;
    esac
  done
  require_root
  load_config
  load_app_env
  acquire_lock

  local current previous
  current="$(release_current_id 2>/dev/null || true)"
  previous="$(release_previous_id 2>/dev/null || true)"
  if [ -z "$target" ]; then
    target="$previous"
  fi
  [ -n "$target" ] || die "No previous release recorded; pass --to <release>"
  validate_release_id "$target" || die "Invalid release id: $target"
  [ -d "$RELEASES_DIR/$target" ] || die "Release not found: $RELEASES_DIR/$target"

  if [ "$restore_db" -eq 1 ]; then
    [ "${CONFIRM:-0}" -eq 1 ] || die "rollback --restore-db requires explicit --confirm (it overwrites the live database)"
    if [ -z "$backup_file" ]; then
      backup_file="$(state_get backup 2>/dev/null || true)"
      if [ -z "$backup_file" ] || [ ! -f "$backup_file" ]; then
        backup_file="$(latest_backup_file "$DEPLOY_BACKUP_DIR" shoppinher-pre-deploy || true)"
      fi
    fi
    [ -n "$backup_file" ] && [ -f "$backup_file" ] || die "No pre-deploy backup found for --restore-db; pass --backup <file>"
    backup_verify_file "$backup_file" || die "Backup file failed verification: $backup_file"
  fi

  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] rollback current=${current:-none} -> target=$target previous=${previous:-none} restore_db=$restore_db${backup_file:+ backup=$backup_file}"
    return 0
  fi
  if [ "$target" = "$current" ]; then
    log "Already on release $target; nothing to roll back"
    return 0
  fi

  local target_commit=""
  if [ -f "$RELEASES_DIR/$target/release.env" ]; then
    target_commit="$(env_file_get "$RELEASES_DIR/$target/release.env" SHOPPINHER_COMMIT 2>/dev/null || true)"
  fi

  log "==> Rolling back $current -> $target"
  if [ "$restore_db" -eq 1 ]; then
    stop_app_service || true
    log "==> Restoring database from $backup_file"
    if ! restore_dump_to_url "$backup_file" "$DATABASE_URL"; then
      err "Database restore failed; starting previous release unchanged"
      [ -n "$current" ] && start_app_service || true
      state_write rollback failed "$target" "$target_commit" "$current" "$backup_file" "database restore failed"
      return 1
    fi
  fi

  if ! ensure_release_cache_dirs "$RELEASES_DIR/$target"; then
    state_write rollback failed "$target" "$target_commit" "$current" "$backup_file" "could not prepare runtime cache dirs"
    return 1
  fi
  if ! switch_current_release "$target"; then
    state_write rollback failed "$target" "$target_commit" "$current" "$backup_file" "symlink switch failed"
    return 1
  fi
  if [ -n "$current" ] && [ -d "$RELEASES_DIR/$current" ]; then
    switch_previous_release "$current" || true
  fi
  if ! start_app_service; then
    if [ -n "$current" ]; then
      switch_current_release "$current" || true
      start_app_service || true
    fi
    state_write rollback failed "$target" "$target_commit" "$current" "$backup_file" "service start failed; restored $current"
    return 1
  fi
  if ! wait_for_health "$target_commit"; then
    err "Rollback health check failed; restoring $current"
    if [ -n "$current" ]; then
      switch_current_release "$current" || true
      stop_app_service || true
      start_app_service || true
    fi
    state_write rollback failed "$target" "$target_commit" "$current" "$backup_file" "health check failed; restored $current"
    return 1
  fi
  state_write rollback success "$target" "$target_commit" "$current" "$backup_file" "rolled back to $target and health-checked"
  log "==> Rolled back to $target${backup_file:+ (database restored from $backup_file)}"
}

# ---------------------------------------------------------------------------
# Status / doctor / logs / update
# ---------------------------------------------------------------------------

service_state() { # <unit>
  if command -v systemctl >/dev/null 2>&1; then
    systemctl is-active "$1" 2>/dev/null || true
  else
    printf 'unknown'
  fi
}

cmd_status() {
  load_config
  local current previous current_commit="" health_state="unavailable" latest_regular latest_pre reboot="no"
  current="$(release_current_id 2>/dev/null || true)"
  previous="$(release_previous_id 2>/dev/null || true)"
  if [ -n "$current" ] && [ -f "$RELEASES_DIR/$current/release.env" ]; then
    current_commit="$(env_file_get "$RELEASES_DIR/$current/release.env" SHOPPINHER_COMMIT 2>/dev/null || true)"
  fi
  if command -v curl >/dev/null 2>&1; then
    if health_check_once "$HEALTH_URL" "" ""; then
      health_state="ok (db ok)"
    else
      health_state="FAILED"
    fi
  fi
  latest_regular="$(latest_backup_file "$BACKUP_DIR" shoppinher 2>/dev/null || true)"
  latest_pre="$(latest_backup_file "$DEPLOY_BACKUP_DIR" shoppinher-pre-deploy 2>/dev/null || true)"
  [ -f /var/run/reboot-required ] && reboot="yes"

  printf 'Shoppinher status — %s\n' "$(date -u '+%Y-%m-%d %H:%M:%SZ')"
  printf '  Host:            %s\n' "$(hostname 2>/dev/null || echo unknown)"
  printf '  Current release: %s%s\n' "${current:-none}" "${current_commit:+ (commit $current_commit)}"
  printf '  Previous:        %s\n' "${previous:-none}"
  printf '  Service app:     %s\n' "$(service_state shoppinher)"
  printf '  Service nginx:   %s\n' "$(service_state nginx)"
  printf '  Service postgres:%s\n' "$(service_state postgresql)"
  printf '  Service tunnel:  %s\n' "$(service_state cloudflared)"
  printf '  Health:          %s (%s)\n' "$health_state" "$HEALTH_URL"
  printf '  Latest backup:   %s\n' "${latest_regular:-none}"
  printf '  Last pre-deploy: %s\n' "${latest_pre:-none}"
  printf '  Reboot required: %s\n' "$reboot"
  if [ -f "$DEPLOY_STATE" ]; then
    printf '  Last state:\n'
    if command -v node >/dev/null 2>&1; then
      node -e 'try{const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));for(const k of ["timestamp","action","status","release","commit","message"]) if(j[k]) console.log("    "+k+": "+j[k]);}catch{}' "$DEPLOY_STATE"
    fi
  fi
  if command -v systemctl >/dev/null 2>&1; then
    printf '  Timers:\n'
    systemctl list-timers 'shoppinher-*' --no-pager 2>/dev/null | sed 's/^/    /' || true
  fi
}

cmd_doctor() {
  load_config
  local fails=0 warns=0
  pass() { printf '  [PASS] %s\n' "$*"; }
  note() { printf '  [WARN] %s\n' "$*"; warns=$((warns + 1)); }
  fail() { printf '  [FAIL] %s\n' "$*"; fails=$((fails + 1)); }

  log "Shoppinher doctor"
  if [ -f "$OPS_ENV" ]; then pass "ops config present: $OPS_ENV"; else fail "missing $OPS_ENV"; fi
  if [ -f "$APP_ENV" ]; then
    local mode; mode="$(stat -c '%a' "$APP_ENV" 2>/dev/null || echo '')"
    if [ "$mode" = "600" ]; then pass "app env permissions 600"; else note "app env permissions are $mode (expected 600)"; fi
    local key
    for key in DATABASE_URL NEXT_PUBLIC_SITE_URL CRON_SECRET OTP_SECRET; do
      if env_file_has_nonempty "$APP_ENV" "$key"; then pass "$key present"; else fail "$key missing/empty in $APP_ENV"; fi
    done
  else
    fail "missing app env: $APP_ENV"
  fi

  local current previous
  current="$(release_current_id 2>/dev/null || true)"
  previous="$(release_previous_id 2>/dev/null || true)"
  if [ -n "$current" ] && [ -d "$RELEASES_DIR/$current" ]; then
    pass "current release: $current"
  else
    fail "current release symlink missing/broken (${current:-none})"
  fi
  if [ -n "$previous" ]; then
    if [ -d "$RELEASES_DIR/$previous" ]; then pass "previous release: $previous"; else note "previous release symlink is broken"; fi
  else
    note "no previous release recorded yet"
  fi

  if command -v systemctl >/dev/null 2>&1; then
    local unit
    for unit in shoppinher nginx postgresql; do
      if systemctl is-active --quiet "$unit"; then pass "systemd $unit active"; else fail "systemd $unit not active"; fi
    done
    if systemctl is-enabled --quiet shoppinher.service; then pass "shoppinher.service enabled"; else fail "shoppinher.service not enabled"; fi
    for unit in shoppinher-backup.timer shoppinher-backup-verify.timer shoppinher-email.timer shoppinher-expire-unpaid.timer shoppinher-expire-quotes.timer shoppinher-cleanup-otps.timer; do
      if systemctl is-enabled --quiet "$unit" 2>/dev/null; then pass "$unit enabled"; else fail "$unit not enabled"; fi
    done
    if [ "$ENABLE_UPDATE_TIMER" = "1" ]; then
      if systemctl is-enabled --quiet shoppinher-update.timer 2>/dev/null; then pass "shoppinher-update.timer enabled"; else note "ENABLE_UPDATE_TIMER=1 but update timer not enabled"; fi
    else
      if systemctl is-enabled --quiet shoppinher-update.timer 2>/dev/null; then note "optional update timer is enabled (ENABLE_UPDATE_TIMER=0)"; else pass "optional update timer disabled"; fi
    fi
    if systemctl is-active --quiet cloudflared; then pass "cloudflared active"; else note "cloudflared not active (tunnel may still need setup)"; fi
    local sleep_unit sleep_masked=1
    for sleep_unit in sleep.target suspend.target hibernate.target hybrid-sleep.target; do
      if [ "$(systemctl is-enabled "$sleep_unit" 2>/dev/null || true)" != "masked" ]; then sleep_masked=0; fi
    done
    if [ "$sleep_masked" -eq 1 ]; then pass "sleep/suspend/hibernate targets masked"; else fail "sleep/suspend/hibernate targets are not masked (server can sleep and drop the tunnel)"; fi
    if [ -f /etc/systemd/sleep.conf.d/10-shoppinher-no-sleep.conf ] && grep -q '^AllowSuspend=no' /etc/systemd/sleep.conf.d/10-shoppinher-no-sleep.conf 2>/dev/null; then pass "systemd sleep disabled (AllowSuspend=no)"; else fail "systemd sleep config missing/not hardened"; fi
    if [ -f /etc/systemd/logind.conf.d/10-shoppinher-server.conf ] && grep -q '^HandleLidSwitch=ignore' /etc/systemd/logind.conf.d/10-shoppinher-server.conf 2>/dev/null && grep -q '^IdleAction=ignore' /etc/systemd/logind.conf.d/10-shoppinher-server.conf 2>/dev/null; then pass "logind lid/idle sleep disabled"; else fail "logind sleep/lid hardening missing"; fi
    if command -v dconf >/dev/null 2>&1; then
      if [ -f /etc/dconf/profile/user ] && grep -q '^system-db:local' /etc/dconf/profile/user 2>/dev/null && [ -f /etc/dconf/db/local.d/00-shoppinher-no-suspend ] && [ -f /etc/dconf/db/local.d/locks/00-shoppinher-no-suspend ]; then pass "GNOME idle suspend policy installed + locked"; else fail "GNOME idle suspend policy/profile missing"; fi
    else
      pass "GNOME dconf not installed (skipped)"
    fi
    if [ -d /etc/NetworkManager ]; then
      if [ -f /etc/NetworkManager/conf.d/99-shoppinher-wifi-powersave.conf ] && grep -q 'wifi.powersave = 2' /etc/NetworkManager/conf.d/99-shoppinher-wifi-powersave.conf 2>/dev/null; then pass "NetworkManager Wi-Fi power save disabled"; else fail "NetworkManager Wi-Fi power-save config missing"; fi
    else
      pass "NetworkManager not installed (wired/other network; skipped)"
    fi
    if [ -f /etc/systemd/system/cloudflared.service.d/10-shoppinher.conf ] && grep -q '^Restart=always' /etc/systemd/system/cloudflared.service.d/10-shoppinher.conf 2>/dev/null; then pass "cloudflared supervised (Restart=always)"; else fail "cloudflared drop-in missing Restart=always"; fi
  else
    note "systemctl not available; skipped service checks"
  fi

  if command -v curl >/dev/null 2>&1; then
    if health_check_once "$HEALTH_URL" "" ""; then
      pass "health endpoint ok with DB connectivity"
      if [ -n "$current" ] && [ -f "$RELEASES_DIR/$current/release.env" ]; then
        local commit; commit="$(env_file_get "$RELEASES_DIR/$current/release.env" SHOPPINHER_COMMIT 2>/dev/null || true)"
        if [ -n "$commit" ] && health_check_once "$HEALTH_URL" "" "$commit"; then
          pass "health commit matches current release ($commit)"
        else
          note "health payload commit does not match current release (or not reported)"
        fi
      fi
    else
      fail "health endpoint failed (DB connectivity?)"
    fi
    if [ "${CHECK_NGINX_HEALTH:-1}" -eq 1 ]; then
      if health_check_once "$NGINX_HEALTH_URL" "$HEALTH_HOST" ""; then pass "nginx health ok"; else fail "nginx health failed ($NGINX_HEALTH_URL Host: $HEALTH_HOST)"; fi
    fi
  else
    note "curl not available; skipped health checks"
  fi

  if command -v ss >/dev/null 2>&1; then
    local listener
    listener="$(ss -ltn 2>/dev/null | awk 'NR>1 {print $4}' | grep -E ':(80|3000|5432)$' || true)"
    if [ -z "$listener" ]; then
      note "no listeners detected on 80/3000/5432"
    else
      local bad=0
      while IFS= read -r addr; do
        [ -z "$addr" ] && continue
        case "$addr" in
          127.0.0.1:*|*:127.0.0.1:*|\[::1\]:*|::1:*) ;;
          *) bad=1 ;;
        esac
      done <<<"$listener"
      if [ "$bad" -eq 0 ]; then pass "app/nginx/postgres listeners are loopback-only"; else fail "non-loopback listener on 80/3000/5432: $listener"; fi
    fi
  else
    note "ss not available; skipped listener check"
  fi

  if command -v ufw >/dev/null 2>&1; then
    local ufw_status
    ufw_status="$(ufw status verbose 2>/dev/null || true)"
    if printf '%s\n' "$ufw_status" | grep -q 'Status: active'; then
      if printf '%s\n' "$ufw_status" | grep -q 'Default: deny (incoming)'; then pass "ufw active with default deny incoming"; else fail "ufw active but default incoming is not deny"; fi
      if printf '%s\n' "$ufw_status" | grep -Eq 'ALLOW IN.*(80|443|3000|5432)( |$|/)'; then
        note "ufw has public allow rules for a web/app/db port; inspect: sudo ufw status numbered"
      fi
      if printf '%s\n' "$ufw_status" | grep -Eq '^22/tcp[[:space:]]+ALLOW IN[[:space:]]+Anywhere'; then
        fail "ufw allows public SSH (22/tcp from Anywhere)"
      else
        pass "no public SSH allow rule"
      fi
    else
      fail "ufw is not active"
    fi
  else
    note "ufw not installed; skipped firewall check"
  fi

  if [ -f "$SSHD_DROPIN" ]; then
    if grep -Eq '^PasswordAuthentication[[:space:]]+no' "$SSHD_DROPIN"; then pass "SSH password authentication disabled"; else fail "SSH config does not disable password auth"; fi
  else
    note "SSH hardening drop-in not found ($SSHD_DROPIN)"
  fi

  if [ -f /etc/apt/apt.conf.d/20auto-upgrades ]; then pass "unattended-upgrades periodic config present"; else note "unattended-upgrades periodic config missing"; fi

  local latest
  latest="$(latest_backup_file "$BACKUP_DIR" shoppinher 2>/dev/null || true)"
  if [ -n "$latest" ]; then
    local age_h
    age_h="$(( ( $(date +%s) - $(stat -c '%Y' "$latest") ) / 3600 ))"
    if [ "$age_h" -le 13 ]; then pass "latest backup is ${age_h}h old"; else note "latest backup is ${age_h}h old (expected <= 13h)"; fi
  else
    fail "no regular backups found in $BACKUP_DIR"
  fi
  if [ -f "$RESTORE_TEST_LOG" ]; then
    if grep -q $'\tstatus=ok' "$RESTORE_TEST_LOG"; then pass "backup restore-test has passed at least once"; else note "restore-test log has no successful run"; fi
  else
    note "no restore-test log yet"
  fi

  if command -v node >/dev/null 2>&1; then
    local nv major minor
    nv="$(node -v 2>/dev/null || true)"
    major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
    minor="$(node -p 'process.versions.node.split(".")[1]' 2>/dev/null || echo 0)"
    if [ "$major" -gt 22 ] || { [ "$major" -eq 22 ] && [ "$minor" -ge 12 ]; }; then pass "node $nv"; else fail "node $nv is older than 22.12"; fi
    if [ "$major" -eq "$NODE_MAJOR" ]; then pass "node major matches NODE_MAJOR=$NODE_MAJOR"; else note "node major $major differs from NODE_MAJOR=$NODE_MAJOR"; fi
  else
    fail "node is not installed"
  fi

  if [ -f /var/run/reboot-required ]; then note "reboot required (packages: $(tr '\n' ' ' </var/run/reboot-required.pkgs 2>/dev/null || echo 'unknown'))"; else pass "no reboot required"; fi

  local disk_pct
  disk_pct="$(df -P / 2>/dev/null | awk 'NR==2 {gsub("%","",$5); print $5}')"
  if [ -n "$disk_pct" ]; then
    if [ "$disk_pct" -ge 90 ]; then fail "root disk ${disk_pct}% full"; elif [ "$disk_pct" -ge 80 ]; then note "root disk ${disk_pct}% full"; else pass "root disk ${disk_pct}% used"; fi
  fi

  printf '\nDoctor summary: %d fail(s), %d warning(s)\n' "$fails" "$warns"
  [ "$fails" -eq 0 ] || return 1
}

cmd_glassbreak() {
  local email="glassbreak@shoppinher.app"
  local full_name="Glassbreak Owner"
  local branch_code="MAIN"
  local -a positional=()
  while [ $# -gt 0 ]; do
    case "$1" in
      --branch)
        [ $# -ge 2 ] || die "Missing value for --branch"
        branch_code="$2"
        shift 2
        ;;
      -h|--help)
        printf '%s\n' "Usage: sudo shoppinher-ops glassbreak [email] [full name] [--branch <CODE>]"
        return 0
        ;;
      -*) die "Unknown option for glassbreak: $1" ;;
      *)
        positional+=("$1")
        shift
        ;;
    esac
  done
  if [ "${#positional[@]}" -ge 1 ]; then email="${positional[0]}"; fi
  if [ "${#positional[@]}" -ge 2 ]; then full_name="${positional[1]}"; fi
  if [ "${#positional[@]}" -gt 2 ]; then die "Too many arguments for glassbreak"; fi

  require_root
  load_config
  if [ ! -f "$APP_ENV" ]; then
    die "Missing app env file: $APP_ENV (run: sudo shoppinher-ops bootstrap)"
  fi
  if [ ! -d "$CURRENT_LINK" ] || [ ! -f "$CURRENT_LINK/scripts/create-owner.mjs" ]; then
    die "No deployed release found at $CURRENT_LINK (deploy first)"
  fi
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] would create/reset glassbreak owner account: $email ($full_name) on branch $branch_code (all active branches); password generated and printed once"
    return 0
  fi
  command -v node >/dev/null 2>&1 || die "node not found in PATH"
  log "Creating/resetting glassbreak owner account on branch $branch_code (all active branches)"
  (
    cd "$CURRENT_LINK" && \
      SHOPPINHER_APP_ENV="$APP_ENV" node scripts/create-owner.mjs "$email" "$full_name" --branch "$branch_code" --all-branches
  ) || die "Failed to create glassbreak owner account"
  audit_event "glassbreak" "success" "owner account $email (branch $branch_code, all active branches)"
}

cmd_logs() {
  load_config
  local svc="${1:-shoppinher}" lines="${2:-100}"
  [[ "$lines" =~ ^[0-9]+$ ]] || die "lines must be a number"
  case "$svc" in
    deploy) tail -n "$lines" "$DEPLOY_LOG" ;;
    audit) tail -n "$lines" "$AUDIT_LOG" ;;
    restore-test) tail -n "$lines" "$RESTORE_TEST_LOG" ;;
    app|shoppinher) journalctl -u shoppinher -n "$lines" --no-pager ;;
    backup|backup-verify|email|expire-unpaid|expire-quotes|cleanup-otps|update) journalctl -u "shoppinher-$svc" -n "$lines" --no-pager ;;
    nginx|cloudflared|postgresql|postgres|ssh|sshd) journalctl -u "$svc" -n "$lines" --no-pager ;;
    *) die "Unknown log target: $svc (use app|nginx|cloudflared|postgresql|backup|backup-verify|email|expire-unpaid|expire-quotes|cleanup-otps|update|deploy|audit|restore-test)" ;;
  esac
}

cmd_update() {
  NO_REBOOT="${NO_REBOOT:-0}"
  while [ $# -gt 0 ]; do
    case "$1" in
      --no-reboot) NO_REBOOT=1; shift ;;
      -h|--help) printf '%s\n' "Usage: sudo shoppinher-ops update [--no-reboot] [--dry-run]"; return 0 ;;
      *) die "Unknown option for update: $1" ;;
    esac
  done
  require_root
  load_config
  acquire_lock
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y full-upgrade && apt-get -y autoremove"
    log "[dry-run] reboot policy: $UPDATE_REBOOT_POLICY"
    return 0
  fi
  command -v apt-get >/dev/null 2>&1 || die "apt-get not found (this command targets Debian/Ubuntu)"
  export DEBIAN_FRONTEND=noninteractive
  log "==> Updating package lists"
  apt-get update -y || { audit_event update failed "apt-get update"; return 1; }
  log "==> Applying full package updates"
  if ! apt-get -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold full-upgrade; then
    audit_event update failed "apt-get full-upgrade"
    return 1
  fi
  apt-get -y autoremove || true
  local reboot_required=0
  if [ -f /var/run/reboot-required ]; then
    reboot_required=1
    local pkgs=""
    [ -f /var/run/reboot-required.pkgs ] && pkgs="$(tr '\n' ' ' </var/run/reboot-required.pkgs 2>/dev/null || true)"
    log "Reboot required (packages: ${pkgs:-unknown})"
  else
    log "No reboot required"
  fi
  audit_event update success "reboot_required=$reboot_required policy=$UPDATE_REBOOT_POLICY"
  if [ "$reboot_required" -eq 1 ]; then
    if [ "$UPDATE_REBOOT_POLICY" = "auto" ] && [ "$NO_REBOOT" -eq 0 ]; then
      log "UPDATE_REBOOT_POLICY=auto: rebooting now"
      systemctl reboot
    else
      log "Reboot deferred (policy=$UPDATE_REBOOT_POLICY, --no-reboot=$NO_REBOOT). Run: sudo reboot"
    fi
  fi
}

# ---------------------------------------------------------------------------
# Bootstrap helpers
# ---------------------------------------------------------------------------

write_file_if_changed() { # <dest> <mode> <content> [owner]
  local dest="$1" mode="$2" content="$3" owner="${4:-}"
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] write $dest (mode $mode${owner:+ owner $owner})"
    return 0
  fi
  mkdir -p "$(dirname "$dest")"
  local tmp
  tmp="$(mktemp "${dest}.tmp.XXXXXX")"
  printf '%s' "$content" >"$tmp"
  chmod "$mode" "$tmp"
  if [ -n "$owner" ]; then
    chown "$owner" "$tmp" 2>/dev/null || true
  fi
  if [ -f "$dest" ] && cmp -s "$tmp" "$dest"; then
    rm -f "$tmp"
    return 1
  fi
  mv -f "$tmp" "$dest"
  return 0
}

install_file_checked() { # <src> <dest> <mode> [owner] -> returns 0 if changed, 1 if unchanged
  local src="$1" dest="$2" mode="$3" owner="${4:-}"
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] install $src -> $dest (mode $mode${owner:+ owner $owner})"
    return 0
  fi
  mkdir -p "$(dirname "$dest")"
  local tmp
  tmp="$(mktemp "${dest}.tmp.XXXXXX")"
  cp "$src" "$tmp"
  chmod "$mode" "$tmp"
  if [ -n "$owner" ]; then
    chown "$owner" "$tmp" 2>/dev/null || true
  fi
  if [ -f "$dest" ] && cmp -s "$tmp" "$dest"; then
    rm -f "$tmp"
    return 1
  fi
  mv -f "$tmp" "$dest"
  return 0
}

install_ops_binary() {
  local src="${OPS_SOURCE:-${BASH_SOURCE[0]}}"
  local resolved
  resolved="$(readlink -f "$src" 2>/dev/null || printf '%s' "$src")"
  if [ -n "$resolved" ] && [ "$resolved" = "$OPS_BIN" ]; then
    return 0
  fi
  if [ -f "$src" ]; then
    if install_file_checked "$src" "$OPS_BIN" 0755 root:root; then
      log "Installed ops CLI: $OPS_BIN"
    fi
  fi
}

install_system_packages() {
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] apt-get update && install ca-certificates curl gnupg git openssl sudo postgresql postgresql-client nginx unattended-upgrades ufw"
    return 0
  fi
  command -v apt-get >/dev/null 2>&1 || die "This bootstrap targets Debian/Ubuntu (apt-get not found)"
  export DEBIAN_FRONTEND=noninteractive
  log "==> Installing system packages"
  apt-get update -y || return 1
  apt-get install -y --no-install-recommends \
    ca-certificates curl gnupg git openssl sudo \
    openssh-server postgresql postgresql-client nginx unattended-upgrades ufw || return 1
}

ensure_node() {
  local need=1 version major minor
  if command -v node >/dev/null 2>&1; then
    version="$(node -v 2>/dev/null || echo v0.0.0)"
    major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
    minor="$(node -p 'process.versions.node.split(".")[1]' 2>/dev/null || echo 0)"
    if [ "$major" -gt 22 ] || { [ "$major" -eq 22 ] && [ "$minor" -ge 12 ]; }; then
      need=0
    fi
  fi
  if [ "$need" -eq 0 ]; then
    log "Node.js present: $(node -v), npm $(npm -v 2>/dev/null || echo '?')"
    return 0
  fi
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] install Node.js ${NODE_MAJOR}.x via NodeSource"
    return 0
  fi
  log "==> Installing Node.js ${NODE_MAJOR}.x (NodeSource)"
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash - || return 1
  apt-get install -y nodejs || return 1
  command -v node >/dev/null 2>&1 || die "Node.js installation failed"
  log "    node $(node -v), npm $(npm -v)"
}

ensure_cloudflared_bin() {
  if command -v cloudflared >/dev/null 2>&1; then
    return 0
  fi
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] install cloudflared from Cloudflare apt repository"
    return 0
  fi
  log "==> Installing cloudflared"
  install -d -m 0755 /usr/share/keyrings
  curl -fsSL https://pkg.cloudflare.com/cloudflare-public-v2.gpg -o /usr/share/keyrings/cloudflare-public-v2.gpg || return 1
  chmod 0644 /usr/share/keyrings/cloudflare-public-v2.gpg
  printf 'deb [signed-by=/usr/share/keyrings/cloudflare-public-v2.gpg] https://pkg.cloudflare.com/cloudflared any main\n' \
    >/etc/apt/sources.list.d/cloudflared.list
  apt-get update -y || return 1
  apt-get install -y cloudflared || return 1
}

ensure_user_and_dirs() {
  if [ "${DRY_RUN:-0}" -ne 1 ]; then
    if ! getent group "$APP_GROUP" >/dev/null 2>&1; then
      groupadd --system "$APP_GROUP" || true
    fi
    if ! id -u "$APP_USER" >/dev/null 2>&1; then
      useradd --system --home-dir "$APP_ROOT" --shell /usr/sbin/nologin --gid "$APP_GROUP" "$APP_USER" || true
    else
      usermod --shell /usr/sbin/nologin "$APP_USER" || true
    fi
  fi
  run install -d -o root -g root -m 0755 "$APP_ROOT" "$RELEASES_DIR" "$REPO_DIR"
  run install -d -o root -g root -m 0750 "$ETC_DIR" "$LOCK_DIR"
  run install -d -o root -g root -m 0700 "$STATE_DIR" "$BACKUP_DIR" "$DEPLOY_BACKUP_DIR"
  run install -d -o "$APP_USER" -g "$APP_GROUP" -m 0750 "$DATA_DIR" "$FILES_DIR"
}

migrate_legacy_env() {
  if [ ! -f "$APP_ENV" ] && [ -f "$APP_ROOT/.env.local" ]; then
    log "==> Migrating legacy $APP_ROOT/.env.local -> $APP_ENV (secrets preserved, not printed)"
    run install -d -o root -g root -m 0750 "$ETC_DIR"
    run install -m 0600 -o root -g root "$APP_ROOT/.env.local" "$APP_ENV"
    run rm -f "$APP_ROOT/.env.local"
  fi
}

ensure_repo() {
  if [ ! -d "$REPO_DIR/.git" ]; then
    if [ -n "$(ls -A "$REPO_DIR" 2>/dev/null || true)" ]; then
      die "$REPO_DIR exists but is not a git clone; move it away or remove it first"
    fi
    if [ "${DRY_RUN:-0}" -eq 1 ]; then
      log "[dry-run] git clone $REPO_URL -> $REPO_DIR (branch $BRANCH)"
      return 0
    fi
    log "==> Cloning repository into $REPO_DIR"
    run install -d -o root -g root -m 0755 "$(dirname "$REPO_DIR")"
    git clone --branch "$BRANCH" "$REPO_URL" "$REPO_DIR" || return 1
    chown -R root:root "$REPO_DIR" 2>/dev/null || true
    return 0
  fi
  if [ "${NO_PULL:-0}" -eq 1 ]; then
    return 0
  fi
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] git -C $REPO_DIR fetch/checkout/pull origin $BRANCH"
    return 0
  fi
  log "==> Updating repository in $REPO_DIR"
  git -C "$REPO_DIR" fetch --prune origin || return 1
  git -C "$REPO_DIR" checkout "$BRANCH" || return 1
  git -C "$REPO_DIR" pull --ff-only origin "$BRANCH" || return 1
  chown -R root:root "$REPO_DIR" 2>/dev/null || true
}

parse_db_password_from_url() { # <url>
  local url="$1"
  if command -v node >/dev/null 2>&1; then
    node -e 'try{const u=new URL(process.argv[1]);process.stdout.write(decodeURIComponent(u.password||""))}catch{process.exit(1)}' "$url" 2>/dev/null
  else
    return 1
  fi
}

ensure_app_env() {
  local fresh=0
  if [ ! -f "$APP_ENV" ]; then
    fresh=1
    if [ "${DRY_RUN:-0}" -ne 1 ]; then
      run install -d -o root -g root -m 0750 "$ETC_DIR"
      if [ -f "$REPO_DIR/.env.example" ]; then
        install -m 0600 -o root -g root "$REPO_DIR/.env.example" "$APP_ENV"
      else
        : >"$APP_ENV"
        chmod 600 "$APP_ENV"
      fi
    fi
    log "==> Creating $APP_ENV"
  else
    log "==> Keeping existing $APP_ENV (secrets preserved)"
  fi
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] ensure DATABASE_URL, CRON_SECRET, OTP_SECRET, NEXT_PUBLIC_SITE_URL, FILES_DIR in $APP_ENV"
    return 0
  fi
  chmod 600 "$APP_ENV"
  chown root:root "$APP_ENV" 2>/dev/null || true

  local db_url db_pass
  if [ "$fresh" -eq 1 ]; then
    db_pass="$(openssl rand -hex 24)"
    db_url="postgresql://${DB_USER}:${db_pass}@localhost:5432/${DB_NAME}"
    env_file_set "$APP_ENV" DATABASE_URL "$db_url"
    env_file_set "$APP_ENV" NEXT_PUBLIC_SITE_URL "$SITE_URL"
    env_file_set "$APP_ENV" FILES_DIR "$FILES_DIR"
    env_file_set "$APP_ENV" BACKUP_DIR "$BACKUP_DIR"
    log "    generated database password in $APP_ENV"
  else
    db_url="$(env_file_get "$APP_ENV" DATABASE_URL 2>/dev/null || true)"
    if [ -z "$db_url" ]; then
      db_pass="$(openssl rand -hex 24)"
      db_url="postgresql://${DB_USER}:${db_pass}@localhost:5432/${DB_NAME}"
      env_file_set "$APP_ENV" DATABASE_URL "$db_url"
      log "    generated database password in $APP_ENV"
    else
      db_pass="$(parse_db_password_from_url "$db_url" || true)"
      if [ -z "$db_pass" ]; then
        die "Could not parse the database password from DATABASE_URL in $APP_ENV"
      fi
    fi
    if ! env_file_has_nonempty "$APP_ENV" NEXT_PUBLIC_SITE_URL; then
      env_file_set "$APP_ENV" NEXT_PUBLIC_SITE_URL "$SITE_URL"
    fi
    if ! env_file_has_nonempty "$APP_ENV" FILES_DIR; then
      env_file_set "$APP_ENV" FILES_DIR "$FILES_DIR"
    fi
    if ! env_file_has_nonempty "$APP_ENV" BACKUP_DIR; then
      env_file_set "$APP_ENV" BACKUP_DIR "$BACKUP_DIR"
    fi
  fi
  DB_PASSWORD="$db_pass"
  local key
  for key in CRON_SECRET OTP_SECRET; do
    if ! env_file_has_nonempty "$APP_ENV" "$key"; then
      env_file_set "$APP_ENV" "$key" "$(openssl rand -hex 32)"
      log "    generated $key in $APP_ENV (value not printed)"
    fi
  done
  if [ "$fresh" -eq 1 ]; then
    log "    created $APP_ENV with generated database password and cron/OTP secrets"
  fi
}

default_ssh_cidr() {
  if [ -n "${SSH_CONNECTION:-}" ]; then
    local client_ip="${SSH_CONNECTION%% *}"
    if [ -n "$client_ip" ]; then
      printf '%s/32' "$client_ip"
      return 0
    fi
  fi
  printf '192.168.0.0/16'
}

ensure_ops_env() {
  if [ -f "$OPS_ENV" ]; then
    log "==> Keeping existing $OPS_ENV (admin config preserved)"
    if [ "${DRY_RUN:-0}" -ne 1 ]; then
      chmod 0640 "$OPS_ENV" 2>/dev/null || true
      chown root:root "$OPS_ENV" 2>/dev/null || true
    fi
    return 0
  fi
  local cidr tunnel_id
  cidr="${SSH_ALLOWED_CIDRS:-$(default_ssh_cidr)}"
  tunnel_id="${CLOUDFLARE_TUNNEL_ID:-}"
  if [ -z "$tunnel_id" ] && [ -f "$APP_ENV" ]; then
    tunnel_id="$(env_file_get "$APP_ENV" CLOUDFLARE_TUNNEL_ID 2>/dev/null || true)"
  fi
  local content
  content="$(cat <<EOF
# Shoppinher non-secret operational config (root-owned, edit with sudo).
# App secrets live in /etc/shoppinher/app.env (mode 600). Never put secrets here.
APP_USER=${APP_USER}
APP_GROUP=${APP_GROUP}
APP_ROOT=${APP_ROOT}
REPO_URL=${REPO_URL}
BRANCH=${BRANCH}
SITE_URL=${SITE_URL}
DB_NAME=${DB_NAME}
DB_USER=${DB_USER}
DATA_DIR=${DATA_DIR}
FILES_DIR=${FILES_DIR}
BACKUP_DIR=${BACKUP_DIR}
DEPLOY_BACKUP_DIR=${DEPLOY_BACKUP_DIR}
BACKUP_RETENTION_DAYS=7
BACKUP_KEEP_COUNT=14
DEPLOY_BACKUP_RETENTION_DAYS=14
DEPLOY_BACKUP_KEEP_COUNT=5
RELEASES_TO_KEEP=3
BACKUP_GPG_RECIPIENT=${BACKUP_GPG_RECIPIENT}
BACKUP_RCLONE_REMOTE=${BACKUP_RCLONE_REMOTE}
NODE_MAJOR=${NODE_MAJOR}
SSH_ALLOWED_CIDRS=${cidr}
SSH_KEY_ONLY=1
ENABLE_UFW=1
ENABLE_UPDATE_TIMER=0
UPDATE_REBOOT_POLICY=never
CLOUDFLARE_TUNNEL_ID=${tunnel_id}
EOF
)"
  if write_file_if_changed "$OPS_ENV" 0640 "$content" root:root; then
    log "==> Created $OPS_ENV"
  fi
  SSH_ALLOWED_CIDRS="$cidr"
  CLOUDFLARE_TUNNEL_ID="$tunnel_id"
}

ensure_postgres() {
  log "==> Configuring PostgreSQL"
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] ensure role $DB_USER and database $DB_NAME exist (password synced from app.env)"
    return 0
  fi
  run systemctl enable --now postgresql
  [ -n "${DB_PASSWORD:-}" ] || die "Internal error: DB password not loaded from $APP_ENV"
  [[ "$DB_NAME" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || die "Invalid DB_NAME: $DB_NAME"
  [[ "$DB_USER" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || die "Invalid DB_USER: $DB_USER"
  local pass_sql="${DB_PASSWORD//\'/\'\'}"
  run_as_postgres psql -q -v ON_ERROR_STOP=1 <<SQL || return 1
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', '${DB_USER}', '${pass_sql}')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${DB_USER}')\gexec
SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L', '${DB_USER}', '${pass_sql}')\gexec
SQL
  if ! run_as_postgres psql -q -tA -c "SELECT 1 FROM pg_database WHERE datname = '${DB_NAME}'" | grep -q 1; then
    run_as_postgres createdb --owner="$DB_USER" "$DB_NAME" || return 1
  else
    run_as_postgres psql -q -v ON_ERROR_STOP=1 -c "ALTER DATABASE \"${DB_NAME}\" OWNER TO \"${DB_USER}\";" || return 1
  fi
}

sync_nginx() {
  local src="$REPO_DIR/deploy/nginx/shoppinher.app.conf"
  [ -f "$src" ] || { warn "Nginx template missing: $src"; return 0; }
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] install $src -> $NGINX_AVAILABLE; remove default site; enable/restart nginx"
    return 0
  fi
  local changed=0
  if install_file_checked "$src" "$NGINX_AVAILABLE" 0644 root:root; then changed=1; fi
  if [ "${BOOTSTRAP_LAN:-0}" -eq 1 ]; then
    local lan_ip="${LAN_IP:-$(hostname -I 2>/dev/null | awk '{print $1}')}"
    [ -n "$lan_ip" ] || die "Could not detect LAN IP for --lan; set LAN_IP=<address>"
    if ! grep -q "listen ${lan_ip}:80;" "$NGINX_AVAILABLE"; then
      sed -i "s|^[[:space:]]*listen 127.0.0.1:80;|    listen 127.0.0.1:80;\n    listen ${lan_ip}:80;|" "$NGINX_AVAILABLE"
      changed=1
      log "    LAN listener enabled on ${lan_ip}:80 (temporary local testing)"
    fi
  fi
  ln -sfn "$NGINX_AVAILABLE" "$NGINX_ENABLED"
  rm -f /etc/nginx/sites-enabled/default
  nginx -t || return 1
  systemctl enable nginx || return 1
  if [ "$changed" -eq 1 ] || ! systemctl is-active --quiet nginx; then
    systemctl restart nginx || return 1
  else
    systemctl reload nginx 2>/dev/null || true
  fi
}

configure_server_power_hardening() {
  log "==> Hardening server against sleep/suspend and Wi-Fi power save"
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] mask sleep.target suspend.target hibernate.target hybrid-sleep.target"
    log "[dry-run] write /etc/systemd/sleep.conf.d/10-shoppinher-no-sleep.conf and /etc/systemd/logind.conf.d/10-shoppinher-server.conf"
    log "[dry-run] write GNOME dconf system policy (idle suspend off + locks) and NetworkManager Wi-Fi powersave off"
    return 0
  fi

  # A production server must never suspend/hibernate. GNOME on Debian desktops
  # auto-suspends after 15 minutes idle by default; masking sleep targets and
  # disabling logind sleep makes that request fail safely.
  systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target >/dev/null 2>&1 || return 1
  install -d -m 0755 /etc/systemd/sleep.conf.d
  write_file_if_changed /etc/systemd/sleep.conf.d/10-shoppinher-no-sleep.conf 0644 "$(printf '[Sleep]\nAllowSuspend=no\nAllowHibernation=no\nAllowSuspendThenHibernate=no\nAllowHybridSleep=no\n')" root:root || true

  install -d -m 0755 /etc/systemd/logind.conf.d
  write_file_if_changed /etc/systemd/logind.conf.d/10-shoppinher-server.conf 0644 "$(printf '[Login]\nHandleLidSwitch=ignore\nHandleLidSwitchExternalPower=ignore\nHandleLidSwitchDocked=ignore\nHandleSuspendKey=ignore\nHandleHibernateKey=ignore\nHandlePowerKey=ignore\nIdleAction=ignore\n')" root:root || true

  # GNOME Settings Daemon reads system dconf defaults; the dconf profile must
  # include system-db:local (Debian omits /etc/dconf/profile/user unless set)
  # and locks prevent a desktop session from re-enabling idle suspend/dim.
  if command -v dconf >/dev/null 2>&1; then
    if [ ! -f /etc/dconf/profile/user ]; then
      write_file_if_changed /etc/dconf/profile/user 0644 "$(printf 'user-db:user\nsystem-db:local\n')" root:root || true
    elif ! grep -q '^system-db:local' /etc/dconf/profile/user 2>/dev/null; then
      write_file_if_changed /etc/dconf/profile/user 0644 "$(printf '%s\nsystem-db:local\n' "$(cat /etc/dconf/profile/user)")" root:root || true
    fi
    install -d -m 0755 /etc/dconf/db/local.d /etc/dconf/db/local.d/locks
    write_file_if_changed /etc/dconf/db/local.d/00-shoppinher-no-suspend 0644 "$(printf "[org/gnome/settings-daemon/plugins/power]\nsleep-inactive-ac-timeout=0\nsleep-inactive-ac-type='nothing'\nsleep-inactive-battery-timeout=0\nsleep-inactive-battery-type='nothing'\nidle-dim=false\n")" root:root || true
    write_file_if_changed /etc/dconf/db/local.d/locks/00-shoppinher-no-suspend 0644 "$(printf "/org/gnome/settings-daemon/plugins/power/sleep-inactive-ac-timeout\n/org/gnome/settings-daemon/plugins/power/sleep-inactive-ac-type\n/org/gnome/settings-daemon/plugins/power/sleep-inactive-battery-timeout\n/org/gnome/settings-daemon/plugins/power/sleep-inactive-battery-type\n/org/gnome/settings-daemon/plugins/power/idle-dim\n")" root:root || true
    dconf update >/dev/null 2>&1 || warn "dconf update failed; GNOME idle suspend policy not refreshed"
  fi

  # Servers on Wi-Fi must not let NetworkManager power-save the radio.
  if [ -d /etc/NetworkManager ]; then
    install -d -m 0755 /etc/NetworkManager/conf.d
    write_file_if_changed /etc/NetworkManager/conf.d/99-shoppinher-wifi-powersave.conf 0644 "$(printf '[connection]\nwifi.powersave = 2\n')" root:root || true
    if command -v nmcli >/dev/null 2>&1 && systemctl is-active --quiet NetworkManager; then
      nmcli general reload >/dev/null 2>&1 || warn "nmcli general reload failed; Wi-Fi power-save config applies at next NetworkManager restart"
      while IFS=: read -r conn_name conn_type; do
        [ "$conn_type" = "802-11-wireless" ] || continue
        nmcli connection modify "$conn_name" 802-11-wireless.powersave 2 >/dev/null 2>&1 || true
      done < <(nmcli -t -f NAME,TYPE connection show 2>/dev/null || true)
      for dev_path in /sys/class/net/*; do
        [ -d "$dev_path/wireless" ] || continue
        dev_name="$(basename "$dev_path")"
        nmcli device reapply "$dev_name" >/dev/null 2>&1 || true
        if command -v iwconfig >/dev/null 2>&1; then
          iwconfig "$dev_name" power off >/dev/null 2>&1 || true
        fi
      done
    fi
  fi

  if systemctl is-active --quiet systemd-logind; then
    systemctl reload systemd-logind >/dev/null 2>&1 || warn "systemd-logind reload failed; lid/idle policy applies at next logind restart (sleep targets are already masked)"
  fi
  log "    sleep/suspend masked; logind, GNOME idle and Wi-Fi power-save hardened"
}

install_systemd_units() {
  log "==> Installing systemd units and ops CLI"
  local unit name changed=0
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] install deploy/systemd/* to $SYSTEMD_DIR; install ops CLI $OPS_BIN; remove legacy deploy sudoers; enable units/timers"
    return 0
  fi
  [ -d "$REPO_DIR/deploy/systemd" ] || die "Missing systemd templates: $REPO_DIR/deploy/systemd"
  if [ -d "$CURRENT_LINK/.next" ]; then
    ensure_release_cache_dirs "$CURRENT_LINK" || true
  fi
  for unit in "$REPO_DIR"/deploy/systemd/*; do
    [ -f "$unit" ] || continue
    name="$(basename "$unit")"
    if install_file_checked "$unit" "$SYSTEMD_DIR/$name" 0644 root:root; then changed=1; fi
  done
  install_ops_binary
  # Slow VM/network links can need more than the package's 15s notify timeout
  # for cloudflared. Keep the tunnel supervised even after clean exits/power or
  # link flaps (Restart=always + no start-limit lockout) and boot after network.
  run install -d -m 0755 "$SYSTEMD_DIR/cloudflared.service.d"
  write_file_if_changed "$SYSTEMD_DIR/cloudflared.service.d/10-shoppinher.conf" 0644 "$(printf '[Unit]\nStartLimitIntervalSec=0\n\n[Service]\nTimeoutStartSec=120\nRestart=always\nRestartSec=5s\n')" root:root || true
  # The old layout gave the runtime user passwordless restart; new deploy runs as root.
  if [ -f /etc/sudoers.d/shoppinher-deploy ]; then
    rm -f /etc/sudoers.d/shoppinher-deploy
  fi
  systemctl daemon-reload || return 1
  systemctl enable postgresql nginx shoppinher.service || return 1
  systemctl enable --now shoppinher-email.timer shoppinher-expire-unpaid.timer shoppinher-expire-quotes.timer shoppinher-cleanup-otps.timer || return 1
  if [ "${ENABLE_UPDATE_TIMER:-0}" = "1" ]; then
    systemctl enable --now shoppinher-update.timer || true
  else
    systemctl disable --now shoppinher-update.timer 2>/dev/null || true
  fi
  if [ "$changed" -eq 1 ]; then
    log "    installed/updated systemd unit templates"
  fi
  if [ "$ENABLE_UPDATE_TIMER" != "1" ]; then
    log "    optional update timer left disabled (set ENABLE_UPDATE_TIMER=1 in $OPS_ENV to opt in)"
  fi
}

enable_backup_timers() {
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] systemctl enable --now shoppinher-backup.timer shoppinher-backup-verify.timer"
    return 0
  fi
  systemctl enable --now shoppinher-backup.timer shoppinher-backup-verify.timer || return 1
}

configure_ssh_key_only() {
  # A fresh VM may not have openssh-server yet; the tunnel SSH ingress needs sshd.
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] systemctl enable --now ssh"
  elif command -v sshd >/dev/null 2>&1 || systemctl cat ssh.service >/dev/null 2>&1; then
    systemctl enable --now ssh 2>/dev/null || systemctl enable --now sshd 2>/dev/null || true
  fi
  if [ "${SSH_KEY_ONLY:-1}" != "1" ]; then
    log "==> Skipping SSH key-only hardening (SSH_KEY_ONLY != 1)"
    return 0
  fi
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] write $SSHD_DROPIN (PasswordAuthentication no, PubkeyAuthentication yes)"
    return 0
  fi
  # Avoid locking out an operator who has not installed a key yet.
  local keys=""
  keys="$(find /root /home -maxdepth 4 -type f -path '*/.ssh/authorized_keys' -size +0c 2>/dev/null | head -n 1 || true)"
  if [ -z "$keys" ]; then
    warn "No non-empty authorized_keys found under /root or /home; leaving password authentication unchanged until an SSH key is installed"
    return 0
  fi
  local content
  content="$(cat <<'EOF'
# Managed by shoppinher-ops bootstrap (docs/DEPLOYMENT.md)
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
AuthenticationMethods publickey
EOF
)"
  local changed=0
  if write_file_if_changed "$SSHD_DROPIN" 0644 "$content" root:root; then changed=1; fi
  if [ -f /etc/ssh/sshd_config ] && ! grep -Eq '^[[:space:]]*Include[[:space:]]+/etc/ssh/sshd_config\.d/\*\.conf' /etc/ssh/sshd_config; then
    printf '\nInclude /etc/ssh/sshd_config.d/*.conf\n' >>/etc/ssh/sshd_config
    changed=1
  fi
  if command -v sshd >/dev/null 2>&1; then
    sshd -t || { warn "sshd config test failed; not reloading SSH"; return 1; }
  fi
  if [ "$changed" -eq 1 ]; then
    if systemctl is-active --quiet ssh 2>/dev/null; then systemctl reload ssh; elif systemctl is-active --quiet sshd 2>/dev/null; then systemctl reload sshd; fi
  fi
}

configure_unattended_upgrades() {
  log "==> Configuring unattended-upgrades (security updates only)"
  local auto content
  auto="$(cat <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Download-Upgradeable-Packages "1";
APT::Periodic::AutocleanInterval "7";
APT::Periodic::Unattended-Upgrade "1";
EOF
)"
  content="$(cat <<'EOF'
// Managed by shoppinher-ops bootstrap: security updates only; reboot is reported/controlled separately.
Unattended-Upgrade::Allowed-Origins {
  "origin=Debian,codename=${distro_codename},label=Debian-Security";
  "origin=Debian,codename=${distro_codename}-security,label=Debian-Security";
};
Unattended-Upgrade::Automatic-Reboot "false";
Unattended-Upgrade::Remove-Unused-Dependencies "false";
EOF
)"
  write_file_if_changed /etc/apt/apt.conf.d/20auto-upgrades 0644 "$auto" root:root || true
  write_file_if_changed /etc/apt/apt.conf.d/52shoppinher-security-upgrades 0644 "$content" root:root || true
  run systemctl enable --now unattended-upgrades 2>/dev/null || true
}

configure_ufw() {
  if [ "${ENABLE_UFW:-1}" != "1" ]; then
    log "==> Skipping ufw firewall configuration (ENABLE_UFW != 1)"
    return 0
  fi
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] ufw default deny incoming; allow loopback + SSH from $SSH_ALLOWED_CIDRS; enable ufw"
    return 0
  fi
  command -v ufw >/dev/null 2>&1 || { warn "ufw is not installed; skipping firewall setup"; return 0; }
  log "==> Configuring firewall (default-deny inbound; SSH from trusted LAN/loopback only)"
  ufw --force reset >/dev/null || return 1
  ufw default deny incoming || return 1
  ufw default allow outgoing || return 1
  ufw allow in on lo >/dev/null || true
  ufw allow from 127.0.0.1 to any port 22 proto tcp comment 'SSH via cloudflared loopback' >/dev/null || true
  local cidrs="${SSH_ALLOWED_CIDRS:-$(default_ssh_cidr)}" cidr
  cidrs="${cidrs//,/ }"
  for cidr in $cidrs; do
    [ -n "$cidr" ] || continue
    if [[ ! "$cidr" =~ ^[0-9a-fA-F:.]+(/[0-9]{1,3})?$ ]]; then
      warn "Skipping invalid SSH_ALLOWED_CIDRS entry: $cidr"
      continue
    fi
    ufw allow from "$cidr" to any port 22 proto tcp comment 'SSH trusted LAN' >/dev/null || true
  done
  ufw --force enable >/dev/null || return 1
  ufw status verbose | sed 's/^/    /'
}

configure_cloudflare_tunnel() {
  local template="$REPO_DIR/deploy/cloudflared/config.yml"
  [ -f "$template" ] || { warn "Cloudflare template missing: $template"; return 0; }
  local tunnel_id="${CLOUDFLARE_TUNNEL_ID:-}"
  if [ -z "$tunnel_id" ] && [ -f "$OPS_ENV" ]; then
    tunnel_id="$(env_file_get "$OPS_ENV" CLOUDFLARE_TUNNEL_ID 2>/dev/null || true)"
  fi
  if [ -z "$tunnel_id" ] && [ -f "$APP_ENV" ]; then
    tunnel_id="$(env_file_get "$APP_ENV" CLOUDFLARE_TUNNEL_ID 2>/dev/null || true)"
  fi
  if [ -z "$tunnel_id" ]; then
    log "Cloudflare Tunnel not configured yet (CLOUDFLARE_TUNNEL_ID empty); skipping"
    return 0
  fi
  if ! printf '%s' "$tunnel_id" | grep -Eq '^[A-Za-z0-9-]+$'; then
    err "Invalid Cloudflare tunnel id"
    return 1
  fi
  if [ "${DRY_RUN:-0}" -eq 1 ]; then
    log "[dry-run] render $CLOUDFLARED_CONFIG for tunnel $tunnel_id and enable cloudflared"
    return 0
  fi
  command -v cloudflared >/dev/null 2>&1 || { err "cloudflared is not installed"; return 1; }
  install -d -m 0755 "$CLOUDFLARED_DIR"
  local cred_dest="$CLOUDFLARED_DIR/${tunnel_id}.json" cred_src="${CLOUDFLARE_TUNNEL_CREDENTIALS:-}"
  if [ -z "$cred_src" ]; then
    local cand
    for cand in "/etc/cloudflared/${tunnel_id}.json" "/home/${SUDO_USER:-none}/.cloudflared/${tunnel_id}.json" "/home/shoppinher/.cloudflared/${tunnel_id}.json" "/root/.cloudflared/${tunnel_id}.json"; do
      if [ -f "$cand" ] && [ "$cand" != "$cred_dest" ]; then cred_src="$cand"; break; fi
    done
  fi
  local creds_changed=0
  if [ -n "$cred_src" ]; then
    [ -f "$cred_src" ] || { err "Tunnel credentials file not found: $cred_src"; return 1; }
    if ! cmp -s "$cred_src" "$cred_dest" 2>/dev/null; then
      install -m 0600 -o root -g root "$cred_src" "$cred_dest"
      creds_changed=1
    fi
  elif [ ! -f "$cred_dest" ]; then
    err "Tunnel credentials not found for $tunnel_id (expected $cred_dest)"
    return 1
  fi
  chown root:root "$cred_dest" 2>/dev/null || true
  chmod 0600 "$cred_dest"
  local rendered
  rendered="$(sed "s|<TUNNEL-ID>|${tunnel_id}|g" "$template")"
  local config_changed=0
  if write_file_if_changed "$CLOUDFLARED_CONFIG" 0644 "$rendered" root:root; then config_changed=1; fi
  chown root:root "$CLOUDFLARED_CONFIG" 2>/dev/null || true
  chmod 0644 "$CLOUDFLARED_CONFIG"
  cloudflared tunnel --config "$CLOUDFLARED_CONFIG" ingress validate || return 1
  if ! systemctl cat cloudflared.service >/dev/null 2>&1; then
    cloudflared service install || return 1
  fi
  systemctl enable cloudflared || return 1
  if [ "$config_changed" -eq 1 ] || [ "$creds_changed" -eq 1 ] || ! systemctl is-active --quiet cloudflared; then
    systemctl daemon-reload || true
    # Do not let the 15s default notify timeout abort a slow-network tunnel start.
    if ! systemctl restart cloudflared; then
      err "cloudflared restart failed; inspect: journalctl -u cloudflared -n 100 --no-pager"
      return 1
    fi
  fi
  # Persist the tunnel id in non-secret ops.env for future runs.
  if [ -f "$OPS_ENV" ]; then
    local saved_tunnel_id
    saved_tunnel_id="$(env_file_get "$OPS_ENV" CLOUDFLARE_TUNNEL_ID 2>/dev/null || true)"
    if [ "$saved_tunnel_id" != "$tunnel_id" ]; then
      env_file_set "$OPS_ENV" CLOUDFLARE_TUNNEL_ID "$tunnel_id"
    fi
  fi
  if ! systemctl is-active --quiet cloudflared; then
    err "cloudflared is not active; inspect: journalctl -u cloudflared -n 100 --no-pager"
    return 1
  fi
  log "Cloudflare Tunnel configured (tunnel $tunnel_id)"
}

print_bootstrap_next_steps() {
  local tunnel_id="${CLOUDFLARE_TUNNEL_ID:-}"
  if [ -z "$tunnel_id" ] && [ -f "$OPS_ENV" ]; then
    tunnel_id="$(env_file_get "$OPS_ENV" CLOUDFLARE_TUNNEL_ID 2>/dev/null || true)"
  fi
  cat <<EOF

Bootstrap complete. Remaining manual steps:
  1. Cloudflare Tunnel + DNS (if not configured yet):
       cloudflared tunnel login
       cloudflared tunnel create shoppinher
       cloudflared tunnel route dns shoppinher shoppinher.app
       cloudflared tunnel route dns shoppinher www.shoppinher.app
       cloudflared tunnel route dns shoppinher rider.shoppinher.app
       cloudflared tunnel route dns shoppinher tracker.shoppinher.app
       cloudflared tunnel route dns shoppinher ssh.shoppinher.app
     Then set CLOUDFLARE_TUNNEL_ID in /etc/shoppinher/ops.env (or run
       sudo bash scripts/cloudflare-tunnel.sh --tunnel-id <UUID> --credentials <path>)
     and verify https://shoppinher.app/api/health, rider.*, tracker.*.
  2. Cloudflare Access SSH (recommended remote admin path):
       Protect ssh.shoppinher.app with an Access application/policy for the owner.
       Connect with: cloudflared access ssh --hostname ssh.shoppinher.app
       (or ssh -o ProxyCommand="cloudflared access ssh --hostname %h" <user>@ssh.shoppinher.app)
       No public port 22/80/443/5432/3000 is opened in ufw.
  3. Review SSH allowlist in /etc/shoppinher/ops.env (SSH_ALLOWED_CIDRS) and rerun
       sudo shoppinher-ops bootstrap --no-deploy --no-backup
     if your trusted LAN subnet differs.
  4. Create or reset the glassbreak owner account (prints a generated password once):
       sudo shoppinher-ops glassbreak
     Optional custom identity: sudo shoppinher-ops glassbreak <email> "<Full Name>" [--branch MAIN]
  5. SMTP (I-02): set SMTP_USER/SMTP_PASS in /etc/shoppinher/app.env
       sudoedit /etc/shoppinher/app.env
       sudo systemctl restart shoppinher
     and confirm /api/cron/email sends queued mail.
  6. Optional weekly full package updates:
       set ENABLE_UPDATE_TIMER=1 and UPDATE_REBOOT_POLICY=never|auto in /etc/shoppinher/ops.env,
       then rerun: sudo shoppinher-ops bootstrap --no-deploy --no-backup
       (or run manually: sudo shoppinher-ops update).
  7. Verify: sudo shoppinher-ops status && sudo shoppinher-ops doctor
     Daily/emergency commands are in docs/OPERATIONS.md.
EOF
}

cmd_bootstrap() {
  local no_deploy=0 no_backup=0 lan=0 cloudflare_only=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --no-deploy) no_deploy=1; shift ;;
      --no-backup) no_backup=1; shift ;;
      --lan) lan=1; shift ;;
      --no-pull) NO_PULL=1; shift ;;
      --cloudflare-only) cloudflare_only=1; shift ;;
      -h|--help) printf '%s\n' "Usage: sudo shoppinher-ops bootstrap [--no-deploy] [--no-backup] [--lan] [--no-pull] [--cloudflare-only] [--dry-run]"; return 0 ;;
      *) die "Unknown option for bootstrap: $1" ;;
    esac
  done
  BOOTSTRAP_CLOUDFLARE_ONLY="$cloudflare_only"
  BOOTSTRAP_NO_DEPLOY="$no_deploy"
  BOOTSTRAP_NO_BACKUP="$no_backup"
  BOOTSTRAP_LAN="$lan"
  require_root
  load_config

  if [ "$BOOTSTRAP_CLOUDFLARE_ONLY" -eq 1 ]; then
    ensure_cloudflared_bin || return 1
    acquire_lock
    ensure_ops_env
    configure_cloudflare_tunnel || return 1
    return 0
  fi

  acquire_lock
  log "==> Bootstrap starting"

  install_system_packages || die "System package installation failed"
  ensure_node || die "Node.js setup failed"
  ensure_cloudflared_bin || warn "cloudflared installation failed (tunnel setup will need it later)"
  migrate_legacy_env
  ensure_user_and_dirs
  ensure_repo || die "Repository setup failed"
  ensure_app_env || die "App env setup failed"
  ensure_ops_env
  ensure_postgres || die "PostgreSQL setup failed"
  sync_nginx || die "Nginx setup failed"
  install_systemd_units || die "systemd setup failed"
  configure_server_power_hardening || die "Server power/sleep hardening failed"
  configure_ssh_key_only || warn "SSH hardening failed"
  configure_unattended_upgrades
  configure_ufw || die "Firewall setup failed"
  configure_cloudflare_tunnel || warn "Cloudflare Tunnel setup failed"

  if [ "$BOOTSTRAP_NO_DEPLOY" -ne 1 ]; then
    log "==> Running deploy"
    if [ "${DRY_RUN:-0}" -eq 1 ] && [ ! -f "$APP_ENV" ]; then
      log "[dry-run] first deploy would run after app.env/database setup"
    else
      NO_PULL=1 cmd_deploy || die "First deploy failed"
    fi
  else
    log "Skipping deploy (--no-deploy)"
  fi

  if [ "$BOOTSTRAP_NO_BACKUP" -ne 1 ]; then
    log "==> Running first backup"
    if [ "${DRY_RUN:-0}" -eq 1 ] && [ ! -f "$APP_ENV" ]; then
      log "[dry-run] first backup + restore-test would run after deploy"
    else
      backup_now regular || die "First backup failed"
      log "==> Verifying first backup (scratch restore test)"
      cmd_restore_test || warn "Backup restore test failed (run: sudo shoppinher-ops doctor)"
    fi
  else
    log "Skipping first backup (--no-backup)"
  fi
  enable_backup_timers || warn "Could not enable backup timers"

  if [ "${DRY_RUN:-0}" -eq 0 ]; then
    log "==> Running status check"
    cmd_status || true
  fi
  print_bootstrap_next_steps
}

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

usage() {
  awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 && !/^#/ { exit }' "$0"
}

ops_main() {
  set -euo pipefail
  COMMAND=""
  DRY_RUN=0
  CONFIRM=0
  local -a filtered=()
  local arg
  for arg in "$@"; do
    case "$arg" in
      --dry-run) DRY_RUN=1 ;;
      --confirm) CONFIRM=1 ;;
      *) filtered+=("$arg") ;;
    esac
  done
  set -- "${filtered[@]}"
  [ $# -ge 1 ] || { usage; exit 0; }
  COMMAND="$1"
  shift
  trap 'release_lock' EXIT INT TERM
  case "$COMMAND" in
    bootstrap) cmd_bootstrap "$@" ;;
    deploy) cmd_deploy "$@" ;;
    rollback) cmd_rollback "$@" ;;
    backup) cmd_backup "$@" ;;
    backups) cmd_backups_list "$@" ;;
    restore) cmd_restore "$@" ;;
    restore-test) cmd_restore_test "$@" ;;
    status) cmd_status "$@" ;;
    doctor) cmd_doctor "$@" ;;
    glassbreak) cmd_glassbreak "$@" ;;
    update) cmd_update "$@" ;;
    logs) cmd_logs "$@" ;;
    -h|--help|help) usage ;;
    *) die "Unknown command: $COMMAND (use: shoppinher-ops --help)" ;;
  esac
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  ops_main "$@"
fi
