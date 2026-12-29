#!/usr/bin/env bash
# Isolated C5c compensation approval checks. Never targets production.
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
  *127.0.0.1*|*localhost*|*"host=/tmp"*|*abasa-c5c*|*"55433"*)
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

echo "== Apply isolated C5c schema =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c5c/00_isolated_schema.sql"

echo "== Apply C5a migration =="
psql_exec -f "${ROOT}/supabase/migrations/20261229120000_coaches_staff_c5a_compensation_v1.sql"

echo "== Apply C5c migration =="
psql_exec -f "${ROOT}/supabase/migrations/20261229140000_coaches_staff_c5c_compensation_approval_v1.sql"

echo "== Run C5c security tests =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c5c/01_security_tests.sql"

echo "== Concurrent draft generation =="
COACH="10000000-0000-4000-8000-000000000003"
OWNER="00000000-0000-4000-8000-000000000001"
ADMIN="00000000-0000-4000-8000-000000000002"

psql -d "${DB_URL}" -v ON_ERROR_STOP=1 <<SQL &
begin;
select id from public.coaches where id = '${COACH}' for update;
select pg_sleep(2);
select set_config('request.jwt.claim.sub', '${OWNER}', true);
set local role authenticated;
select public.generate_coach_compensation_draft(
  '${COACH}', 2026, 4, 'EUR', 'hourly',
  jsonb_build_object(
    'engine', 'c5b-monthly-compensation-preview',
    'roundingPolicy', 'half-away-from-zero',
    'coachId', '${COACH}',
    'reportingYear', 2026,
    'reportingMonth', 4,
    'currency', 'EUR',
    'model', 'hourly',
    'totalMinor', 0,
    'hourlyMinor', 0,
    'agreements', '[]'::jsonb,
    'approvedWorkRecordIds', '[]'::jsonb,
    'eligibleSessionIds', '[]'::jsonb
  ),
  'fingerprint-concurrent-a',
  null, 0, null, 0
);
commit;
SQL
LOCK_PID=$!
sleep 0.4
set +e
SECOND="$(
  psql -d "${DB_URL}" -v ON_ERROR_STOP=1 -Atc "
    select set_config('request.jwt.claim.sub', '${ADMIN}', false);
    set role authenticated;
    select public.generate_coach_compensation_draft(
      '${COACH}', 2026, 4, 'EUR', 'hourly',
      jsonb_build_object(
        'engine', 'c5b-monthly-compensation-preview',
        'roundingPolicy', 'half-away-from-zero',
        'coachId', '${COACH}',
        'reportingYear', 2026,
        'reportingMonth', 4,
        'currency', 'EUR',
        'model', 'hourly',
        'totalMinor', 0,
        'hourlyMinor', 0,
        'agreements', '[]'::jsonb,
        'approvedWorkRecordIds', '[]'::jsonb,
        'eligibleSessionIds', '[]'::jsonb
      ),
      'fingerprint-concurrent-b',
      null, 0, null, 0
    );
  "
)"
SECOND_STATUS=$?
set -e
wait "${LOCK_PID}"

COUNT="$(psql -d "${DB_URL}" -Atc "select count(*) from public.coach_compensation_records where coach_id = '${COACH}' and reporting_year = 2026 and reporting_month = 4 and status = 'draft'")"
if [[ "${COUNT}" != "1" ]]; then
  echo "CONCURRENCY_FAIL: expected one draft, found ${COUNT}"
  echo "second_status=${SECOND_STATUS} second_result=${SECOND}"
  exit 1
fi
echo "CONCURRENCY_OK: concurrent draft generation left one draft"

echo "CI_COACHES_C5C_OK"
