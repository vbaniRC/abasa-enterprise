#!/usr/bin/env bash
# Isolated Membership Payments checks.
# Disposable local PostgreSQL only. Never production. Never a remote database.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PROD_REF="grvomwpejsgokxcandkr"
SANDBOX_REF="iihigfnklvrrmxyntgrg"
DB_NAME="abasa_membership_payments_isolated"
MIGRATION="${ROOT}/supabase/migrations/20261225120000_membership_payments_v1.sql"
SELECTIVE_MIGRATION="${ROOT}/supabase/migrations/20261226100000_membership_payments_selective_billing.sql"
SCHEMA="${ROOT}/supabase/ci/membership_payments/00_isolated_schema.sql"

fail() {
  echo "MEMBERSHIP_PAYMENTS_FAIL: $1" >&2
  exit 1
}

unset NEXT_PUBLIC_SUPABASE_URL || true
unset SUPABASE_SERVICE_ROLE_KEY || true
unset NEXT_PUBLIC_SUPABASE_ANON_KEY || true
unset SANDBOX_SUPABASE_URL || true
unset SANDBOX_SUPABASE_ANON_KEY || true
unset DATABASE_URL || true
unset SUPABASE_DB_URL || true

for key in ISOLATED_SUPABASE_URL ISOLATED_SUPABASE_DB_URL; do
  value="${!key-}"
  if [[ "$value" == *"$PROD_REF"* || "$value" == *"$SANDBOX_REF"* || "$value" == *"supabase.co"* ]]; then
    fail "isolated connection must not target a remote Supabase project"
  fi
done

if [[ ! -f "$MIGRATION" || ! -f "$SELECTIVE_MIGRATION" || ! -f "$SCHEMA" ]]; then
  fail "isolated schema or migration is missing"
fi

PSQL=(sudo -u postgres psql -v ON_ERROR_STOP=1 -X -q)

"${PSQL[@]}" -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${DB_NAME}' and pid <> pg_backend_pid();" >/dev/null
"${PSQL[@]}" -d postgres -c "drop database if exists ${DB_NAME};"
"${PSQL[@]}" -d postgres -c "create database ${DB_NAME};"

# Feed SQL on stdin. The postgres OS user cannot read the GitHub Actions
# checkout path, so psql -f fails with Permission denied.
"${PSQL[@]}" -d "$DB_NAME" < "$SCHEMA"
"${PSQL[@]}" -d "$DB_NAME" < "$MIGRATION"
"${PSQL[@]}" -d "$DB_NAME" < "$SELECTIVE_MIGRATION"

scalar() {
  "${PSQL[@]}" -d "$DB_NAME" -t -A -c "$1"
}

expect_eq() {
  local label="$1"
  local actual="$2"
  local expected="$3"
  if [[ "$actual" != "$expected" ]]; then
    fail "${label}: expected ${expected}, got ${actual}"
  fi
  echo "PASS ${label}"
}

expect_fail() {
  local label="$1"
  local sql="$2"
  local needle="$3"
  local output
  if output="$("${PSQL[@]}" -d "$DB_NAME" -c "$sql" 2>&1)"; then
    fail "${label}: statement succeeded"
  fi
  if [[ "$output" != *"$needle"* ]]; then
    fail "${label}: expected error containing ${needle}, got ${output}"
  fi
  echo "PASS ${label}"
}

expect_eq "writes default closed" "$(scalar "select writes_enabled::text from private.membership_payments_settings where id")" "false"
expect_eq "schema ready" "$(scalar "select public.membership_payments_schema_ready()::text")" "true"
expect_eq "legacy payments cascade unchanged" "$(scalar "select confdeltype from pg_constraint where conname = 'payments_member_id_fkey'")" "c"
expect_eq "no new members foreign keys" "$(scalar "select count(*) from pg_constraint c join pg_class rel on rel.oid = c.conrelid join pg_namespace nsp on nsp.oid = rel.relnamespace where c.contype = 'f' and c.confrelid = 'public.members'::regclass and nsp.nspname = 'public' and rel.relname not in ('members_parents','members_groups','training_session_members','payments','attendance','notifications')")" "0"
expect_eq "charges rls enabled" "$(scalar "select relrowsecurity::text from pg_class where relname = 'membership_charges'")" "true"
expect_eq "charges policy count" "$(scalar "select count(*) from pg_policies where tablename = 'membership_charges'")" "0"
expect_eq "authenticated cannot read charges" "$(scalar "select has_table_privilege('authenticated', 'public.membership_charges', 'SELECT')::text")" "false"
expect_eq "vat catalog starts empty" "$(scalar "select count(*) from public.vat_reference_catalog")" "0"

"${PSQL[@]}" -d "$DB_NAME" <<'SQL'
insert into public.club (id, name, country, club_type) values
  ('11111111-1111-1111-1111-111111111111', 'Isolated Club A', 'HR', 'amateur'),
  ('22222222-2222-2222-2222-222222222222', 'Isolated Club B', 'DE', 'professional');

insert into auth.users (id) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');

insert into public.profiles (id, role, club_id, is_owner) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'owner', '11111111-1111-1111-1111-111111111111', true);

insert into public.members (club_id, first_name, last_name) values
  ('11111111-1111-1111-1111-111111111111', 'Ana', 'Kovac');

insert into public.groups (id, club_id, name) values
  ('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', 'Group A');

insert into public.club_financial_settings (club_id, classification, default_currency, confirmed)
values ('11111111-1111-1111-1111-111111111111', 'amateur', 'EUR', true);

insert into public.club_vat_configurations (
  club_id, treatment, rate_bps, confirmed, effective_from, version
) values (
  '11111111-1111-1111-1111-111111111111', 'VAT_NOT_APPLICABLE', 0, true, '2026-01-01', 1
);

insert into public.membership_billing_periods (
  id, club_id, frequency, period_key, period_start, period_end
) values (
  '44444444-4444-4444-4444-444444444444',
  '11111111-1111-1111-1111-111111111111',
  'monthly',
  '2026-12',
  '2026-12-01',
  '2026-12-31'
);

insert into public.membership_charges (
  club_id, billing_period_id, member_id, member_name, pricing_source, currency,
  base_fee_minor, net_amount_minor, vat_treatment, vat_rate_bps, vat_amount_minor,
  gross_amount_minor, tax_configuration_version, status, due_on
) values (
  '11111111-1111-1111-1111-111111111111',
  '44444444-4444-4444-4444-444444444444',
  1,
  'Ana Kovac',
  'highest_group_fee',
  'EUR',
  4000,
  4000,
  'VAT_NOT_APPLICABLE',
  0,
  0,
  4000,
  1,
  'OPEN',
  '2026-12-15'
);
SQL

expect_eq "charge created" "$(scalar "select count(*) from public.membership_charges")" "1"

# Payment allocation and reversal stay atomic and restore the charge balance.
"${PSQL[@]}" -d "$DB_NAME" -c "update private.membership_payments_settings set writes_enabled = true where id;"
"${PSQL[@]}" -d "$DB_NAME" -c "
select public.record_membership_payment(
  '11111111-1111-1111-1111-111111111111',
  1,
  'Ana Kovac',
  1500,
  'EUR',
  '2026-12-10',
  'cash',
  null,
  null,
  (select id from public.membership_charges where member_name = 'Ana Kovac'),
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  '2026-12-10'
);"
expect_eq "partial allocation updates charge" "$(scalar "select allocated_minor::text || ':' || status from public.membership_charges where member_name = 'Ana Kovac'")" "1500:PARTIALLY_PAID"
if "${PSQL[@]}" -d "$DB_NAME" -c "
select public.record_membership_payment(
  '11111111-1111-1111-1111-111111111111',
  2,
  'Other Member',
  500,
  'EUR',
  '2026-12-10',
  'cash',
  null,
  null,
  (select id from public.membership_charges where member_name = 'Ana Kovac'),
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  '2026-12-10'
);" >/dev/null 2>&1; then
  fail "payment settled another member's charge"
fi
echo "PASS cross-member allocation rejected"
"${PSQL[@]}" -d "$DB_NAME" -c "
select public.reverse_membership_payment(
  '11111111-1111-1111-1111-111111111111',
  (select id from public.membership_payments where member_name = 'Ana Kovac'),
  'Isolated reversal',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  '2026-12-10'
);"
expect_eq "reversal restores charge balance" "$(scalar "select allocated_minor::text || ':' || status from public.membership_charges where member_name = 'Ana Kovac'")" "0:OPEN"
expect_eq "reversed payment preserved" "$(scalar "select reversed::text from public.membership_payments where member_name = 'Ana Kovac'")" "true"
"${PSQL[@]}" -d "$DB_NAME" -c "update private.membership_payments_settings set writes_enabled = false where id;"

# A temporary replacement must leave later fee coverage in place.
"${PSQL[@]}" -d "$DB_NAME" -c "update private.membership_payments_settings set writes_enabled = true where id;"
"${PSQL[@]}" -d "$DB_NAME" <<'SQL'
insert into public.group_membership_fees (
  club_id, group_id, amount_minor, currency, frequency, effective_from, effective_to, active
) values (
  '11111111-1111-1111-1111-111111111111',
  '33333333-3333-3333-3333-333333333333',
  4000, 'EUR', 'monthly', '2026-01-01', null, true
);
select public.replace_group_membership_fee(
  '11111111-1111-1111-1111-111111111111',
  '33333333-3333-3333-3333-333333333333',
  5000, 'EUR', 'monthly', '2026-06-01', '2026-06-30', true,
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
);
SQL
expect_eq "temporary fee keeps later coverage" "$(scalar "select count(*) from public.group_membership_fees where group_id = '33333333-3333-3333-3333-333333333333' and active and effective_from = '2026-07-01' and amount_minor = 4000")" "1"
expect_eq "temporary fee closes earlier window" "$(scalar "select effective_to::text from public.group_membership_fees where group_id = '33333333-3333-3333-3333-333333333333' and amount_minor = 4000 and effective_from = '2026-01-01'")" "2026-05-31"

# Concurrent replacements for a group with no active fee must serialize.
"${PSQL[@]}" -d "$DB_NAME" -c "insert into public.groups (id, club_id, name) values ('55555555-5555-5555-5555-555555555555', '11111111-1111-1111-1111-111111111111', 'Group Concurrent');"
READY_FILE="/tmp/membership-fee-holder-ready-$$"
sudo rm -f "$READY_FILE"
"${PSQL[@]}" -d "$DB_NAME" <<SQL &
begin;
select public.replace_group_membership_fee(
  '11111111-1111-1111-1111-111111111111',
  '55555555-5555-5555-5555-555555555555',
  1100, 'EUR', 'monthly', '2027-01-01', null, true,
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
);
\\! touch ${READY_FILE}
select pg_sleep(3);
commit;
SQL
holder_pid=$!
for _ in $(seq 1 50); do
  [[ -f "$READY_FILE" ]] && break
  sleep 0.1
done
if [[ ! -f "$READY_FILE" ]]; then
  fail "concurrent fee holder did not start"
fi
"${PSQL[@]}" -d "$DB_NAME" -c "
select public.replace_group_membership_fee(
  '11111111-1111-1111-1111-111111111111',
  '55555555-5555-5555-5555-555555555555',
  2200, 'EUR', 'monthly', '2027-01-01', null, true,
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
);"
wait "$holder_pid"
expect_eq "concurrent replacements leave one active fee" "$(scalar "select count(*) from public.group_membership_fees where group_id = '55555555-5555-5555-5555-555555555555' and active")" "1"
sudo rm -f "$READY_FILE" /tmp/membership-fee-holder-ready
"${PSQL[@]}" -d "$DB_NAME" -c "update private.membership_payments_settings set writes_enabled = false where id;"

# Duplicate prevention for the same member and period.
if "${PSQL[@]}" -d "$DB_NAME" -c "
insert into public.membership_charges (
  club_id, billing_period_id, member_id, member_name, pricing_source, currency,
  base_fee_minor, net_amount_minor, vat_treatment, vat_rate_bps, vat_amount_minor,
  gross_amount_minor, tax_configuration_version, status, due_on
) values (
  '11111111-1111-1111-1111-111111111111',
  '44444444-4444-4444-4444-444444444444',
  1, 'Ana Kovac', 'highest_group_fee', 'EUR', 4000, 4000, 'VAT_NOT_APPLICABLE', 0, 0, 4000, 1, 'OPEN', '2026-12-15'
);" >/dev/null 2>&1; then
  fail "duplicate charge was accepted"
fi
echo "PASS duplicate charge rejected"

# Selective billing RPC: gate, club isolation, idempotency, rollback, concurrency.
expect_eq "generate function exists" "$(scalar "select to_regprocedure('public.generate_membership_charges(uuid,uuid,text,text,date,date,text,jsonb)') is not null")" "t"
expect_eq "authenticated cannot execute generate" "$(scalar "select has_function_privilege('authenticated', 'public.generate_membership_charges(uuid,uuid,text,text,date,date,text,jsonb)', 'EXECUTE')::text")" "false"
expect_eq "service role can execute generate" "$(scalar "select has_function_privilege('service_role', 'public.generate_membership_charges(uuid,uuid,text,text,date,date,text,jsonb)', 'EXECUTE')::text")" "true"

"${PSQL[@]}" -d "$DB_NAME" <<'SQL'
insert into public.members (club_id, first_name, last_name, active) values
  ('11111111-1111-1111-1111-111111111111', 'Paola', 'Crevatini Rebsamen', true),
  ('11111111-1111-1111-1111-111111111111', 'Inactive', 'Member', false),
  ('22222222-2222-2222-2222-222222222222', 'Other', 'Club', true);
SQL

if "${PSQL[@]}" -d "$DB_NAME" -c "
select public.generate_membership_charges(
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'monthly',
  '2027-01',
  '2027-01-01',
  '2027-01-31',
  'UTC',
  '[{\"member_id\": 2, \"member_name\": \"Paola Crevatini Rebsamen\", \"currency\": \"EUR\", \"net_amount_minor\": 6000, \"vat_amount_minor\": 0, \"gross_amount_minor\": 6000}]'::jsonb
);" >/dev/null 2>&1; then
  fail "disabled database write gate allowed charge generation"
fi
echo "PASS disabled database gate blocks generation"

"${PSQL[@]}" -d "$DB_NAME" -c "update private.membership_payments_settings set writes_enabled = true where id;"

if "${PSQL[@]}" -d "$DB_NAME" -c "
select public.generate_membership_charges(
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'monthly',
  '2027-01',
  '2027-01-01',
  '2027-01-31',
  'UTC',
  '[{\"member_id\": 4, \"member_name\": \"Other Club\", \"currency\": \"EUR\", \"net_amount_minor\": 6000, \"vat_amount_minor\": 0, \"gross_amount_minor\": 6000}]'::jsonb
);" >/dev/null 2>&1; then
  fail "cross-club member charge was accepted"
fi
echo "PASS cross-club member rejected"

if "${PSQL[@]}" -d "$DB_NAME" -c "
select public.generate_membership_charges(
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'monthly',
  '2027-01',
  '2027-01-01',
  '2027-01-31',
  'UTC',
  '[{\"member_id\": 3, \"member_name\": \"Inactive Member\", \"currency\": \"EUR\", \"net_amount_minor\": 6000, \"vat_amount_minor\": 0, \"gross_amount_minor\": 6000}]'::jsonb
);" >/dev/null 2>&1; then
  fail "inactive member charge was accepted"
fi
echo "PASS inactive member rejected"

if "${PSQL[@]}" -d "$DB_NAME" -c "
select public.generate_membership_charges(
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'monthly',
  '2027-01',
  '2027-01-01',
  '2027-01-31',
  'UTC',
  '[{\"member_id\": 2, \"member_name\": \"Paola Crevatini Rebsamen\", \"currency\": \"EUR\", \"net_amount_minor\": 0, \"vat_amount_minor\": 0, \"gross_amount_minor\": 0}]'::jsonb
);" >/dev/null 2>&1; then
  fail "zero-value charge was accepted"
fi
echo "PASS zero-value charge rejected"

"${PSQL[@]}" -d "$DB_NAME" -c "
select public.generate_membership_charges(
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'monthly',
  '2027-01',
  '2027-01-01',
  '2027-01-31',
  'UTC',
  '[{\"member_id\": 2, \"member_name\": \"Paola Crevatini Rebsamen\", \"currency\": \"EUR\", \"base_fee_minor\": 12000, \"discount_minor\": 6000, \"net_amount_minor\": 6000, \"vat_amount_minor\": 0, \"gross_amount_minor\": 6000, \"pricing_source\": \"individual_discount\"}]'::jsonb
);"
expect_eq "individual charge created" "$(scalar "select count(*) from public.membership_charges where member_id = 2 and gross_amount_minor = 6000")" "1"
expect_eq "individual charge club and period" "$(scalar "select c.club_id::text || ':' || p.period_key from public.membership_charges c join public.membership_billing_periods p on p.id = c.billing_period_id where c.member_id = 2")" "11111111-1111-1111-1111-111111111111:2027-01"
expect_eq "generation audit written" "$(scalar "select count(*) from public.membership_financial_audit where action = 'generate_charges'")" "1"

"${PSQL[@]}" -d "$DB_NAME" -c "
select public.generate_membership_charges(
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'monthly',
  '2027-01',
  '2027-01-01',
  '2027-01-31',
  'UTC',
  '[{\"member_id\": 2, \"member_name\": \"Paola Crevatini Rebsamen\", \"currency\": \"EUR\", \"net_amount_minor\": 6000, \"vat_amount_minor\": 0, \"gross_amount_minor\": 6000}]'::jsonb
);"
expect_eq "repeated generation does not duplicate" "$(scalar "select count(*) from public.membership_charges where member_id = 2")" "1"
expect_eq "matching existing period keeps requested dates" "$(scalar "select period_start::text || ':' || period_end::text || ':' || timezone from public.membership_billing_periods where club_id = '11111111-1111-1111-1111-111111111111' and period_key = '2027-01'")" "2027-01-01:2027-01-31:UTC"

"${PSQL[@]}" -d "$DB_NAME" -c "
select public.generate_membership_charges(
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'monthly',
  '2027-01',
  '2027-01-01',
  '2027-01-31',
  'UTC',
  '[{\"member_id\": 2, \"member_name\": \"Paola Crevatini Rebsamen\", \"currency\": \"EUR\", \"net_amount_minor\": 6000, \"vat_amount_minor\": 0, \"gross_amount_minor\": 6000}]'::jsonb
);"
echo "PASS existing period with matching dates and timezone succeeds"

PERIOD_MISMATCH_CHARGES_BEFORE="$("${PSQL[@]}" -d "$DB_NAME" -t -A -c "select count(*) from public.membership_charges")"
expect_fail "existing period with different start date fails" "
select public.generate_membership_charges(
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'monthly',
  '2027-01',
  '2027-01-02',
  '2027-01-31',
  'UTC',
  '[{\"member_id\": 2, \"member_name\": \"Paola Crevatini Rebsamen\", \"currency\": \"EUR\", \"net_amount_minor\": 6000, \"vat_amount_minor\": 0, \"gross_amount_minor\": 6000}]'::jsonb
);" "Existing billing period start date does not match the requested start date."
expect_fail "existing period with different end date fails" "
select public.generate_membership_charges(
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'monthly',
  '2027-01',
  '2027-01-01',
  '2027-01-30',
  'UTC',
  '[{\"member_id\": 2, \"member_name\": \"Paola Crevatini Rebsamen\", \"currency\": \"EUR\", \"net_amount_minor\": 6000, \"vat_amount_minor\": 0, \"gross_amount_minor\": 6000}]'::jsonb
);" "Existing billing period end date does not match the requested end date."
expect_fail "existing period with different timezone fails" "
select public.generate_membership_charges(
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'monthly',
  '2027-01',
  '2027-01-01',
  '2027-01-31',
  'Europe/Zagreb',
  '[{\"member_id\": 2, \"member_name\": \"Paola Crevatini Rebsamen\", \"currency\": \"EUR\", \"net_amount_minor\": 6000, \"vat_amount_minor\": 0, \"gross_amount_minor\": 6000}]'::jsonb
);" "Existing billing period timezone does not match the requested timezone."
expect_eq "period mismatch does not change stored period" "$(scalar "select period_start::text || ':' || period_end::text || ':' || timezone from public.membership_billing_periods where club_id = '11111111-1111-1111-1111-111111111111' and period_key = '2027-01'")" "2027-01-01:2027-01-31:UTC"
expect_eq "period mismatch rolls back charges" "$(scalar "select count(*) from public.membership_charges")" "$PERIOD_MISMATCH_CHARGES_BEFORE"

"${PSQL[@]}" -d "$DB_NAME" <<'SQL'
create unique index isolated_membership_charges_probe_name
  on public.membership_charges (member_name)
  where member_name = 'Unique Probe Member';

insert into public.membership_charges (
  club_id, billing_period_id, member_id, member_name, pricing_source, currency,
  base_fee_minor, net_amount_minor, vat_treatment, vat_rate_bps, vat_amount_minor,
  gross_amount_minor, tax_configuration_version, status, due_on
) values (
  '11111111-1111-1111-1111-111111111111',
  '44444444-4444-4444-4444-444444444444',
  99,
  'Unique Probe Member',
  'highest_group_fee',
  'EUR',
  4000,
  4000,
  'VAT_NOT_APPLICABLE',
  0,
  0,
  4000,
  1,
  'OPEN',
  '2026-12-15'
);
SQL

UNRELATED_UNIQUE_CHARGES_BEFORE="$("${PSQL[@]}" -d "$DB_NAME" -t -A -c "select count(*) from public.membership_charges")"
UNRELATED_UNIQUE_PERIODS_BEFORE="$("${PSQL[@]}" -d "$DB_NAME" -t -A -c "select count(*) from public.membership_billing_periods")"
expect_fail "unrelated unique violation is not swallowed" "
select public.generate_membership_charges(
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'monthly',
  '2027-04',
  '2027-04-01',
  '2027-04-30',
  'UTC',
  '[{\"member_id\": 2, \"member_name\": \"Unique Probe Member\", \"currency\": \"EUR\", \"net_amount_minor\": 6000, \"vat_amount_minor\": 0, \"gross_amount_minor\": 6000}]'::jsonb
);" "isolated_membership_charges_probe_name"
expect_eq "unrelated unique violation rolls back charges" "$(scalar "select count(*) from public.membership_charges")" "$UNRELATED_UNIQUE_CHARGES_BEFORE"
expect_eq "unrelated unique violation rolls back period" "$(scalar "select count(*) from public.membership_billing_periods")" "$UNRELATED_UNIQUE_PERIODS_BEFORE"
"${PSQL[@]}" -d "$DB_NAME" -c "drop index if exists public.isolated_membership_charges_probe_name;"

"${PSQL[@]}" -d "$DB_NAME" -c "
select public.record_membership_payment(
  '11111111-1111-1111-1111-111111111111',
  2,
  'Paola Crevatini Rebsamen',
  2000,
  'EUR',
  '2027-01-10',
  'bank_transfer',
  null,
  null,
  (select id from public.membership_charges where member_id = 2),
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  '2027-01-10'
);"
expect_eq "partial payment allocation" "$(scalar "select allocated_minor::text || ':' || status from public.membership_charges where member_id = 2")" "2000:PARTIALLY_PAID"
"${PSQL[@]}" -d "$DB_NAME" -c "
select public.record_membership_payment(
  '11111111-1111-1111-1111-111111111111',
  2,
  'Paola Crevatini Rebsamen',
  4000,
  'EUR',
  '2027-01-11',
  'cash',
  null,
  null,
  (select id from public.membership_charges where member_id = 2),
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  '2027-01-11'
);"
expect_eq "full payment clears outstanding" "$(scalar "select allocated_minor::text || ':' || status || ':' || (gross_amount_minor - allocated_minor)::text from public.membership_charges where member_id = 2")" "6000:PAID:0"
expect_eq "unrelated december charge unchanged" "$(scalar "select allocated_minor::text || ':' || status from public.membership_charges where member_name = 'Ana Kovac'")" "0:OPEN"
expect_eq "reversed december payment preserved" "$(scalar "select reversed::text from public.membership_payments where member_name = 'Ana Kovac'")" "true"

CHARGE_COUNT_BEFORE="$("${PSQL[@]}" -d "$DB_NAME" -t -A -c "select count(*) from public.membership_charges")"
PERIOD_COUNT_BEFORE="$("${PSQL[@]}" -d "$DB_NAME" -t -A -c "select count(*) from public.membership_billing_periods")"
if "${PSQL[@]}" -d "$DB_NAME" -c "
select public.generate_membership_charges(
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'monthly',
  '2027-02',
  '2027-02-01',
  '2027-02-28',
  'UTC',
  '[
    {\"member_id\": 2, \"member_name\": \"Paola Crevatini Rebsamen\", \"currency\": \"EUR\", \"net_amount_minor\": 6000, \"vat_amount_minor\": 0, \"gross_amount_minor\": 6000},
    {\"member_id\": 4, \"member_name\": \"Other Club\", \"currency\": \"EUR\", \"net_amount_minor\": 6000, \"vat_amount_minor\": 0, \"gross_amount_minor\": 6000}
  ]'::jsonb
);" >/dev/null 2>&1; then
  fail "mixed valid and cross-club charges were accepted"
fi
echo "PASS mixed batch rejected"
expect_eq "failed batch rolls back charges" "$(scalar "select count(*) from public.membership_charges")" "$CHARGE_COUNT_BEFORE"
expect_eq "failed batch rolls back period" "$(scalar "select count(*) from public.membership_billing_periods")" "$PERIOD_COUNT_BEFORE"

READY_FILE="/tmp/membership-charge-holder-ready-$$"
sudo rm -f "$READY_FILE"
"${PSQL[@]}" -d "$DB_NAME" <<SQL &
begin;
select public.generate_membership_charges(
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'monthly',
  '2027-03',
  '2027-03-01',
  '2027-03-31',
  'UTC',
  '[{"member_id": 2, "member_name": "Paola Crevatini Rebsamen", "currency": "EUR", "net_amount_minor": 6000, "vat_amount_minor": 0, "gross_amount_minor": 6000}]'::jsonb
);
\\! touch ${READY_FILE}
select pg_sleep(3);
commit;
SQL
holder_pid=$!
for _ in $(seq 1 50); do
  [[ -f "$READY_FILE" ]] && break
  sleep 0.1
done
if [[ ! -f "$READY_FILE" ]]; then
  fail "concurrent charge holder did not start"
fi
"${PSQL[@]}" -d "$DB_NAME" -c "
select public.generate_membership_charges(
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'monthly',
  '2027-03',
  '2027-03-01',
  '2027-03-31',
  'UTC',
  '[{\"member_id\": 2, \"member_name\": \"Paola Crevatini Rebsamen\", \"currency\": \"EUR\", \"net_amount_minor\": 6000, \"vat_amount_minor\": 0, \"gross_amount_minor\": 6000}]'::jsonb
);"
wait "$holder_pid"
expect_eq "concurrent generation leaves one charge" "$(scalar "select count(*) from public.membership_charges c join public.membership_billing_periods p on p.id = c.billing_period_id where c.member_id = 2 and p.period_key = '2027-03'")" "1"
sudo rm -f "$READY_FILE"
"${PSQL[@]}" -d "$DB_NAME" -c "update private.membership_payments_settings set writes_enabled = false where id;"

# Financial history survives member deletion.
"${PSQL[@]}" -d "$DB_NAME" -c "delete from public.members where id = 1;"
expect_eq "charge survives member deletion" "$(scalar "select count(*) from public.membership_charges where member_name = 'Ana Kovac'")" "1"
expect_eq "legacy payments deleted with member" "$(scalar "select count(*) from public.payments")" "0"

# Cross-club isolation at query level.
expect_eq "club B has no charges" "$(scalar "select count(*) from public.membership_charges where club_id = '22222222-2222-2222-2222-222222222222'")" "0"

# Rollback consideration: drop new objects without touching legacy payments.
"${PSQL[@]}" -d "$DB_NAME" <<'SQL'
drop function if exists public.generate_membership_charges(uuid, uuid, text, text, date, date, text, jsonb);
drop function if exists public.replace_group_membership_fee(uuid, uuid, bigint, text, text, date, date, boolean, uuid);
drop function if exists public.reverse_membership_payment(uuid, uuid, text, uuid, date);
drop function if exists public.record_membership_payment(uuid, bigint, text, bigint, text, date, text, text, text, uuid, uuid, date);
drop function if exists private.membership_charge_status(bigint, bigint, date, date);
drop function if exists public.membership_payments_writes_enabled();
drop function if exists public.membership_payments_schema_ready();
drop function if exists private.membership_payments_writes_enabled();
drop table if exists public.payment_provider_events;
drop table if exists public.club_payment_provider_accounts;
drop table if exists public.membership_financial_audit;
drop table if exists public.membership_financial_corrections;
drop table if exists public.membership_payment_allocations;
drop table if exists public.membership_payments;
drop table if exists public.membership_charges;
drop table if exists public.membership_billing_periods;
drop table if exists public.family_fee_discounts;
drop table if exists public.member_fee_overrides;
drop table if exists public.group_membership_fees;
drop table if exists public.club_vat_configuration_history;
drop table if exists public.club_vat_configurations;
drop table if exists public.vat_reference_catalog;
drop table if exists public.club_financial_settings;
drop table if exists private.membership_payments_settings;
SQL

expect_eq "legacy payments table remains" "$(scalar "select to_regclass('public.payments') is not null")" "t"
echo "MEMBERSHIP_PAYMENTS_ISOLATED_OK"
