#!/usr/bin/env bash
# Isolated Parents & Guardians migration runner.
# Disposable local Supabase only. Never production. Never a remote database.
#
# Usage:
#   PARENTS_GUARDIANS_PHASE=validate|selftest|main|rollback scripts/ci-parents-guardians-isolated.sh
#
# Requires ISOLATED_SUPABASE_DB_URL. Does not fall back to SUPABASE_DB_URL.
# Does not start or stop Supabase. The workflow owns that lifecycle.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PROD_REF="grvomwpejsgokxcandkr"
PHASE="${PARENTS_GUARDIANS_PHASE:-main}"
CI_DIR="${ROOT}/supabase/ci/parents_guardians"
VALIDATED_DB_URL=""
VALIDATED_API_URL=""

fail() {
  echo "PARENTS_GUARDIANS_FAIL: $1" >&2
  exit 1
}

isolation_log() {
  echo "$1" >&2
}

unquote() {
  local v="$1"
  if [[ "${v}" == \"*\" ]]; then
    v="${v:1:${#v}-2}"
  elif [[ "${v}" == \'*\' ]]; then
    v="${v:1:${#v}-2}"
  fi
  printf '%s' "${v}"
}

# Ambient libpq variables must not redirect a validated URI.
clear_ambient_pg_env() {
  unset PGHOST PGHOSTADDR PGPORT PGUSER PGPASSWORD PGDATABASE \
    PGSERVICE PGSERVICEFILE PGSSLMODE PGOPTIONS PGPASSFILE \
    PGREQUIRESSL PGCONNECT_TIMEOUT PGCLIENTENCODING \
    PGTARGETSESSIONATTRS PGAPPNAME PGSSLROOTCERT PGSSLCERT \
    PGSSLKEY PGSSLCRL PGSSLCRLDIR PGREQUIREPEER PGKRBSRVNAME \
    PGGSSLIB PGSYSCONFDIR PGCHANNELBINDING || true
}

# Production application credentials must not override the isolated connection.
unset NEXT_PUBLIC_SUPABASE_URL || true
unset SUPABASE_SERVICE_ROLE_KEY || true
unset NEXT_PUBLIC_SUPABASE_ANON_KEY || true
clear_ambient_pg_env

resolve_migration() {
  local name="$1"
  if [[ -f "${ROOT}/supabase/migrations/${name}" ]]; then
    printf '%s' "${ROOT}/supabase/migrations/${name}"
  elif [[ -f "${ROOT}/supabase/migrations.repo/${name}" ]]; then
    printf '%s' "${ROOT}/supabase/migrations.repo/${name}"
  else
    fail "migration file missing: ${name}"
  fi
}

# Source contract tests read the original supabase/migrations paths.
# Restore those files only after the isolated database is already running.
# This copies files for reading. It does not start, reset, or migrate Supabase.
restore_source_migrations_for_contract_tests() {
  if [[ -d "${ROOT}/supabase/migrations.repo" ]]; then
    mkdir -p "${ROOT}/supabase/migrations"
    cp -a "${ROOT}/supabase/migrations.repo/." "${ROOT}/supabase/migrations/"
  fi
}

require_source_migration_files() {
  local name
  for name in \
    "20261216220000_parents_club_id_v1.sql" \
    "20261223110000_parents_guardians_v1.sql"
  do
    if [[ ! -f "${ROOT}/supabase/migrations/${name}" ]]; then
      fail "source contract tests require supabase/migrations/${name}"
    fi
  done
  echo "SOURCE_MIGRATIONS_OK: original migration files are readable"
}

# Parse the URL and return only the real hostname. Substring matches are not used.
parse_url_host() {
  local kind="$1"
  local raw="$2"
  python3 - "$kind" "$raw" <<'PY'
import sys
from urllib.parse import urlparse

kind = sys.argv[1]
raw = sys.argv[2]
allowed_hosts = {"localhost", "127.0.0.1", "::1"}
prod_ref = "grvomwpejsgokxcandkr"

def reject(message: str) -> None:
    print(message, file=sys.stderr)
    raise SystemExit(1)

if raw is None or raw == "":
    reject("URL is empty")
if raw.strip() != raw or any(ch.isspace() for ch in raw):
    reject("URL is malformed")
if prod_ref in raw or ".supabase.co" in raw:
    reject("URL points at a remote or production Supabase host")

parsed = urlparse(raw)
if kind == "db":
    if parsed.scheme not in {"postgres", "postgresql"}:
        reject("DB URL is not a postgres URI")
elif kind == "api":
    if parsed.scheme not in {"http", "https"}:
        reject("API URL is not an HTTP URI")
else:
    reject("unknown URL kind")

if parsed.username is None and parsed.password is not None:
    reject("URL is malformed")
if parsed.query or parsed.fragment:
    reject("URL query or fragment is not allowed")
if "," in (parsed.netloc or ""):
    reject("URL must not list multiple hosts")
if not parsed.hostname:
    reject("URL hostname is missing")
if parsed.hostname not in allowed_hosts:
    reject("URL hostname is not loopback")
if parsed.path is None:
    reject("URL is malformed")

print(parsed.hostname)
PY
}

assert_isolated_connection() {
  local db_url api_url db_host api_host

  if printenv | grep -Fq "$PROD_REF"; then
    fail "production project ref present in environment"
  fi

  if [[ "${PARENT_MANAGEMENT_WRITES_ENABLED:-}" == "true" ]]; then
    fail "PARENT_MANAGEMENT_WRITES_ENABLED is true"
  fi

  for key in NEXT_PUBLIC_SUPABASE_URL SUPABASE_URL SUPABASE_DB_URL DATABASE_URL ISOLATED_SUPABASE_URL ISOLATED_SUPABASE_DB_URL; do
    value="${!key:-}"
    if [[ -n "${value}" && "${value}" == *"${PROD_REF}"* ]]; then
      fail "${key} contains the production project ref"
    fi
    if [[ -n "${value}" && "${value}" == *".supabase.co"* ]]; then
      fail "${key} is a remote Supabase URL"
    fi
  done

  db_url="$(unquote "${ISOLATED_SUPABASE_DB_URL:-}")"
  if [[ -z "${db_url}" ]]; then
    fail "missing ISOLATED_SUPABASE_DB_URL"
  fi
  if [[ -n "${SUPABASE_DB_URL:-}" && "$(unquote "${SUPABASE_DB_URL}")" != "${db_url}" ]]; then
    fail "SUPABASE_DB_URL must not override ISOLATED_SUPABASE_DB_URL"
  fi

  if ! db_host="$(parse_url_host db "${db_url}")"; then
    fail "ISOLATED_SUPABASE_DB_URL failed strict loopback parsing"
  fi

  api_url="$(unquote "${ISOLATED_SUPABASE_URL:-}")"
  if [[ -n "${api_url}" ]]; then
    if ! api_host="$(parse_url_host api "${api_url}")"; then
      fail "ISOLATED_SUPABASE_URL failed strict loopback parsing"
    fi
    VALIDATED_API_URL="${api_url}"
    isolation_log "ISOLATION_OK: API hostname ${api_host}"
  fi

  VALIDATED_DB_URL="${db_url}"
  isolation_log "ISOLATION_OK: DB hostname ${db_host}"
}

psql_exec() {
  assert_isolated_connection
  clear_ambient_pg_env
  if [[ -z "${VALIDATED_DB_URL}" ]]; then
    fail "validated isolated DB URL is missing"
  fi
  psql --no-psqlrc -d "${VALIDATED_DB_URL}" -v ON_ERROR_STOP=1 "$@"
}

# Captured SQL results must contain only the query output.
# Isolation diagnostics stay on stderr and must not affect comparisons.
# Command substitution disables set -e, so the exit status is checked explicitly.
capture_sql_result() {
  local result status
  set +e
  result="$(psql_exec -q -tA "$@")"
  status=$?
  set -e
  if [[ "${status}" -ne 0 ]]; then
    fail "SQL capture failed with status ${status}"
  fi
  if [[ "${result}" == *"ISOLATION_OK"* || "${result}" == *"ISOLATION_FAIL"* || "${result}" == *"PARENTS_GUARDIANS_FAIL"* ]]; then
    fail "isolation diagnostics leaked into SQL result capture"
  fi
  printf '%s' "${result}"
}

require_count_result() {
  local label="$1"
  local value="$2"
  if [[ ! "${value}" =~ ^[0-9]+$ ]]; then
    fail "${label} is empty or not a count"
  fi
}

capture_count() {
  local label="$1"
  shift
  local value status
  set +e
  value="$(capture_sql_result "$@")"
  status=$?
  set -e
  if [[ "${status}" -ne 0 ]]; then
    fail "${label} capture failed with status ${status}"
  fi
  require_count_result "${label}" "${value}"
  printf '%s' "${value}"
}

require_parents_club_id() {
  local present status
  set +e
  present="$(capture_sql_result -c "
    select case
      when exists (
        select 1
        from pg_attribute as a
        join pg_class as c on c.oid = a.attrelid
        join pg_namespace as n on n.oid = c.relnamespace
        join pg_type as t on t.oid = a.atttypid
        where n.nspname = 'public'
          and c.relname = 'parents'
          and a.attname = 'club_id'
          and not a.attisdropped
          and t.typname = 'uuid'
          and a.attnotnull
      )
      and exists (
        select 1
        from pg_constraint as fk
        join pg_attribute as src
          on src.attrelid = fk.conrelid
         and src.attnum = fk.conkey[1]
        where fk.conrelid = 'public.parents'::regclass
          and fk.contype = 'f'
          and src.attname = 'club_id'
          and fk.conkey[2] is null
          and fk.confrelid = 'public.club'::regclass
          and fk.confdeltype = 'c'
      )
      then '1'
      else '0'
    end;
  ")"
  status=$?
  set -e
  if [[ "${status}" -ne 0 ]]; then
    fail "parents.club_id check query failed with status ${status}"
  fi
  if [[ "${present}" != "1" ]]; then
    fail "parents.club_id is missing or is not uuid NOT NULL references public.club(id) on delete cascade"
  fi
  echo "PREREQ_OK: parents.club_id is uuid NOT NULL with club foreign key"
}

apply_common_stack() {
  echo "== Apply production-shaped baseline =="
  psql_exec -f "${ROOT}/supabase/ci/rls_security/01_production_baseline.sql"
  psql_exec -f "${ROOT}/supabase/ci/rls_security/02_validate_baseline.sql"

  echo "== Apply hardening migration =="
  psql_exec -f "$(resolve_migration "20261214131815_rls_grant_club_hardening_v1.sql")"

  echo "== Apply CI prerequisites =="
  psql_exec -f "${CI_DIR}/00_prerequisites.sql"

  echo "== Apply parents.club_id migration =="
  psql_exec -f "$(resolve_migration "20261216220000_parents_club_id_v1.sql")"
  require_parents_club_id
}

if [[ "${PHASE}" != "validate" && "${PHASE}" != "selftest" && "${PHASE}" != "main" && "${PHASE}" != "rollback" ]]; then
  fail "PARENTS_GUARDIANS_PHASE must be validate, selftest, main, or rollback"
fi

if [[ "${PHASE}" == "selftest" ]]; then
  echo "== Negative self-test: isolation and SQL failures must not PASS =="
  if PARENTS_GUARDIANS_PHASE=validate ISOLATED_SUPABASE_DB_URL='postgresql://postgres:localhost@db.example:5432/postgres' ISOLATED_SUPABASE_URL='http://127.0.0.1:54321' "$0" >/tmp/pg-selftest-isolation.out 2>/tmp/pg-selftest-isolation.err; then
    fail "failed isolation was treated as PASS"
  fi
  if grep -q 'CI_PARENTS_GUARDIANS_VALIDATE_OK' /tmp/pg-selftest-isolation.out; then
    fail "failed isolation printed a PASS marker"
  fi

  ISOLATED_SUPABASE_DB_URL='postgresql://postgres:postgres@127.0.0.1:1/postgres'
  ISOLATED_SUPABASE_URL='http://127.0.0.1:54321'
  export ISOLATED_SUPABASE_DB_URL ISOLATED_SUPABASE_URL
  if ( capture_sql_result -c "select 1;" ) >/tmp/pg-selftest-sql.out 2>/tmp/pg-selftest-sql.err; then
    fail "SQL connection failure was treated as PASS"
  fi
  if ( captured="$(capture_sql_result -c "select 1;")" && [[ -n "${captured}" ]] ); then
    fail "SQL connection failure survived command substitution"
  fi
  if [[ -s /tmp/pg-selftest-sql.out ]] && grep -Eq '^[0-9]+$' /tmp/pg-selftest-sql.out; then
    fail "SQL connection failure produced a count"
  fi

  if ( require_count_result "rollback member count" "" ); then
    fail "empty rollback count was treated as PASS"
  fi
  if ( require_count_result "rollback member count" "ISOLATION_OK" ); then
    fail "invalid rollback count was treated as PASS"
  fi
  if ( capture_count "rollback member count" -c "select 1;" ) >/tmp/pg-selftest-count.out 2>/tmp/pg-selftest-count.err; then
    fail "failed rollback count capture was treated as PASS"
  fi

  echo "CI_PARENTS_GUARDIANS_SELFTEST_OK"
  exit 0
fi

echo "== Prove isolation =="
assert_isolated_connection

if [[ "${PHASE}" == "validate" ]]; then
  echo "CI_PARENTS_GUARDIANS_VALIDATE_OK"
  exit 0
fi

if [[ "${PHASE}" == "main" ]]; then
  apply_common_stack

  echo "== Apply guardians migration =="
  psql_exec -f "$(resolve_migration "20261223110000_parents_guardians_v1.sql")"

  echo "== Structure tests =="
  psql_exec -f "${CI_DIR}/02_assert_structure.sql"

  echo "== Seed synthetic members =="
  psql_exec -f "${CI_DIR}/01_seed_synthetic.sql"

  echo "== Relationship tests =="
  psql_exec -f "${CI_DIR}/03_relationship_tests.sql"

  echo "== Security tests =="
  psql_exec -f "${CI_DIR}/04_security_tests.sql"
  echo "APPLICATION_AUTHORIZATION_NOT_TESTED: database guarantees only"

  echo "== Import tests =="
  psql_exec -f "${CI_DIR}/05_import_tests.sql"

  echo "== Restore original migrations for source contract tests =="
  restore_source_migrations_for_contract_tests
  require_source_migration_files

  echo "== Source-level parent authorization contracts =="
  npx --yes tsx app/dashboard/parents/_lib/parent-management-security.contract.test.ts
  npx --yes tsx app/dashboard/parents/_lib/parent-guardians-security.contract.test.ts
  echo "APPLICATION_AUTHORIZATION_SOURCE_CHECKS_ONLY: live manager sessions were not tested"

  echo "CI_PARENTS_GUARDIANS_MAIN_OK"
  exit 0
fi

apply_common_stack

echo "== Seed rows that must survive rollback =="
psql_exec -f "${CI_DIR}/01_seed_synthetic.sql"
psql_exec -f "${CI_DIR}/08_seed_rollback_keep.sql"

MEMBER_BEFORE="$(capture_count "rollback member count before" -c "select count(*) from public.members;")"
PARENT_BEFORE="$(capture_count "rollback parent count before" -c "select count(*) from public.parents;")"
LINK_BEFORE="$(capture_count "rollback link count before" -c "select count(*) from public.members_parents;")"

echo "== Apply guardians migration on fresh isolated database =="
psql_exec -f "$(resolve_migration "20261223110000_parents_guardians_v1.sql")"

echo "== Roll back guardians objects on disposable database =="
psql_exec -f "${CI_DIR}/06_rollback_disposable.sql"
psql_exec -f "${CI_DIR}/07_assert_rollback.sql"

MEMBER_AFTER="$(capture_count "rollback member count after" -c "select count(*) from public.members;")"
PARENT_AFTER="$(capture_count "rollback parent count after" -c "select count(*) from public.parents;")"
LINK_AFTER="$(capture_count "rollback link count after" -c "select count(*) from public.members_parents;")"

require_count_result "rollback member count before" "${MEMBER_BEFORE}"
require_count_result "rollback parent count before" "${PARENT_BEFORE}"
require_count_result "rollback link count before" "${LINK_BEFORE}"
require_count_result "rollback member count after" "${MEMBER_AFTER}"
require_count_result "rollback parent count after" "${PARENT_AFTER}"
require_count_result "rollback link count after" "${LINK_AFTER}"

if [[ "${MEMBER_AFTER}" != "${MEMBER_BEFORE}" || "${PARENT_AFTER}" != "${PARENT_BEFORE}" || "${LINK_AFTER}" != "${LINK_BEFORE}" ]]; then
  fail "rollback changed existing members, parents, or relationships"
fi

echo "CI_PARENTS_GUARDIANS_ROLLBACK_OK"
