#!/usr/bin/env bash
# Isolated E4D Confirm lock-order checks. Local database only.
set -euo pipefail

DB_URL="${SUPABASE_DB_URL:-${DATABASE_URL:-}}"
if [[ -z "${DB_URL}" || "${DB_URL}" == *grvomwpejsgokxcandkr* ]]; then
  echo "LOCK_ORDER_FAIL: isolated local database required"
  exit 1
fi

psql_exec() {
  psql -d "${DB_URL}" -v ON_ERROR_STOP=1 "$@"
}

psql_exec <<'SQL'
insert into public.club (id, name, sluzbeni_email)
values ('8d68c250-ee1d-4f72-b2f1-474078e4a177', 'GIMNASTICKI KLUB AURA', 'office@example.test')
on conflict (id) do nothing;

insert into public.coaches (id, club_id, first_name, last_name, email, active)
values (
  '933fc3d0-47f9-454e-a1bc-45e72c02cdb3',
  '8d68c250-ee1d-4f72-b2f1-474078e4a177',
  'Vesna',
  'Crevatini',
  'vesna@gkaura.com',
  true
)
on conflict (id) do update
set email = excluded.email,
    active = true,
    club_id = excluded.club_id;

insert into public.communication_drafts (
  id, club_id, category, reply_mode, subject, html_body, text_body,
  recipient_selection, branding_enabled
) values (
  '2e3f98a5-deeb-4e70-99bd-10522705c9f9',
  '8d68c250-ee1d-4f72-b2f1-474078e4a177',
  'operational',
  'no_reply',
  'ABASA Communications E4D - Controlled Delivery Test',
  '<p>Lock</p>',
  'Lock',
  '{"memberIds":[],"parentIds":[],"coachIds":[],"groupIds":[],"programIds":[],"includeLinkedGuardians":false}'::jsonb,
  false
)
on conflict (id) do nothing;

insert into public.communication_drafts (
  id, club_id, category, reply_mode, subject, html_body, text_body,
  recipient_selection, branding_enabled
) values (
  '55555555-5555-4555-8555-555555555555',
  '8d68c250-ee1d-4f72-b2f1-474078e4a177',
  'operational',
  'no_reply',
  'Lock order draft',
  '<p>Lock</p>',
  'Lock',
  '{"memberIds":[],"parentIds":[],"coachIds":[],"groupIds":[],"programIds":[],"includeLinkedGuardians":false}'::jsonb,
  false
)
on conflict (id) do nothing;

insert into public.communication_campaigns (
  id, club_id, draft_id, category, status, reply_mode, idempotency_key
) values (
  '66666666-6666-4666-8666-666666666666',
  '8d68c250-ee1d-4f72-b2f1-474078e4a177',
  '55555555-5555-4555-8555-555555555555',
  'operational',
  'draft',
  'no_reply',
  'e4d-lock-order'
)
on conflict (id) do nothing;

delete from public.communication_recipients
where campaign_id = '66666666-6666-4666-8666-666666666666';
SQL

# Prepare locks the draft first, then a recipient insert takes FOR KEY SHARE on the coach.
# Confirm must take the same order and finish without deadlock.
psql_exec >/tmp/e4d-lock-prepare.log 2>&1 <<'SQL' &
begin;
select id
from public.communication_drafts
where id = '2e3f98a5-deeb-4e70-99bd-10522705c9f9'
for update;
select pg_sleep(1.2);
insert into public.communication_recipients (
  club_id, campaign_id, email_original, email_normalized, display_name, source_kind, coach_id
) values (
  '8d68c250-ee1d-4f72-b2f1-474078e4a177',
  '66666666-6666-4666-8666-666666666666',
  'lock-order@example.test',
  'lock-order@example.test',
  'Lock Order',
  'coach',
  '933fc3d0-47f9-454e-a1bc-45e72c02cdb3'
);
commit;
SQL
prepare_pid=$!
sleep 0.3

set +e
psql_exec >/tmp/e4d-lock-confirm.log 2>&1 <<'SQL'
begin;
set local deadlock_timeout = '200ms';
set local lock_timeout = '5s';
select id
from public.communication_drafts
where id = '2e3f98a5-deeb-4e70-99bd-10522705c9f9'
for update;
select id
from public.coaches
where id = '933fc3d0-47f9-454e-a1bc-45e72c02cdb3'
for no key update;
commit;
SQL
confirm_status=$?
set -e
wait "${prepare_pid}"
prepare_status=$?

if [[ "${prepare_status}" -ne 0 || "${confirm_status}" -ne 0 ]]; then
  echo "LOCK_ORDER_FAIL: Prepare and Confirm lock order deadlocked or timed out"
  cat /tmp/e4d-lock-prepare.log
  cat /tmp/e4d-lock-confirm.log
  exit 1
fi
if grep -q 'deadlock detected' /tmp/e4d-lock-prepare.log /tmp/e4d-lock-confirm.log; then
  echo "LOCK_ORDER_FAIL: deadlock detected"
  exit 1
fi

# FOR NO KEY UPDATE must still block a coach email change.
psql_exec >/tmp/e4d-lock-coach-hold.log 2>&1 <<'SQL' &
begin;
select id
from public.coaches
where id = '933fc3d0-47f9-454e-a1bc-45e72c02cdb3'
for no key update;
select pg_sleep(1.2);
commit;
SQL
hold_pid=$!
sleep 0.3

set +e
psql_exec >/tmp/e4d-lock-coach-update.log 2>&1 <<'SQL'
begin;
set local lock_timeout = '400ms';
update public.coaches
set email = 'changed-coach@example.test'
where id = '933fc3d0-47f9-454e-a1bc-45e72c02cdb3';
commit;
SQL
update_status=$?
set -e
wait "${hold_pid}"

if [[ "${update_status}" -eq 0 ]] || ! grep -q 'lock timeout' /tmp/e4d-lock-coach-update.log; then
  echo "LOCK_ORDER_FAIL: coach email change was not blocked"
  cat /tmp/e4d-lock-coach-update.log
  exit 1
fi

psql_exec -c "update public.coaches set email = 'vesna@gkaura.com' where id = '933fc3d0-47f9-454e-a1bc-45e72c02cdb3';"
psql_exec -c "delete from public.communication_recipients where campaign_id = '66666666-6666-4666-8666-666666666666';"

echo "E4D Confirm lock-order checks passed."
