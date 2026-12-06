#!/usr/bin/env bash
# Applies the migrations twice (they must be re-runnable), then runs the SQL tests.
# Usage: DATABASE_URL=postgres://user:pass@host:port/db supabase/tests/run.sh
# Override PSQL to run psql elsewhere, e.g. PSQL="docker exec -i some-container psql -U postgres".
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PSQL:=psql ${DATABASE_URL:?set DATABASE_URL to an empty Postgres database}}"
psql="$PSQL -v ON_ERROR_STOP=1 -q"
$psql < tests/stubs.sql
for pass in 1 2; do
  for f in migrations/*.sql; do $psql -1 < "$f"; done
  echo "migrations pass $pass ok"
done
$psql < tests/rls.sql
echo "SQL tests passed"
