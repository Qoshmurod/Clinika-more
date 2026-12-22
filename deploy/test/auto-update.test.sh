#!/usr/bin/env bash
# Tests for deploy/auto-update.sh with temporary git repos and the fake docker in deploy/test/fake-bin.
# Never touches a real Docker daemon or the real repo.   Usage: bash deploy/test/auto-update.test.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
AGENT="$HERE/../auto-update.sh"
ROOT="$(mktemp -d)"
trap 'rm -rf "$ROOT"' EXIT
PASS=0; FAIL=0

ok() { echo "  PASS $1"; PASS=$((PASS + 1)); }
bad() { echo "  FAIL $1${2:+ — $2}"; FAIL=$((FAIL + 1)); }
assert() { # assert "name" command...
  local name="$1"; shift
  if "$@" >/dev/null 2>&1; then ok "$name"; else bad "$name"; fi
}

git_q() { git -c user.email=t@t -c user.name=t -c init.defaultBranch=main "$@"; }

# New scenario: $T/origin.git (bare), $T/seed (pushes new commits), $T/srv (the "server" clone running the agent)
setup() {
  T="$ROOT/$1"; mkdir -p "$T"
  git_q init -q --bare "$T/origin.git"
  git_q clone -q "$T/origin.git" "$T/seed" 2>/dev/null
  mkdir -p "$T/seed/deploy"
  cp "$AGENT" "$T/seed/deploy/auto-update.sh"
  printf 'deploy/state/*\n!deploy/state/.gitkeep\ndeploy/backups/*\n.env.production\n' > "$T/seed/.gitignore"
  echo v1 > "$T/seed/app.txt"
  git_q -C "$T/seed" add -A && git_q -C "$T/seed" commit -qm "initial" && git_q -C "$T/seed" push -q origin main 2>/dev/null
  git_q clone -q "$T/origin.git" "$T/srv" 2>/dev/null
  : > "$T/health"
  OLD="$(git_q -C "$T/srv" rev-parse HEAD)"
}
push_commit() { # subject
  echo "$1" >> "$T/seed/app.txt"
  git_q -C "$T/seed" commit -qam "$1" && git_q -C "$T/seed" push -q origin main 2>/dev/null
}
agent() { # mode [VAR=value ...]  — runs the agent in $T/srv
  local mode="$1"; shift
  ( cd "$T/srv" && env PATH="$HERE/fake-bin:$PATH" LOCK_FILE="$T/lock" HEALTH_URL="file://$T/health" HEALTH_TIMEOUT=2 \
      HEALTH_INTERVAL=1 FAKE_DOCKER_LOG="$T/docker.log" FAKE_CHOWN_LOG="$T/chown.log" FAKE_HEALTH_FILE="$T/health" "$@" bash deploy/auto-update.sh "$mode" ) > "$T/out.log" 2>&1
}
head_of() { git_q -C "$T/srv" rev-parse HEAD; }
remote_of() { git_q -C "$T/origin.git" rev-parse main; }
status() { grep "^$1=" "$T/srv/deploy/state/status.env" | cut -d= -f2-; }
calls() { if [ -f "$T/docker.log" ]; then grep -c -- "$1" "$T/docker.log" || true; else echo 0; fi; }

echo "check: no new commits -> available=0"
setup nonew
agent check
[ "$(status available)" = "0" ] && [ "$(status count)" = "0" ] && ok "available=0, count=0" || bad "status" "$(cat "$T/srv/deploy/state/status.env" 2>&1)"
[ ! -s "$T/srv/deploy/state/commits.txt" ] && ok "commits.txt empty" || bad "commits.txt not empty"

echo "check: new commit -> available=1, commits.txt has subject"
setup newc
push_commit "feat: shiny thing"
agent check
[ "$(status available)" = "1" ] && [ "$(status count)" = "1" ] && ok "available=1, count=1" || bad "status" "$(cat "$T/srv/deploy/state/status.env")"
grep -q "feat: shiny thing" "$T/srv/deploy/state/commits.txt" && ok "commits.txt has subject" || bad "commits.txt" "$(cat "$T/srv/deploy/state/commits.txt")"
grep -q '^checkedAt=' "$T/srv/deploy/state/status.env" && grep -q '^updateTime=22:00$' "$T/srv/deploy/state/status.env" && ok "checkedAt and updateTime written" || bad "checkedAt/updateTime"
[ "$(head_of)" = "$OLD" ] && ok "check does not move HEAD" || bad "HEAD moved"

echo "apply on request: build ok + health ok -> HEAD = remote, last.env ok, backup file exists"
setup req
push_commit "feat: second"
mkdir -p "$T/srv/deploy/update-request" && echo "2026-10-25T10:00:00Z admin01" > "$T/srv/deploy/update-request/request"
agent auto
[ "$(head_of)" = "$(remote_of)" ] && ok "HEAD = remote" || bad "HEAD" "$(cat "$T/out.log")"
grep -q '^lastUpdate=.* ok$' "$T/srv/deploy/state/last.env" && ok "last.env ok" || bad "last.env" "$(cat "$T/srv/deploy/state/last.env" 2>&1)"
ls "$T"/srv/deploy/backups/pre-update-*.sql.gz >/dev/null 2>&1 && ok "backup file exists" || bad "no backup"
[ "$(gzip -dc "$T"/srv/deploy/backups/pre-update-*.sql.gz | head -1)" = "-- fake pg_dump" ] && ok "backup holds the dump" || bad "backup content"
[ ! -e "$T/srv/deploy/update-request/request" ] && ok "request file consumed" || bad "request file still there"
[ "$(status available)" = "0" ] && ok "status refreshed after apply" || bad "status after apply"
b="$(grep -n 'compose.* build' "$T/docker.log" | head -1 | cut -d: -f1)"; e="$(grep -n 'compose.* exec' "$T/docker.log" | head -1 | cut -d: -f1)"; u="$(grep -n 'compose.* up -d' "$T/docker.log" | head -1 | cut -d: -f1)"
[ -n "$b" ] && [ -n "$e" ] && [ -n "$u" ] && [ "$b" -lt "$e" ] && [ "$e" -lt "$u" ] && ok "order: build, pg_dump, up -d" || bad "call order" "$(cat "$T/docker.log")"

echo "apply: no request and not update time -> nothing is installed"
setup idle
push_commit "feat: waiting"
agent auto AUTO_NOW=10:07
[ "$(head_of)" = "$OLD" ] && [ "$(calls 'up -d')" = "0" ] && ok "idle: no update without request" || bad "idle update happened"

echo "apply at UPDATE_TIME when an update is available"
setup nightly
push_commit "feat: nightly"
agent auto AUTO_NOW=22:00
[ "$(head_of)" = "$(remote_of)" ] && ok "nightly update applied" || bad "nightly" "$(cat "$T/out.log")"

echo "build fail -> HEAD back to old rev, last.env xato (build), no up -d call"
setup bfail
push_commit "feat: broken build"
mkdir -p "$T/srv/deploy/update-request"; echo r > "$T/srv/deploy/update-request/request"
agent auto FAKE_BUILD_FAIL=1
[ "$(head_of)" = "$OLD" ] && ok "HEAD back to old rev" || bad "HEAD" "$(head_of)"
grep -q 'xato (build)' "$T/srv/deploy/state/last.env" && ok "last.env xato (build)" || bad "last.env" "$(cat "$T/srv/deploy/state/last.env" 2>&1)"
[ "$(calls 'up -d')" = "0" ] && ok "no up -d call" || bad "up -d was called"
[ "$(status available)" = "1" ] && ok "update stays available for a retry" || bad "available after failed build"

echo "dump fail -> old rev, no up -d, last.env xato"
setup dfail
push_commit "feat: no backup possible"
mkdir -p "$T/srv/deploy/update-request"; echo r > "$T/srv/deploy/update-request/request"
agent auto FAKE_DUMP_FAIL=1
[ "$(head_of)" = "$OLD" ] && [ "$(calls 'up -d')" = "0" ] && grep -q 'xato' "$T/srv/deploy/state/last.env" && ok "aborted without a backup" || bad "dump failure handling" "$(cat "$T/out.log")"

echo "health fail -> HEAD old rev, second build+up called, last.env xato (ishga tushmadi...)"
setup hfail
push_commit "feat: crashes on start"
mkdir -p "$T/srv/deploy/update-request"; echo r > "$T/srv/deploy/update-request/request"
agent auto FAKE_HEALTH_FAIL=1
[ "$(head_of)" = "$OLD" ] && ok "HEAD back to old rev" || bad "HEAD" "$(head_of)"
[ "$(calls ' build ')" = "2" ] && [ "$(calls 'up -d')" = "2" ] && ok "second build + up called" || bad "build/up counts" "$(cat "$T/docker.log")"
grep -q 'xato (ishga tushmadi, eski versiya qaytarildi)' "$T/srv/deploy/state/last.env" && ok "last.env xato (ishga tushmadi...)" || bad "last.env" "$(cat "$T/srv/deploy/state/last.env" 2>&1)"
ls "$T"/srv/deploy/backups/pre-update-*.sql.gz >/dev/null 2>&1 && grep -q 'Qo‘lda tiklash: docker compose.*stop backend frontend.*dropdb.*gunzip' "$T/out.log" && ok "backup kept, restore command logged" || bad "restore hint" "$(cat "$T/out.log")"

echo "backups: only the newest 5 are kept"
setup keep
for i in 1 2 3 4 5 6 7; do mkdir -p "$T/srv/deploy/backups"; : > "$T/srv/deploy/backups/pre-update-old$i-2026010$i-000000.sql.gz"; touch -d "2026-01-0$i" "$T/srv/deploy/backups/pre-update-old$i-2026010$i-000000.sql.gz"; done
push_commit "feat: prune"
mkdir -p "$T/srv/deploy/update-request"; echo r > "$T/srv/deploy/update-request/request"
agent auto
[ "$(ls "$T"/srv/deploy/backups/pre-update-*.sql.gz | wc -l)" = "5" ] && ok "5 backups kept" || bad "backup count" "$(ls "$T"/srv/deploy/backups)"
[ ! -e "$T/srv/deploy/backups/pre-update-old1-20260101-000000.sql.gz" ] && ok "oldest removed" || bad "oldest still there"

echo "health fail + rollback rebuild fails -> distinct status, still reported as available"
setup rbfail
push_commit "feat: crashes, rollback build breaks"
mkdir -p "$T/srv/deploy/update-request"; echo r > "$T/srv/deploy/update-request/request"
agent auto FAKE_HEALTH_FAIL=1 FAKE_BUILD_FAIL_FROM=2
grep -q 'xato (qaytarish bajarilmadi, qo‘lda aralashuv kerak)' "$T/srv/deploy/state/last.env" && ok "last.env says rollback failed" || bad "last.env" "$(cat "$T/srv/deploy/state/last.env" 2>&1)"
! grep -q 'ishga tushmadi, eski versiya qaytarildi' "$T/srv/deploy/state/last.env" && ok "not reported as a clean rollback" || bad "reported clean rollback"
[ "$(status available)" = "1" ] && ok "status still available=1" || bad "available" "$(cat "$T/srv/deploy/state/status.env")"

echo "health still failing after rollback -> distinct status"
setup hstill
push_commit "feat: nothing starts"
mkdir -p "$T/srv/deploy/update-request"; echo r > "$T/srv/deploy/update-request/request"
agent auto FAKE_HEALTH_FAIL=always
grep -q 'qaytarish bajarilmadi' "$T/srv/deploy/state/last.env" && [ "$(head_of)" = "$OLD" ] && ok "rollback not healthy -> manual intervention status, code back at old rev" || bad "hstill" "$(cat "$T/srv/deploy/state/last.env")"

echo "--ff-only fails (diverged branch) -> nothing built, HEAD unchanged, xato (git"
setup diverged
git_q -C "$T/srv" commit -q --allow-empty -m "local hotfix"
LOCAL="$(head_of)"
push_commit "feat: upstream change"
mkdir -p "$T/srv/deploy/update-request"; echo r > "$T/srv/deploy/update-request/request"
agent auto
[ "$(head_of)" = "$LOCAL" ] && [ "$(calls ' build ')" = "0" ] && [ "$(calls 'up -d')" = "0" ] && grep -q 'xato (git' "$T/srv/deploy/state/last.env" && ok "diverged: no build, no up, xato (git" || bad "diverged" "$(cat "$T/out.log")"
[ "$(status available)" = "1" ] && ok "still available" || bad "available after diverged"

echo "failed revision is skipped by the nightly run, manual request still retries"
setup skipfail
push_commit "feat: bad rev"
mkdir -p "$T/srv/deploy/update-request"; echo r > "$T/srv/deploy/update-request/request"
agent auto FAKE_BUILD_FAIL=1
n1="$(calls ' build ')"
agent auto AUTO_NOW=22:00 FAKE_BUILD_FAIL=1
[ "$(calls ' build ')" = "$n1" ] && ok "nightly skipped the failed revision" || bad "nightly retried the failed revision"
echo r > "$T/srv/deploy/update-request/request"
agent auto FAKE_BUILD_FAIL=1
[ "$(calls ' build ')" -gt "$n1" ] && ok "manual request retries it" || bad "manual request ignored"
agent auto AUTO_NOW=22:00
push_commit "feat: fixed"
agent auto AUTO_NOW=22:00
[ "$(head_of)" = "$(remote_of)" ] && ok "a newer revision is applied by the nightly run" || bad "newer rev not applied" "$(cat "$T/out.log")"

echo "state dir is root-owned 0755; the container only writes deploy/update-request"
setup owner
push_commit "feat: ownership"
chmod 777 "$T/srv/deploy/state" 2>/dev/null || { mkdir -p "$T/srv/deploy/state"; chmod 777 "$T/srv/deploy/state"; }
agent check
# The harness is not root: real chown cannot change owners here, so a fake chown records the calls (what we CAN test:
# mode is really enforced and the exact chown commands are issued; what we CANNOT: the resulting uid/gid).
[ "$(stat -c %a "$T/srv/deploy/state")" = "755" ] && ok "deploy/state forced to 0755 (was 0777)" || bad "state mode" "$(stat -c %a "$T/srv/deploy/state")"
grep -qx 'root:root deploy/state' "$T/chown.log" && ok "agent chowns deploy/state to root:root" || bad "state chown" "$(cat "$T/chown.log" 2>&1)"
grep -qx '1000:1000 deploy/update-request' "$T/chown.log" && [ "$(stat -c %a "$T/srv/deploy/update-request")" = "755" ] && ok "deploy/update-request created, 1000:1000, 0755" || bad "request dir" "$(cat "$T/chown.log")"
! grep -q 'deploy/state/' "$T/chown.log" && ok "no per-file chown in deploy/state" || bad "per-file chown"
ls "$T"/srv/deploy/state/.tmp.* >/dev/null 2>&1 && bad "temp files left in state" || ok "no temp files left in state"
[ -d "$T/srv/deploy/.agent-state" ] && [ "$(stat -c %a "$T/srv/deploy/.agent-state")" = "700" ] && ok "agent state dir is 0700" || bad "agent state dir mode"

echo "request: symlink, FIFO and oversized files are ignored (no hang, nothing followed)"
setup reqkinds
push_commit "feat: request kinds"
mkdir -p "$T/srv/deploy/update-request"
echo "TOP-SECRET-ROOT-ONLY" > "$T/secret"
ln -s "$T/secret" "$T/srv/deploy/update-request/request"
agent auto AUTO_NOW=10:07
[ "$(head_of)" = "$OLD" ] && [ ! -e "$T/srv/deploy/update-request/request" ] && [ ! -L "$T/srv/deploy/update-request/request" ] && ok "symlinked request ignored and unlinked" || bad "symlinked request"
[ "$(cat "$T/secret")" = "TOP-SECRET-ROOT-ONLY" ] && ok "symlink target untouched" || bad "target modified"
mkfifo "$T/srv/deploy/update-request/request"
start=$SECONDS
timeout 10 env PATH="$HERE/fake-bin:$PATH" LOCK_FILE="$T/lock" HEALTH_URL="file://$T/health" FAKE_DOCKER_LOG="$T/docker.log" FAKE_CHOWN_LOG="$T/chown.log" FAKE_HEALTH_FILE="$T/health" AUTO_NOW=10:07 bash -c 'cd "$1" && bash deploy/auto-update.sh auto' _ "$T/srv" >/dev/null 2>&1; rc=$?
[ "$rc" != "124" ] && [ $((SECONDS - start)) -lt 8 ] && [ "$(head_of)" = "$OLD" ] && [ ! -e "$T/srv/deploy/update-request/request" ] && ok "FIFO request: no hang, ignored, removed" || bad "FIFO request" "rc=$rc"
head -c 5000 /dev/zero | tr '\0' 'A' > "$T/srv/deploy/update-request/request"
agent auto
[ "$(head_of)" = "$(remote_of)" ] && grep -q 'AAAA' "$T/out.log" && [ "$(grep -o 'A\{121,\}' "$T/out.log" | wc -l)" = "0" ] && ok "oversized request: only 120 bytes read, update runs" || bad "oversized request" "$(head -c 300 "$T/out.log")"

echo "a planted directory named request does not abort apply"
setup reqdir
push_commit "feat: reqdir"
mkdir -p "$T/srv/deploy/update-request/request/sub"
agent apply
rc=$?
[ "$rc" = "0" ] && [ -s "$T/srv/deploy/state/status.env" ] && ok "apply completes and publishes status with a directory named request" || bad "request dir" "rc=$rc $(tail -5 "$T/out.log")"

echo "old state dir: non-regular entries are removed before publishing"
setup stateclean
push_commit "feat: stateclean"
mkdir -p "$T/srv/deploy/state/status.env/inner"
ln -s /etc/passwd "$T/srv/deploy/state/evil"
agent check
[ -f "$T/srv/deploy/state/status.env" ] && [ ! -L "$T/srv/deploy/state/status.env" ] && [ ! -e "$T/srv/deploy/state/evil" ] && [ ! -L "$T/srv/deploy/state/evil" ] && ok "planted directory/symlink removed, status.env published as a file" || bad "state clean" "$(ls -la "$T/srv/deploy/state"; tail -3 "$T/out.log")"

echo "reset failure keeps the update visible: HEAD on the new rev -> available=1"
setup resetfail
push_commit "feat: reset breaks"
mkdir -p "$T/gitbin" "$T/srv/deploy/update-request"
REALGIT="$(command -v git)"
printf '#!/usr/bin/env bash\nfor a in "$@"; do [ "$a" = reset ] && exit 1; done\nexec %s "$@"\n' "$REALGIT" > "$T/gitbin/git"; chmod +x "$T/gitbin/git"
echo r > "$T/srv/deploy/update-request/request"
agent auto "PATH=$T/gitbin:$HERE/fake-bin:$PATH" FAKE_HEALTH_FAIL=1
[ "$(head_of)" = "$(remote_of)" ] && ok "HEAD stuck on the new revision (reset failed)" || bad "HEAD" "$(cat "$T/out.log")"
grep -q 'qaytarish bajarilmadi' "$T/srv/deploy/state/last.env" && ok "last.env: rollback failed" || bad "last.env" "$(cat "$T/srv/deploy/state/last.env")"
[ "$(status available)" = "1" ] && ok "status.env forced to available=1" || bad "available" "$(cat "$T/srv/deploy/state/status.env")"

echo "backups are private"
setup perms
push_commit "feat: private"
mkdir -p "$T/srv/deploy/update-request"; echo r > "$T/srv/deploy/update-request/request"
agent auto
[ "$(stat -c %a "$T/srv/deploy/backups")" = "700" ] && ok "backups dir 0700" || bad "backups dir mode" "$(stat -c %a "$T/srv/deploy/backups")"
f="$(ls "$T"/srv/deploy/backups/pre-update-*.sql.gz | head -1)"
[ "$(stat -c %a "$f")" = "600" ] && ok "dump file 0600" || bad "dump mode" "$(stat -c %a "$f")"

echo "health URL: default port is BACKEND_PORT from .env.production"
setup hport
push_commit "feat: other port"
printf 'BACKEND_PORT=4555\n' > "$T/srv/.env.production"
mkdir -p "$T/curlbin" "$T/srv/deploy/update-request"
printf '#!/usr/bin/env bash\necho "$@" >> "%s"\nexit 0\n' "$T/curl.log" > "$T/curlbin/curl"; chmod +x "$T/curlbin/curl"
echo r > "$T/srv/deploy/update-request/request"
agent auto "PATH=$T/curlbin:$HERE/fake-bin:$PATH" HEALTH_URL=
grep -q 'http://127.0.0.1:4555/api/v1/health' "$T/curl.log" && ! grep -q ':4000/' "$T/curl.log" && ok "health checked on 127.0.0.1:4555" || bad "health url" "$(cat "$T/curl.log" 2>&1)"
[ "$(head_of)" = "$(remote_of)" ] && ok "update applied with the derived URL" || bad "hport" "$(tail -5 "$T/out.log")"

echo "flock: second instance exits 0 immediately"
setup lock
push_commit "feat: locked"
( exec 8>"$T/lock"; flock -n 8; sleep 5 ) &
holder=$!
sleep 0.5
start=$SECONDS
agent check; rc=$?
if [ "$rc" = "0" ] && [ $((SECONDS - start)) -lt 3 ] && [ ! -e "$T/srv/deploy/state/status.env" ]; then ok "second instance exits 0 without doing anything"; else bad "flock" "rc=$rc"; fi
kill "$holder" 2>/dev/null; wait "$holder" 2>/dev/null || true

echo
echo "passed: $PASS, failed: $FAIL"
[ "$FAIL" -eq 0 ]
