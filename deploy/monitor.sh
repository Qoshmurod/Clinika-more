#!/usr/bin/env bash
# Watches the app from the server and tells the security Telegram chat when something breaks and when it is fixed.
# Runs from cron every 5 minutes (setup-jobs.sh). Checks: API, database, Redis, web page, disk, backups, HTTPS certificate.
#   sudo bash deploy/monitor.sh           one round
#   sudo bash deploy/monitor.sh status    print the checks, send nothing
#   sudo bash deploy/monitor.sh test      send a test message
# A problem is reported on its second round in a row (a restart takes a few minutes), then again every 12 hours.
# It cannot report that the whole server is off: point an outside uptime service at <site>/api/v1/health for that.
# Settings: MONITOR_DISK_PCT=85  MONITOR_BACKUP_HOURS=30  MONITOR_OFFSITE_DAYS=3  MONITOR_CERT_DAYS=14
set -uo pipefail
cd "$(dirname "$0")/.."
. deploy/lib.sh
export TZ="$(setting TIMEZONE Asia/Tashkent)"
MODE="${1:-run}"
STATE="deploy/.agent-state"
PROBLEMS="$STATE/problems"      # one file per open problem: "<rounds> <last alert, unix time>"
REPEAT=$((12 * 3600))
NOW="$(date +%s)"
SITE="$(site_name)"
RESULTS=()

add() { RESULTS+=("$1|$2|$3"); }   # key | ok/bad | text

check_app() {
  local port body
  port="$(setting BACKEND_PORT 4000)"
  if body="$(curl -fsS --max-time 10 "${HEALTH_URL:-http://127.0.0.1:$port/api/v1/health}" 2>/dev/null)"; then
    add api ok "Dastur (API) va baza ishlayapti"
    if grep -q '"redis":"up"' <<< "$body"; then add redis ok "Redis ishlayapti"; else add redis bad "Redis ishlamayapti: navbat ekranlari jonli yangilanmaydi"; fi
  else
    add api bad "Dastur (API) yoki baza javob bermayapti"
  fi
  port="$(setting FRONTEND_PORT 3000)"
  if curl -fsS --max-time 10 -o /dev/null "${WEB_URL:-http://127.0.0.1:$port/}" 2>/dev/null; then add web ok "Sahifa ochilyapti"; else add web bad "Sahifa ochilmayapti"; fi
}

check_disk() {
  local limit used docker_root path worst=0 where=""
  limit="$(setting MONITOR_DISK_PCT 85)"
  docker_root="$(docker info -f '{{.DockerRootDir}}' 2>/dev/null || true)"
  for path in . "${docker_root:-.}"; do
    used="$(df -P "$path" 2>/dev/null | awk 'NR==2 {gsub("%", "", $5); print $5}')"
    if [ "${used:-0}" -gt "$worst" ]; then worst="$used"; where="$path"; fi
  done
  if [ "$worst" -ge "$limit" ]; then add disk bad "Disk $worst% to‘lgan (chegara $limit%)"; else add disk ok "Disk $worst% band"; fi
}

age_ok() { # FILE SECONDS
  local at
  at="$(cat "$1" 2>/dev/null || echo 0)"
  [[ "$at" =~ ^[0-9]+$ ]] && [ $((NOW - at)) -le "$2" ]
}

check_backup() {
  local hours days pulled="deploy/backups-offsite/last-pull"
  hours="$(setting MONITOR_BACKUP_HOURS 30)"
  days="$(setting MONITOR_OFFSITE_DAYS 3)"
  if age_ok "$STATE/backup.ok" $((hours * 3600)); then add backup ok "Oxirgi zaxira $hours soat ichida olingan"; else add backup bad "Oxirgi $hours soatda zaxira olinmagan"; fi
  # Pushed by backup.sh, or pulled by a computer (it touches last-pull after a good copy).
  if age_ok "$STATE/offsite.ok" $((days * 86400)) || [ -n "$(find "$pulled" -mtime "-$days" 2>/dev/null)" ]; then
    add offsite ok "Zaxiraning serverdan tashqari nusxasi bor"
  else
    add offsite bad "Zaxira $days kundan beri serverdan tashqariga ko‘chirilmagan"
  fi
  if [ ! -e "$STATE/restore-test.ok" ] || age_ok "$STATE/restore-test.ok" $((9 * 86400)); then :; else add restore bad "Zaxirani tiklash sinovi 9 kundan beri o‘tmagan"; fi
}

check_cert() {
  local url host days end
  url="$(setting PUBLIC_APP_URL "")"
  [[ "$url" == https://* ]] || return 0
  host="${url#https://}"; host="${host%%/*}"
  days="$(setting MONITOR_CERT_DAYS 14)"
  end="$(timeout 15 openssl s_client -connect "${host%%:*}:443" -servername "${host%%:*}" </dev/null 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)"
  if [ -z "$end" ]; then add cert bad "HTTPS sertifikatini tekshirib bo‘lmadi: $host"
  elif [ $(( ($(date -d "$end" +%s) - NOW) / 86400 )) -lt "$days" ]; then add cert bad "HTTPS sertifikati $days kundan kam vaqtda tugaydi: $host"
  else add cert ok "HTTPS sertifikati yaroqli"; fi
}

report() {
  local r key state text file rounds last bad="" fixed=""
  mkdir -p "$PROBLEMS"
  local -a alerted=() cleared=()
  for r in "${RESULTS[@]}"; do
    IFS='|' read -r key state text <<< "$r"
    file="$PROBLEMS/$key"
    rounds=0; last=0
    [ -f "$file" ] && read -r rounds last < "$file"
    if [ "$state" = ok ]; then
      if [ "${last:-0}" -gt 0 ]; then fixed+="✅ $text"$'\n'; cleared+=("$file"); else rm -f "$file"; fi
    else
      rounds=$((rounds + 1))
      echo "$rounds ${last:-0}" > "$file"
      if [ "$rounds" -ge 2 ] && [ $((NOW - ${last:-0})) -ge "$REPEAT" ]; then bad+="🔴 $text"$'\n'; alerted+=("$file $rounds"); fi
    fi
  done
  [ -n "$bad$fixed" ] || return 0
  log "$(tr '\n' ' ' <<< "$bad$fixed")"
  # An alert counts as sent only when Telegram accepted it; otherwise the next round tries again.
  notify "$SITE"$'\n'"$bad$fixed" || return 0
  for r in ${alerted[@]+"${alerted[@]}"}; do echo "${r##* } $NOW" > "${r% *}"; done
  for r in ${cleared[@]+"${cleared[@]}"}; do rm -f "$r"; done
}

case "$MODE" in
  test) notify "✅ $SITE: kuzatuv xabarlari ishlayapti" && echo "Yuborildi" ;;
  run | status)
    [ "$MODE" = status ] || single_run monitor
    check_app; check_disk; check_backup; check_cert
    if [ "$MODE" = status ]; then
      for r in "${RESULTS[@]}"; do IFS='|' read -r _ s x <<< "$r"; [ "$s" = ok ] && echo "OK    $x" || echo "XATO  $x"; done
    else
      report
    fi ;;
  *) echo "usage: $0 [run|status|test]"; exit 1 ;;
esac
