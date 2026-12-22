#!/usr/bin/env bash
# Clinika update agent. Runs from cron every minute (installed by deploy/install.sh).
#   - every 5 minutes: fetches origin and publishes "is a newer version available" to deploy/state/ (the app shows it)
#   - applies an update only when a permitted user pressed "Update now" in the app (deploy/update-request/request),
#     or at the nightly time (UPDATE_TIME, default 22:00) when one is available
#   - the running containers are replaced only after a successful build; a pg_dump backup is taken first;
#     a new version that does not become healthy is rolled back to the old code (the database is NOT restored automatically)
# Manual use:  sudo bash deploy/auto-update.sh check | apply | auto
# Settings (environment, else .env.production, else default): UPDATE_TIME=22:00 UPDATE_BRANCH=main
#   COMPOSE_FILES='-f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production'
#   HEALTH_URL=http://127.0.0.1:<BACKEND_PORT, default 4000>/api/v1/health HEALTH_TIMEOUT=300 HEALTH_INTERVAL=3 BACKUPS_KEEP=5
#   TIMEZONE=Asia/Tashkent (UPDATE_TIME is read in this zone)   LOCK_FILE=/run/lock/clinika-auto-update.lock
#   AUTO_NOW=HH:MM (tests only: pretend it is this time)
set -euo pipefail
cd "$(dirname "$0")/.."
MODE="${1:-auto}"
STATE="deploy/state"           # published for the app (mounted read-only): root-owned 0755, only root writes here
REQUEST="deploy/update-request" # the ONLY container-writable path the agent touches: it reads `request` here
AGENT="deploy/.agent-state"    # root-only (0700): the agent's own state, the only other place it reads from
BACKUPS="deploy/backups"
mkdir -p "$STATE" "$REQUEST" "$BACKUPS" "$AGENT"
chmod 700 "$AGENT" "$BACKUPS"                  # database dumps and agent state: root only
# Older installs had a uid-1000-writable deploy/state: take it back. Nothing the container can write is ever
# written to or read by root except $REQUEST/request (see read_request), and root never writes through it.
chown root:root "$STATE" 2>/dev/null || true
chmod 755 "$STATE"
# An old (uid-1000-writable) state dir may hold entries the container planted: keep only regular files owned by the
# agent's own (effective) user — root under cron.
AGENT_UID="$(id -u)"
for entry in "$STATE"/* "$STATE"/.[!.]*; do
  [ -e "$entry" ] || [ -L "$entry" ] || continue
  if [ -L "$entry" ] || [ ! -f "$entry" ] || [ "$(stat -c %u -- "$entry")" != "$AGENT_UID" ]; then
    rm -rf -- "$entry" 2>/dev/null || true
  fi
done
chown 1000:1000 "$REQUEST" 2>/dev/null || true   # the backend container runs as uid 1000 (node)
chmod 755 "$REQUEST"

# The repo is usually owned by another user than root (cron); git refuses that without safe.directory.
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0="$PWD"

LOCK="${LOCK_FILE:-/run/lock/clinika-auto-update.lock}"
[ -w "$(dirname "$LOCK")" ] || LOCK="/tmp/clinika-auto-update.lock"
exec 9>"$LOCK"
flock -n 9 || exit 0

# env var wins, then .env.production, then the default
setting() {
  local name="$1" default="$2" value="${!1:-}"
  if [ -z "$value" ]; then
    value="$( (grep -E "^${name}=" .env.production 2>/dev/null || true) | tail -1 | cut -d= -f2- | tr -d '"' )"
  fi
  echo "${value:-$default}"
}
BRANCH="$(setting UPDATE_BRANCH main)"
UPDATE_TIME="$(setting UPDATE_TIME 22:00)"
BACKEND_PORT="$(setting BACKEND_PORT 4000)"   # the host port docker-compose.prod.yml publishes the backend on
[[ "$BACKEND_PORT" =~ ^[0-9]{1,5}$ ]] || BACKEND_PORT=4000
HEALTH_URL="$(setting HEALTH_URL "http://127.0.0.1:${BACKEND_PORT}/api/v1/health")"
HEALTH_TIMEOUT="$(setting HEALTH_TIMEOUT 300)"
HEALTH_INTERVAL="$(setting HEALTH_INTERVAL 3)"
BACKUPS_KEEP="$(setting BACKUPS_KEEP 5)"
export TZ="$(setting TIMEZONE Asia/Tashkent)"   # UPDATE_TIME is the clinic's local time, not the server's
read -r -a COMPOSE_ARGS <<< "${COMPOSE_FILES:--f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production}"

log() { echo "$(date '+%F %T') $*"; }
compose() { docker compose "${COMPOSE_ARGS[@]}" "$@"; }

# put_state NAME  — stdin becomes $STATE/NAME (root-owned, world-readable so the container can read it).
# $STATE is root-owned, so the temp file cannot be swapped; mv -T never treats the target as a directory.
put_state() {
  local tmp
  tmp="$(mktemp "$STATE/.tmp.XXXXXX")"
  cat > "$tmp"
  chmod 644 "$tmp"
  mv -fT "$tmp" "$STATE/$1"
}
# publish NAME  — copies the root-only $AGENT/NAME to $STATE/NAME
publish() { put_state "$1" < "$AGENT/$1"; }
set_last() { echo "lastUpdate=$(date -Iseconds) $1" > "$AGENT/last.env"; publish last.env; }

# A revision whose update failed is not retried by the nightly run (a manual request still is).
FAILED_FILE="$BACKUPS/failed-rev"
mark_failed() { git rev-parse "origin/$BRANCH" > "$FAILED_FILE" 2>/dev/null || true; }
is_failed_rev() { [ -f "$FAILED_FILE" ] && [ "$(cat "$FAILED_FILE")" = "$(git rev-parse "origin/$BRANCH")" ]; }

check() {
  if ! git fetch --quiet origin "$BRANCH"; then
    log "XATO: git fetch origin $BRANCH bajarilmadi (tarmoq yoki deploy key?)"
    return 0
  fi
  local local_rev remote_rev count
  local_rev="$(git rev-parse HEAD)"
  remote_rev="$(git rev-parse "origin/$BRANCH")"
  count="$(git rev-list --count "HEAD..origin/$BRANCH")"
  {
    echo "current=$(git rev-parse --short HEAD)"
    echo "remote=$(git rev-parse --short "origin/$BRANCH")"
    echo "available=$([ "$local_rev" != "$remote_rev" ] && [ "$count" -gt 0 ] && echo 1 || echo 0)"
    echo "count=$count"
    echo "checkedAt=$(date -Iseconds)"
    echo "updateTime=$UPDATE_TIME"
  } > "$AGENT/status.env"
  { git log --format='%h %s' "HEAD..origin/$BRANCH" | head -30 || true; } > "$AGENT/commits.txt"
  publish status.env
  publish commits.txt
}

# pg_dump into deploy/backups/pre-update-<rev>-<ts>.sql.gz; keeps the newest $BACKUPS_KEEP. Prints the path.
backup() (
  umask 077
  local file="$BACKUPS/pre-update-$1-$(date +%Y%m%d-%H%M%S).sql.gz"
  # POSTGRES_USER / POSTGRES_DB come from the container's own environment.
  if ! compose exec -T postgres sh -c 'pg_dump --clean --if-exists -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > "$file" \
    || [ "$(gzip -dc "$file" | wc -c)" -eq 0 ]; then
    rm -f "$file"
    return 1
  fi
  # shellcheck disable=SC2012  # file names are ours (no whitespace)
  ls -1t "$BACKUPS"/pre-update-*.sql.gz 2>/dev/null | tail -n +"$((BACKUPS_KEEP + 1))" | xargs -r rm -f --
  echo "$file"
)

wait_healthy() {
  local waited=0
  while [ "$waited" -le "$HEALTH_TIMEOUT" ]; do
    curl -fsS --max-time 5 -o /dev/null "$HEALTH_URL" 2>/dev/null && return 0
    sleep "$HEALTH_INTERVAL"
    waited=$((waited + HEALTH_INTERVAL))
    [ "$HEALTH_INTERVAL" -gt 0 ] || waited=$((waited + 1))
  done
  return 1
}

# Puts the old code back and brings the old version up again; every step must work, and the app must be healthy.
rollback() {
  local from_rev="$1" good=1
  if ! git reset --keep --quiet "$from_rev"; then
    git reset --hard --quiet "$from_rev" || good=0   # local changes blocked --keep; the old code matters more
  fi
  [ "$(git rev-parse HEAD)" = "$from_rev" ] || good=0
  if [ "$good" = 1 ]; then
    compose build backend frontend || good=0
    compose up -d || good=0
    wait_healthy || good=0
  fi
  [ "$good" = 1 ]
}

# Code goes back to the running version; images are rebuilt so no image of the failed revision stays tagged
# (a later manual `docker compose up -d` must not start it). Build cache makes this fast; failure is only a warning.
restore_code() {
  git reset --keep --quiet "$1" || git reset --hard --quiet "$1" || true
  compose build backend frontend >/dev/null 2>&1 || log "Ogohlantirish: eski versiya image'lari qayta yig‘ilmadi, 'docker compose up -d' ni qo‘lda ishga tushirmang"
}

apply() {
  local reason="$1" from_rev=""
  check
  if grep -q '^available=1' "$AGENT/status.env" 2>/dev/null; then
    local from to
    from_rev="$(git rev-parse HEAD)"
    from="$(git rev-parse --short HEAD)"
    to="$(git rev-parse --short "origin/$BRANCH")"
    log "yangilanish: $from -> $to ($reason)"

    if ! git merge --ff-only --quiet "origin/$BRANCH"; then
      set_last "$from xato (git: fast-forward bo‘lmadi)"
      mark_failed
      log "XATO: git merge --ff-only bajarilmadi, hech narsa o‘zgarmadi"
    elif ! compose build backend frontend; then
      # The running containers are untouched: only the code (and the images' tags) go back.
      restore_code "$from_rev"
      set_last "$from xato (build)"
      mark_failed
      log "XATO: build bajarilmadi, eski versiya ishlashda davom etadi"
    elif ! backup_file="$(backup "$from")"; then
      restore_code "$from_rev"
      set_last "$from xato (zaxira nusxa olinmadi)"
      mark_failed
      log "XATO: pg_dump bajarilmadi, yangilanish to‘xtatildi, eski versiya ishlashda davom etadi"
    else
      log "zaxira nusxa: $backup_file"
      compose up -d || true
      if wait_healthy; then
        set_last "$from->$(git rev-parse --short HEAD) ok"
        rm -f "$FAILED_FILE"
        docker image prune -f >/dev/null 2>&1 || true
        log "tayyor: $(git log --oneline -1)"
      else
        mark_failed
        log "XATO: yangi versiya ${HEALTH_TIMEOUT}s ichida sog‘lom bo‘lmadi, eski versiyaga qaytilmoqda"
        log "Baza avtomatik tiklanmaydi. Zaxira: $backup_file"
        log "Qo‘lda tiklash: docker compose ${COMPOSE_ARGS[*]} stop backend frontend && docker compose ${COMPOSE_ARGS[*]} exec -T postgres sh -c 'dropdb -U \"\$POSTGRES_USER\" \"\$POSTGRES_DB\" && createdb -U \"\$POSTGRES_USER\" \"\$POSTGRES_DB\"' && gunzip -c $backup_file | docker compose ${COMPOSE_ARGS[*]} exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\"' && docker compose ${COMPOSE_ARGS[*]} up -d (docs/deployment.md 3.3)"
        if rollback "$from_rev"; then
          set_last "$from xato (ishga tushmadi, eski versiya qaytarildi)"
        else
          set_last "$from xato (qaytarish bajarilmadi, qo‘lda aralashuv kerak)"
          log "XATO: eski versiyani qaytarib bo‘lmadi yoki u sog‘lom emas — qo‘lda aralashuv kerak"
        fi
      fi
    fi
  fi
  rm -f -- "$REQUEST/request" 2>/dev/null || true   # unlink never follows a symlink; a planted directory must not abort apply
  check
  if [ -n "$from_rev" ] && [ "$(git rev-parse HEAD)" != "$from_rev" ] && ! grep -q ' ok$' "$AGENT/last.env" 2>/dev/null; then
    # failed update but HEAD is still the new revision: never report "up to date"
    sed -i 's/^available=.*/available=1/' "$AGENT/status.env"
    publish status.env
  fi
}

has_update() { grep -q '^available=1' "$AGENT/status.env" 2>/dev/null; }

# `request` is the only container-written file root reads: regular file only, at most 120 bytes, O_NOFOLLOW and
# O_NONBLOCK (a planted FIFO cannot hang the agent). Anything else is removed and ignored.
REQUEST_TEXT=""
read_request() {
  local file="$REQUEST/request"
  if [ -L "$file" ] || [ -e "$file" ]; then
    if [ -L "$file" ] || [ ! -f "$file" ]; then rm -f "$file" 2>/dev/null || true; return 1; fi
  else
    return 1
  fi
  REQUEST_TEXT="$(dd if="$file" iflag=nofollow,nonblock bs=120 count=1 2>/dev/null | tr -cd '[:print:]')" || return 1
  return 0
}

case "$MODE" in
  check) check ;;
  apply) apply "qo‘lda" ;;
  auto)
    now="${AUTO_NOW:-$(date +%H:%M)}"
    if read_request; then
      apply "so‘rov: $REQUEST_TEXT"
    elif [ "$now" = "$UPDATE_TIME" ]; then
      check
      if has_update && ! is_failed_rev; then apply "kechki yangilanish $UPDATE_TIME"; fi
    elif [ $(( 10#${now#*:} % 5 )) -eq 0 ] || [ ! -f "$AGENT/status.env" ]; then
      check
    fi ;;
  *) echo "usage: $0 [check|apply|auto]"; exit 1 ;;
esac
