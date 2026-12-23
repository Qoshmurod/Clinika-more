# Moving the data of the old application

How the patient, payment and queue history of an older, single-clinic installation of this application gets into this one,
how to rehearse it, how to switch over after hours and how to go back.

**Rules.** The old database is only read (`pg_dump`). The script writes only to a new database that it creates itself
(`move_...`). The final switch happens only after a successful rehearsal and with the owner's approval.

## 1. Why a restore plus migrations is enough

This application grew out of the old one. The old version has 17 migrations and they are the same files as ours up to
`1793002300000-MeasureScale3`; ours continue from there. So the old data needs no conversion: restore the dump, run the newer
migrations. All ids, receipt numbers, patient codes, passwords and files stay as they are.

The old journal has one row without a file, `PaymentValidUntil1793001000000`. It added `payments.valid_until`, and the next
migration removed that column on both sides, so the row has no effect.

### Tables

| Data | Table (same name, same columns) | Added by newer migrations |
|---|---|---|
| Patients | `patients` | nothing |
| Payments | `payments`, `payment_transactions` | nothing |
| Payment lines | `payment_items` | `package_id`, `package_name` (empty) |
| Closed days | `day_closures`, `day_closure_items` | nothing |
| Queue and visits | `queue_tickets`, `queue_ticket_services`, `queue_counters`, `visits` | nothing |
| Kiosk | `kiosk_requests`, `kiosk_request_items` | nothing |
| Catalog | `services`, `service_price_history`, `doctors`, `doctor_services` | nothing |
| Departments | `departments` | `issues_results` (on for codes `LAB` and `UZI`) |
| Organization contracts | `contracts`, `contract_clients`, `guarantee_letters` (with files) | `contracts.amount_limit` (no limit), `alert_percent`, `alert_level` |
| Patient contracts | `patient_contracts`, `_items`, `_usages`, `_counters` | nothing |
| Staff and access | `users`, `roles`, `user_permissions`, `role_departments`, `user_departments` | nothing |
| Role permissions | `role_permissions` | new codes for the role named "Administrator" |
| Journals | `audit_logs`, `login_history`, `refresh_tokens` | nothing |
| Settings, website | `system_settings`, `website_articles` | `website_articles.images` (empty) |

Laboratory, reagents, equipment, sampling acts, protocols and the results bot are new: their tables start empty.

Every table that belongs to a branch also gets `branch_id`. The old data comes from one clinic, so all of it goes to the main
branch; see [branches.md](branches.md).

### What does not come over by itself

| What | What to do |
|---|---|
| Website videos (files in the `websitemedia` volume, not in the database) | copy the volume, step 4.5 |
| Open sessions | the new copy has its own `JWT_*` secrets, so everyone logs in again with the same login and password |
| New permissions for roles other than "Administrator" | a super admin grants them on the Roles page |
| Entering a forgotten payment for a past day (last change on the old server) | the old code `PAYMENT_BACKDATE` is `PAYMENTS_BACKDATE` here; the script gives it to the same roles and accounts. Here the limit is 31 days back and the day must be open |
| Clinic website | its texts, articles and connection settings (`websiteContent`, `websiteSettings`) come with the database and are read by the same module here. The website keeps working as long as `api.` keeps its address, step 4.7 |
| Settings, permission codes or columns this version does not know | they stay in the database, unused; the report lists them |
| Lab results given out on paper or as files outside the application | they were never in the old database |

After the move the laborant's "waiting for a result" list shows recent old lab and ultrasound visits, because they have no
result file in the application. The list looks back 7 days only, so it clears by itself within a week.

## 2. What the script does

```bash
bash deploy/move-old-data.sh run --not-live PROJECT --name move_YYYYMMDD --dump FILE.sql.gz
```

1. Stops unless the running database belongs to project `PROJECT` **and** was started from this folder. The old application
   uses the default project name `shifoxona`; without this check a new copy with no `COMPOSE_PROJECT_NAME` would reach the live
   database.
2. Checks that the dump is complete and does not switch databases.
3. Creates the database, restores the dump in one transaction and runs the migrations in one transaction.
4. Checks the result:
   - every old table has the same number of rows;
   - every old column of every row has the same value (hashes, all rows, not a sample);
   - counters for receipt numbers and patient codes did not go back;
   - totals are equal: patients, payments by status and method, money received by month and method, tickets, visits, contracts;
   - the schema equals that of a freshly installed application.
5. Prints a report with the totals and ten random receipt numbers for a comparison by eye, and saves it in
   `deploy/backups/moves/`. The report has no names, phones or diagnoses.

It ends with `RESULT: OK` or `RESULT: FAILED` and the reasons. An unknown migration in the old database stops it before
anything is changed.

`drop` deletes a rehearsal database. `accept` protects a checked database: the script will never replace or delete it again.

## 3. Rehearsal

Values used below: old copy `/srv/clinic-old`, project `shifoxona`; test copy `/srv/clinic-test`. The rehearsal database holds real patients: it stays on the server, the test site keeps using its
own database, and the rehearsal database is deleted at the end.

```bash
cd /srv/clinic-test
C="docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production"
docker inspect -f '{{ index .Config.Labels "com.docker.compose.project" }}' "$($C ps -q postgres)"   # the value for --not-live

umask 077; mkdir -p ~/move
time docker exec shifoxona-postgres-1 sh -c 'pg_dump --no-owner --no-acl -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > ~/move/rehearsal.sql.gz
$C build backend
time bash deploy/move-old-data.sh run --not-live PROJECT --name move_rehearsal --dump ~/move/rehearsal.sql.gz
```

Make the dump inside the old container as shown: a newer `pg_dump` writes settings that PostgreSQL 16 refuses.

Then compare the totals with the old application, and the ten receipts with its payments page. Write
down both times: they are the length of the real break.

The report splits money by the method the patient really paid with, like the dashboard. The Reports page of both applications shows
cash of closed days as card, so there compare the sum of cash and card. Clean up:

```bash
bash deploy/move-old-data.sh drop --not-live PROJECT --name move_rehearsal && rm ~/move/rehearsal.sql.gz
```

**Repeat the rehearsal on the version that will go live, in the week before the switch.** Migrations merged in the
meantime were not part of the first one. Every rehearsal needs the owner's approval, because it copies real data. The move itself
takes seconds to minutes; the break is mostly steps 6 to 8 below, so plan 30 minutes.

The migrations create PostgreSQL extensions (`pgcrypto`, `pg_trgm`, `btree_gist`). With Docker Compose nothing has to be done: the
image includes them and the application's database user is the superuser of its container. On another PostgreSQL server the user
needs the right to create extensions.

## 4. Switching over (after hours)

The new application gets its own copy in a new folder, next to the old one. The old copy is stopped, not changed, so going back
is a matter of minutes. The test copy stays as it is.

**Days before**

1. Rehearsal passed; the owner approved the date. Pick an evening after the last patient and after the day is closed.
2. Clone the repository to `/srv/clinic-live` and create `.env.production` there:
   - `COMPOSE_PROJECT_NAME=clinic-live` (never `shifoxona`: that is the old application);
   - free ports: `FRONTEND_PORT=3200`, `BACKEND_PORT=4200`;
   - new `DATABASE_PASSWORD`, `REDIS_PASSWORD`, `JWT_SECRET`, `JWT_REFRESH_SECRET`;
   - public addresses copied from the old `.env.production` (`APP_URL`, `PUBLIC_APP_URL`, `CORS_ORIGINS`, `NUXT_PUBLIC_*`).
     `PUBLIC_APP_URL` must stay the same: QR codes on printed contracts lead there;
   - `RUN_SEED=false`: the accounts and services come from the old database;
   - `TELEGRAM_BOT_TOKEN`, `PAYME_*` and `CLICK_*` empty until the new application is accepted: an online payment taken before going
     back would be missing in the old application.
3. `$C build`, then `$C up -d postgres redis`. Nothing public changes yet.

**The evening** (`$C` is defined as in part 3, in the new folder)

| # | Step | Command |
|---|---|---|
| 1 | Tell the staff to log out. Stop the old application, keep its database running | `cd /srv/clinic-old && docker compose -p shifoxona stop frontend backend` |
| 2 | Final dump | as in part 3, to `~/move/final.sql.gz` |
| 3 | Move | `bash deploy/move-old-data.sh run --not-live clinic-live --name move_YYYYMMDD --dump ~/move/final.sql.gz` |
| 4 | Only if `RESULT: OK` | `bash deploy/move-old-data.sh accept --not-live clinic-live --name move_YYYYMMDD`, then set `DATABASE_NAME=move_YYYYMMDD` in `.env.production` |
| 5 | Website videos | `docker run --rm -v shifoxona_websitemedia:/from:ro -v clinic-live_websitemedia:/to postgres:16-alpine cp -a /from/. /to/` |
| 6 | Start | `$C up -d`, wait for `curl -fsS http://127.0.0.1:4200/api/v1/health` |
| 7 | Switch Caddy: `app.` to port 3200, `api.` to port 4200 | back up the Caddyfile, edit, `caddy validate`, `systemctl reload caddy` |
| 8 | Check | list below |

Check before letting the staff in: log in as super admin and as a cashier; find a patient; open the ten receipts from the report;
compare this month's revenue with the old report; open the clinic website and see that its texts and articles load; see on the
Roles page who has the right to enter a payment for an earlier day; make one payment, print the receipt (its number follows the last old one),
call the ticket, then cancel the payment.

If step 3 fails, start the old application again (`docker compose -p shifoxona start backend frontend`) and stop there.
Nothing else has changed.

## 5. Going back

Possible at any time: the old database is as it was at step 1.

```bash
# 1. Caddy back to 3000 / 4000 (restore the saved Caddyfile), systemctl reload caddy
# 2. in the new folder
$C stop frontend backend
# 3. in the old folder
docker compose -p shifoxona start backend frontend
```

What was entered in the new application after the switch is not in the old one. It must be entered again by hand; take the list
from the payments page (or its export) before step 2. So decide early: **by noon of the first working day**. After that, fix
problems in the new application instead of going back.

## 6. Afterwards

Run `deploy/setup-jobs.sh` in the new folder on the same evening: nightly backups and monitoring must cover the new database, and
the old backup job keeps saving the stopped application (see [deployment.md](deployment.md)).

Keep the old containers, volumes and the final dump for 30 days. Then delete them only with the owner's approval: they hold
patient data.

## 7. Tests

`deploy/test/move-old-data.test.sh` builds a database with the old schema and invented rows, moves it and checks the result, the
guards and the failure cases. It runs in CI, so a new migration that would lose old data turns CI red.

For the same reason a migration that has been merged must not be edited: the move replays all of them on the old data.
