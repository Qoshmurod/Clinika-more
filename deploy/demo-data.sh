#!/usr/bin/env bash
# Fills an EMPTY TEST copy with invented patients, payments and laboratory data, and prints the demo logins once.
#   sudo bash deploy/demo-data.sh
# Refuses a copy that is not marked with DEMO_DATA_ALLOWED=true in .env.production, a site name typed wrongly,
# and any database that already holds a patient or a payment. Never put that line on a real clinic's server.
# A copy filled this way stays a test copy: start the real work with a new, empty database.
set -euo pipefail
cd "$(dirname "$0")/.."
. deploy/lib.sh
site="$(site_name)"; site="${site%%/*}"
if [ "$(setting DEMO_DATA_ALLOWED false)" != true ]; then
  echo "TO‘XTATILDI: bu nusxa test nusxasi deb belgilanmagan ($site)."
  echo "Agar bu haqiqatan test nusxasi bo‘lsa, .env.production ga DEMO_DATA_ALLOWED=true yozing."
  exit 1
fi
echo "O‘ylab topilgan bemorlar va to‘lovlar shu nusxaga yoziladi: $site"
read -r -p "Tasdiqlash uchun sayt nomini yozing: " typed
compose exec -T -e DEMO_DATA_ALLOWED=true -e DEMO_CONFIRM="$typed" backend node dist/database/seeds/run-demo.js
