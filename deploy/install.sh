#!/usr/bin/env bash
# Clinika — one-command installer for a fresh Ubuntu 22.04/24.04 server (Docker Compose + nginx, optional HTTPS).
# Run as root inside the cloned repository:
#   sudo bash deploy/install.sh                                   # http://SERVER_IP
#   sudo bash deploy/install.sh clinic.example.uz admin@mail.uz   # https://clinic.example.uz
# Switches (tests / manual setups): SKIP_DOCKER_INSTALL=1 SKIP_NGINX=1 SKIP_AUTO_UPDATE=1 SKIP_JOBS=1 SKIP_START=1 SKIP_SWAP=1
#   PUBLIC_IP=1.2.3.4   address used when no domain is given (default: first address of `hostname -I`)
#   TIMEZONE=Asia/Tashkent   clinic time zone (also the zone of the nightly UPDATE_TIME)
#   ADMIN_FILE=/root/clinika-admin.txt   where the generated logins/passwords are stored (mode 600)
set -euo pipefail
cd "$(dirname "$0")/.."
DOMAIN="${1:-}"
EMAIL="${2:-}"
ENV_FILE=".env.production"
ADMIN_FILE="${ADMIN_FILE:-/root/clinika-admin.txt}"
COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file "$ENV_FILE")

[ "$(id -u)" -eq 0 ] || { echo "Iltimos, root sifatida ishga tushiring: sudo bash deploy/install.sh"; exit 1; }
if [ -n "$DOMAIN" ] && ! [[ "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]]; then
  echo "Domen noto‘g‘ri: $DOMAIN"; exit 1
fi
if [ -n "$DOMAIN" ] && [ -z "$EMAIL" ]; then
  echo "Domen berilgan, lekin email yo‘q: HTTPS sertifikati uchun email kerak."
  echo "Foydalanish: sudo bash deploy/install.sh $DOMAIN admin@mail.uz   (yoki domensiz: IP bo‘yicha http)"
  exit 1
fi
if [ -n "$EMAIL" ] && ! [[ "$EMAIL" =~ ^[^[:space:]@]+@[^[:space:]@]+$ ]]; then
  echo "Email noto‘g‘ri: $EMAIL"; exit 1
fi
export DEBIAN_FRONTEND=noninteractive

APT_UPDATED=0
apt_update_once() { [ "$APT_UPDATED" = 1 ] || { apt-get update -y -qq && APT_UPDATED=1; }; }
need_pkgs() { # install the packages whose command is missing
  local missing=() cmd
  for cmd in "$@"; do command -v "$cmd" >/dev/null 2>&1 || missing+=("$cmd"); done
  [ "${#missing[@]}" -eq 0 ] || { apt_update_once && apt-get install -y -qq "${missing[@]}"; }
}

echo "==> 1/7 Docker"
need_pkgs git openssl
if [ "${SKIP_DOCKER_INSTALL:-0}" != "1" ]; then
  if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
    apt_update_once
    apt-get install -y docker.io docker-compose-v2 || { apt-get install -y curl && curl -fsSL https://get.docker.com | sh; }
  fi
  systemctl enable --now docker 2>/dev/null || service docker start 2>/dev/null || true
fi

echo "==> 2/7 Swap (build uchun xotira zaxirasi)"
if [ "${SKIP_SWAP:-0}" != "1" ] && [ "$(awk '/^MemTotal:/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 99999)" -lt 2048 ] \
  && [ "$(swapon --show 2>/dev/null | wc -l)" -eq 0 ] && [ ! -f /swapfile ]; then
  { fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile \
    && echo '/swapfile none swap sw 0 0' >> /etc/fstab; } || echo "Ogohlantirish: swap yaratib bo‘lmadi, davom etilmoqda"
fi

echo "==> 3/7 $ENV_FILE"
rand_hex() { openssl rand -hex "$1"; }
rand_pw() { openssl rand -base64 24 | tr -d '/+=\n' | cut -c1-16; }
set_env() { # KEY VALUE — replace the line or append it
  if grep -q "^$1=" "$ENV_FILE"; then sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"; else echo "$1=$2" >> "$ENV_FILE"; fi
}
NEW_ENV=0
if [ ! -f "$ENV_FILE" ]; then
  # A database volume left by an earlier install, but its .env.production is gone: a new file would bring a new
  # DATABASE_PASSWORD, which the existing database does not accept (postgres keeps the password it was created with).
  PGDATA_VOLUME="${COMPOSE_PROJECT_NAME:-shifoxona}_pgdata"
  if command -v docker >/dev/null 2>&1 && docker volume inspect "$PGDATA_VOLUME" >/dev/null 2>&1; then
    echo "XATO: $ENV_FILE yo‘q, lekin mavjud baza topildi (docker volume $PGDATA_VOLUME)."
    echo "Yangi $ENV_FILE yangi DATABASE_PASSWORD yaratadi — mavjud baza uni qabul qilmaydi va dastur ishga tushmaydi."
    echo "Eski $ENV_FILE ni (zaxiradan) joyiga qo‘yib, skriptni qayta ishga tushiring."
    echo "Bazani ataylab yangidan boshlash uchun (BARCHA MA’LUMOT O‘CHADI): docker volume rm $PGDATA_VOLUME"
    exit 1
  fi
  NEW_ENV=1
  if [ -n "$DOMAIN" ]; then
    ORIGIN="https://$DOMAIN"
  else
    IP="${PUBLIC_IP:-$(hostname -I 2>/dev/null | awk '{print $1}')}"
    ORIGIN="http://${IP:-localhost}"
  fi
  ADMIN_PASS="$(rand_pw)"
  KIOSK_PASS="$(rand_pw)"
  ( umask 077; cp .env.example "$ENV_FILE" )
  set_env NODE_ENV production
  set_env DATABASE_PASSWORD "$(rand_hex 16)"
  set_env JWT_SECRET "$(rand_hex 32)"
  set_env JWT_REFRESH_SECRET "$(rand_hex 32)"
  set_env REDIS_PASSWORD "$(rand_hex 16)"
  set_env SEED_ADMIN_PASSWORD "$ADMIN_PASS"
  set_env SEED_KIOSK_PASSWORD "$KIOSK_PASS"
  set_env SEED_DEMO_DATA false
  set_env PUBLIC_APP_URL "$ORIGIN"
  set_env CORS_ORIGINS "$ORIGIN"
  set_env APP_URL "$ORIGIN"
  set_env NUXT_PUBLIC_API_BASE "$ORIGIN/api/v1"
  set_env NUXT_PUBLIC_WS_URL "$ORIGIN"
  set_env TIMEZONE "${TIMEZONE:-Asia/Tashkent}"
  set_env UPDATE_TIME 22:00
  set_env UPDATE_BRANCH main
  chmod 600 "$ENV_FILE"
  # The generated logins are shown once and kept only here (root-only file) — nowhere else, never in git.
  ( umask 077; printf 'admin01 / %s\npanel01 / %s\n' "$ADMIN_PASS" "$KIOSK_PASS" > "$ADMIN_FILE" )
  chmod 600 "$ADMIN_FILE"
else
  echo "$ENV_FILE mavjud — o‘zgartirilmadi (parollar qayta yaratilmaydi)"
fi
# Host ports of the containers (docker-compose.prod.yml publishes ${FRONTEND_PORT}/${BACKEND_PORT} on 127.0.0.1):
# the health check and nginx use the same ones.
env_port() { # NAME DEFAULT
  local value
  value="$( (grep -E "^$1=" "$ENV_FILE" || true) | tail -1 | cut -d= -f2- | tr -d "\"' \r")"
  value="${value:-$2}"
  if ! [[ "$value" =~ ^[0-9]{1,5}$ ]] || [ "$value" -lt 1 ] || [ "$value" -gt 65535 ]; then
    echo "$ENV_FILE: $1 noto‘g‘ri port: $value" >&2
    return 1
  fi
  echo "$value"
}
BACKEND_PORT="$(env_port BACKEND_PORT 4000)" || exit 1
FRONTEND_PORT="$(env_port FRONTEND_PORT 3000)" || exit 1

mkdir -p deploy/state deploy/update-request deploy/backups deploy/.agent-state
chmod 700 deploy/backups deploy/.agent-state   # dumps and the update agent's own state: root only
# deploy/state: published by the host agent, mounted read-only into the container -> root-owned (also re-owns older installs)
chown root:root deploy/state 2>/dev/null || true
chmod 755 deploy/state
# deploy/update-request: the one path the backend container (uid 1000) writes (the "update now" request)
chown 1000:1000 deploy/update-request 2>/dev/null || true
chmod 755 deploy/update-request

echo "==> 4/7 Dasturni yig'ish va ishga tushirish (birinchi marta 3-8 daqiqa)"
if [ "${SKIP_START:-0}" != "1" ]; then
  need_pkgs curl
  # docker-compose.prod.yml uses !override / !reset (compose >= 2.24.4)
  COMPOSE_VERSION="$(docker compose version --short 2>/dev/null | sed 's/^v//')"
  if [ -z "$COMPOSE_VERSION" ] || [ "$(printf '%s\n2.24.4\n' "$COMPOSE_VERSION" | sort -V | head -1)" != "2.24.4" ]; then
    echo "Docker Compose >= 2.24.4 kerak (hozir: ${COMPOSE_VERSION:-yo‘q}). Docker'ni yangilang: https://docs.docker.com/engine/install/ubuntu/"
    exit 1
  fi
  "${COMPOSE[@]}" up -d --build
  ok=0
  for _ in $(seq 1 100); do   # up to ~5 minutes: migrations + seed run at container start
    if curl -fs -o /dev/null "http://127.0.0.1:${BACKEND_PORT}/api/v1/health" && curl -fs -o /dev/null "http://127.0.0.1:${FRONTEND_PORT}/"; then ok=1; break; fi
    sleep 3
  done
  [ "$ok" = "1" ] || { echo "Dastur ishga tushmadi. Log: ${COMPOSE[*]} logs --tail=100 backend frontend"; exit 1; }
else
  echo "SKIP_START=1 — ishga tushirish o‘tkazib yuborildi"
fi

echo "==> 5/7 nginx${DOMAIN:+ va HTTPS}"
HTTPS_OK=0
if [ "${SKIP_NGINX:-0}" != "1" ]; then
  apt_update_once
  apt-get install -y nginx
  sed -e "s/__SERVER_NAME__/${DOMAIN:-_}/" -e "s/__BACKEND_PORT__/${BACKEND_PORT}/g" -e "s/__FRONTEND_PORT__/${FRONTEND_PORT}/g" \
    deploy/nginx.conf.template > /etc/nginx/sites-available/clinika
  ln -sf /etc/nginx/sites-available/clinika /etc/nginx/sites-enabled/clinika
  rm -f /etc/nginx/sites-enabled/default
  nginx -t
  systemctl enable nginx
  systemctl reload-or-restart nginx   # also starts an nginx that was installed but stopped
  if command -v ufw >/dev/null 2>&1 && ufw status | grep -q active; then ufw allow 'Nginx Full' >/dev/null; fi
  if [ -n "$DOMAIN" ] && [ -n "$EMAIL" ]; then
    HTTPS_OK=0
    if apt-get install -y certbot python3-certbot-nginx \
      && certbot --nginx -d "$DOMAIN" -m "$EMAIL" --agree-tos --non-interactive --redirect; then
      HTTPS_OK=1
      if grep -q "^CORS_ORIGINS=http://$DOMAIN\$" "$ENV_FILE"; then   # an earlier run fell back to http: certificate exists now
        ORIGIN="https://$DOMAIN"
        for key in PUBLIC_APP_URL CORS_ORIGINS APP_URL NUXT_PUBLIC_WS_URL; do set_env "$key" "$ORIGIN"; done
        set_env NUXT_PUBLIC_API_BASE "$ORIGIN/api/v1"
        [ "${SKIP_START:-0}" = "1" ] || "${COMPOSE[@]}" up -d || true
      fi
    else
      echo "OGOHLANTIRISH: HTTPS sertifikati olinmadi (DNS $DOMAIN ni shu serverga yo‘naltiryaptimi?). Sayt http bo‘yicha ishlaydi;"
      echo "keyinroq: certbot --nginx -d $DOMAIN -m $EMAIL --agree-tos --redirect, so‘ng $ENV_FILE dagi manzillarni https ga o‘zgartiring"
      if [ "$NEW_ENV" = 1 ]; then   # never leave https URLs without a certificate
        ORIGIN="http://$DOMAIN"
        for key in PUBLIC_APP_URL CORS_ORIGINS APP_URL NUXT_PUBLIC_WS_URL; do set_env "$key" "$ORIGIN"; done
        set_env NUXT_PUBLIC_API_BASE "$ORIGIN/api/v1"
        [ "${SKIP_START:-0}" = "1" ] || "${COMPOSE[@]}" up -d || true
      fi
    fi
  fi
fi

echo "==> 6/7 Avto-yangilanish, zaxira va kuzatuv"
if [ "${SKIP_AUTO_UPDATE:-0}" != "1" ]; then
  APP_DIR="$(pwd)"
  git config --global --get-all safe.directory 2>/dev/null | grep -qxF "$APP_DIR" || git config --global --add safe.directory "$APP_DIR" 2>/dev/null || true
  git remote get-url origin >/dev/null 2>&1 || echo "Ogohlantirish: git 'origin' remote yo‘q — avto-yangilanish ishlamaydi (docs/deployment.md)"
  # cron hands the command to bash: the directory is shell-quoted (it may contain spaces, quotes, `$`), and every `%`
  # is escaped — cron turns a bare `%` into a newline.
  CRON_DIR="$(printf '%q' "$APP_DIR")"
  CRON_DIR="${CRON_DIR//%/\\%}"
  cat > /etc/cron.d/clinika-auto-update <<CRON
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
* * * * * root cd ${CRON_DIR} && bash deploy/auto-update.sh auto >> /var/log/clinika-update.log 2>&1
CRON
  chmod 644 /etc/cron.d/clinika-auto-update
  bash deploy/auto-update.sh check || true
fi
if [ "${SKIP_JOBS:-0}" != "1" ]; then
  echo "    Zaxira va kuzatuv"
  # The app itself already works: a problem here must not look like a failed install.
  bash deploy/setup-jobs.sh || echo "OGOHLANTIRISH: zaxira va kuzatuv yoqilmadi, keyinroq: sudo bash deploy/setup-jobs.sh"
fi

echo "==> 7/7 Tayyor"
if [ -n "$DOMAIN" ]; then
  # skipped nginx (test/manual) keeps the planned https URL; a failed certbot run means plain http for now
  if [ "$HTTPS_OK" = 1 ] || [ "${SKIP_NGINX:-0}" = "1" ]; then URL="https://$DOMAIN"; else URL="http://$DOMAIN"; fi
else
  URL="http://${PUBLIC_IP:-$(hostname -I 2>/dev/null | awk '{print $1}')}"
fi
echo
echo "================ TAYYOR ================"
echo "Manzil:  $URL"
if [ "$NEW_ENV" = "1" ]; then
  echo "Login:   admin01   Parol: $ADMIN_PASS"
  echo "Kiosk:   panel01   Parol: $KIOSK_PASS"
  echo "(faqat $ADMIN_FILE da saqlandi, chmod 600; birinchi kirishda parolni almashtirish so‘raladi)"
else
  echo "Loginlar mavjud o‘rnatishdan (agar yaratilgan bo‘lsa: $ADMIN_FILE)"
fi
echo "Loglar:  ${COMPOSE[*]} logs -f backend"
echo "Yangilanish: har kuni $(grep -E '^UPDATE_TIME=' "$ENV_FILE" | cut -d= -f2) da yoki tizimdagi «Hozir yangilash» tugmasi bilan (log: /var/log/clinika-update.log)"
