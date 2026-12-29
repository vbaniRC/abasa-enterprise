#!/usr/bin/env bash
# Isolated C7b license checks. Never targets production.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PROD_REF="grvomwpejsgokxcandkr"
if [[ -n "${NEXT_PUBLIC_SUPABASE_URL:-}" && "${NEXT_PUBLIC_SUPABASE_URL}" == *"${PROD_REF}"* ]]; then
  echo "ISOLATION_FAIL: NEXT_PUBLIC_SUPABASE_URL points at production"
  exit 1
fi
if [[ -n "${SUPABASE_DB_URL:-}" && "${SUPABASE_DB_URL}" == *"${PROD_REF}"* ]]; then
  echo "ISOLATION_FAIL: SUPABASE_DB_URL points at production"
  exit 1
fi
if [[ -n "${DATABASE_URL:-}" && "${DATABASE_URL}" == *"${PROD_REF}"* ]]; then
  echo "ISOLATION_FAIL: DATABASE_URL points at production"
  exit 1
fi

DB_URL="${SUPABASE_DB_URL:-${DATABASE_URL:-}}"
if [[ -z "${DB_URL}" ]]; then
  echo "ISOLATION_FAIL: missing local DB URL"
  exit 1
fi

case "${DB_URL}" in
  *127.0.0.1*|*localhost*|*"host=/tmp"*|*abasa-c7b*|*"55433"*)
    echo "ISOLATION_OK: DB URL is local"
    ;;
  *)
    echo "ISOLATION_FAIL: DB URL is not local"
    exit 1
    ;;
esac

psql_exec() {
  psql -d "${DB_URL}" -v ON_ERROR_STOP=1 "$@"
}

echo "== Apply isolated C4a schema =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c4a/00_isolated_schema.sql"

echo "== Apply isolated manager helpers =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c7a/00_isolated_schema.sql"

echo "== Apply C4a migration =="
psql_exec -f "${ROOT}/supabase/migrations/20261229010000_coaches_staff_c4a_work_hours_v1.sql"

echo "== Apply C7b migration =="
psql_exec -f "${ROOT}/supabase/migrations/20261229180000_coaches_staff_c7b_licenses_v1.sql"

echo "== Run C7b security tests =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c7b/01_security_tests.sql"

echo "C7B_ISOLATED_OK"
