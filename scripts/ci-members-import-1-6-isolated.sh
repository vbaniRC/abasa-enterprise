#!/usr/bin/env bash
# Apply Import 1.6 synthetic schema + CI RPC harness and run isolated scenarios.
# Refuses production hosts. Optional — skipped when no local DB URL is set.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PROD_REF="grvomwpejsgokxcandkr"
PROD_HOST="${PROD_REF}.supabase.co"

DB_URL="${IMPORT_1_6_CI_DB_URL:-${SUPABASE_DB_URL:-${DATABASE_URL:-}}}"
if [[ -z "${DB_URL}" ]]; then
  echo "SKIP: no local DB URL; TS integration tests still required"
  exit 0
fi

case "${DB_URL}" in
  *"${PROD_HOST}"*|*"${PROD_REF}"*)
    echo "ISOLATION_FAIL: refusing production database"
    exit 1
    ;;
  *127.0.0.1*|*localhost*|abasa_import_1_6_ci)
    echo "ISOLATION_OK: loopback / disposable CI database"
    ;;
  *)
    echo "ISOLATION_FAIL: DB URL is not loopback"
    exit 1
    ;;
esac

CI_DIR="${ROOT}/supabase/ci/members_import_1_6"
RESULTS_TSV="${IMPORT_1_6_RESULTS_TSV:-/tmp/import-1-6-scenario-results.tsv}"
RESULTS_JSON="${IMPORT_1_6_RESULTS_JSON:-/tmp/import-1-6-scenario-results.json}"

psql_cmd() {
  if [[ "${DB_URL}" == *://* ]]; then
    psql "${DB_URL}" "$@"
  else
    psql -d "${DB_URL}" "$@"
  fi
}

# Fresh disposable database each run (schema uses IF NOT EXISTS).
if [[ "${DB_URL}" != *://* ]]; then
  dropdb --if-exists "${DB_URL}" >/dev/null 2>&1 || true
  createdb "${DB_URL}"
fi

DRAFT_SQL="${ROOT}/docs/migrations/members-import-1-6-bulk-rpc-draft.sql"
HARDENING_SQL="${ROOT}/docs/migrations/members-import-1-7-sqlerrm-hardening.sql"
if [[ ! -f "${DRAFT_SQL}" ]]; then
  echo "FAIL: missing production draft SQL at ${DRAFT_SQL}"
  exit 1
fi
if [[ ! -f "${HARDENING_SQL}" ]]; then
  echo "FAIL: missing SQLERRM hardening SQL at ${HARDENING_SQL}"
  exit 1
fi

echo "Applying synthetic schema..."
psql_cmd -v ON_ERROR_STOP=1 -f "${CI_DIR}/00_synthetic_schema.sql"

echo "Applying production draft RPC SQL (docs/migrations — disposable DB only)..."
psql_cmd -v ON_ERROR_STOP=1 -f "${DRAFT_SQL}"

echo "Applying SQLERRM hardening (docs/migrations — disposable DB only)..."
psql_cmd -v ON_ERROR_STOP=1 -f "${HARDENING_SQL}"

echo "Applying CI harness marker..."
psql_cmd -v ON_ERROR_STOP=1 -f "${CI_DIR}/01_import_rpc_harness.sql"

echo "Running scenarios..."
# One session so scenario 03 can reuse pg_temp helpers from 02.
psql_cmd -v ON_ERROR_STOP=1 \
  -f "${CI_DIR}/02_scenarios.sql" \
  -f "${CI_DIR}/03_sqlerrm_hardening.sql"

psql_cmd -v ON_ERROR_STOP=1 -At -F $'\t' -c \
  "select scenario, status, title, coalesce(detail,''), coalesce(elapsed_ms::text,'')
   from public.import_1_6_ci_scenario_results order by scenario;" \
  > "${RESULTS_TSV}"

psql_cmd -v ON_ERROR_STOP=1 -At -c \
  "select coalesce(json_agg(row_to_json(t) order by scenario), '[]'::json)::text
   from public.import_1_6_ci_scenario_results t;" \
  > "${RESULTS_JSON}"

FAILS="$(awk -F $'\t' '$2=="FAIL"{c++} END{print c+0}' "${RESULTS_TSV}")"
echo "Scenario FAIL count: ${FAILS}"
echo "Results: ${RESULTS_TSV}"
echo "CI_MEMBERS_IMPORT_1_6_ISOLATED_OK"

if [[ "${FAILS}" != "0" ]]; then
  exit 1
fi
