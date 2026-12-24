#!/usr/bin/env bash
# Moves the data of the old application into this one: restores a pg_dump file into a NEW database next to the
# application's own, runs the migrations there and checks that no row was lost. See docs/moving-old-data.md.
#
#   bash deploy/move-old-data.sh run    --not-live PROJECT --name move_YYYYMMDD --dump FILE.sql[.gz] [--replace]
#   bash deploy/move-old-data.sh accept --not-live PROJECT --name move_YYYYMMDD   # protects a verified database from run/drop
#   bash deploy/move-old-data.sh drop   --not-live PROJECT --name move_YYYYMMDD   # deletes a rehearsal database
#
# It reads the old data only from the file and never connects to the old server. It writes only to databases that it
# created itself (name move_..., marker in the database comment). PROJECT is the Compose project of THIS copy, typed out
# on purpose: the script stops when the running database belongs to another project or folder.
# Settings: COMPOSE_FILES as in deploy/auto-update.sh. The report is saved in deploy/backups/moves/.
set -euo pipefail
cd "$(dirname "$0")/.."

MARKER="clinika-move-target"
MARKER_VERIFIED="clinika-move-verified"
read -r -a COMPOSE_ARGS <<< "${COMPOSE_FILES:--f docker-compose.yml -f docker-compose.prod.yml --env-file .env.production}"

die() { echo "ERROR: $*" >&2; exit 1; }
usage() { sed -n '5,7p' deploy/move-old-data.sh | sed 's/^# *//' >&2; exit 2; }
compose() { docker compose "${COMPOSE_ARGS[@]}" "$@"; }

MODE="${1:-}"; shift || true
NAME="" PROJECT="" DUMP="" REPLACE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --name) NAME="${2:-}"; shift 2 || usage ;;
    --not-live) PROJECT="${2:-}"; shift 2 || usage ;;
    --dump) DUMP="${2:-}"; shift 2 || usage ;;
    --replace) REPLACE=1; shift ;;
    *) usage ;;
  esac
done
case "$MODE" in run|accept|drop) ;; *) usage ;; esac
[ -n "$PROJECT" ] || usage
[[ "$NAME" =~ ^move_[a-z0-9_]{1,40}$ ]] || die "--name must look like move_20270115 (lower case letters, digits, _)"
[[ "$NAME" != *_ref ]] || die "--name must not end with _ref (used for a temporary database)"

# ── The target must be this copy, not the live one ──
# The default Compose project name is shared by old and new installs, so the name alone proves nothing: the folder must match too.
CONTAINER="$(compose ps -q postgres)" || die "docker compose does not work here (is .env.production in place?)"
[ -n "$CONTAINER" ] && [ "$(wc -l <<< "$CONTAINER")" -eq 1 ] || die "the postgres container of this copy is not running"
label() { docker inspect --format "{{ index .Config.Labels \"com.docker.compose.project$1\" }}" "$CONTAINER"; }
[ "$(label "")" = "$PROJECT" ] || die "the running database belongs to project '$(label "")', not '$PROJECT'; nothing was changed"
[ "$(realpath -m "$(label .working_dir)")" = "$(pwd -P)" ] \
  || die "the running database was started from $(label .working_dir), not from this folder; nothing was changed"

# psql_admin DATABASE [psql args]: the user name comes from the container's own environment
psql_admin() { local db="$1"; shift; compose exec -T postgres sh -c 'db="$1"; shift; exec psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$db" "$@"' sh "$db" "$@"; }
db_marker() { psql_admin postgres -At -c "SELECT coalesce(shobj_description(oid, 'pg_database'), 'none') FROM pg_database WHERE datname = '$NAME'" < /dev/null; }

EXISTING="$(db_marker)"

drop_target() {
  case "$EXISTING" in
    "$MARKER"|"$MARKER_VERIFIED") ;;
    *) die "database $NAME was accepted or was not created by this script; it is left alone" ;;
  esac
  # Fails while the application is connected to it, which is what we want
  psql_admin postgres -c "DROP DATABASE \"$NAME\"" < /dev/null
}

if [ "$MODE" = drop ]; then
  [ -n "$EXISTING" ] || die "there is no database $NAME"
  drop_target
  echo "Deleted $NAME"
  exit 0
fi

if [ "$MODE" = accept ]; then
  [ "$EXISTING" = "$MARKER_VERIFIED" ] || die "database $NAME has not passed the check (state: ${EXISTING:-does not exist})"
  psql_admin postgres -c "COMMENT ON DATABASE \"$NAME\" IS NULL" < /dev/null
  echo "Accepted: this script will not replace or delete $NAME any more. Set DATABASE_NAME=$NAME in .env.production to use it."
  exit 0
fi

# ── The dump ──
[ -f "$DUMP" ] || die "--dump: no such file: ${DUMP:-(empty)}"
read_dump() { case "$DUMP" in *.gz) gzip -dc -- "$DUMP" ;; *) cat -- "$DUMP" ;; esac; }
read_dump | tail -n 20 | grep -q 'PostgreSQL database dump complete' || die "the dump is cut off or is not a plain pg_dump file"
# A dump made with -C or pg_dumpall switches to another database while it is restored
# (no grep -q: it would close the pipe early, and pipefail would hide the match)
if read_dump | LC_ALL=C grep -aE '^\\(connect|c) ' > /dev/null; then die "the dump switches databases (\\connect): make it with pg_dump, without -C"; fi

if [ -n "$EXISTING" ]; then
  [ "$REPLACE" = 1 ] || die "database $NAME already exists; choose another name or add --replace"
  drop_target
fi

umask 077
mkdir -p deploy/backups/moves
REPORT="deploy/backups/moves/$NAME-$(date +%Y%m%d-%H%M%S).txt"
ERRORS="$(mktemp)"
trap 'rm -f "$ERRORS"' EXIT

{
  echo "Move into $NAME (project $PROJECT), $(date '+%F %T')"
  echo "Dump: $(basename -- "$DUMP"), sha256 $(sha256sum -- "$DUMP" | cut -d' ' -f1)"
  echo "Application: $(git -c safe.directory="$PWD" rev-parse --short HEAD 2>/dev/null || echo unknown)"
} | tee "$REPORT"

psql_admin postgres -c "CREATE DATABASE \"$NAME\" TEMPLATE template0" -c "COMMENT ON DATABASE \"$NAME\" IS '$MARKER'" < /dev/null
if ! read_dump | psql_admin "$NAME" --single-transaction > /dev/null 2> "$ERRORS"; then
  # DETAIL and CONTEXT lines may quote patient data: only the error itself is shown
  grep -a 'ERROR:' "$ERRORS" | head -5 | tee -a "$REPORT" >&2 || true
  die "the dump could not be restored; $NAME is empty. A 'role does not exist' error means: make the dump with --no-owner --no-acl"
fi
echo "Restored. Running the migrations and the check..."

# Only the database name differs from the application's settings; the bots stay off
compose run --rm --no-deps -T --entrypoint node \
  -e DATABASE_NAME="$NAME" -e TELEGRAM_BOT_TOKEN= -e STAFF_BOT_TOKEN= -e SECURITY_TELEGRAM_BOT_TOKEN= \
  backend dist/database/old-data/upgrade.js < /dev/null | tee -a "$REPORT"
echo "Report: $REPORT"
