-- Coach Security Foundation v1 (PR2a)
-- READ-REVIEW before applying in Supabase SQL Editor.
-- Hardens Coach HR RLS/grants and interim Session/Roster/Attendance SELECT
-- to managers only. Does NOT enable Coach Attendance, identity bridge, or
-- Session Coach assignment (PR2b).
-- No business-data DML.

begin;

-- ---------------------------------------------------------------------------
-- Coach HR — replace permissive USING(true) policies
-- ---------------------------------------------------------------------------

drop policy if exists "authenticated read coaches" on public.coaches;
drop policy if exists "authenticated write coaches" on public.coaches;

create policy "coaches_select_managers_same_club"
on public.coaches
for select
to authenticated
using (
  club_id is not null
  and club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

create policy "coaches_insert_managers_same_club"
on public.coaches
for insert
to authenticated
with check (
  club_id is not null
  and club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

create policy "coaches_update_managers_same_club"
on public.coaches
for update
to authenticated
using (
  club_id is not null
  and club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
)
with check (
  club_id is not null
  and club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

create policy "coaches_delete_managers_same_club"
on public.coaches
for delete
to authenticated
using (
  club_id is not null
  and club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

comment on table public.coaches is
  'Club HR Coach records (payroll-sensitive). Manager same-Club access only in PR2a. Not authenticated Coach login identity.';

-- coaches_locations — same manager boundary via Coach Club ownership
drop policy if exists "authenticated read coaches_locations" on public.coaches_locations;
drop policy if exists "authenticated write coaches_locations" on public.coaches_locations;

-- Require Coach.club_id = Location.club_id = current manager Club (all non-null).
create policy "coaches_locations_select_managers_same_club"
on public.coaches_locations
for select
to authenticated
using (
  (select private.can_manage_club())
  and exists (
    select 1
    from public.coaches as c
    inner join public.locations as l
      on l.id = coaches_locations.location_id
    where c.id = coaches_locations.coach_id
      and c.club_id is not null
      and l.club_id is not null
      and c.club_id = (select private.current_profile_club_id())
      and l.club_id = (select private.current_profile_club_id())
      and c.club_id = l.club_id
  )
);

create policy "coaches_locations_insert_managers_same_club"
on public.coaches_locations
for insert
to authenticated
with check (
  (select private.can_manage_club())
  and exists (
    select 1
    from public.coaches as c
    inner join public.locations as l
      on l.id = coaches_locations.location_id
    where c.id = coaches_locations.coach_id
      and c.club_id is not null
      and l.club_id is not null
      and c.club_id = (select private.current_profile_club_id())
      and l.club_id = (select private.current_profile_club_id())
      and c.club_id = l.club_id
  )
);

create policy "coaches_locations_update_managers_same_club"
on public.coaches_locations
for update
to authenticated
using (
  (select private.can_manage_club())
  and exists (
    select 1
    from public.coaches as c
    inner join public.locations as l
      on l.id = coaches_locations.location_id
    where c.id = coaches_locations.coach_id
      and c.club_id is not null
      and l.club_id is not null
      and c.club_id = (select private.current_profile_club_id())
      and l.club_id = (select private.current_profile_club_id())
      and c.club_id = l.club_id
  )
)
with check (
  (select private.can_manage_club())
  and exists (
    select 1
    from public.coaches as c
    inner join public.locations as l
      on l.id = coaches_locations.location_id
    where c.id = coaches_locations.coach_id
      and c.club_id is not null
      and l.club_id is not null
      and c.club_id = (select private.current_profile_club_id())
      and l.club_id = (select private.current_profile_club_id())
      and c.club_id = l.club_id
  )
);

create policy "coaches_locations_delete_managers_same_club"
on public.coaches_locations
for delete
to authenticated
using (
  (select private.can_manage_club())
  and exists (
    select 1
    from public.coaches as c
    inner join public.locations as l
      on l.id = coaches_locations.location_id
    where c.id = coaches_locations.coach_id
      and c.club_id is not null
      and l.club_id is not null
      and c.club_id = (select private.current_profile_club_id())
      and l.club_id = (select private.current_profile_club_id())
      and c.club_id = l.club_id
  )
);

-- ---------------------------------------------------------------------------
-- Interim Session / Roster / Attendance SELECT — managers only until PR2b
-- ---------------------------------------------------------------------------

drop policy if exists "training_sessions_select_same_club"
  on public.training_sessions;

create policy "training_sessions_select_managers"
on public.training_sessions
for select
to authenticated
using (
  club_id is not null
  and club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists "training_session_members_select_same_club"
  on public.training_session_members;

create policy "training_session_members_select_managers"
on public.training_session_members
for select
to authenticated
using (
  club_id is not null
  and club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists "training_session_attendance_select_same_club"
  on public.training_session_attendance;

create policy "training_session_attendance_select_managers"
on public.training_session_attendance
for select
to authenticated
using (
  club_id is not null
  and club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

-- ---------------------------------------------------------------------------
-- Notifications — replace permissive USING(true) policies
-- Club ownership via Group / Member / Coach targets (no club_id column).
-- Unscoped rows (all targets null) are denied. No direct UPDATE/DELETE.
-- ---------------------------------------------------------------------------

drop policy if exists "authenticated read notifications" on public.notifications;
drop policy if exists "authenticated write notifications" on public.notifications;

create policy "notifications_select_managers_same_club"
on public.notifications
for select
to authenticated
using (
  (select private.can_manage_club())
  and (select private.current_profile_club_id()) is not null
  and (
    notifications.group_id is not null
    or notifications.member_id is not null
    or notifications.coach_id is not null
  )
  and (
    notifications.group_id is null
    or exists (
      select 1
      from public.groups as g
      where g.id = notifications.group_id
        and g.club_id is not null
        and g.club_id = (select private.current_profile_club_id())
    )
  )
  and (
    notifications.member_id is null
    or coalesce(
      (select private.member_belongs_to_current_club(notifications.member_id)),
      false
    )
  )
  and (
    notifications.coach_id is null
    or exists (
      select 1
      from public.coaches as c
      where c.id = notifications.coach_id
        and c.club_id is not null
        and c.club_id = (select private.current_profile_club_id())
    )
  )
);

create policy "notifications_insert_managers_same_club"
on public.notifications
for insert
to authenticated
with check (
  (select private.can_manage_club())
  and (select private.current_profile_club_id()) is not null
  and (
    notifications.group_id is not null
    or notifications.member_id is not null
    or notifications.coach_id is not null
  )
  and (
    notifications.group_id is null
    or exists (
      select 1
      from public.groups as g
      where g.id = notifications.group_id
        and g.club_id is not null
        and g.club_id = (select private.current_profile_club_id())
    )
  )
  and (
    notifications.member_id is null
    or coalesce(
      (select private.member_belongs_to_current_club(notifications.member_id)),
      false
    )
  )
  and (
    notifications.coach_id is null
    or exists (
      select 1
      from public.coaches as c
      where c.id = notifications.coach_id
        and c.club_id is not null
        and c.club_id = (select private.current_profile_club_id())
    )
  )
);

-- ---------------------------------------------------------------------------
-- Grants — narrow after any broad dump grants (migration path)
-- ---------------------------------------------------------------------------

revoke all on table public.coaches from anon;
revoke all on table public.coaches from authenticated;
grant select, insert, update, delete on table public.coaches to authenticated;
grant all on table public.coaches to service_role;

revoke all on table public.coaches_locations from anon;
revoke all on table public.coaches_locations from authenticated;
grant select, insert, update, delete on table public.coaches_locations to authenticated;
grant all on table public.coaches_locations to service_role;

-- Session / roster / attendance SELECT grants already manager-gated by RLS.
-- Keep authenticated SELECT (manager policies) and deny anon.
revoke all on table public.training_sessions from anon;
revoke all on table public.training_session_members from anon;
revoke all on table public.training_session_attendance from anon;

-- Notifications: manager browser list/send only (SELECT + INSERT); no direct UPDATE/DELETE.
revoke all on table public.notifications from anon;
revoke all on table public.notifications from authenticated;
grant select, insert on table public.notifications to authenticated;
grant all on table public.notifications to service_role;

commit;
