#!/usr/bin/env bash
# Isolated C7c availability checks. Never targets production.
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
  *127.0.0.1*|*localhost*|*"host=/tmp"*|*abasa-c7c*|*"55433"*)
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

echo "== Apply isolated C7a helpers =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c7a/00_isolated_schema.sql"

echo "== Apply C4a migration =="
psql_exec -f "${ROOT}/supabase/migrations/20261229010000_coaches_staff_c4a_work_hours_v1.sql"

echo "== Apply C7a migration =="
psql_exec -f "${ROOT}/supabase/migrations/20261229160000_coaches_staff_c7a_substitutions_v1.sql"

echo "== Apply C7c isolated overlay =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c7c/00_isolated_schema.sql"

echo "== Apply C7c migration =="
psql_exec -f "${ROOT}/supabase/migrations/20261229200000_coaches_staff_c7c_availability_v1.sql"

echo "== Run C7c security tests =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c7c/01_security_tests.sql"

echo "== Run concurrent weekly availability saves =="
save_once() {
  local outfile="$1"
  psql -d "${DB_URL}" -v ON_ERROR_STOP=1 -At >"${outfile}" <<'SQL'
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', false);
set role authenticated;
select public.save_coach_weekly_availability(
  '10000000-0000-4000-8000-000000000009',
  '2026-12-21',
  null,
  '[{"weekday":1,"start_time":"09:00","end_time":"12:00"}]'::jsonb
);
SQL
}

save_once /tmp/c7c-concurrent-a.json &
pid_a=$!
save_once /tmp/c7c-concurrent-b.json &
pid_b=$!
wait "${pid_a}"
wait "${pid_b}"

python3 - <<'PY'
import json
from pathlib import Path

def payload(path):
    lines = [line for line in Path(path).read_text().splitlines() if line.startswith("{")]
    if not lines:
        raise SystemExit(f"missing payload in {path}")
    return json.loads(lines[-1])

a = payload("/tmp/c7c-concurrent-a.json")
b = payload("/tmp/c7c-concurrent-b.json")
if not a.get("ok") or not b.get("ok"):
    raise SystemExit(f"concurrent saves failed: {a} {b}")
print("C7C_CONCURRENCY_OK")
PY

psql_exec -At <<'SQL'
select count(*)
from public.coach_weekly_schedules
where coach_id = '10000000-0000-4000-8000-000000000009'
  and superseded_at is null
  and effective_end is null;
SQL

echo "C7C_ISOLATED_OK"
