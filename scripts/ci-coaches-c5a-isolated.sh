#!/usr/bin/env bash
# Isolated C5a compensation checks. Never targets production.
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
  *127.0.0.1*|*localhost*|*"host=/tmp"*|*abasa-c5a*|*"55433"*)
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

echo "== Apply isolated C5a schema =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c5a/00_isolated_schema.sql"

echo "== Apply C5a migration =="
psql_exec -f "${ROOT}/supabase/migrations/20261229120000_coaches_staff_c5a_compensation_v1.sql"

echo "== Run C5a security tests =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c5a/01_security_tests.sql"

echo "== Concurrent agreement writes =="
COACH="10000000-0000-4000-8000-000000000004"
OWNER="00000000-0000-4000-8000-000000000001"
TODAY="$(psql -d "${DB_URL}" -Atc "select private.coach_compensation_club_today('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')")"
START="$(psql -d "${DB_URL}" -Atc "select ('${TODAY}'::date + 40)")"

# Leave one session holding the coach lock while the other tries to insert.
psql -d "${DB_URL}" -v ON_ERROR_STOP=1 <<SQL &
begin;
select id from public.coaches where id = '${COACH}' for update;
select pg_sleep(2);
select set_config('request.jwt.claim.sub', '${OWNER}', true);
set local role authenticated;
select public.create_coach_compensation_agreement(
  '${COACH}', 'hourly', 'EUR', null, 1800, null, '${START}', null, 'lock-a'
);
commit;
SQL
LOCK_PID=$!
sleep 0.4
set +e
SECOND="$(
  psql -d "${DB_URL}" -v ON_ERROR_STOP=1 -Atc "
    select set_config('request.jwt.claim.sub', '${OWNER}', false);
    set role authenticated;
    select public.create_coach_compensation_agreement(
      '${COACH}', 'hourly', 'EUR', null, 1900, null, '${START}', null, 'lock-b'
    );
  "
)"
SECOND_STATUS=$?
set -e
wait "${LOCK_PID}"

COUNT="$(psql -d "${DB_URL}" -Atc "select count(*) from public.coach_compensation_agreements where coach_id = '${COACH}' and effective_start = '${START}' and voided_at is null")"
if [[ "${COUNT}" != "1" ]]; then
  echo "CONCURRENCY_FAIL: expected one agreement for the locked period, found ${COUNT}"
  echo "second_status=${SECOND_STATUS} second_result=${SECOND}"
  exit 1
fi
echo "CONCURRENCY_OK: overlapping concurrent writes left one agreement"

echo "CI_COACHES_C5A_OK"
