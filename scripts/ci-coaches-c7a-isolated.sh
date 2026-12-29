#!/usr/bin/env bash
# Isolated C7a substitution checks. Never targets production.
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
  *127.0.0.1*|*localhost*|*"host=/tmp"*|*abasa-c7a*|*"55433"*)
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

echo "== Run C7a security tests =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c7a/01_security_tests.sql"

echo "== Run concurrent substitution attempts =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c7a/02_concurrency_setup.sql"

assign_once() {
  local substitute="$1"
  local outfile="$2"
  psql -d "${DB_URL}" -v ON_ERROR_STOP=1 -At >"${outfile}" <<SQL
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', false);
set role authenticated;
select public.assign_training_session_substitute(
  '20000000-0000-4000-8000-000000000011',
  '10000000-0000-4000-8000-000000000003',
  '${substitute}',
  'Concurrent cover'
);
SQL
}

assign_once '10000000-0000-4000-8000-000000000009' /tmp/c7a-concurrent-a.json &
pid_a=$!
assign_once '10000000-0000-4000-8000-000000000004' /tmp/c7a-concurrent-b.json &
pid_b=$!
wait "${pid_a}"
wait "${pid_b}"

active_count="$(psql -d "${DB_URL}" -At -c "select count(*) from public.coach_training_substitutions where training_session_id = '20000000-0000-4000-8000-000000000011' and status = 'active'")"
if [[ "${active_count}" != "1" ]]; then
  echo "CONCURRENCY_FAIL: active substitutions = ${active_count}"
  cat /tmp/c7a-concurrent-a.json /tmp/c7a-concurrent-b.json
  exit 1
fi
echo "PASS concurrent assignment creates one active substitution"

echo "== Assignment racing with attendance save =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c7a/02_concurrency_setup.sql"

psql -d "${DB_URL}" -v ON_ERROR_STOP=1 -At >/tmp/c7a-race-save.json <<'SQL' &
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000003', false);
set role authenticated;
select public.c7a_save_attendance('20000000-0000-4000-8000-000000000011', 21);
SQL
pid_save=$!
assign_once '10000000-0000-4000-8000-000000000009' /tmp/c7a-race-assign.json &
pid_assign=$!
wait "${pid_save}"
wait "${pid_assign}"

race_state="$(psql -d "${DB_URL}" -At -c "
select
  (select count(*) from public.training_session_attendance where session_id = '20000000-0000-4000-8000-000000000011')
  || ':' ||
  (select count(*) from public.coach_training_substitutions where training_session_id = '20000000-0000-4000-8000-000000000011' and status = 'active')
  || ':' ||
  (select count(*) from public.coach_work_records where training_session_id = '20000000-0000-4000-8000-000000000011' and coach_id = '10000000-0000-4000-8000-000000000009')
")"
attendance_count="${race_state%%:*}"
rest="${race_state#*:}"
active_after_race="${rest%%:*}"
sub_hours="${rest##*:}"

if [[ "${attendance_count}" == "1" && "${active_after_race}" == "0" && "${sub_hours}" == "0" ]]; then
  echo "PASS attendance won the race and substitution was blocked"
elif [[ "${attendance_count}" == "0" && "${active_after_race}" == "1" && "${sub_hours}" == "0" ]]; then
  echo "PASS substitution won the race and the original coach could not save attendance"
else
  echo "RACE_FAIL: attendance=${attendance_count} active=${active_after_race} substitute_hours=${sub_hours}"
  cat /tmp/c7a-race-save.json /tmp/c7a-race-assign.json
  exit 1
fi

echo "== Cancellation racing with attendance save =="
psql_exec -f "${ROOT}/supabase/ci/coaches_staff_c7a/02_concurrency_setup.sql"
psql_exec -At -c "
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', false);
set role authenticated;
select public.assign_training_session_substitute(
  '20000000-0000-4000-8000-000000000011',
  '10000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000009',
  'Race cover'
);
" >/tmp/c7a-cancel-setup.json

psql -d "${DB_URL}" -v ON_ERROR_STOP=1 -At >/tmp/c7a-race-cancel-save.json <<'SQL' &
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000003', false);
set role authenticated;
select public.c7a_save_attendance('20000000-0000-4000-8000-000000000011', 22);
SQL
pid_cancel_save=$!
psql -d "${DB_URL}" -v ON_ERROR_STOP=1 -At >/tmp/c7a-race-cancel.json <<'SQL' &
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', false);
set role authenticated;
select public.cancel_training_session_substitute(
  '20000000-0000-4000-8000-000000000011',
  'Race cancel'
);
SQL
pid_cancel=$!
wait "${pid_cancel_save}"
wait "${pid_cancel}"

cancel_race="$(psql -d "${DB_URL}" -At -c "
select
  (select count(*) from public.training_session_attendance where session_id = '20000000-0000-4000-8000-000000000011')
  || ':' ||
  (select count(*) from public.coach_training_substitutions where training_session_id = '20000000-0000-4000-8000-000000000011' and status = 'active')
  || ':' ||
  (select coalesce(status, 'none') from public.coach_training_substitutions where training_session_id = '20000000-0000-4000-8000-000000000011' order by created_at desc limit 1)
  || ':' ||
  (select count(*) from public.coach_work_records where training_session_id = '20000000-0000-4000-8000-000000000011' and coach_id = '10000000-0000-4000-8000-000000000003')
  || ':' ||
  (select count(*) from public.coach_work_records where training_session_id = '20000000-0000-4000-8000-000000000011' and coach_id = '10000000-0000-4000-8000-000000000009')
")"
IFS=':' read -r cancel_attendance cancel_active cancel_status original_hours substitute_hours <<<"${cancel_race}"

if [[ "${substitute_hours}" != "0" ]]; then
  echo "RACE_FAIL: substitute received hours during cancellation race"
  cat /tmp/c7a-race-cancel-save.json /tmp/c7a-race-cancel.json
  exit 1
fi

if [[ "${cancel_attendance}" == "0" && "${cancel_active}" == "0" && "${cancel_status}" == "cancelled" && "${original_hours}" == "0" ]]; then
  echo "PASS cancellation won the race before attendance"
elif [[ "${cancel_attendance}" == "0" && "${cancel_active}" == "1" && "${cancel_status}" == "active" && "${original_hours}" == "0" ]]; then
  echo "PASS substitution stayed active and the original coach could not save attendance"
elif [[ "${cancel_attendance}" == "1" && "${cancel_active}" == "0" && "${cancel_status}" == "cancelled" && "${original_hours}" == "1" ]]; then
  echo "PASS cancellation restored the original coach before attendance was saved"
elif [[ "${cancel_attendance}" == "1" && "${cancel_active}" == "1" ]]; then
  echo "RACE_FAIL: original coach saved attendance while substitution stayed active"
  cat /tmp/c7a-race-cancel-save.json /tmp/c7a-race-cancel.json
  exit 1
else
  echo "RACE_FAIL: attendance=${cancel_attendance} active=${cancel_active} status=${cancel_status} original_hours=${original_hours}"
  cat /tmp/c7a-race-cancel-save.json /tmp/c7a-race-cancel.json
  exit 1
fi

echo "CI_COACHES_C7A_OK"
