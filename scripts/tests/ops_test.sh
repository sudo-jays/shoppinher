#!/usr/bin/env bash
# Lightweight tests for scripts/ops.sh and deployment templates.
# Uses temp dirs, fake configs and stub binaries only — never touches systemd,
# PostgreSQL or the live application.
set -euo pipefail

# Native symlinks are required for release/current/previous tests on MSYS Git Bash.
if [ "${OSTYPE:-}" = "msys" ] || [ "${OSTYPE:-}" = "cygwin" ]; then
  if [[ "${MSYS:-}" != *"winsymlinks:nativestrict"* ]]; then
    export MSYS="winsymlinks:nativestrict"
    exec bash "$0" "$@"
  fi
fi

TESTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$TESTS_DIR/../.." && pwd)"
OPS_SCRIPT="$REPO_ROOT/scripts/ops.sh"

# shellcheck source=../ops.sh
source "$OPS_SCRIPT"

PASSED=0
FAILED=0

assert_eq() { # <expected> <actual> <message>
  if [ "$1" != "$2" ]; then
    echo "    FAIL: ${3:-expected '$1' got '$2'}" >&2
    return 1
  fi
}
assert_contains() { # <haystack> <needle> <message>
  case "$1" in
    *"$2"*) return 0 ;;
    *) echo "    FAIL: ${3:-missing '$2'}" >&2; return 1 ;;
  esac
}
assert_file_exists() { [ -e "$1" ] || { echo "    FAIL: expected file $1" >&2; return 1; }; }
assert_file_missing() { [ ! -e "$1" ] || { echo "    FAIL: expected no file $1" >&2; return 1; }; }

new_tmp() {
  TEST_TMP="$(mktemp -d)"
  trap 'rm -rf "$TEST_TMP"' EXIT
}

write_fake_config() { # <tmp> [extra ops.env lines]
  local tmp="$1" extra="${2:-}" lang=""
  mkdir -p "$tmp/etc" "$tmp/opt" "$tmp/data/files" "$tmp/backups/pre-deploy" "$tmp/run" "$tmp/state" "$tmp/bin"
  cat >"$tmp/etc/ops.env" <<EOF
APP_ROOT=$tmp/opt
REPO_DIR=$tmp/opt/repo
RELEASES_DIR=$tmp/opt/releases
CURRENT_LINK=$tmp/opt/current
PREVIOUS_LINK=$tmp/opt/previous
STATE_DIR=$tmp/state
DATA_DIR=$tmp/data
FILES_DIR=$tmp/data/files
BACKUP_DIR=$tmp/backups
DEPLOY_BACKUP_DIR=$tmp/backups/pre-deploy
LOCK_DIR=$tmp/run
OPS_ENV=$tmp/etc/ops.env
APP_ENV=$tmp/etc/app.env
HEALTH_URL=http://127.0.0.1:3000/api/health
CHECK_NGINX_HEALTH=0
HEALTH_RETRIES=1
HEALTH_INTERVAL=0
SSH_ALLOWED_CIDRS=192.168.50.0/24
BACKUP_RETENTION_DAYS=7
BACKUP_KEEP_COUNT=14
DEPLOY_BACKUP_RETENTION_DAYS=14
DEPLOY_BACKUP_KEEP_COUNT=5
$extra
EOF
  cat >"$tmp/etc/app.env" <<EOF
DATABASE_URL=postgresql://shoppinher:testpass@localhost:5432/shoppinher
NEXT_PUBLIC_SITE_URL=https://shoppinher.app
FILES_DIR=$tmp/data/files
CRON_SECRET=test-cron
OTP_SECRET=test-otp
SMTP_FROM="Shoppinher <shop@example.com>"
EOF
  chmod 600 "$tmp/etc/app.env"
}

install_fake_bin() { # <tmp>
  local bin="$1/bin"
  cat >"$bin/pg_dump" <<'EOF'
#!/usr/bin/env bash
file=""
for arg in "$@"; do
  case "$arg" in --file=*) file="${arg#*=}" ;; esac
done
[ -n "$file" ] || exit 2
printf 'fake-custom-dump\n' >"$file"
[ "${STUB_DUMP_FAIL:-0}" = "1" ] && exit 1
exit 0
EOF
  cat >"$bin/pg_restore" <<'EOF'
#!/usr/bin/env bash
if [ "${1:-}" = "--list" ]; then
  [ "${STUB_VERIFY_FAIL:-0}" = "1" ] && exit 1
  echo "fake-toc"
  exit 0
fi
exit 0
EOF
  cat >"$bin/systemctl" <<'EOF'
#!/usr/bin/env bash
case "${1:-}" in
  is-active) exit 0 ;;
  *) exit 0 ;;
esac
EOF
  cat >"$bin/curl" <<'EOF'
#!/usr/bin/env bash
printf '{"status":"ok","db":"ok","commit":"%s","release":"r","version":"0.1.0","node":"v22.24.0"}' "${STUB_HEALTH_COMMIT:-}"
EOF
  cat >"$bin/journalctl" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
  chmod +x "$bin"/*
}

# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

test_bash_syntax() {
  local file
  for file in "$REPO_ROOT"/scripts/*.sh "$REPO_ROOT"/scripts/tests/*.sh; do
    [ -f "$file" ] || continue
    bash -n "$file" || { echo "    FAIL: bash -n $file" >&2; return 1; }
  done
}

test_config_loading_and_env_parser() {
  new_tmp
  write_fake_config "$TEST_TMP" "CUSTOM_VALUE='hello world'
A_BOOL=1"
  OPS_ENV="$TEST_TMP/etc/ops.env"
  load_config
  assert_eq "$TEST_TMP/opt" "$APP_ROOT" "APP_ROOT loaded from ops.env"
  assert_eq "$TEST_TMP/opt/releases" "$RELEASES_DIR" "derived RELEASES_DIR"
  assert_eq "$TEST_TMP/backups" "$BACKUP_DIR" "BACKUP_DIR loaded"
  assert_eq "7" "$BACKUP_RETENTION_DAYS" "retention days"
  assert_eq "14" "$BACKUP_KEEP_COUNT" "retention keep count"
  assert_eq "192.168.50.0/24" "$SSH_ALLOWED_CIDRS" "SSH CIDR"
  assert_eq "shoppinher.app" "$HEALTH_HOST" "default health host"
  assert_eq "http://127.0.0.1:80/api/health" "$NGINX_HEALTH_URL" "default nginx health url"
  assert_eq "hello world" "$CUSTOM_VALUE" "quoted custom value"
  assert_eq "1" "$A_BOOL" "boolean value"

  # Environment override keeps precedence over ops.env
  ( APP_ROOT="$TEST_TMP/override"; OPS_ENV="$TEST_TMP/etc/ops.env"; load_config; assert_eq "$TEST_TMP/override" "$APP_ROOT" "env override precedence" )

  # env file parser: quotes, comments, '=' inside values, set/get roundtrip
  assert_eq "Shoppinher <shop@example.com>" "$(env_file_get "$TEST_TMP/etc/app.env" SMTP_FROM)" "quoted SMTP_FROM parsed"
  assert_eq "postgresql://shoppinher:testpass@localhost:5432/shoppinher" "$(env_file_get "$TEST_TMP/etc/app.env" DATABASE_URL)" "URL with '=' parsed"
  local before_mode; before_mode="$(stat -c '%a' "$TEST_TMP/etc/app.env")"
  env_file_set "$TEST_TMP/etc/app.env" CRON_SECRET "new-secret-value"
  assert_eq "new-secret-value" "$(env_file_get "$TEST_TMP/etc/app.env" CRON_SECRET)" "env_file_set updates"
  assert_eq "test-otp" "$(env_file_get "$TEST_TMP/etc/app.env" OTP_SECRET)" "other keys preserved"
  local mode; mode="$(stat -c '%a' "$TEST_TMP/etc/app.env")"
  assert_eq "$before_mode" "$mode" "env_file_set preserves mode"
  env_file_set "$TEST_TMP/etc/app.env" NEW_KEY "a=b"
  assert_eq "a=b" "$(env_file_get "$TEST_TMP/etc/app.env" NEW_KEY)" "value with = preserved"
}

test_locking() {
  new_tmp
  write_fake_config "$TEST_TMP"
  OPS_ENV="$TEST_TMP/etc/ops.env"
  load_config
  DRY_RUN=0
  acquire_lock
  assert_eq "1" "$LOCK_HELD" "lock acquired"
  # Another process must fail to acquire while held.
  if ( source "$OPS_SCRIPT"; OPS_ENV="$TEST_TMP/etc/ops.env"; APP_ROOT="$TEST_TMP/opt"; LOCK_DIR="$TEST_TMP/run"; load_config; acquire_lock ) >/dev/null 2>&1; then
    echo "    FAIL: second lock acquisition succeeded" >&2
    release_lock
    return 1
  fi
  release_lock
  assert_eq "0" "$LOCK_HELD" "lock released"
  # Stale lock (dead pid) is recovered.
  mkdir -p "$OPS_LOCK_DIR"
  echo "999999" >"$OPS_LOCK_DIR/pid"
  acquire_lock
  assert_eq "1" "$LOCK_HELD" "stale lock recovered"
  release_lock
}

test_backup_atomic_and_retention() {
  new_tmp
  write_fake_config "$TEST_TMP"
  install_fake_bin "$TEST_TMP"
  OPS_ENV="$TEST_TMP/etc/ops.env"
  load_config
  load_app_env
  export PATH="$TEST_TMP/bin:$PATH"
  DRY_RUN=0

  # Success: final file exists, verified, no temp files.
  backup_now regular || { echo "    FAIL: backup_now regular failed" >&2; return 1; }
  local final="$BACKUP_RESULT_FILE"
  assert_file_exists "$final"
  local tmpcount; tmpcount="$(find "$BACKUP_DIR" -maxdepth 1 -name '*.tmp.*' | wc -l | tr -d ' ')"
  assert_eq "0" "$tmpcount" "no temp files after successful backup"

  # Verification failure: no final or temp file left.
  local before count
  before="$(find "$BACKUP_DIR" -maxdepth 1 -type f | wc -l | tr -d ' ')"
  if STUB_VERIFY_FAIL=1 backup_now regular >/dev/null 2>&1; then
    echo "    FAIL: backup succeeded despite verification failure" >&2
    return 1
  fi
  count="$(find "$BACKUP_DIR" -maxdepth 1 -type f | wc -l | tr -d ' ')"
  assert_eq "$before" "$count" "failed verification leaves no final/temp file"

  # pg_dump failure (partial file) cleaned up.
  if STUB_DUMP_FAIL=1 backup_now regular >/dev/null 2>&1; then
    echo "    FAIL: backup succeeded despite pg_dump failure" >&2
    return 1
  fi
  tmpcount="$(find "$BACKUP_DIR" -maxdepth 1 -name '*.tmp.*' | wc -l | tr -d ' ')"
  assert_eq "0" "$tmpcount" "failed pg_dump leaves no partial temp"

  # Retention: age + keep-count, separate pre-deploy directory.
  local rb="$TEST_TMP/retention"
  mkdir -p "$rb/pre-deploy"
  local i
  for i in $(seq 1 16); do
    local f; f="$(printf '%s/shoppinher-20261201-%06d.dump' "$rb" "$i")"
    touch "$f"
    touch -d "$i hours ago" "$f" 2>/dev/null || true
  done
  touch "$rb/shoppinher-20200101-000000.dump"
  touch -d "10 days ago" "$rb/shoppinher-20200101-000000.dump" 2>/dev/null || true
  touch "$rb/shoppinher-pre-deploy-20261201-000000.dump"
  prune_backup_dir "$rb" 7 14 shoppinher
  local remaining old_remaining
  remaining="$(find "$rb" -maxdepth 1 -type f -name 'shoppinher-[0-9]*.dump*' | wc -l | tr -d ' ')"
  old_remaining="$(find "$rb" -maxdepth 1 -type f -name 'shoppinher-20200101-*.dump*' | wc -l | tr -d ' ')"
  assert_eq "14" "$remaining" "retention keeps at most 14 regular backups"
  assert_eq "0" "$old_remaining" "retention removes old backup"
  assert_file_exists "$rb/shoppinher-pre-deploy-20261201-000000.dump"
  # Pre-deploy retention only prunes pre-deploy files.
  prune_backup_dir "$rb" 7 0 shoppinher-pre-deploy
  remaining="$(find "$rb" -maxdepth 1 -type f -name 'shoppinher-[0-9]*.dump*' | wc -l | tr -d ' ')"
  assert_eq "14" "$remaining" "pre-deploy prune does not touch regular backups"
}

test_release_symlink_switch_and_rollback() {
  new_tmp
  write_fake_config "$TEST_TMP"
  install_fake_bin "$TEST_TMP"
  export PATH="$TEST_TMP/bin:$PATH"
  OPS_ENV="$TEST_TMP/etc/ops.env"
  load_config
  load_app_env
  DRY_RUN=0
  mkdir -p "$RELEASES_DIR/r0" "$RELEASES_DIR/r1" "$RELEASES_DIR/r2" "$RELEASES_DIR/r3" "$RELEASES_DIR/r4"
  printf 'SHOPPINHER_COMMIT=c1\nSHOPPINHER_RELEASE=r1\n' >"$RELEASES_DIR/r1/release.env"
  printf 'SHOPPINHER_COMMIT=c2\nSHOPPINHER_RELEASE=r2\n' >"$RELEASES_DIR/r2/release.env"
  touch -d "2026-12-01 00:00:00" "$RELEASES_DIR/r0" 2>/dev/null || true
  touch -d "2026-12-02 00:00:00" "$RELEASES_DIR/r1" 2>/dev/null || true
  touch -d "2026-12-03 00:00:00" "$RELEASES_DIR/r2" 2>/dev/null || true
  touch -d "2026-12-04 00:00:00" "$RELEASES_DIR/r3" 2>/dev/null || true
  touch -d "2026-12-05 00:00:00" "$RELEASES_DIR/r4" 2>/dev/null || true

  switch_current_release r1
  assert_eq "r1" "$(release_current_id)" "current symlink switched to r1"
  # Simulate a deploy: current r2, previous r1
  switch_current_release r2
  switch_previous_release r1
  assert_eq "r2" "$(release_current_id)" "current symlink switched to r2"
  assert_eq "r1" "$(release_previous_id)" "previous symlink set to r1"

  # prune_releases keeps newest 3 and never removes current/previous.
  prune_releases
  assert_file_missing "$RELEASES_DIR/r0"
  assert_file_exists "$RELEASES_DIR/r4"
  assert_file_exists "$RELEASES_DIR/r3"
  assert_file_exists "$RELEASES_DIR/r2"
  assert_file_exists "$RELEASES_DIR/r1"

  # rollback without --restore-db (stubbed systemctl/curl; non-root test override)
  require_root() { return 0; }
  STUB_HEALTH_COMMIT=c1 cmd_rollback --to r1 >/dev/null
  assert_eq "r1" "$(release_current_id)" "rollback switched current to r1"
  assert_eq "r2" "$(release_previous_id)" "rollback sets previous to old current r2"
  assert_contains "$(cat "$DEPLOY_STATE")" '"action": "rollback"' "rollback state recorded"

  # rollback --restore-db without --confirm must fail
  CONFIRM=0
  DRY_RUN=1
  if ( cmd_rollback --to r2 --restore-db ) >/dev/null 2>&1; then
    echo "    FAIL: rollback --restore-db without --confirm succeeded" >&2
    return 1
  fi
}

make_fake_git_repo() {
  mkdir -p "$REPO_DIR"
  git -C "$REPO_DIR" init -q
  git -C "$REPO_DIR" config user.email test@example.com
  git -C "$REPO_DIR" config user.name Test
  git -C "$REPO_DIR" config core.autocrlf false
  printf 'x\n' >"$REPO_DIR/file.txt"
  git -C "$REPO_DIR" add file.txt
  git -C "$REPO_DIR" commit -q -m "test commit"
}

test_deploy_dry_run() {
  new_tmp
  write_fake_config "$TEST_TMP"
  install_fake_bin "$TEST_TMP"
  export PATH="$TEST_TMP/bin:$PATH"
  OPS_ENV="$TEST_TMP/etc/ops.env"
  load_config
  load_app_env
  make_fake_git_repo
  mkdir -p "$RELEASES_DIR/prev"
  switch_current_release prev

  # Dry-run must not mutate releases/current/state or call pg_dump.
  DRY_RUN=1
  local before after
  before="$(find "$RELEASES_DIR" -maxdepth 1 -mindepth 1 | sort)"
  cmd_deploy --no-pull >/dev/null
  after="$(find "$RELEASES_DIR" -maxdepth 1 -mindepth 1 | sort)"
  assert_eq "$before" "$after" "deploy dry-run does not create releases"
  assert_eq "prev" "$(release_current_id)" "deploy dry-run does not switch current"
  assert_file_missing "$STATE_DIR/deploy.json"
}

test_failed_deploy_rolls_back() {
  new_tmp
  write_fake_config "$TEST_TMP"
  install_fake_bin "$TEST_TMP"
  export PATH="$TEST_TMP/bin:$PATH"
  OPS_ENV="$TEST_TMP/etc/ops.env"
  load_config
  load_app_env
  make_fake_git_repo
  mkdir -p "$RELEASES_DIR/prev"
  printf 'SHOPPINHER_COMMIT=oldcommit\nSHOPPINHER_RELEASE=prev\n' >"$RELEASES_DIR/prev/release.env"
  switch_current_release prev

  require_root() { return 0; }
  build_release() {
    local commit="$1" id="$2"
    mkdir -p "$RELEASES_DIR/$id"
    printf 'SHOPPINHER_COMMIT=%s\nSHOPPINHER_RELEASE=%s\n' "$commit" "$id" >"$RELEASES_DIR/$id/release.env"
    return 0
  }
  start_app_service() { return 0; }
  stop_app_service() { return 0; }
  wait_for_health() {
    # Succeed only when rolling back to prev (expected commit oldcommit).
    [ "${1:-}" = "oldcommit" ]
  }
  DRY_RUN=0
  if cmd_deploy --no-pull --no-migrate >/dev/null 2>&1; then
    echo "    FAIL: deploy succeeded despite health failure" >&2
    return 1
  fi
  assert_eq "prev" "$(release_current_id)" "failed deploy rolled current back to prev"
  assert_contains "$(cat "$DEPLOY_STATE")" '"status": "failed"' "failed deploy recorded state"
}

test_deploy_migration_failure_restores_backup() {
  new_tmp
  write_fake_config "$TEST_TMP"
  install_fake_bin "$TEST_TMP"
  export PATH="$TEST_TMP/bin:$PATH"
  OPS_ENV="$TEST_TMP/etc/ops.env"
  load_config
  load_app_env
  make_fake_git_repo
  mkdir -p "$RELEASES_DIR/prev"
  switch_current_release prev
  require_root() { return 0; }
  build_release() {
    local commit="$1" id="$2"
    mkdir -p "$RELEASES_DIR/$id"
    printf 'SHOPPINHER_COMMIT=%s\nSHOPPINHER_RELEASE=%s\n' "$commit" "$id" >"$RELEASES_DIR/$id/release.env"
    return 0
  }
  stop_app_service() { return 0; }
  start_app_service() { return 0; }
  run_migrations() { echo "Applied 20261224000099_test.sql"; return 1; }
  restore_dump_to_url() { : >"$TEST_TMP/restored.marker"; return 0; }
  DRY_RUN=0
  if ( cmd_deploy --no-pull ) >/dev/null 2>&1; then
    echo "    FAIL: deploy succeeded despite migration failure" >&2
    return 1
  fi
  assert_file_exists "$TEST_TMP/restored.marker"
  assert_eq "prev" "$(release_current_id)" "migration failure keeps current release"
  assert_contains "$(cat "$DEPLOY_STATE")" '"message": "migration failed; old release restarted"' "migration failure state recorded"
}

test_glassbreak_command() {
  new_tmp
  write_fake_config "$TEST_TMP"
  mkdir -p "$TEST_TMP/opt/current/scripts"
  printf '// stub\n' >"$TEST_TMP/opt/current/scripts/create-owner.mjs"
  cat >"$TEST_TMP/bin/node" <<'EOF'
#!/usr/bin/env bash
printf '%s|%s\n' "$PWD" "$*" >"$GLASSBREAK_LOG"
echo "Owner created: stub"
EOF
  chmod +x "$TEST_TMP/bin/node"
  export PATH="$TEST_TMP/bin:$PATH"
  OPS_ENV="$TEST_TMP/etc/ops.env"
  load_config
  require_root() { return 0; }

  # Dry-run must not invoke node or write audit events.
  DRY_RUN=1
  cmd_glassbreak >/dev/null
  assert_file_missing "$TEST_TMP/glassbreak.log"

  DRY_RUN=0
  GLASSBREAK_LOG="$TEST_TMP/glassbreak.log" cmd_glassbreak >/dev/null
  local captured
  captured="$(cat "$TEST_TMP/glassbreak.log")"
  assert_contains "$captured" "$TEST_TMP/opt/current|" "glassbreak runs from current release"
  assert_contains "$captured" "scripts/create-owner.mjs glassbreak@shoppinher.app Glassbreak Owner --branch MAIN --all-branches" "default glassbreak account args"

  GLASSBREAK_LOG="$TEST_TMP/glassbreak.log" cmd_glassbreak ops@example.com "Ops Owner" >/dev/null
  captured="$(cat "$TEST_TMP/glassbreak.log")"
  assert_contains "$captured" "scripts/create-owner.mjs ops@example.com Ops Owner --branch MAIN --all-branches" "custom glassbreak account args"
}

test_service_unit_route_cache_writable() {
  local unit
  unit="$(cat "$REPO_ROOT/deploy/systemd/shoppinher.service")"
  assert_contains "$unit" "/opt/shoppinher/current/.next/cache" "service allows .next/cache writes"
  assert_contains "$unit" "/opt/shoppinher/current/.next/server/route-cache" "service allows .next/server/route-cache writes"
  assert_contains "$unit" "ProtectSystem=strict" "service keeps strict system protection"

  new_tmp
  write_fake_config "$TEST_TMP"
  OPS_ENV="$TEST_TMP/etc/ops.env"
  load_config
  mkdir -p "$TEST_TMP/release/.next/server"
  APP_USER="$(id -un)" APP_GROUP="$(id -g)"
  ensure_release_cache_dirs "$TEST_TMP/release"
  assert_file_exists "$TEST_TMP/release/.next/cache"
  assert_file_exists "$TEST_TMP/release/.next/server/route-cache"
}

test_server_power_hardening_dry_run() {
  new_tmp
  write_fake_config "$TEST_TMP"
  OPS_ENV="$TEST_TMP/etc/ops.env"
  load_config
  local captured
  captured="$(DRY_RUN=1 configure_server_power_hardening 2>&1)"
  assert_contains "$captured" "mask sleep.target suspend.target hibernate.target hybrid-sleep.target" "masks sleep targets"
  assert_contains "$captured" "10-shoppinher-no-sleep.conf" "writes sleep.conf drop-in"
  assert_contains "$captured" "10-shoppinher-server.conf" "writes logind drop-in"
  assert_contains "$captured" "GNOME dconf" "writes GNOME dconf policy"
  assert_contains "$captured" "Wi-Fi powersave" "disables Wi-Fi powersave"
  assert_contains "$(cat "$OPS_SCRIPT")" "Restart=always" "cloudflared drop-in restarts always"
}

test_timer_calendars() {
  local timer value
  local timers_dir="$REPO_ROOT/deploy/systemd"
  # Backup timer must fire at 00:00 and 12:00 Asia/Manila (2 per day).
  local count
  count="$(grep -c '^OnCalendar=.*Asia/Manila' "$timers_dir/shoppinher-backup.timer" || true)"
  assert_eq "2" "$count" "backup timer has two 12-hour Asia/Manila calendar lines"
  assert_contains "$(cat "$timers_dir/shoppinher-backup.timer")" "00:00:00 Asia/Manila" "backup timer midnight"
  assert_contains "$(cat "$timers_dir/shoppinher-backup.timer")" "12:00:00 Asia/Manila" "backup timer noon"
  assert_contains "$(cat "$timers_dir/shoppinher-backup-verify.timer")" "04:00:00 Asia/Manila" "backup verify timer"
  assert_contains "$(cat "$timers_dir/shoppinher-update.timer")" "Sun" "update timer weekly"

  if command -v systemd-analyze >/dev/null 2>&1; then
    for timer in "$timers_dir"/*.timer; do
      while IFS= read -r value; do
        value="${value#OnCalendar=}"
        systemd-analyze calendar "$value" >/dev/null || { echo "    FAIL: invalid calendar '$value' in $timer" >&2; return 1; }
      done < <(grep '^OnCalendar=' "$timer")
    done
  else
    echo "    (systemd-analyze not available; skipped live calendar validation)"
  fi
}

run_test() {
  local name="$1" fn="$2"
  printf '%-48s ' "$name"
  if ( set -euo pipefail; "$fn" ); then
    printf 'PASS\n'
    PASSED=$((PASSED + 1))
  else
    printf 'FAIL\n'
    FAILED=$((FAILED + 1))
  fi
}

run_test "bash -n shell scripts" test_bash_syntax
run_test "config loading + env parser" test_config_loading_and_env_parser
run_test "locking" test_locking
run_test "backup atomicity + retention" test_backup_atomic_and_retention
run_test "release switch/rollback + confirmation" test_release_symlink_switch_and_rollback
run_test "deploy dry-run (no mutations)" test_deploy_dry_run
run_test "failed deploy automatic rollback" test_failed_deploy_rolls_back
run_test "deploy migration failure restores backup" test_deploy_migration_failure_restores_backup
run_test "glassbreak owner command" test_glassbreak_command
run_test "service unit route-cache writable" test_service_unit_route_cache_writable
run_test "server power/sleep hardening (dry-run)" test_server_power_hardening_dry_run
run_test "timer calendars + retention math" test_timer_calendars

printf '\nops tests: %d passed, %d failed\n' "$PASSED" "$FAILED"
[ "$FAILED" -eq 0 ]
