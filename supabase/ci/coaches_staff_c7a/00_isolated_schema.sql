-- Isolated C7a substitution schema. Local disposable database only.
-- Does not use production credentials or production records.
-- Apply after supabase/ci/coaches_staff_c4a/00_isolated_schema.sql.

create or replace function private.current_profile_club_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.club_id
  from public.profiles as p
  where p.id = auth.uid();
$$;

create or replace function private.current_profile_has_coach_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select coalesce(p.coach_access, false) or p.role = 'coach'
      from public.profiles as p
      where p.id = auth.uid()
    ),
    false
  );
$$;

create or replace function private.can_manage_club()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select coalesce(p.is_owner, false)
        or p.role in ('owner', 'admin', 'superadmin')
      from public.profiles as p
      where p.id = auth.uid()
    ),
    false
  );
$$;

create or replace function private.has_active_session_coach_assignment(
  p_session_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club_id uuid;
  v_session_club_id uuid;
  v_linked_hr_active boolean;
begin
  if v_uid is null or p_session_id is null then
    return false;
  end if;

  v_club_id := (select private.current_profile_club_id());
  if v_club_id is null
     or not coalesce((select private.current_profile_has_coach_access()), false) then
    return false;
  end if;

  select ts.club_id
    into v_session_club_id
  from public.training_sessions as ts
  where ts.id = p_session_id;

  if v_session_club_id is null
     or v_session_club_id is distinct from v_club_id then
    return false;
  end if;

  if not exists (
    select 1
    from public.training_session_coaches as tsc
    where tsc.session_id = p_session_id
      and tsc.club_id = v_session_club_id
      and tsc.profile_id = v_uid
      and tsc.revoked_at is null
  ) then
    return false;
  end if;

  select bool_and(c.active)
    into v_linked_hr_active
  from public.coaches as c
  where c.profile_id = v_uid
    and c.club_id = v_club_id;

  if v_linked_hr_active is not null and v_linked_hr_active is not true then
    return false;
  end if;

  return true;
end;
$$;

create or replace function private.can_record_attendance(p_session_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_club_id uuid;
  v_session_club_id uuid;
begin
  if auth.uid() is null or p_session_id is null then
    return false;
  end if;

  v_club_id := (select private.current_profile_club_id());
  if v_club_id is null then
    return false;
  end if;

  select ts.club_id
    into v_session_club_id
  from public.training_sessions as ts
  where ts.id = p_session_id;

  if v_session_club_id is null
     or v_session_club_id is distinct from v_club_id then
    return false;
  end if;

  if coalesce((select private.can_manage_club()), false) then
    return true;
  end if;

  return coalesce(
    (select private.has_active_session_coach_assignment(p_session_id)),
    false
  );
end;
$$;

grant execute on function private.current_profile_club_id() to authenticated, service_role;
grant execute on function private.current_profile_has_coach_access() to authenticated, service_role;
grant execute on function private.can_manage_club() to authenticated, service_role;
grant execute on function private.has_active_session_coach_assignment(uuid) to authenticated, service_role;
grant execute on function private.can_record_attendance(uuid) to authenticated, service_role;

alter table public.training_session_attendance enable row level security;
grant select on table public.training_session_attendance to authenticated;
grant select on table public.training_session_coaches to authenticated;

drop policy if exists training_session_coaches_select_own on public.training_session_coaches;
create policy training_session_coaches_select_own
  on public.training_session_coaches
  for select
  to authenticated
  using (
    club_id = (select private.current_profile_club_id())
    and (
      (select private.can_manage_club())
      or profile_id = auth.uid()
    )
  );

insert into public.profiles (id, full_name, role, club_id, is_owner, coach_access) values
  ('00000000-0000-4000-8000-000000000009', 'Coach C', 'coach', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false, true),
  ('00000000-0000-4000-8000-000000000010', 'Coach D', 'coach', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false, true)
on conflict (id) do nothing;

insert into public.coaches (id, club_id, first_name, last_name, profile_id, active) values
  ('10000000-0000-4000-8000-000000000009', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Cvita', 'Coach', '00000000-0000-4000-8000-000000000009', true)
on conflict (id) do nothing;

insert into public.training_sessions (id, club_id, session_date, start_time, end_time, status) values
  ('20000000-0000-4000-8000-000000000010', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-21', '18:00', '19:30', 'scheduled'),
  ('20000000-0000-4000-8000-000000000011', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-22', '18:00', '19:30', 'scheduled'),
  ('20000000-0000-4000-8000-000000000012', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-23', '18:00', '19:30', 'scheduled'),
  ('20000000-0000-4000-8000-000000000013', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-24', '18:00', '19:30', 'scheduled'),
  ('20000000-0000-4000-8000-000000000014', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-25', '18:00', '19:30', 'scheduled'),
  ('20000000-0000-4000-8000-000000000015', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-26', '18:00', '19:30', 'scheduled'),
  ('20000000-0000-4000-8000-000000000016', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-27', '18:00', '19:30', 'scheduled'),
  ('20000000-0000-4000-8000-000000000017', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-28', '18:00', '19:30', 'scheduled')
on conflict (id) do nothing;

insert into public.training_session_coaches (id, club_id, session_id, profile_id, revoked_at) values
  ('30000000-0000-4000-8000-000000000010', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000003', null),
  ('30000000-0000-4000-8000-000000000011', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000003', null),
  ('30000000-0000-4000-8000-000000000012', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000003', null),
  ('30000000-0000-4000-8000-000000000013', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000013', '00000000-0000-4000-8000-000000000003', null),
  ('30000000-0000-4000-8000-000000000014', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000014', '00000000-0000-4000-8000-000000000003', null),
  ('30000000-0000-4000-8000-000000000015', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000015', '00000000-0000-4000-8000-000000000003', null),
  ('30000000-0000-4000-8000-000000000016', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000016', '00000000-0000-4000-8000-000000000003', null),
  ('30000000-0000-4000-8000-000000000017', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000016', '00000000-0000-4000-8000-000000000004', null),
  ('30000000-0000-4000-8000-000000000018', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000017', '00000000-0000-4000-8000-000000000010', null)
on conflict (id) do nothing;
