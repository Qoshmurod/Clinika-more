#!/usr/bin/env bash
# Tests for deploy/backup.sh, monitor.sh and setup-jobs.sh in a temporary folder.
# Needs a real Docker daemon (one throw-away Postgres project) and python3 (stands in for Telegram).
# Usage: bash deploy/test/ops.test.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(mktemp -d)"
APP="$ROOT/app folder"          # a space in the path on purpose
REMOTE="$(mktemp -d /dev/shm/clinika-ops.XXXXXX)"   # another disk than $ROOT
PROJECT="clinika-ops-test-$$"
SENT="$ROOT/telegram.log"
PASS=0; FAIL=0
export COMPOSE_FILES="-p $PROJECT -f compose.yml --env-file .env.production"

finish() {
  (cd "$APP" 2>/dev/null && docker compose -p "$PROJECT" -f compose.yml --env-file .env.production down -v >/dev/null 2>&1)
  [ -z "${TG_PID:-}" ] || kill "$TG_PID" 2>/dev/null
  rm -rf "$ROOT" "$REMOTE"
}
trap finish EXIT
ok() { echo "  PASS $1"; PASS=$((PASS + 1)); }
bad() { echo "  FAIL $1"; sed 's/^/       | /' "$ROOT/out" 2>/dev/null | tail -5; FAIL=$((FAIL + 1)); }
assert() { local name="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$name"; else bad "$name"; fi; }
refute() { local name="$1"; shift; if "$@" >/dev/null 2>&1; then bad "$name"; else ok "$name"; fi; }
run() { (cd "$APP" && bash "$@") > "$ROOT/out" 2>&1; }
sent() { cat "$SENT" 2>/dev/null; }
sent_count() { grep -c '^MSG' "$SENT" 2>/dev/null || true; }
sql() { (cd "$APP" && docker compose -p "$PROJECT" -f compose.yml --env-file .env.production exec -T postgres psql -v ON_ERROR_STOP=1 -qAt -U shifoxona -d shifoxona -c "$1"); }

mkdir -p "$APP/deploy/backups"
cp "$HERE"/../{lib,backup,monitor,setup-jobs}.sh "$APP/deploy/"
cat > "$APP/compose.yml" <<'Y'
services:
  postgres:
    image: postgres:16-alpine
    environment: { POSTGRES_USER: shifoxona, POSTGRES_PASSWORD: test, POSTGRES_DB: shifoxona }
Y

python3 - "$SENT" "$ROOT/port" <<'PY' &
import sys, urllib.parse, http.server
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = urllib.parse.parse_qs(self.rfile.read(int(self.headers["Content-Length"])).decode())
        with open(sys.argv[1], "a") as f: f.write("MSG %s %s\n" % (self.path, body["text"][0]))
        self.send_response(200); self.end_headers(); self.wfile.write(b"{}")
    def log_message(self, *a): pass
s = http.server.HTTPServer(("127.0.0.1", 0), H)
open(sys.argv[2], "w").write(str(s.server_port))
s.serve_forever()
PY
TG_PID=$!
for _ in $(seq 50); do [ -s "$ROOT/port" ] && break; sleep 0.1; done
TELEGRAM_API="http://127.0.0.1:$(cat "$ROOT/port")"; export TELEGRAM_API NO_PROXY=127.0.0.1 no_proxy=127.0.0.1

cat > "$APP/.env.production" <<'V'
DATABASE_USER=shifoxona
PUBLIC_APP_URL=http://test.example
SECURITY_TELEGRAM_BOT_TOKEN=123:abc
SECURITY_TELEGRAM_CHAT_ID=42
V

(cd "$APP" && docker compose -p "$PROJECT" -f compose.yml --env-file .env.production up -d >/dev/null 2>&1)
for _ in $(seq 60); do sql 'select 1' >/dev/null 2>&1 && break; sleep 1; done
sleep 2
for t in patients payments payment_transactions queue_tickets visits lab_results users typeorm_migrations; do
  sql "create table $t (id serial primary key, note text); insert into $t (note) select 'Oʻzbek ' || g from generate_series(1, 50) g" || exit 1
done
# Like the real schema: rights of the API's role, which a dump names but does not create
sql 'create role clinika_app nologin; grant select, insert, update, delete on all tables in schema public to clinika_app' || exit 1

echo "backup"
run deploy/backup.sh run
assert "without a passphrase the dump stays on the server" test -n "$(ls "$APP"/deploy/backups/daily-*.sql.gz)"
assert "monthly copy is made" test -n "$(ls "$APP"/deploy/backups/monthly-*.sql.gz)"
refute "nothing is prepared for leaving the server" ls "$APP"/deploy/backups-offsite/clinika-*.gpg

echo "setup-jobs"
CRON_FILE="$ROOT/cron" LOGROTATE_FILE="$ROOT/rotate" SKIP_ROOT_CHECK=1 run deploy/setup-jobs.sh
assert "passphrase is written" grep -Eq '^BACKUP_PASSPHRASE=[0-9a-f]{40}$' "$APP/.env.production"
assert "passphrase is shown once" grep -q 'ZAXIRA PAROLI' "$ROOT/out"
assert "three jobs" test "$(grep -c ' root cd ' "$ROOT/cron")" = 3
cp "$APP/.env.production" "$ROOT/env1"
CRON_FILE="$ROOT/cron" LOGROTATE_FILE="$ROOT/rotate" SKIP_ROOT_CHECK=1 run deploy/setup-jobs.sh
assert "second run keeps the passphrase" cmp "$ROOT/env1" "$APP/.env.production"
echo "BACKUP_REMOTE=$REMOTE" >> "$APP/.env.production"

echo "off-server copy"
touch -d '20 days ago' "$APP/deploy/backups/daily-20200101-000000.sql.gz"
sleep 1
# Run the line cron will run, not a look-alike.
line="$(grep 'backup.sh run' "$ROOT/cron" | sed 's/^.* root //; s/ >> .*//')"
bash -c "$line" > "$ROOT/out" 2>&1
assert "encrypted copy reached the other disk" test -n "$(ls "$REMOTE"/clinika-*.tar.gpg)"
refute "dumps older than BACKUP_KEEP_DAYS are deleted" test -e "$APP/deploy/backups/daily-20200101-000000.sql.gz"
refute "the copy is not readable without the passphrase" tar -tf "$(ls "$REMOTE"/clinika-*.tar.gpg | head -1)"
run deploy/backup.sh decrypt "$(ls "$REMOTE"/clinika-*.tar.gpg | head -1)" "$ROOT/open"
assert "the copy opens with the passphrase" gzip -t "$ROOT/open/database.sql.gz"
assert "the copy holds the settings" grep -q BACKUP_PASSPHRASE "$ROOT/open/env.production"

mkdir -p "$ROOT/bin" "$ROOT/far"
printf '#!/bin/bash\nsrc="${@: -2:1}"; dst="${@: -1}"; cp -- "$src" "${dst#*:}"\n' > "$ROOT/bin/scp"
printf '#!/bin/bash\necho "$*" >> "%s/ssh.log"; bash -c "${@: -1}"\n' "$ROOT" > "$ROOT/bin/ssh"
chmod +x "$ROOT/bin/"*
sleep 1
BACKUP_REMOTE="clinic@backup:$ROOT/far" PATH="$ROOT/bin:$PATH" run deploy/backup.sh run
assert "copy over ssh arrives under its final name" test -n "$(ls "$ROOT"/far/clinika-*.tar.gpg)"
refute "no .part file is left on the remote" ls "$ROOT"/far/*.part

echo "restore test"
run deploy/backup.sh test
assert "the dump restores with all rows" grep -q 'tiklash sinovi muvaffaqiyatli' "$ROOT/out"
newest="$(ls -t "$APP"/deploy/backups/daily-*.sql.gz | head -1)"
sed -i 's/^patients .*/patients 51/' "${newest%.sql.gz}.counts"
before="$(sent_count)"
run deploy/backup.sh test
assert "a dump with missing rows fails the test" test "$?" -ne 0
assert "one alert is sent" test "$(sent_count)" = "$((before + 1))"
assert "the alert names the table" grep -q 'patients jadvalida 51' "$SENT"
refute "no test container is left behind" sh -c "docker ps -a --format '{{.Names}}' | grep clinika-restore-test"

echo "failed backup"
echo "BACKUP_REMOTE=$APP" >> "$APP/.env.production"
run deploy/backup.sh run
assert "a folder on the server's own disk is refused" grep -q 'z diskida' "$SENT"
sed -i '$d' "$APP/.env.production"
sql 'drop table visits'
before="$(sent_count)"; files="$(ls "$APP"/deploy/backups/daily-*.sql.gz | wc -l)"
run deploy/backup.sh run
assert "a broken dump exits with an error and one alert" test "$(sent_count)" = "$((before + 1))"
assert "no half-made dump is stored" test "$(ls "$APP"/deploy/backups/daily-*.sql.gz | wc -l)" = "$files"
assert "no work folder is left behind" test -z "$(ls -d "$APP"/deploy/backups/.work.* 2>/dev/null)"

echo "monitor"
echo '{"status":"ok","redis":"up"}' > "$ROOT/health"
export HEALTH_URL="file://$ROOT/health" WEB_URL="file://$ROOT/health" MONITOR_DISK_PCT=101
rm -rf "$APP/deploy/.agent-state/problems"; : > "$SENT"
run deploy/monitor.sh run; run deploy/monitor.sh run
assert "silent while everything works" test "$(sent_count)" = 0
mv "$ROOT/health" "$ROOT/health.off"
run deploy/monitor.sh run
assert "one bad round is not reported" test "$(sent_count)" = 0
run deploy/monitor.sh run
assert "the second bad round is reported" grep -q 'javob bermayapti' "$SENT"
run deploy/monitor.sh run
assert "the same problem is not repeated" test "$(sent_count)" = 1
mv "$ROOT/health.off" "$ROOT/health"
run deploy/monitor.sh run
assert "recovery is reported" grep -q '✅' "$SENT"
run deploy/monitor.sh run
assert "recovery is reported once" test "$(sent_count)" = 2
: > "$SENT"
MONITOR_DISK_PCT=0 run deploy/monitor.sh run; MONITOR_DISK_PCT=0 run deploy/monitor.sh run
assert "a full disk is reported" grep -q 'Disk ' "$SENT"
: > "$SENT"
echo 1000 > "$APP/deploy/.agent-state/backup.ok"
TELEGRAM_API=http://127.0.0.1:1 run deploy/monitor.sh run; TELEGRAM_API=http://127.0.0.1:1 run deploy/monitor.sh run
run deploy/monitor.sh run
assert "an old backup is reported, also after Telegram was unreachable" grep -q 'zaxira olinmagan' "$SENT"

echo
echo "$PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
