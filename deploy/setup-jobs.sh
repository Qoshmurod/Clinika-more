#!/usr/bin/env bash
# Turns on the nightly backup, the weekly restore test and the monitor for this copy of the app. Safe to run again.
#   sudo bash deploy/setup-jobs.sh
# Works for a copy installed by hand too: COMPOSE_FILES / COMPOSE_PROJECT_NAME given here are written into the cron file.
# Tests: CRON_FILE=/path LOGROTATE_FILE=/path SKIP_ROOT_CHECK=1
set -euo pipefail
cd "$(dirname "$0")/.."
. deploy/lib.sh
[ "$(id -u)" -eq 0 ] || [ "${SKIP_ROOT_CHECK:-0}" = 1 ] || { echo "Root sifatida ishga tushiring: sudo bash deploy/setup-jobs.sh"; exit 1; }
[ -f .env.production ] || { echo ".env.production topilmadi: avval dasturni o‘rnating"; exit 1; }
command -v gpg >/dev/null 2>&1 || apt-get install -y -qq gnupg

NEW_PASSPHRASE=""
if [ -z "$(setting BACKUP_PASSPHRASE "")" ]; then
  NEW_PASSPHRASE="$(openssl rand -hex 20)"
  sed -i '/^BACKUP_PASSPHRASE=/d' .env.production
  [ -z "$(tail -c1 .env.production)" ] || echo >> .env.production
  echo "BACKUP_PASSPHRASE=$NEW_PASSPHRASE" >> .env.production
fi

APP_DIR="$(pwd)"
# One cron file per folder: a live and a test copy can share a server. cron ignores file names with dots.
NAME="clinika-jobs-$(basename "$APP_DIR" | tr -c 'A-Za-z0-9\n' '-')-$(printf '%s' "$APP_DIR" | cksum | cut -d' ' -f1)"
CRON_FILE="${CRON_FILE:-/etc/cron.d/$NAME}"
CRON_DIR="$(printf '%q' "$APP_DIR")"
CRON_DIR="${CRON_DIR//%/\\%}"
BACKUP_TIME="$(setting BACKUP_TIME 02:30)"
[[ "$BACKUP_TIME" =~ ^([01][0-9]|2[0-3]):[0-5][0-9]$ ]] || { echo "BACKUP_TIME noto‘g‘ri: $BACKUP_TIME (HH:MM)"; exit 1; }
# cron runs on the server's clock; BACKUP_TIME is the clinic's.
read -r B_MIN B_HOUR < <(date -d "TZ=\"$(setting TIMEZONE Asia/Tashkent)\" $BACKUP_TIME" '+%-M %-H')
{
  echo "SHELL=/bin/bash"
  echo "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
  [ -z "${COMPOSE_FILES:-}" ] || echo "COMPOSE_FILES=\"$COMPOSE_FILES\""
  [ -z "${COMPOSE_PROJECT_NAME:-}" ] || echo "COMPOSE_PROJECT_NAME=$COMPOSE_PROJECT_NAME"
  echo "$B_MIN $B_HOUR * * * root cd $CRON_DIR && bash deploy/backup.sh run >> /var/log/clinika-backup.log 2>&1"
  echo "$B_MIN $(((B_HOUR + 1) % 24)) * * 0 root cd $CRON_DIR && bash deploy/backup.sh test >> /var/log/clinika-backup.log 2>&1"
  echo "*/5 * * * * root cd $CRON_DIR && bash deploy/monitor.sh run >> /var/log/clinika-monitor.log 2>&1"
} > "$CRON_FILE"
chmod 644 "$CRON_FILE"

cat > "${LOGROTATE_FILE:-/etc/logrotate.d/clinika}" <<'ROTATE'
/var/log/clinika-*.log {
  weekly
  rotate 8
  compress
  missingok
  notifempty
}
ROTATE

echo "Yoqildi: $CRON_FILE"
echo "  zaxira har kuni $BACKUP_TIME, tiklash sinovi haftada bir, kuzatuv har 5 daqiqada"
if [ -n "$NEW_PASSPHRASE" ]; then
  echo
  echo "ZAXIRA PAROLI: $NEW_PASSPHRASE"
  echo "Uni serverdan tashqarida saqlang (qog‘oz yoki parol menejeri). Server yo‘qolsa, bu parolsiz zaxira OCHILMAYDI."
fi
if [ -z "$(setting SECURITY_TELEGRAM_BOT_TOKEN "")" ]; then echo "Ogohlantirish: SECURITY_TELEGRAM_BOT_TOKEN yo‘q, ogohlantirishlar yuborilmaydi"; fi
echo "Hozir sinab ko‘ring: sudo bash deploy/backup.sh run && sudo bash deploy/backup.sh test && sudo bash deploy/monitor.sh test"
