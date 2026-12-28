#!/usr/bin/env bash
# Isolated C3c login-role checks. Never targets production.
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
  *127.0.0.1*|*localhost*|*"host=/tmp"*|*abasa-c3c*)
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

echo "== Apply isolated C3c schema =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c3c/00_isolated_schema.sql"

echo "== Apply C3c migration =="
psql_exec -f "${ROOT}/supabase/migrations/20261228010000_coaches_staff_c3c_login_role_v1.sql"

echo "== Run C3c security tests =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c3c/01_security_tests.sql"

echo "== Concurrent role-change requests =="
psql_exec -c "update public.profiles set role = 'member', coach_access = true where id = '00000000-0000-4000-8000-000000000003';"
psql_exec -c "update public.coaches set profile_id = '00000000-0000-4000-8000-000000000003' where id = '10000000-0000-4000-8000-000000000003';"

run_as_admin() {
  psql -d "${DB_URL}" -v ON_ERROR_STOP=1 <<'SQL'
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;
select public.change_login_role_member_to_coach(
  '10000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-8000-000000000003'
);
select pg_sleep(1);
commit;
SQL
}

tmpdir="$(mktemp -d)"
run_as_admin >"${tmpdir}/one.out" 2>&1 &
pid1=$!
run_as_admin >"${tmpdir}/two.out" 2>&1 &
pid2=$!
wait "${pid1}" || true
wait "${pid2}" || true

successes="$(grep -h '"ok": true\|"ok":true' "${tmpdir}/one.out" "${tmpdir}/two.out" | wc -l | tr -d ' ')"
if [[ "${successes}" != "1" ]]; then
  echo "CASE14_FAIL: expected exactly one concurrent success, got ${successes}"
  echo "---- session 1 ----"
  cat "${tmpdir}/one.out"
  echo "---- session 2 ----"
  cat "${tmpdir}/two.out"
  exit 1
fi
echo "PASS 14 concurrent role-change requests cannot both succeed"

echo "CI_COACHES_C3C_OK"
