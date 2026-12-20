#!/usr/bin/env bash
# Members Import 1.8 local persistence. Temporary database only.
# Refuses the production project and does not modify abasa_import_1_6_ci.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

BASELINE="abasa_import_1_6_ci"
TEMP_DB="abasa_import_1_8_live"
PROD_REF="grvomwpejsgokxcandkr"
DUMP="/tmp/abasa-import-1-8-local-live.dump"

local_pg() {
  sudo -n -u postgres env -i PATH=/usr/bin:/bin PGHOST=/var/run/postgresql PGPORT=5432 PGUSER=postgres "$@"
}

psql_base() {
  local_pg psql -d "$1" -v ON_ERROR_STOP=1 -At -c "$2"
}

if [[ "${BASELINE}" == *"${PROD_REF}"* || "${TEMP_DB}" == *"${PROD_REF}"* ]]; then
  echo "ISOLATION_FAIL"
  exit 1
fi

PROBE="$(psql_base "${BASELINE}" "select current_database() || '|' || (inet_server_addr() is null)::text || '|' || (select writes_enabled::text from private.member_import_settings) || '|' || (select count(*) from public.members) || '|' || (select count(*) from public.member_import_runs) || '|' || (select count(*) from public.club)")"
echo "BASELINE ${PROBE}"
IFS='|' read -r NAME LOCAL GATE MEMBERS LEDGER CLUBS <<<"${PROBE}"
if [[ "${NAME}" != "${BASELINE}" || "${LOCAL}" != "true" || "${GATE}" != "false" ]]; then
  echo "BASELINE_NOT_READY name=${NAME} local=${LOCAL} gate=${GATE}"
  exit 1
fi
if [[ "${MEMBERS}" != "515" || "${LEDGER}" != "22" || "${CLUBS}" != "2" ]]; then
  echo "BASELINE_COUNTS_CHANGED members=${MEMBERS} ledger=${LEDGER} clubs=${CLUBS}"
  exit 1
fi

cleanup() {
  local_pg dropdb --if-exists "${TEMP_DB}" >/dev/null 2>&1 || true
  sudo -n rm -f "${DUMP}" || true
}
trap cleanup EXIT

local_pg pg_dump -Fc -d "${BASELINE}" -f "${DUMP}"
local_pg dropdb --if-exists "${TEMP_DB}" >/dev/null
local_pg createdb "${TEMP_DB}"
local_pg pg_restore -d "${TEMP_DB}" "${DUMP}"

RESTORED="$(psql_base "${TEMP_DB}" "select (select count(*) from public.members) || '|' || (select count(*) from public.member_import_runs) || '|' || (select writes_enabled::text from private.member_import_settings)")"
if [[ "${RESTORED}" != "515|22|false" ]]; then
  echo "RESTORE_MISMATCH ${RESTORED}"
  exit 1
fi
echo "RESTORE_OK ${RESTORED}"

LOCAL_IMPORT_TEST_DATABASE="${TEMP_DB}" \
  npx --yes tsx --test app/dashboard/members/import/_lib/local-general-import-adapter.test.ts

echo "EVIDENCE_MEMBERS"
psql_base "${TEMP_DB}" "select external_code || '|' || first_name || '|' || last_name || '|' || coalesce(email, '') || '|' || coalesce(date_of_birth::text, '') || '|' || club_id::text from public.members where external_code like 'LOCAL18-%' order by external_code;"
echo "EVIDENCE_LEDGER"
psql_base "${TEMP_DB}" "select status || '|' || count(*)::text from public.member_import_runs group by status order by status;"
echo "EVIDENCE_GATE $(psql_base "${TEMP_DB}" "select writes_enabled::text from private.member_import_settings;")"
echo "EVIDENCE_MEMBER_COUNT $(psql_base "${TEMP_DB}" "select count(*)::text from public.members;")"
echo "EVIDENCE_CLUB_B_LOCAL $(psql_base "${TEMP_DB}" "select count(*)::text from public.members where club_id = '22222222-2222-2222-2222-222222222222' and external_code like 'LOCAL18-%';")"

AFTER="$(psql_base "${BASELINE}" "select (select count(*) from public.members) || '|' || (select count(*) from public.member_import_runs) || '|' || (select writes_enabled::text from private.member_import_settings)")"
if [[ "${AFTER}" != "515|22|false" ]]; then
  echo "BASELINE_MUTATED ${AFTER}"
  exit 1
fi
echo "BASELINE_UNCHANGED ${AFTER}"
