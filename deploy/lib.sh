# Shared helpers of the maintenance scripts (backup.sh, monitor.sh, setup-jobs.sh). Sourced from the project root.
# auto-update.sh keeps its own copies on purpose: it replaces the code it runs from.

# setting NAME DEFAULT — environment, else .env.production, else the default
setting() {
  local name="$1" default="$2" value="${!1:-}"
  if [ -z "$value" ]; then
    value="$( (grep -E "^${name}=" .env.production 2>/dev/null || true) | tail -1 | cut -d= -f2- | tr -d "\"\r")"
  fi
  echo "${value:-$default}"
}

read -r -a COMPOSE_ARGS <<< "${COMPOSE_FILES:--f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production}"
compose() { docker compose "${COMPOSE_ARGS[@]}" "$@"; }

log() { echo "$(date '+%F %T') $*"; }

# Name shown in alerts, so two copies on one server (live and test) are not mixed up.
site_name() {
  local url
  url="$(setting PUBLIC_APP_URL "")"
  url="${url#*://}"
  echo "${url:-$(hostname)}"
}

# notify TEXT — message to the security Telegram chat (the one that gets login codes and control alerts).
# Returns 1 when Telegram is not set up or refuses; the token never appears in the process list or the log.
notify() {
  local token chat
  token="$(setting SECURITY_TELEGRAM_BOT_TOKEN "")"
  chat="$(setting SECURITY_TELEGRAM_CHAT_ID "")"
  if [ -z "$token" ] || [ -z "$chat" ]; then
    log "Telegram sozlanmagan, xabar yuborilmadi: $1"
    return 1
  fi
  if ! printf 'url = "%s/bot%s/sendMessage"\n' "${TELEGRAM_API:-https://api.telegram.org}" "$token" \
    | curl -fsS --max-time 20 -o /dev/null -K - --data-urlencode "chat_id=$chat" --data-urlencode "text=$1" 2>/dev/null; then
    log "XATO: Telegram xabari yuborilmadi"
    return 1
  fi
}

# single_run NAME — exit quietly when another run of the same script in this folder is still working
single_run() {
  mkdir -p deploy/.agent-state
  chmod 700 deploy/.agent-state
  exec 9>"deploy/.agent-state/$1.lock"
  flock -n 9 || exit 0
}
