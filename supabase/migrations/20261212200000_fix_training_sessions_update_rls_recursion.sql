-- Fix PostgreSQL 42P17 infinite recursion on training_sessions UPDATE.
--
-- Root cause: training_sessions_update_managers WITH CHECK self-selected
-- public.training_sessions to keep roster_prepared_at unchanged. That nested
-- SELECT re-entered training_sessions RLS (SELECT policies / helpers) and
-- raised 42P17 — blocking manager cancel of training sessions.
--
-- Fix:
-- 1) BEFORE UPDATE trigger compares OLD/NEW.roster_prepared_at (no RLS read).
-- 2) Drop the recursive self-SELECT from the UPDATE WITH CHECK.
--
-- Preserves: manager-only UPDATE, club isolation, FK club checks,
-- column-level exclusion of roster_prepared_at, prepare RPC first-freeze,
-- PR2b assignment / attendance / HR logic (unchanged).
--
-- READ-REVIEW before applying. Sandbox-first. Do NOT rewrite older migrations.

begin;

create or replace function private.enforce_training_session_roster_prepared_at_immutable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.roster_prepared_at is not distinct from new.roster_prepared_at then
    return new;
  end if;

  if old.roster_prepared_at is null and new.roster_prepared_at is not null then
    return new;
  end if;

  raise exception 'roster_prepared_at is immutable once set'
    using errcode = '42501',
          hint = 'Training session roster freeze marker cannot be cleared or rewritten.';
end;
$$;

drop trigger if exists trg_training_sessions_roster_prepared_at_immutable
  on public.training_sessions;

create trigger trg_training_sessions_roster_prepared_at_immutable
before update on public.training_sessions
for each row
execute function private.enforce_training_session_roster_prepared_at_immutable();

revoke all on function private.enforce_training_session_roster_prepared_at_immutable() from public;

comment on function private.enforce_training_session_roster_prepared_at_immutable() is
  'BEFORE UPDATE: allow unchanged roster_prepared_at or first NULL→set freeze; reject clear/rewrite. Avoids RLS 42P17 from UPDATE WITH CHECK self-SELECT on training_sessions.';

drop policy if exists "training_sessions_update_managers" on public.training_sessions;

create policy "training_sessions_update_managers"
on public.training_sessions
for update
to authenticated
using (
  (select private.can_manage_club())
  and club_id is not null
  and club_id = (select private.current_profile_club_id())
)
with check (
  (select private.can_manage_club())
  and club_id is not null
  and club_id = (select private.current_profile_club_id())
  and exists (
    select 1
    from public.groups as g
    where g.id = group_id
      and g.club_id = training_sessions.club_id
  )
  and exists (
    select 1
    from public.locations as l
    where l.id = location_id
      and l.club_id = training_sessions.club_id
  )
  and (
    schedule_id is null
    or exists (
      select 1
      from public.schedule as s
      where s.id = schedule_id
        and s.club_id = training_sessions.club_id
    )
  )
);

-- Reaffirm column-level defence (authenticated cannot UPDATE roster_prepared_at).
revoke update on table public.training_sessions from authenticated;
grant update (
  club_id,
  schedule_id,
  group_id,
  location_id,
  session_date,
  start_time,
  end_time,
  status,
  notes,
  updated_at,
  cancelled_at
) on table public.training_sessions to authenticated;

commit;
