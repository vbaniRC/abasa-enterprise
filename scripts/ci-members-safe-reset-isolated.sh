#!/usr/bin/env bash
# Isolated Members Safe Reset checks.
# Disposable local PostgreSQL only. Never production. Never a remote database.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PROD_REF="grvomwpejsgokxcandkr"
SANDBOX_REF="iihigfnklvrrmxyntgrg"
DB_NAME="abasa_safe_reset_isolated"
MIGRATION="${ROOT}/supabase/migrations/20261224150000_members_safe_reset_v1.sql"
SCHEMA="${ROOT}/supabase/ci/members_safe_reset/00_isolated_schema.sql"

fail() {
  echo "SAFE_RESET_FAIL: $1" >&2
  exit 1
}

# Ambient application credentials must not redirect this isolated run.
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

if [[ ! -f "$MIGRATION" || ! -f "$SCHEMA" ]]; then
  fail "isolated schema or migration is missing"
fi

PSQL=(sudo -u postgres psql -v ON_ERROR_STOP=1 -X -q)

"${PSQL[@]}" -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${DB_NAME}' and pid <> pg_backend_pid();" >/dev/null
"${PSQL[@]}" -d postgres -c "drop database if exists ${DB_NAME};"
"${PSQL[@]}" -d postgres -c "create database ${DB_NAME};"

"${PSQL[@]}" -d "$DB_NAME" -f "$SCHEMA"
"${PSQL[@]}" -d "$DB_NAME" -f "$MIGRATION"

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

# Function owner is the migration applier, not the authenticated club OWNER.
expect_eq "preflight security definer" "$(scalar "select prosecdef::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'preflight_members_safe_reset'")" "true"
expect_eq "execute security definer" "$(scalar "select prosecdef::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'execute_members_safe_reset'")" "true"
expect_eq "preflight function owner" "$(scalar "select pg_get_userbyid(p.proowner) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'preflight_members_safe_reset'")" "postgres"
expect_eq "execute function owner" "$(scalar "select pg_get_userbyid(p.proowner) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'execute_members_safe_reset'")" "postgres"
expect_eq "function owner can update members" "$(scalar "select has_table_privilege('postgres', 'public.members', 'UPDATE')::text")" "true"
expect_eq "function owner can lock members" "$(scalar "select has_table_privilege('postgres', 'public.members', 'TRIGGER')::text")" "true"
expect_eq "authenticated cannot execute authorize helper" "$(scalar "select has_function_privilege('authenticated', 'private.members_safe_reset_authorize()', 'EXECUTE')::text")" "false"

# Synthetic clubs and actors. No real personal data.
"${PSQL[@]}" -d "$DB_NAME" <<'SQL'
insert into public.club (id, name) values
  ('11111111-1111-1111-1111-111111111111', 'Isolated Club A'),
  ('22222222-2222-2222-2222-222222222222', 'Isolated Club B');

insert into auth.users (id) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc'),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd'),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'),
  ('ffffffff-ffff-ffff-ffff-ffffffffffff'),
  ('99999999-9999-9999-9999-999999999999');

insert into public.profiles (id, role, club_id, is_owner) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'admin', '11111111-1111-1111-1111-111111111111', true),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'admin', '22222222-2222-2222-2222-222222222222', true),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'coach', '11111111-1111-1111-1111-111111111111', false),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'admin', '11111111-1111-1111-1111-111111111111', false),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'superadmin', '11111111-1111-1111-1111-111111111111', false),
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', 'owner', '11111111-1111-1111-1111-111111111111', false),
  ('99999999-9999-9999-9999-999999999999', 'owner', null, true);

insert into public.groups (id, club_id, name) values
  ('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', 'Group A'),
  ('44444444-4444-4444-4444-444444444444', '22222222-2222-2222-2222-222222222222', 'Group B');

insert into public.training_sessions (id, club_id, group_id) values
  ('55555555-5555-5555-5555-555555555555', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333');

insert into public.members (id, club_id, first_name, last_name, email, oib, external_code, active, photo_path) values
  (1, '11111111-1111-1111-1111-111111111111', 'Protected', 'Roster', 'protected.roster@example.test', '12345678903', 'SAFE-1', true, '11111111-1111-1111-1111-111111111111/1/photo.jpg'),
  (2, '11111111-1111-1111-1111-111111111111', 'Eligible', 'Member', 'eligible.member@example.test', '00000000001', 'SAFE-2', true, '11111111-1111-1111-1111-111111111111/2/photo.jpg'),
  (3, '11111111-1111-1111-1111-111111111111', 'Paid', 'Member', 'paid.member@example.test', null, 'SAFE-3', true, null),
  (4, '22222222-2222-2222-2222-222222222222', 'Other', 'Club', 'other.club@example.test', null, 'SAFE-B', true, null),
  (5, '11111111-1111-1111-1111-111111111111', 'Already', 'Inactive', 'already.inactive@example.test', null, 'SAFE-5', false, null);

select setval(pg_get_serial_sequence('public.members', 'id'), 5);

insert into public.parents (id, club_id, first_name, last_name) values
  (10, '11111111-1111-1111-1111-111111111111', 'Parent', 'One'),
  (11, '22222222-2222-2222-2222-222222222222', 'Parent', 'Two');

insert into public.members_parents (member_id, parent_id) values
  (1, 10),
  (2, 10),
  (4, 11);

insert into public.members_groups (member_id, group_id) values
  (1, '33333333-3333-3333-3333-333333333333'),
  (2, '33333333-3333-3333-3333-333333333333'),
  (4, '44444444-4444-4444-4444-444444444444');

insert into public.training_session_members (session_id, member_id, club_id) values
  ('55555555-5555-5555-5555-555555555555', 1, '11111111-1111-1111-1111-111111111111'),
  ('55555555-5555-5555-5555-555555555555', 5, '11111111-1111-1111-1111-111111111111');

insert into public.training_session_attendance (session_id, member_id, club_id, status) values
  ('55555555-5555-5555-5555-555555555555', 1, '11111111-1111-1111-1111-111111111111', 'present');

insert into public.payments (member_id, amount) values
  (3, 25.00);
SQL

as_user() {
  local uid="$1"
  local sql="$2"
  "${PSQL[@]}" -d "$DB_NAME" -t -A <<SQL | tail -n 1
select set_config('request.jwt.claim.sub', '${uid}', false);
set role authenticated;
${sql}
SQL
}

# Constraint verification is required before any destructive call.
expect_eq "constraints verified" "$(scalar "select private.members_safe_reset_constraints_ok()::text")" "true"

# Writes remain closed by default.
CLOSED="$(as_user "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" "select public.execute_members_safe_reset('RESET CLUB MEMBERS', 'x') ->> 'code';")"
expect_eq "closed write gate" "$CLOSED" "writes_disabled"

# Authorization
UNAUTH="$("${PSQL[@]}" -d "$DB_NAME" -t -A <<'SQL' | tail -n 1
select set_config('request.jwt.claim.sub', '', false);
set role authenticated;
select public.preflight_members_safe_reset() ->> 'code';
SQL
)"
expect_eq "unauthenticated preflight" "$UNAUTH" "unauthenticated"

COACH="$(as_user "cccccccc-cccc-cccc-cccc-cccccccccccc" "select public.preflight_members_safe_reset() ->> 'code';")"
expect_eq "coach rejected" "$COACH" "forbidden"

MANAGER="$(as_user "dddddddd-dddd-dddd-dddd-dddddddddddd" "select public.preflight_members_safe_reset() ->> 'code';")"
expect_eq "club A manager rejected" "$MANAGER" "forbidden"
expect_eq "manager still satisfies can_manage_club" "$(as_user "dddddddd-dddd-dddd-dddd-dddddddddddd" "select private.can_manage_club()::text;")" "true"

SUPERADMIN="$(as_user "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee" "select public.preflight_members_safe_reset() ->> 'code';")"
expect_eq "club A superadmin rejected" "$SUPERADMIN" "forbidden"

MISSING_CLUB="$(as_user "99999999-9999-9999-9999-999999999999" "select public.preflight_members_safe_reset() ->> 'code';")"
expect_eq "missing club identity rejected" "$MISSING_CLUB" "no_club"

SERVICE_ROLE="$("${PSQL[@]}" -d "$DB_NAME" -t -A <<'SQL' | tail -n 1
select set_config('request.jwt.claim.sub', '', false);
set role service_role;
select public.preflight_members_safe_reset() ->> 'code';
SQL
)"
expect_eq "service role without user identity rejected" "$SERVICE_ROLE" "unauthenticated"

ROLE_OWNER="$(as_user "ffffffff-ffff-ffff-ffff-ffffffffffff" "select public.preflight_members_safe_reset() ->> 'ok';")"
expect_eq "explicit owner role authorized" "$ROLE_OWNER" "true"

PREFLIGHT_A="$(as_user "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" "select public.preflight_members_safe_reset()::text;")"
echo "$PREFLIGHT_A" | grep -q '"eligible_for_deletion": 1' || fail "club A eligible count"
echo "$PREFLIGHT_A" | grep -q '"requiring_deactivation": 2' || fail "club A deactivation count"
echo "$PREFLIGHT_A" | grep -q '"retained_protected": 3' || fail "club A retained protected count"
echo "$PREFLIGHT_A" | grep -q '"blocked_by_other_dependencies": 1' || fail "club A financial block count"
echo "$PREFLIGHT_A" | grep -q '"financial_records_requiring_protection": 1' || fail "club A payment count"
echo "PASS club A preflight counts"

FINGERPRINT_A="$(as_user "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" "select public.preflight_members_safe_reset() ->> 'fingerprint';")"
FINGERPRINT_B="$(as_user "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" "select public.preflight_members_safe_reset() ->> 'fingerprint';")"

PREFLIGHT_B_NAME="$(as_user "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" "select public.preflight_members_safe_reset() ->> 'club_name';")"
expect_eq "club B owner resolves club B" "$PREFLIGHT_B_NAME" "Isolated Club B"

# Open the isolated write gate only.
"${PSQL[@]}" -d "$DB_NAME" -c "update private.members_safe_reset_settings set writes_enabled = true, updated_note = 'isolated test open' where id;"

MANAGER_EXEC="$(as_user "dddddddd-dddd-dddd-dddd-dddddddddddd" "select public.execute_members_safe_reset('RESET CLUB MEMBERS', '${FINGERPRINT_A}') ->> 'code';")"
expect_eq "direct manager execute rejected" "$MANAGER_EXEC" "forbidden"
expect_eq "manager execute left club A members unchanged" "$(scalar "select count(*)::text from public.members where club_id = '11111111-1111-1111-1111-111111111111'")" "4"

COACH_EXEC="$(as_user "cccccccc-cccc-cccc-cccc-cccccccccccc" "select public.execute_members_safe_reset('RESET CLUB MEMBERS', '${FINGERPRINT_A}') ->> 'code';")"
expect_eq "direct coach execute rejected" "$COACH_EXEC" "forbidden"

BAD_CONFIRM="$(as_user "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" "select public.execute_members_safe_reset('DELETE ALL MEMBERS', '${FINGERPRINT_A}') ->> 'code';")"
expect_eq "incorrect confirmation" "$BAD_CONFIRM" "confirmation_mismatch"

MISSING_CONFIRM="$(as_user "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" "select public.execute_members_safe_reset(null, '${FINGERPRINT_A}') ->> 'code';")"
expect_eq "missing confirmation" "$MISSING_CONFIRM" "confirmation_mismatch"

STALE="$(as_user "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" "select public.execute_members_safe_reset('RESET CLUB MEMBERS', 'stale') ->> 'code';")"
expect_eq "stale preflight" "$STALE" "stale_preflight"

# Concurrent member insert must wait while the reset lock is held.
LOCK_SQL="begin; lock table public.members in share row exclusive mode; select pg_sleep(4); commit;"
sudo -u postgres psql -d "$DB_NAME" -c "$LOCK_SQL" >/tmp/safe-reset-table-lock.log 2>&1 &
TABLE_LOCK_PID=$!
sleep 1
set +e
INSERT_WAIT="$(sudo -u postgres psql -d "$DB_NAME" -v ON_ERROR_STOP=1 -c "set lock_timeout = '1s'; insert into public.members (club_id, first_name, last_name, active) values ('11111111-1111-1111-1111-111111111111', 'Concurrent', 'Insert', true);" 2>&1)"
INSERT_STATUS=$?
set -e
if [[ "$INSERT_STATUS" -eq 0 ]]; then
  fail "concurrent member insert was not blocked by the reset table lock"
fi
echo "$INSERT_WAIT" | grep -qi "lock timeout\\|canceling statement" || fail "concurrent insert failed for an unexpected reason: ${INSERT_WAIT}"
echo "PASS concurrent member insert blocked"
wait "$TABLE_LOCK_PID" || true

# Concurrent reset: hold the club advisory lock in another session.
LOCK_SQL="select pg_advisory_lock(hashtext('members_safe_reset'), hashtext('11111111-1111-1111-1111-111111111111')); select pg_sleep(8);"
sudo -u postgres psql -d "$DB_NAME" -c "$LOCK_SQL" >/tmp/safe-reset-lock.log 2>&1 &
LOCK_PID=$!
sleep 1
CONCURRENT="$(as_user "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" "select public.execute_members_safe_reset('RESET CLUB MEMBERS', '${FINGERPRINT_A}') ->> 'code';")"
expect_eq "concurrent reset rejected" "$CONCURRENT" "reset_in_progress"
wait "$LOCK_PID" || true

# Club B owner cannot reset club A: execute uses the owner's own club.
# First reset club A.
RESULT_A="$(as_user "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" "select public.execute_members_safe_reset('RESET CLUB MEMBERS', '${FINGERPRINT_A}')::text;")"
echo "$RESULT_A" | grep -q '"ok": true' || fail "club A reset failed: ${RESULT_A}"
echo "$RESULT_A" | grep -q '"deleted_count": 1' || fail "club A deleted count"
echo "$RESULT_A" | grep -q '"deactivated_count": 2' || fail "club A deactivated count"
echo "$RESULT_A" | grep -q '"retained_protected_count": 3' || fail "club A retained protected count"
echo "PASS club A reset executed"

PREFLIGHT_AFTER="$(as_user "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" "select public.preflight_members_safe_reset()::text;")"
echo "$PREFLIGHT_AFTER" | grep -q '"requiring_deactivation": 0' || fail "post-reset deactivation count"
echo "$PREFLIGHT_AFTER" | grep -q '"retained_protected": 3' || fail "post-reset retained protected count"
echo "PASS post-reset deactivation count excludes inactive members"

expect_eq "already inactive protected member remains" "$(scalar "select count(*)::text from public.members where id = 5 and not active")" "1"
expect_eq "protected member remains" "$(scalar "select count(*)::text from public.members where id = 1")" "1"
expect_eq "protected member inactive" "$(scalar "select active::text from public.members where id = 1")" "false"
expect_eq "protected member id unchanged" "$(scalar "select id::text from public.members where id = 1")" "1"
expect_eq "roster remains" "$(scalar "select count(*)::text from public.training_session_members where member_id = 1")" "1"
expect_eq "attendance remains" "$(scalar "select count(*)::text from public.training_session_attendance where member_id = 1")" "1"
expect_eq "eligible member deleted" "$(scalar "select count(*)::text from public.members where id = 2")" "0"
expect_eq "parent remains" "$(scalar "select count(*)::text from public.parents where id = 10")" "1"
expect_eq "eligible parent link removed" "$(scalar "select count(*)::text from public.members_parents where member_id = 2")" "0"
expect_eq "protected parent link remains" "$(scalar "select count(*)::text from public.members_parents where member_id = 1 and parent_id = 10")" "1"
expect_eq "group remains" "$(scalar "select count(*)::text from public.groups where id = '33333333-3333-3333-3333-333333333333'")" "1"
expect_eq "eligible group link removed" "$(scalar "select count(*)::text from public.members_groups where member_id = 2")" "0"
expect_eq "paid member remains" "$(scalar "select count(*)::text from public.members where id = 3")" "1"
expect_eq "paid member inactive" "$(scalar "select active::text from public.members where id = 3")" "false"
expect_eq "payment unchanged" "$(scalar "select amount::text from public.payments where member_id = 3")" "25.00"
expect_eq "other club member unchanged" "$(scalar "select count(*)::text from public.members where id = 4 and active and club_id = '22222222-2222-2222-2222-222222222222'")" "1"
CLUB_B_OWNER_A="$(as_user "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" "select public.preflight_members_safe_reset() ->> 'club_name';")"
expect_eq "club B owner cannot preflight club A" "$CLUB_B_OWNER_A" "Isolated Club B"
expect_eq "other club parent link unchanged" "$(scalar "select count(*)::text from public.members_parents where member_id = 4")" "1"
expect_eq "training session unchanged" "$(scalar "select count(*)::text from public.training_sessions where id = '55555555-5555-5555-5555-555555555555'")" "1"

# Club B reset must not change club A retained rows.
RESULT_B="$(as_user "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" "select public.execute_members_safe_reset('RESET CLUB MEMBERS', '${FINGERPRINT_B}')::text;")"
echo "$RESULT_B" | grep -q '"deleted_count": 1' || fail "club B deleted count: ${RESULT_B}"
expect_eq "club A protected member still present after club B reset" "$(scalar "select count(*)::text from public.members where id = 1")" "1"
echo "PASS club isolation"

# Rollback: recreate a disposable eligible member and force a delete failure.
"${PSQL[@]}" -d "$DB_NAME" <<'SQL'
insert into public.members (id, club_id, first_name, last_name, active)
values (20, '11111111-1111-1111-1111-111111111111', 'Rollback', 'Member', true);

create or replace function public.safe_reset_fail_delete()
returns trigger
language plpgsql
as $$
begin
  raise exception 'controlled safe reset failure';
end;
$$;

create trigger safe_reset_fail_delete
before delete on public.members
for each row
execute function public.safe_reset_fail_delete();
SQL

FINGERPRINT_FAIL="$(as_user "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" "select public.preflight_members_safe_reset() ->> 'fingerprint';")"
set +e
FAIL_OUT="$(as_user "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" "select public.execute_members_safe_reset('RESET CLUB MEMBERS', '${FINGERPRINT_FAIL}')::text;" 2>&1)"
FAIL_STATUS=$?
set -e
if [[ "$FAIL_STATUS" -eq 0 ]] && echo "$FAIL_OUT" | grep -q '"ok": true'; then
  fail "controlled failure unexpectedly succeeded"
fi
expect_eq "rollback kept eligible member" "$(scalar "select count(*)::text from public.members where id = 20 and active")" "1"
expect_eq "rollback kept protected member inactive" "$(scalar "select active::text from public.members where id = 1")" "false"
echo "PASS transaction rollback"

# Fail closed if a required delete rule changes.
"${PSQL[@]}" -d "$DB_NAME" -c "drop trigger safe_reset_fail_delete on public.members;"
"${PSQL[@]}" -d "$DB_NAME" -c "alter table public.training_session_members drop constraint training_session_members_member_id_fkey;"
"${PSQL[@]}" -d "$DB_NAME" -c "alter table public.training_session_members add constraint training_session_members_member_id_fkey foreign key (member_id) references public.members(id) on delete cascade;"
CONSTRAINT_FAIL="$(as_user "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" "select public.preflight_members_safe_reset() ->> 'code';")"
expect_eq "constraint mismatch fails closed" "$CONSTRAINT_FAIL" "constraints_unverified"

"${PSQL[@]}" -d postgres -c "drop database if exists ${DB_NAME};"
echo "SAFE_RESET_ISOLATED_OK"
