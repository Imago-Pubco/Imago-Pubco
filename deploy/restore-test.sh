#!/usr/bin/env bash
# Proves that a backup can really be restored: loads it into a throwaway PostgreSQL, checks it, then removes the
# throwaway. The live database is never contacted: this script knows neither its address nor its password.
#
#   deploy/restore-test.sh backups/imago-20261222-090000-abc1234.sql.gz
#
# With Docker: a container without any network. Without Docker: PGBIN=/path/to/postgresql/bin (a temporary cluster).
# Prints counts only, never the content of a record.
set -euo pipefail

FILE=${1:-}
[ -n "$FILE" ] && [ -s "$FILE" ] || { echo "Usage: $0 <backup.sql or backup.sql.gz>" >&2; exit 2; }
NAME="imago-restore-test-$$"
MODE=""
TMP=""
read_backup() { case "$FILE" in *.gz) gunzip -c -- "$FILE" ;; *) cat -- "$FILE" ;; esac }
cleanup() {
  if [ "$MODE" = docker ]; then docker rm -f -v "$NAME" >/dev/null 2>&1 || true; fi
  if [ "$MODE" = local ]; then "$PGBIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; fi
  if [ -n "$TMP" ]; then rm -rf -- "$TMP"; fi
}
trap cleanup EXIT

echo "1. The file is complete"
[[ "$FILE" != *.gz ]] || gzip -t -- "$FILE"
read_backup | tail -n 20 | grep -q "PostgreSQL database dump complete" || { echo "FAILED: the end of the backup is missing (cut file)"; exit 1; }

echo "2. Starting a throwaway PostgreSQL"
if [ -n "${PGBIN:-}" ]; then
  MODE=local
  TMP=$(mktemp -d)
  PORT=$((20000 + RANDOM % 20000))
  "$PGBIN/initdb" -D "$TMP/data" -U imago -A trust -E UTF8 --locale=C >/dev/null
  "$PGBIN/pg_ctl" -D "$TMP/data" -o "-p $PORT -c listen_addresses=127.0.0.1" -l "$TMP/log" -w start >/dev/null
  sql() { "$PGBIN/psql" -X -h 127.0.0.1 -p "$PORT" -U imago -d postgres -v ON_ERROR_STOP=1 "$@"; }
else
  MODE=docker
  docker run -d --name "$NAME" --network none -e POSTGRES_USER=imago -e POSTGRES_DB=postgres -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine >/dev/null
  # On TCP: the image's first start listens on its socket only, then restarts.
  for _ in $(seq 60); do docker exec "$NAME" pg_isready -q -h 127.0.0.1 -U imago && break; sleep 1; done
  sql() { docker exec -i "$NAME" psql -X -h 127.0.0.1 -U imago -d postgres -v ON_ERROR_STOP=1 "$@"; }
fi

echo "3. Restoring"
START=$(date +%s)
# The owner named in the backup must exist for the restore to pass.
for r in $(read_backup | grep -aoE '^ALTER .* OWNER TO "?[A-Za-z0-9_-]+"?;' | sed -E 's/.* OWNER TO "?([A-Za-z0-9_-]+)"?;/\1/' | sort -u); do
  [ "$r" = imago ] || sql -q -c "create role \"$r\""
done
read_backup | sql -q -o /dev/null
echo "   done in $(($(date +%s) - START)) s"

echo "4. Checking"
ask() { sql -At -c "$1" | tr -d '\r'; }
FAILED=0
need() { if [ "$2" = t ]; then echo "   PASS  $1"; else echo "   FAIL  $1"; FAILED=1; fi }
need "the four tables are there" "$(ask "select count(*) = 4 from information_schema.tables where table_schema='public' and table_name in ('docs','files','meta','sessions')")"
need "there is at least one user" "$(ask "select count(*) > 0 from docs where collection='users'")"
need "every record is a readable object" "$(ask "select coalesce(bool_and(jsonb_typeof(data)='object'), false) from docs")"
need "no file is empty" "$(ask "select coalesce(bool_and(octet_length(data) > 0), true) from files")"
need "no work file points to a missing request" "$(ask "select count(*) = 0 from docs w where w.collection='wo.orders' and coalesce(w.data->>'requestId','') <> '' and not exists (select 1 from docs r where r.collection='sales.requests' and r.id=w.data->>'requestId')")"
echo "   Last change in the backup: $(ask "select coalesce(max(updated_at)::text,'none') from docs")"
echo "   Files: $(ask "select count(*) || ', ' || pg_size_pretty(coalesce(sum(octet_length(data)),0)) from files")"
echo "   Records per collection (compare with the live count, see docs/crm/PROCEDURES.md):"
ask "select '     ' || rpad(collection, 32) || count(*) from docs group by collection order by collection"

[ "$FAILED" = 0 ] && echo "RESTORE TEST PASSED" || { echo "RESTORE TEST FAILED"; exit 1; }
