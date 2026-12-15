#!/usr/bin/env bash
# Isolated RLS security runner for GitHub Actions (or local disposable stack).
# Never targets production. Fails closed if isolation cannot be proven.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PROD_REF="grvomwpejsgokxcandkr"
PROD_HOST="${PROD_REF}.supabase.co"

echo "== Prove isolation =="
if [[ -n "${NEXT_PUBLIC_SUPABASE_URL:-}" && "${NEXT_PUBLIC_SUPABASE_URL}" == *"${PROD_HOST}"* ]]; then
  echo "ISOLATION_FAIL: NEXT_PUBLIC_SUPABASE_URL points at production"
  exit 1
fi
if [[ -n "${SUPABASE_DB_URL:-}" && "${SUPABASE_DB_URL}" == *"${PROD_HOST}"* ]]; then
  echo "ISOLATION_FAIL: SUPABASE_DB_URL points at production"
  exit 1
fi
if [[ -n "${DATABASE_URL:-}" && "${DATABASE_URL}" == *"${PROD_HOST}"* ]]; then
  echo "ISOLATION_FAIL: DATABASE_URL points at production"
  exit 1
fi

# Prefer URLs exported by `supabase status -o env` (may include surrounding quotes).
unquote() {
  local v="$1"
  if [[ "${v}" == \"*\" ]]; then
    v="${v:1:${#v}-2}"
  elif [[ "${v}" == \'*\' ]]; then
    v="${v:1:${#v}-2}"
  fi
  printf '%s' "${v}"
}

API_URL="$(unquote "${ISOLATED_SUPABASE_URL:-${SUPABASE_URL:-${API_URL:-}}}")"
DB_URL="$(unquote "${SUPABASE_DB_URL:-${DB_URL:-}}")"
ANON_KEY="$(unquote "${ISOLATED_SUPABASE_ANON_KEY:-${SUPABASE_ANON_KEY:-${ANON_KEY:-}}}")"
SERVICE_KEY="$(unquote "${ISOLATED_SUPABASE_SERVICE_ROLE_KEY:-${SUPABASE_SERVICE_ROLE_KEY:-${SERVICE_ROLE_KEY:-}}}")"

if [[ -z "${DB_URL}" ]]; then
  echo "ISOLATION_FAIL: missing local DB URL (SUPABASE_DB_URL)"
  exit 1
fi

if [[ "${DB_URL}" != postgresql://* && "${DB_URL}" != postgres://* ]]; then
  echo "ISOLATION_FAIL: DB_URL is not a postgres URI"
  exit 1
fi

case "${DB_URL}" in
  *127.0.0.1*|*localhost*)
    echo "ISOLATION_OK: DB URL is loopback"
    ;;
  *)
    echo "ISOLATION_FAIL: DB URL is not loopback: ${DB_URL%%@*}@REDACTED"
    exit 1
    ;;
esac

if [[ -n "${API_URL}" ]]; then
  case "${API_URL}" in
    *127.0.0.1*|*localhost*)
      echo "ISOLATION_OK: API URL is loopback"
      ;;
    *)
      echo "ISOLATION_FAIL: API URL is not loopback"
      exit 1
      ;;
  esac
fi

psql_exec() {
  # Explicit -d so a malformed/quoted URL cannot be treated as a dbname.
  psql -d "${DB_URL}" -v ON_ERROR_STOP=1 "$@"
}

echo "== Apply production-shaped baseline =="
psql_exec -f "${ROOT}/supabase/ci/rls_security/01_production_baseline.sql"

echo "== Validate baseline (fail closed) =="
psql_exec -f "${ROOT}/supabase/ci/rls_security/02_validate_baseline.sql"

echo "== Apply hardening migration =="
psql_exec -f "${ROOT}/supabase/migrations/20261214131815_rls_grant_club_hardening_v1.sql"

echo "== Post-hardening catalog assertions =="
psql_exec -f "${ROOT}/supabase/ci/rls_security/03_validate_post_hardening.sql"

echo "== Role matrix behavioural checks =="
psql_exec -f "${ROOT}/supabase/ci/rls_security/04_role_matrix.sql"

echo "== Static contract tests =="
npx --yes tsx app/dashboard/_lib/rls-grant-club-hardening-contract.test.ts
npx --yes tsx app/dashboard/_lib/members-parents-rls-zero-policy-contract.test.ts

if [[ -n "${API_URL}" && -n "${ANON_KEY}" ]]; then
  echo "== JWT/API isolated checks =="
  export CI=true
  export ISOLATED_SUPABASE_URL="${API_URL}"
  export ISOLATED_SUPABASE_ANON_KEY="${ANON_KEY}"
  export ISOLATED_TARGET_CLUB_ID="22222222-2222-2222-2222-222222222201"
  # Optional: mint-less anon checks only (script already covers anon deny)
  node scripts/rls-grant-club-hardening-isolated-check.mjs
else
  echo "JWT/API checks skipped: API_URL or ANON_KEY missing after status export"
  if [[ "${REQUIRE_JWT_CHECKS:-false}" == "true" ]]; then
    exit 1
  fi
fi

echo "CI_RLS_SECURITY_OK"
