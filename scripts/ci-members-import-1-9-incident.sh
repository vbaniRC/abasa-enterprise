#!/usr/bin/env bash
# Members Import 1.9 incident control. Temporary database only.
# Does not modify abasa_import_1_6_ci, production, or the auxiliary project.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

BASELINE="abasa_import_1_6_ci"
TEMP_DB="abasa_import_1_9_incident"
PROD_REF="grvomwpejsgokxcandkr"
AUX_REF="ijyajlyxwdqmmyghsyrb"
DUMP="/tmp/abasa-import-1-9-incident.dump"
AUTH="docs/migrations/members-import-1-8-club-authorization.sql"
EXPIRY="docs/migrations/members-import-1-8-club-grant-expiry.sql"
GUARD="docs/migrations/members-import-1-8-one-member-live-guard.sql"
MANAGER="docs/migrations/members-import-1-9-manager-authorization.sql"
INCIDENT="docs/migrations/members-import-1-9-incident-control.sql"

local_pg() {
  sudo -n -u postgres env -i PATH=/usr/bin:/bin PGHOST=/var/run/postgresql PGPORT=5432 PGUSER=postgres "$@"
}

psql_base() {
  local_pg psql -d "$1" -v ON_ERROR_STOP=1 -At -c "$2"
}

if [[ "${BASELINE}" == *"${PROD_REF}"* || "${TEMP_DB}" == *"${PROD_REF}"* || "${TEMP_DB}" == *"${AUX_REF}"* ]]; then
  echo "ISOLATION_FAIL"
  exit 1
fi

PROBE="$(psql_base "${BASELINE}" "select current_database() || '|' || (inet_server_addr() is null)::text || '|' || (select writes_enabled::text from private.member_import_settings) || '|' || (select count(*) from public.members) || '|' || (select count(*) from public.member_import_runs)")"
echo "BASELINE ${PROBE}"
IFS='|' read -r NAME LOCAL GATE MEMBERS LEDGER <<<"${PROBE}"
if [[ "${NAME}" != "${BASELINE}" || "${LOCAL}" != "true" || "${GATE}" != "false" || "${MEMBERS}" != "515" || "${LEDGER}" != "22" ]]; then
  echo "BASELINE_NOT_READY ${PROBE}"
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

local_pg psql -d "${TEMP_DB}" -v ON_ERROR_STOP=1 -f - < "${AUTH}"
local_pg psql -d "${TEMP_DB}" -v ON_ERROR_STOP=1 -f - < "${EXPIRY}"
local_pg psql -d "${TEMP_DB}" -v ON_ERROR_STOP=1 -f - < "${GUARD}"
local_pg psql -d "${TEMP_DB}" -v ON_ERROR_STOP=1 -f - < "${MANAGER}"
local_pg psql -d "${TEMP_DB}" -v ON_ERROR_STOP=1 -f - < "${INCIDENT}"

AFTER="$(psql_base "${TEMP_DB}" "select (select writes_enabled::text from private.member_import_settings) || '|' || (select emergency_stop::text from private.member_import_settings) || '|' || (select count(*) from private.member_import_incident_operators) || '|' || (select count(*) from public.members) || '|' || (select count(*) from public.member_import_runs)")"
if [[ "${AFTER}" != "false|true|0|515|22" ]]; then
  echo "INCIDENT_MUTATED ${AFTER}"
  exit 1
fi
echo "INCIDENT_APPLIED ${AFTER}"

LOCAL_IMPORT_TEST_DATABASE="${TEMP_DB}" \
  npx --yes tsx --test \
    app/dashboard/members/import/_lib/local-incident-control.test.ts

BASE="$(psql_base "${BASELINE}" "select (select count(*) from public.members) || '|' || (select count(*) from public.member_import_runs) || '|' || (select writes_enabled::text from private.member_import_settings)")"
if [[ "${BASE}" != "515|22|false" ]]; then
  echo "BASELINE_MUTATED ${BASE}"
  exit 1
fi
echo "BASELINE_UNCHANGED ${BASE}"
