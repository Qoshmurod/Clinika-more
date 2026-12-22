# Optional, after clinika-f4-deploy.ps1: turn on the patient bot for lab results.
# Make a NEW bot in @BotFather just for patients and paste its token here.
# Do not reuse a bot that runs anywhere else (two programs reading one bot break each other),
# and do not reuse the login-code bot from feature 3.
# To turn the bot off later: empty TELEGRAM_BOT_TOKEN in .env.production and run "up -d backend".

$tok = Read-Host "Patient bot token"
if ($tok -notmatch '^[0-9]+:[A-Za-z0-9_-]{30,}$') { Write-Host "STOP: token looks wrong"; return }
$e = @"
set -e
cd ~/Clinika-feature-cash-report-features
C="--env-file .env.production -p shifoxona -f docker-compose.yml -f docker-compose.prod.yml"
grep -q "lab results module" <(git log -n 30) || { echo "STOP: run clinika-f4-deploy.ps1 first"; exit 1; }
cp .env.production .env.production.before-bot
sed -i '/^TELEGRAM_BOT_TOKEN=/d' .env.production
printf 'TELEGRAM_BOT_TOKEN=%s\n' '$tok' >> .env.production
docker compose `$C up -d backend
sleep 20
docker compose `$C logs --tail 100 backend | grep -i "lab results bot\|TELEGRAM_BOT_TOKEN" | tail -n 5 || true
echo "If you see 'Lab results bot @... is running', open the bot in Telegram and send /start."
"@
($e -replace "`r","") | ssh clinika "bash -s"
