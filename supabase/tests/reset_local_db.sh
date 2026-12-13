#!/usr/bin/env bash
# Recreates the local test database and applies all migrations.
set -euo pipefail
DB=${TEST_DB_NAME:-pos_test}
HERE=$(cd "$(dirname "$0")" && pwd)
psql -v ON_ERROR_STOP=1 -q -d postgres -c "drop database if exists $DB" -c "create database $DB"
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$HERE/supabase_shim.sql"
for f in "$HERE"/../migrations/*.sql; do
  psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$f" || { echo "FAILED: $f"; exit 1; }
done
psql -q -d "$DB" -c "grant all on all tables in schema public to service_role; grant execute on all functions in schema public to service_role; grant usage on schema storage to authenticated, anon;"
echo "Local database $DB ready"
