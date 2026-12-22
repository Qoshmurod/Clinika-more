# Optional, after clinika-f3-deploy.ps1: turn on the Telegram login code for the super admin.
# Use a bot token and YOUR OWN private chat id with that bot (send /start to the bot first).
# Do not use a group chat id: everyone in the group would see the login codes.
# The bot is only used to send messages, so a bot that already runs elsewhere can be reused.
# If Telegram ever stops working: set SECURITY_2FA_ENABLED=false in .env.production and run "up -d backend".

$tok = Read-Host "Bot token"
$chat = Read-Host "Your Telegram chat id"
if ($tok -notmatch '^[0-9]+:[A-Za-z0-9_-]+$' -or $chat -notmatch '^-?[0-9]+$') { Write-Host "STOP: token or chat id looks wrong"; return }
$e = @"
set -e
cd ~/Clinika-feature-cash-report-features
C="--env-file .env.production -p shifoxona -f docker-compose.yml -f docker-compose.prod.yml"
grep -q "Telegram login code" <(git log -n 30) || { echo "STOP: run clinika-f3-deploy.ps1 first"; exit 1; }
cp .env.production .env.production.before-2fa
sed -i '/^SECURITY_TELEGRAM_BOT_TOKEN=/d;/^SECURITY_TELEGRAM_CHAT_ID=/d;/^SECURITY_2FA_ENABLED=/d' .env.production
printf 'SECURITY_TELEGRAM_BOT_TOKEN=%s\nSECURITY_TELEGRAM_CHAT_ID=%s\nSECURITY_2FA_ENABLED=true\n' '$tok' '$chat' >> .env.production
docker compose `$C up -d backend
sleep 15
docker compose `$C ps backend
echo "Telegram login code: ON. Sign out and sign in as the super admin to test it."
"@
($e -replace "`r","") | ssh clinika "bash -s"
