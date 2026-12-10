-- Fix Session Roster RLS gaps found by Bugbot on PR #31.
-- 1) Qualify outer training_sessions.club_id in EXISTS checks (was self-comparing).
-- 2) Prevent authenticated clients from changing roster_prepared_at directly.
-- Prepare RPC remains SECURITY DEFINER (bypasses RLS) and can still set the timestamp.
-- READ-REVIEW before applying in Supabase SQL Editor.
-- Do NOT re-apply 20261210190000_session_roster_foundation_v1.sql.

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
  -- Authenticated clients cannot clear or set roster_prepared_at.
  -- SECURITY DEFINER prepare RPC / service-role still bypass RLS.
  and roster_prepared_at is not distinct from (
    select prev.roster_prepared_at
    from public.training_sessions as prev
    where prev.id = training_sessions.id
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

commit;
