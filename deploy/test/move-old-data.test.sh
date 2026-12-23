#!/usr/bin/env bash
# Tests deploy/move-old-data.sh on a real PostgreSQL with invented data. Needs psql, pg_dump and `npm run build` in backend/.
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=... bash deploy/test/move-old-data.test.sh
# Creates and deletes only the databases move_test_* on that server. BACKEND_DIR overrides ../../backend.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd -P)"
REPO="$(cd "$HERE/../.." && pwd -P)"
export BACKEND_DIR="${BACKEND_DIR:-$REPO/backend}" PGHOST="${PGHOST:?}" PGUSER="${PGUSER:?}" PGPASSWORD="${PGPASSWORD:?}" PGPORT="${PGPORT:-5432}"
export DATABASE_HOST="$PGHOST" DATABASE_PORT="$PGPORT" DATABASE_USER="$PGUSER" DATABASE_PASSWORD="$PGPASSWORD" NODE_ENV=test
unset PGDATABASE
T="$(mktemp -d)"
OLD=move_test_source NEW=move_test_target
sql() { psql -X -q -v ON_ERROR_STOP=1 -At -d "$1" -c "$2"; }
drop_databases() { for db in "$OLD" "$NEW" "${NEW}_ref"; do sql postgres "DROP DATABASE IF EXISTS $db" 2>/dev/null; done; }
trap 'drop_databases; rm -rf "$T"' EXIT
PASS=0; FAIL=0
ok() { echo "  PASS $1"; PASS=$((PASS + 1)); }
bad() { echo "  FAIL $1"; sed 's/^/       /' "$T/out" | tail -15; FAIL=$((FAIL + 1)); }

# The script runs from its own copy of the repository layout, so reports do not land in the real deploy/backups
mkdir -p "$T/app/deploy" "$T/bin"
cp "$REPO/deploy/move-old-data.sh" "$T/app/deploy/"
install -m 755 "$HERE/old-data/docker" "$T/bin/docker"
export FAKE_PROJECT=clinika-new FAKE_DIR="$(cd "$T/app" && pwd -P)"
move() { ( cd "$T" && PATH="$T/bin:$PATH" bash app/deploy/move-old-data.sh "$@" ) > "$T/out" 2>&1; }
succeeds() { local name="$1"; shift; if move "$@"; then ok "$name"; else bad "$name"; fi; }
refuses() { local name="$1" text="$2"; shift 2; if ! move "$@" && grep -q -- "$text" "$T/out"; then ok "$name"; else bad "$name"; fi; }
reported() { if grep -q -- "$2" "$T/out"; then ok "$1"; else bad "$1"; fi; }
is() { if [ "$2" = "$3" ]; then ok "$1"; else echo "$2 != $3" > "$T/out"; bad "$1"; fi; }
exists() { sql postgres "SELECT count(*) FROM pg_database WHERE datname = '$NEW'"; }
TARGET=(--not-live clinika-new --name "$NEW")

drop_databases
echo "old database"
sql postgres "CREATE DATABASE $OLD TEMPLATE template0"
( cd "$BACKEND_DIR" && DATABASE_NAME="$OLD" node "$HERE/old-data/create-old-schema.js" ) && psql -X -q -v ON_ERROR_STOP=1 -d "$OLD" -f "$HERE/old-data/rows.sql" || { echo "could not build the old database"; exit 1; }
# PG_DUMP is a command (words), so that CI can use the pg_dump of the server's version: a newer one writes settings an
# older server does not know
read -r -a PG_DUMP_CMD <<< "${PG_DUMP:-pg_dump}"
dump() { "${PG_DUMP_CMD[@]}" --no-owner --no-acl -d "$OLD" "$@"; }
dump | gzip > "$T/old.sql.gz"

echo "guards: nothing is written"
refuses "another Compose project" "belongs to project" run --not-live shifoxona --name "$NEW" --dump "$T/old.sql.gz"
FAKE_DIR=/home/other refuses "same project name, another folder" "not from this folder" run "${TARGET[@]}" --dump "$T/old.sql.gz"
refuses "no --not-live" "not-live PROJECT" run --name "$NEW" --dump "$T/old.sql.gz"
refuses "a database name of the application" "must look like" run --not-live clinika-new --name shifoxona --dump "$T/old.sql.gz"
gzip -dc "$T/old.sql.gz" | head -200 > "$T/cut.sql"
refuses "a cut-off dump" "cut off" run "${TARGET[@]}" --dump "$T/cut.sql"
dump --create > "$T/create.sql"
refuses "a dump that switches databases" "switches databases" run "${TARGET[@]}" --dump "$T/create.sql"
is "no database was created" "$(exists)" 0

echo "move"
succeeds "old data moves and passes the check" run "${TARGET[@]}" --dump "$T/old.sql.gz"
reported "report: result" "RESULT: OK"
reported "report: patients" "patients: 500$"
reported "report: the retired migration is explained" "PaymentValidUntil1793001000000"
reported "report: a setting the new version ignores" "setting oldOnlySetting"
if grep -qE 'setting website|permission PAYMENT_' "$T/out"; then bad "values in use are not listed as unused"; else ok "values in use are not listed as unused"; fi
is "the renamed permission follows its holders" "$(sql "$NEW" "SELECT (SELECT count(*) FROM role_permissions WHERE permission = 'PAYMENTS_BACKDATE' AND role_id = (SELECT id FROM roles WHERE name = 'Registrator')) || ' ' || (SELECT string_agg(can_grant::text, ',') FROM user_permissions WHERE permission = 'PAYMENTS_BACKDATE')")" "1 true"
if grep -qE 'Bemor|99890|Tashxis' "$T/out"; then bad "report has no patient data"; else ok "report has no patient data"; fi
is "report is saved" "$(ls "$T"/app/deploy/backups/moves/*.txt | wc -l | tr -d ' ')" 1
is "money is the same" "$(sql "$NEW" 'SELECT sum(amount) FROM payment_transactions')" "$(sql "$OLD" 'SELECT sum(amount) FROM payment_transactions')"
is "no temporary database is left" "$(sql postgres "SELECT count(*) FROM pg_database WHERE datname = '${NEW}_ref'")" 0
is "next patient code continues" "$(sql "$NEW" "SELECT nextval('patient_code_seq')")" 501

echo "repeat, accept, drop"
refuses "an existing database is not overwritten by accident" "already exists" run "${TARGET[@]}" --dump "$T/old.sql.gz"
succeeds "--replace repeats the rehearsal" run "${TARGET[@]}" --dump "$T/old.sql.gz" --replace
succeeds "accept" accept "${TARGET[@]}"
refuses "an accepted database is not replaced" "left alone" run "${TARGET[@]}" --dump "$T/old.sql.gz" --replace
refuses "an accepted database is not dropped" "left alone" drop "${TARGET[@]}"
sql postgres "COMMENT ON DATABASE $NEW IS 'clinika-move-target'"
refuses "an unchecked database cannot be accepted" "has not passed" accept "${TARGET[@]}"
succeeds "drop" drop "${TARGET[@]}"
is "dropped" "$(exists)" 0

echo "old databases that differ from what we know"
sql "$OLD" "INSERT INTO typeorm_migrations (timestamp, name) VALUES (1793009999999, 'SomethingElse1793009999999')"
dump > "$T/unknown.sql"
refuses "an unknown migration stops the move" "SomethingElse1793009999999" run "${TARGET[@]}" --dump "$T/unknown.sql"
sql "$OLD" "DELETE FROM typeorm_migrations WHERE name LIKE 'Something%'; ALTER TABLE patients ADD blood_group text; UPDATE patients SET blood_group = 'I'"
dump > "$T/extra.sql"
succeeds "a column added by hand is kept" run "${TARGET[@]}" --dump "$T/extra.sql" --replace
reported "and reported" "column patients.blood_group"
sql "$OLD" "ALTER TABLE payments ADD valid_until date; UPDATE payments SET valid_until = '2026-02-01'; DELETE FROM typeorm_migrations WHERE name LIKE 'DropPaymentValidUntil%'"
dump > "$T/loss.sql"
refuses "values that a migration would delete fail the check" "column payments.valid_until is gone (500 rows" run "${TARGET[@]}" --dump "$T/loss.sql" --replace

echo
echo "passed: $PASS, failed: $FAIL"
[ "$FAIL" -eq 0 ]
