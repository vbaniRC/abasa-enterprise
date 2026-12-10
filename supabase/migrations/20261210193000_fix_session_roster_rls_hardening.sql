-- Fix Session Roster RLS gaps found by Bugbot on PR #31.
-- 1) Qualify outer training_sessions.club_id in EXISTS checks (was self-comparing).
-- 2) Prevent authenticated clients from changing roster_prepared_at or id.
-- Prepare RPC remains SECURITY DEFINER (bypasses RLS) and can still set the timestamp.
-- READ-REVIEW before applying in Supabase SQL Editor.
-- Do NOT re-apply 20261210190000_session_roster_foundation_v1.sql.
--
-- If an earlier draft of this same-timestamp migration was already applied,
-- re-running is safe: DROP POLICY IF EXISTS + CREATE POLICY + GRANT/REVOKE.

begin;

drop policy if exists "training_sessions_insert_managers" on public.training_sessions;
drop policy if exists "training_sessions_update_managers" on public.training_sessions;

create policy "training_sessions_insert_managers"
on public.training_sessions
for insert
to authenticated
with check (
  (select private.can_manage_club())
  and club_id is not null
  and club_id = (select private.current_profile_club_id())
  and roster_prepared_at is null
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
  -- Require the NEW id to still identify the existing row, and keep
  -- roster_prepared_at unchanged. Looking up by NEW id alone would miss when
  -- id is rewritten; EXISTS fails unless both id and prepared timestamp match.
  and exists (
    select 1
    from public.training_sessions as prev
    where prev.id = training_sessions.id
      and prev.roster_prepared_at is not distinct from training_sessions.roster_prepared_at
  )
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

-- Column-level defence: authenticated cannot UPDATE id / roster_prepared_at / created_at.
-- Table-level UPDATE was granted by the Training Sessions foundation migration.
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
