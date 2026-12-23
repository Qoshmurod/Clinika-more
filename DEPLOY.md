# Deploying Clinica-full (Clinika + 7 new features)

This folder is the full Clinika code with all new features applied: day reopen and
back-dated payments, article pictures, login lockout and Telegram 2FA, lab results with
the patient Telegram bot, contract balance alerts, reagent stock and the monthly comparison.
It has no `.env` file. Keep the one already on your server.

## What happens by itself
- Database migrations run when the backend container starts (`backend/docker-entrypoint.sh`).
  They only add tables and columns; existing data stays.
- The "Administrator" role gets the new lab-results and reagent permissions.
  The super admin grants them to other staff on the Permissions page.
- Everything except the Telegram parts works without new settings.

## Steps on the server
1. Back up the database first:
   ```bash
   mkdir -p ~/zaxira
   docker exec shifoxona-postgres-1 sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > ~/zaxira/before-full-$(date +%Y%m%d-%H%M).sql.gz
   ls -l ~/zaxira   # the file must not be tiny
   ```
2. Tag the current images so you can roll back:
   ```bash
   C="--env-file .env.production -p shifoxona -f docker-compose.yml -f docker-compose.prod.yml"
   for s in backend frontend; do docker tag "$(docker compose $C images -q $s | head -n1)" shifoxona-$s:before-full; done
   ```
3. Put the new code in place and keep your existing `.env.production` next to it
   (copy it over, never commit it).
4. Rebuild and start:
   ```bash
   docker compose $C build backend frontend
   docker compose $C up -d backend frontend
   docker compose $C logs --tail 100 backend | grep -i -E "migration|error"
   ```

## Optional Telegram settings (`.env.production`)
| Variable | Used for | Empty means |
|---|---|---|
| `SECURITY_TELEGRAM_BOT_TOKEN`, `SECURITY_TELEGRAM_CHAT_ID` | 2FA login code for the super admin; lockout, contract and low-stock alerts | login without a code, no alerts |
| `SECURITY_2FA_ENABLED` | `false` turns off only the login code | default `true` |
| `TELEGRAM_BOT_TOKEN` | patient bot that sends lab results | bot off |
| `ESKIZ_*`, `SMS_*` | SMS to patients, see `docs/sms.md` | SMS off |
| `PAYME_*`, `CLICK_*` | online payments, see `docs/online-payments.md` | provider off |

After changing them: `docker compose $C up -d backend`.
The scripts in `deploy-tools/` set these from PowerShell on your PC
(they expect the server repo at `~/Clinika-feature-cash-report-features`; edit the `cd` line if yours differs).

**Warning:** before turning on 2FA, make sure `SECURITY_TELEGRAM_CHAT_ID` is YOUR OWN private
chat with that bot (send /start to the bot first). A wrong chat id sends the login code elsewhere
and locks the super admin out. Use a separate new bot for `TELEGRAM_BOT_TOKEN`.

## Rollback
The new migrations only add tables and columns (with defaults), so the old code can run on them and going back only needs the old images:
```bash
docker tag shifoxona-backend:before-full shifoxona-backend:latest
docker tag shifoxona-frontend:before-full shifoxona-frontend:latest
docker compose $C up -d --no-build backend frontend
```
Put the old code folder back too, so a later `build` does not bring the new code again.
Restore the database from the backup only if data itself must go back (this replaces everything entered since):
```bash
docker compose $C stop backend
gunzip -c ~/zaxira/before-full-YYYYMMDD-HHMM.sql.gz | docker exec -i shifoxona-postgres-1 sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB"'
```
