#!/usr/bin/env bash
# Apply members identity migration against a disposable Postgres and run assertions.
# Refuses production hosts. Optional — skipped when SUPABASE_DB_URL / DATABASE_URL unset.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PROD_REF="grvomwpejsgokxcandkr"
PROD_HOST="${PROD_REF}.supabase.co"

DB_URL="${SUPABASE_DB_URL:-${DATABASE_URL:-}}"
if [[ -z "${DB_URL}" ]]; then
  echo "SKIP: no local DB URL; static contract tests still required"
  exit 0
fi

case "${DB_URL}" in
  *"${PROD_HOST}"*|*"${PROD_REF}"*)
    echo "ISOLATION_FAIL: refusing production database"
    exit 1
    ;;
  *127.0.0.1*|*localhost*)
    echo "ISOLATION_OK: loopback DB"
    ;;
  *)
    echo "ISOLATION_FAIL: DB URL is not loopback"
    exit 1
    ;;
esac

psql -d "${DB_URL}" -v ON_ERROR_STOP=1 \
  -f "${ROOT}/supabase/migrations/20261215140000_members_identity_fields_v1.sql"

# Minimal club rows if absent (synthetic UUIDs used by assertion script)
psql -d "${DB_URL}" -v ON_ERROR_STOP=1 <<'SQL'
insert into public.club (id, name)
values
  ('11111111-1111-1111-1111-111111111111', 'Synth Club A'),
  ('22222222-2222-2222-2222-222222222222', 'Synth Club B')
on conflict (id) do nothing;
SQL

psql -d "${DB_URL}" -v ON_ERROR_STOP=1 \
  -f "${ROOT}/supabase/ci/members_identity/01_apply_and_assert.sql"

echo "CI_MEMBERS_IDENTITY_ISOLATED_OK"
