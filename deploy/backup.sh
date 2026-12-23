#!/usr/bin/env bash
# Nightly database backup with an encrypted off-server copy and a restore test.
#   sudo bash deploy/backup.sh run        dump, encrypt, copy off the server, delete old copies (cron: every night)
#   sudo bash deploy/backup.sh test       restore the newest dump into a throw-away container and compare row counts (cron: weekly)
#   sudo bash deploy/backup.sh list       what is stored
#   sudo bash deploy/backup.sh decrypt FILE.tar.gpg [DIR]   open an off-server copy (asks for the passphrase if .env.production is gone)
# Settings (environment, else .env.production, else default):
#   BACKUP_KEEP_DAYS=14           daily dumps on the server; the first dump of each month is kept BACKUP_KEEP_MONTHS=12 months
#   BACKUP_PASSPHRASE             encrypts the off-server copy; without it nothing leaves the server (setup-jobs.sh creates one)
#   BACKUP_REMOTE                 where to push the copy: user@host:/folder (ssh key login) or a mounted folder /mnt/disk/clinika.
#                                 Empty = the copy waits in deploy/backups-offsite for a computer that pulls it
#                                 (deploy-tools/clinika-zaxira-olish.ps1)
#   BACKUP_REMOTE_KEEP_DAYS=60
# Not included: videos of website articles (docker volume `websitemedia`).
set -euo pipefail
cd "$(dirname "$0")/.."
. deploy/lib.sh
export TZ="$(setting TIMEZONE Asia/Tashkent)"
MODE="${1:-}"
DIR="deploy/backups"                 # root only
OFFSITE="deploy/backups-offsite"     # encrypted files only: readable by the ssh user who pulls them
STATE="deploy/.agent-state"
OFFSITE_LOCAL_KEEP=3
PG_IMAGE="${PG_IMAGE:-postgres:16-alpine}"
COUNT_TABLES="patients payments payment_transactions queue_tickets visits lab_results users typeorm_migrations"
umask 077
WORK=""
TEST_CONTAINER=""
STAGE="boshlanish"

fail() { STAGE="$1"; exit 1; }

# Any non-zero exit, expected or not, ends in one alert that names the stage.
finish() {
  local code=$?
  [ -z "$WORK" ] || rm -rf -- "$WORK"
  [ -z "$TEST_CONTAINER" ] || docker rm -f "$TEST_CONTAINER" >/dev/null 2>&1 || true
  [ "$code" -ne 0 ] || return 0
  log "XATO: $STAGE"
  notify "🔴 $(site_name): zaxira nusxa xatosi
Bosqich: $STAGE
Log: /var/log/clinika-backup.log" || true
}

# "table count" lines; psql runs in the container given as a command prefix
counts_sql() {
  local t
  for t in $COUNT_TABLES; do echo "SELECT '$t ' || count(*) FROM $t;"; done
}

newest() { ls -1t "$DIR"/daily-*.sql.gz 2>/dev/null | head -1 || true; }

prune() {
  local keep_days keep_months
  keep_days="$(setting BACKUP_KEEP_DAYS 14)"
  keep_months="$(setting BACKUP_KEEP_MONTHS 12)"
  find "$DIR" -maxdepth 1 -type f -name 'daily-*' -mtime "+$keep_days" -delete
  find "$DIR" -maxdepth 1 -type f -name 'monthly-*' -mtime "+$((keep_months * 31))" -delete
}

push_remote() { # FILE
  local remote keep host path
  remote="$(setting BACKUP_REMOTE "")"
  keep="$(setting BACKUP_REMOTE_KEEP_DAYS 60)"
  [ -n "$remote" ] || return 0
  [[ "$keep" =~ ^[0-9]+$ ]] || keep=60
  if [[ "$remote" == /* ]]; then
    # A disk that is not mounted must be an error, not a copy onto the server's own disk.
    [ -d "$remote" ] || fail "tashqi papka topilmadi: $remote"
    [ "$(stat -c %d "$remote")" != "$(stat -c %d .)" ] || fail "tashqi papka shu serverning o‘z diskida: $remote"
    cp -- "$1" "$remote/$(basename "$1").part"
    mv -- "$remote/$(basename "$1").part" "$remote/$(basename "$1")"
    find "$remote" -maxdepth 1 -type f -name 'clinika-*.tar.gpg' -mtime "+$keep" -delete
  else
    host="${remote%%:*}"; path="${remote#*:}"
    [[ "$remote" == *:* && "$path" =~ ^[A-Za-z0-9_./-]+$ ]] || fail "BACKUP_REMOTE noto‘g‘ri: user@host:/papka kerak"
    scp -q -o BatchMode=yes -o ConnectTimeout=20 -- "$1" "$host:$path/$(basename "$1").part"
    ssh -o BatchMode=yes -o ConnectTimeout=20 "$host" \
      "mv '$path/$(basename "$1").part' '$path/$(basename "$1")' && find '$path' -maxdepth 1 -type f -name 'clinika-*.tar.gpg' -mtime +$keep -delete"
  fi
  date +%s > "$STATE/offsite.ok"
  log "serverdan tashqariga yuborildi: $remote"
}

run() {
  local ts file month passphrase package free need
  mkdir -p "$DIR" "$STATE"; chmod 700 "$DIR" "$STATE"
  ts="$(date +%Y%m%d-%H%M%S)"
  file="$DIR/daily-$ts.sql.gz"
  WORK="$(mktemp -d "$DIR/.work.XXXXXX")"

  STAGE="diskda joy yetarli emas"
  need=$(( $(stat -c %s "$(newest)" 2>/dev/null || echo 0) / 1024 * 3 + 51200 ))   # dump + package, KB
  free="$(df -Pk "$DIR" | awk 'NR==2 {print $4}')"
  [ "$free" -gt "$need" ] || fail "$STAGE ($((free / 1024)) MB qolgan)"

  STAGE="pg_dump"
  # Counted before the dump: rows only get added meanwhile, so the restored copy must hold at least this many.
  counts_sql | compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -qAt -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$WORK/counts"
  compose exec -T postgres sh -c 'pg_dump --clean --if-exists -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > "$WORK/database.sql.gz"
  # pg_dump writes this line last: without it the dump was cut off.
  gzip -dc "$WORK/database.sql.gz" | tail -n 20 | grep -q 'PostgreSQL database dump complete' || fail "pg_dump to‘liq tugamadi"
  cp "$WORK/database.sql.gz" "$file"
  cp "$WORK/counts" "$DIR/daily-$ts.counts"
  month="$DIR/monthly-$(date +%Y%m).sql.gz"
  [ -e "$month" ] || cp "$file" "$month"
  log "zaxira: $file ($(du -h "$file" | cut -f1))"

  STAGE="eski nusxalarni tozalash"
  prune
  date +%s > "$STATE/backup.ok"

  passphrase="$(setting BACKUP_PASSPHRASE "")"
  if [ -z "$passphrase" ]; then
    log "Ogohlantirish: BACKUP_PASSPHRASE yo‘q, zaxira faqat shu serverda. sudo bash deploy/setup-jobs.sh"
    return 0
  fi
  STAGE="shifrlash"
  mkdir -p "$OFFSITE"; chmod 755 "$OFFSITE"
  chown "$(stat -c %u:%g .)" "$OFFSITE" 2>/dev/null || true
  cp .env.production "$WORK/env.production"   # a restore on a new server needs its secrets
  git rev-parse HEAD > "$WORK/revision" 2>/dev/null || true
  package="$OFFSITE/clinika-$ts.tar.gpg"
  tar -C "$WORK" -cf - database.sql.gz counts env.production $([ -s "$WORK/revision" ] && echo revision) \
    | gpg --batch --yes --quiet --homedir "$WORK" --pinentry-mode loopback --passphrase-fd 3 --symmetric --cipher-algo AES256 \
        -o "$WORK/package" 3<<< "$passphrase"
  mv "$WORK/package" "$package"
  chmod 644 "$package"
  ls -1t "$OFFSITE"/clinika-*.tar.gpg | tail -n +"$((OFFSITE_LOCAL_KEEP + 1))" | xargs -r rm -f --

  STAGE="serverdan tashqariga yuborish"
  push_remote "$package"
}

restore_test() {
  local file expected user got t n restored
  file="$(newest)"
  [ -n "$file" ] || fail "tiklash sinovi: zaxira topilmadi"
  expected="${file%.sql.gz}.counts"
  user="$(setting DATABASE_USER shifoxona)"
  STAGE="tiklash sinovi ($(basename "$file"))"
  TEST_CONTAINER="clinika-restore-test-$$"
  # No network, no volume, limited memory: it cannot reach or slow down the real database.
  docker run -d --rm --name "$TEST_CONTAINER" --network none --memory 512m \
    -e POSTGRES_USER="$user" -e POSTGRES_DB=restore_test -e POSTGRES_HOST_AUTH_METHOD=trust "$PG_IMAGE" >/dev/null
  n=0
  # The image starts a temporary server first; only the final one listens on TCP.
  until docker exec "$TEST_CONTAINER" pg_isready -q -h 127.0.0.1 -U "$user" -d restore_test; do
    n=$((n + 1)); [ "$n" -lt 60 ] || fail "$STAGE: sinov bazasi ishga tushmadi"
    sleep 1
  done
  # The dump grants rights to the role of the API (see docker/postgres/init.sql); a dump does not carry roles.
  docker exec "$TEST_CONTAINER" psql -q -v ON_ERROR_STOP=1 -U "$user" -d restore_test -c 'CREATE ROLE clinika_app NOLOGIN' >/dev/null
  gunzip -c "$file" | docker exec -i "$TEST_CONTAINER" psql -q -v ON_ERROR_STOP=1 -U "$user" -d restore_test >/dev/null
  got="$(counts_sql | docker exec -i "$TEST_CONTAINER" psql -v ON_ERROR_STOP=1 -qAt -U "$user" -d restore_test)"
  while read -r t n; do
    restored="$(awk -v t="$t" '$1 == t {print $2}' <<< "$got")"
    [ "${restored:-0}" -ge "$n" ] || fail "$STAGE: $t jadvalida $n o‘rniga ${restored:-0} qator"
  done < "$expected"
  date +%s > "$STATE/restore-test.ok"
  log "tiklash sinovi muvaffaqiyatli: $(basename "$file"): $(tr '\n' ' ' <<< "$got")"
}

decrypt() { # FILE [DIR]
  local out="${2:-restore-$(date +%Y%m%d-%H%M%S)}" passphrase
  [ -f "${1:-}" ] || { echo "Fayl topilmadi: ${1:-}"; exit 1; }
  passphrase="$(setting BACKUP_PASSPHRASE "")"
  [ -n "$passphrase" ] || read -r -s -p "Zaxira paroli: " passphrase
  mkdir -p "$out"
  WORK="$(mktemp -d)"
  trap 'rm -rf -- "$WORK"' EXIT
  gpg --batch --quiet --homedir "$WORK" --pinentry-mode loopback --passphrase-fd 3 --decrypt "$1" 3<<< "$passphrase" | tar -C "$out" -xf -
  echo "Ochildi: $out (database.sql.gz, env.production). Tiklash tartibi: docs/deployment.md 3.3"
}

case "$MODE" in
  run) single_run backup; trap finish EXIT; run ;;
  test) single_run restore-test; trap finish EXIT; restore_test ;;
  list) ls -lh "$DIR" "$OFFSITE" 2>/dev/null || true ;;
  decrypt) decrypt "${2:-}" "${3:-}" ;;
  *) sed -n '2,7p' "$0"; exit 1 ;;
esac
