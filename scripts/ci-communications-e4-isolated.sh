#!/usr/bin/env bash
# Isolated Communications E4 checks. Never targets production.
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
if [[ -n "${RESEND_API_KEY:-}" ]]; then
  echo "ISOLATION_FAIL: RESEND_API_KEY must not be set for isolated tests"
  exit 1
fi
if [[ -n "${COMMUNICATIONS_RESEND_API_KEY:-}" ]]; then
  echo "ISOLATION_FAIL: COMMUNICATIONS_RESEND_API_KEY must not be set for isolated tests"
  exit 1
fi

DB_URL="${SUPABASE_DB_URL:-${DATABASE_URL:-}}"
if [[ -z "${DB_URL}" ]]; then
  echo "ISOLATION_FAIL: missing local DB URL"
  exit 1
fi

case "${DB_URL}" in
  *127.0.0.1*|*localhost*|*"host=/tmp"*|*abasa-e1*|*abasa-e2*|*abasa-e3*|*abasa-e4*|*"55433"*)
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

psql_exec -c "drop schema if exists public cascade; drop schema if exists private cascade; drop schema if exists auth cascade; create schema public; grant all on schema public to postgres; grant usage on schema public to public;"
psql_exec -f supabase/ci/communications_e1/00_isolated_schema.sql
psql_exec -f supabase/migrations/20261229235900_communications_e1_foundation_v1.sql
psql_exec -f supabase/migrations/20261230100000_communications_e2_templates_drafts_v1.sql
psql_exec -f supabase/migrations/20261230120000_communications_e3_compose_recipients_v1.sql
psql_exec -c "grant authenticated to postgres; grant anon to postgres; grant service_role to postgres;"
psql_exec -f supabase/ci/communications_e1/01_security_tests.sql
psql_exec -f supabase/ci/communications_e2/01_templates_drafts_tests.sql
psql_exec -f supabase/ci/communications_e3/01_compose_recipients_tests.sql
psql_exec -c "drop schema if exists public cascade; drop schema if exists private cascade; drop schema if exists auth cascade; create schema public; grant all on schema public to postgres; grant usage on schema public to public;"
psql_exec -f supabase/ci/communications_e1/00_isolated_schema.sql
psql_exec -f supabase/migrations/20261229235900_communications_e1_foundation_v1.sql
psql_exec -f supabase/migrations/20261230100000_communications_e2_templates_drafts_v1.sql
psql_exec -f supabase/migrations/20261230120000_communications_e3_compose_recipients_v1.sql
psql_exec -f supabase/migrations/20261230140000_communications_e4_delivery_v1.sql
psql_exec -f supabase/migrations/20261230160000_communications_e4_retry_suppression_v1.sql
psql_exec -f supabase/migrations/20261230180000_communications_e4d_controlled_test_v1.sql
psql_exec -f supabase/migrations/20261230190000_communications_prepare_campaign_privilege_v1.sql
psql_exec -f supabase/migrations/20261230200000_communications_prepare_exception_diagnostic_v1.sql
psql_exec -f supabase/migrations/20261230210000_communications_prepare_without_temp_table_v1.sql
psql_exec -f supabase/migrations/20261230220000_communications_e4d_controlled_activation_v1.sql
psql_exec -f supabase/migrations/20270101133000_communications_m11_parent_personalization_branding_v1.sql
psql_exec -c "grant authenticated to postgres; grant anon to postgres; grant service_role to postgres;"
psql_exec -f supabase/ci/communications_e4/01_delivery_tests.sql
psql_exec -f supabase/ci/communications_e4/02_retry_suppression_tests.sql
psql_exec -c "drop schema if exists public cascade; drop schema if exists private cascade; drop schema if exists auth cascade; create schema public; grant all on schema public to postgres; grant usage on schema public to public;"
psql_exec -f supabase/ci/communications_e1/00_isolated_schema.sql
psql_exec -f supabase/migrations/20261229235900_communications_e1_foundation_v1.sql
psql_exec -f supabase/migrations/20261230100000_communications_e2_templates_drafts_v1.sql
psql_exec -f supabase/migrations/20261230120000_communications_e3_compose_recipients_v1.sql
psql_exec -f supabase/migrations/20261230140000_communications_e4_delivery_v1.sql
psql_exec -f supabase/migrations/20261230160000_communications_e4_retry_suppression_v1.sql
psql_exec -f supabase/migrations/20261230180000_communications_e4d_controlled_test_v1.sql
psql_exec -f supabase/migrations/20261230190000_communications_prepare_campaign_privilege_v1.sql
psql_exec -f supabase/migrations/20261230200000_communications_prepare_exception_diagnostic_v1.sql
psql_exec -f supabase/migrations/20261230210000_communications_prepare_without_temp_table_v1.sql
psql_exec -f supabase/migrations/20261230220000_communications_e4d_controlled_activation_v1.sql
psql_exec -f supabase/migrations/20270101133000_communications_m11_parent_personalization_branding_v1.sql
psql_exec -c "grant authenticated to postgres; grant anon to postgres; grant service_role to postgres;"
psql_exec -f supabase/ci/communications_e4/09_m11_personalization_branding_tests.sql
psql_exec -f supabase/ci/communications_e4/10_m11_migration_safety_tests.sql
psql_exec -c "drop schema if exists public cascade; drop schema if exists private cascade; drop schema if exists auth cascade; create schema public; grant all on schema public to postgres; grant usage on schema public to public;"
psql_exec -f supabase/ci/communications_e1/00_isolated_schema.sql
psql_exec -f supabase/migrations/20261229235900_communications_e1_foundation_v1.sql
psql_exec -f supabase/migrations/20261230100000_communications_e2_templates_drafts_v1.sql
psql_exec -f supabase/migrations/20261230120000_communications_e3_compose_recipients_v1.sql
psql_exec -f supabase/migrations/20261230140000_communications_e4_delivery_v1.sql
psql_exec -f supabase/migrations/20261230160000_communications_e4_retry_suppression_v1.sql
psql_exec -f supabase/migrations/20261230180000_communications_e4d_controlled_test_v1.sql
psql_exec -f supabase/migrations/20261230190000_communications_prepare_campaign_privilege_v1.sql
psql_exec -f supabase/migrations/20261230200000_communications_prepare_exception_diagnostic_v1.sql
psql_exec -f supabase/migrations/20261230210000_communications_prepare_without_temp_table_v1.sql
psql_exec -f supabase/migrations/20261230220000_communications_e4d_controlled_activation_v1.sql
psql_exec -f supabase/migrations/20270101133000_communications_m11_parent_personalization_branding_v1.sql
psql_exec -c "grant authenticated to postgres; grant anon to postgres; grant service_role to postgres;"
psql_exec -f supabase/ci/communications_e4/03_e4d_controlled_test.sql
psql_exec -f supabase/ci/communications_e4/04_prepare_campaign_privilege_tests.sql
psql_exec -f supabase/ci/communications_e4/05_prepare_campaign_diagnostic_tests.sql
psql_exec -f supabase/ci/communications_e4/06_prepare_without_temp_table_tests.sql
psql_exec -f supabase/ci/communications_e4/07_e4d_controlled_activation_tests.sql
bash supabase/ci/communications_e4/08_e4d_confirm_lock_order_tests.sh

npx --yes tsx lib/communications/provider.test.ts
npx --yes tsx lib/communications/e4-delivery.test.ts
npx --yes tsx lib/communications/e4d-controlled-test.test.ts
npx --yes tsx lib/communications/e4d-owner-send.test.ts
npx --yes tsx lib/communications/e5-send.test.ts
npx --yes tsx app/api/send-email/route.contract.test.ts
npx --yes tsx app/dashboard/communications/_lib/communications-e2.test.ts
npx --yes tsx app/dashboard/communications/_lib/communications-e3.test.ts
npx --yes tsx app/dashboard/communications/_lib/communications-e3-template-tab.test.ts
npx --yes tsx app/dashboard/communications/_lib/communications-e3-recipient-ux.test.ts
npx --yes tsx app/dashboard/communications/_lib/communications-e3-preview-scroll.test.ts
npx --yes tsx app/dashboard/communications/_lib/members-email-shortcut-m1.test.ts
npx --yes tsx app/dashboard/communications/_lib/communications-m11.test.ts
npx --yes tsx app/dashboard/communications/_lib/communications-prepare-privilege.test.ts
npx --yes tsx app/dashboard/communications/_lib/communications-prepare-diagnostic.test.ts
npx --yes tsx app/dashboard/communications/_lib/communications-prepare-without-temp-table.test.ts
npx --yes tsx app/dashboard/_lib/authz.test.ts

echo "E4 isolated communications checks passed."
