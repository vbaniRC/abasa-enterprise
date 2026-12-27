-- Coaches & Staff 2.0 Phase C2 — explicit Member/Coach/login identity + coach photos.
-- Apply only after explicit owner approval. Not executed by this change.
--
-- Preserves members, coaches, profiles, and training assignments.
-- Does not match identities by email or name.
-- Does not create Auth users.
--
-- Rollback considerations:
--   1. Drop trigger trg_coaches_member_same_club and function private.enforce_coach_member_same_club.
--   2. Drop unique index idx_coaches_club_member_unique.
--   3. Drop trigger trg_profiles_coach_role_sets_access and function private.enforce_coach_role_sets_access.
--   4. Drop columns coaches.member_id, coaches.photo_path, profiles.coach_access.
--   5. Restore previous has_active_session_coach_assignment, assign_training_session_coach,
--      and link_hr_coach_profile bodies from schema history.
--   6. Restore member_photos_insert_club_scoped to the member-only INSERT check.
--   7. Restore coaches_delete_managers_same_club to manager-scoped DELETE.
--   8. Restore previous coach foreign-key ON DELETE actions.
--   Existing rows and storage objects are left intact by rollback of the new columns.

begin;

alter table public.profiles
  add column if not exists coach_access boolean not null default false;

update public.profiles
set coach_access = true
where role = 'coach'
  and coach_access is distinct from true;

create or replace function private.enforce_coach_role_sets_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role = 'coach'
     and (
       tg_op = 'INSERT'
       or old.role is distinct from 'coach'
     ) then
    new.coach_access := true;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_profiles_coach_role_sets_access on public.profiles;
create trigger trg_profiles_coach_role_sets_access
before insert or update of role
on public.profiles
for each row
execute function private.enforce_coach_role_sets_access();

revoke all on function private.enforce_coach_role_sets_access() from public;

alter table public.coaches
  add column if not exists member_id bigint references public.members(id) on delete set null;

alter table public.coaches
  add column if not exists photo_path text;

create unique index if not exists idx_coaches_club_member_unique
  on public.coaches (club_id, member_id)
  where member_id is not null;

create index if not exists idx_coaches_member_id
  on public.coaches (member_id)
  where member_id is not null;

create or replace function private.enforce_coach_member_same_club()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member_club_id uuid;
begin
  if new.member_id is null then
    return new;
  end if;

  select m.club_id
  into v_member_club_id
  from public.members as m
  where m.id = new.member_id;

  if v_member_club_id is null then
    raise exception 'Linked member was not found.';
  end if;

  if v_member_club_id is distinct from new.club_id then
    raise exception 'Member and coach must belong to the same club.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_coaches_member_same_club on public.coaches;
create trigger trg_coaches_member_same_club
before insert or update of member_id, club_id
on public.coaches
for each row
execute function private.enforce_coach_member_same_club();

revoke all on function private.enforce_coach_member_same_club() from public;

create or replace function private.current_profile_has_coach_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select coalesce(p.coach_access, false)
      from public.profiles as p
      where p.id = auth.uid()
    ),
    false
  );
$$;

revoke all on function private.current_profile_has_coach_access() from public;
grant execute on function private.current_profile_has_coach_access() to authenticated;
grant execute on function private.current_profile_has_coach_access() to service_role;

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

  if exists (
    select 1
    from public.coaches as c
    where c.profile_id = v_uid
      and c.club_id is distinct from v_club_id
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

create or replace function public.assign_training_session_coach(
  p_session_id uuid,
  p_profile_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club_id uuid;
  v_session_id uuid;
  v_session_club_id uuid;
  v_target_role text;
  v_target_club_id uuid;
  v_target_coach_access boolean;
  v_assignment_id uuid;
  v_now timestamptz := now();
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'You must be signed in.');
  end if;
  if p_session_id is null or p_profile_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Session and coach profile are required.');
  end if;
  v_club_id := (select private.current_profile_club_id());
  if v_club_id is null then
    return jsonb_build_object('ok', false, 'code', 'no_club', 'message', 'Club not found.');
  end if;
  if not coalesce((select private.can_manage_club()), false) then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only club managers can assign coaches.');
  end if;

  select ts.id, ts.club_id into v_session_id, v_session_club_id
  from public.training_sessions as ts
  where ts.id = p_session_id and ts.club_id = v_club_id
  for update;
  if v_session_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Training session not found.');
  end if;

  select p.role, p.club_id, coalesce(p.coach_access, false)
  into v_target_role, v_target_club_id, v_target_coach_access
  from public.profiles as p where p.id = p_profile_id;
  if v_target_role is null then
    return jsonb_build_object('ok', false, 'code', 'profile_not_found', 'message', 'Coach profile not found.');
  end if;
  if v_target_coach_access is not true
     or v_target_club_id is distinct from v_session_club_id then
    return jsonb_build_object('ok', false, 'code', 'invalid_coach', 'message', 'Target must be a coach profile in the same club.');
  end if;
  if p_profile_id = v_uid
     and v_target_coach_access is not true then
    return jsonb_build_object('ok', false, 'code', 'self_assignment', 'message', 'Managers cannot self-assign as session coaches.');
  end if;
  if exists (
    select 1 from public.training_session_coaches as tsc
    where tsc.session_id = v_session_id and tsc.profile_id = p_profile_id and tsc.revoked_at is null
  ) then
    return jsonb_build_object('ok', false, 'code', 'duplicate_active', 'message', 'This coach is already actively assigned to the session.');
  end if;
  insert into public.training_session_coaches (
    session_id, profile_id, club_id, assigned_by_profile_id, assigned_at
  ) values (
    v_session_id, p_profile_id, v_session_club_id, v_uid, v_now
  ) returning id into v_assignment_id;
  return jsonb_build_object('ok', true, 'assignment_id', v_assignment_id, 'assigned_at', v_now);
end;
$$;

create or replace function public.link_hr_coach_profile(
  p_coach_id uuid,
  p_profile_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club_id uuid;
  v_coach_club_id uuid;
  v_existing_profile_id uuid;
  v_target_role text;
  v_target_club_id uuid;
  v_target_coach_access boolean;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'You must be signed in.');
  end if;
  if p_coach_id is null or p_profile_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Coach and profile are required.');
  end if;
  v_club_id := (select private.current_profile_club_id());
  if v_club_id is null then
    return jsonb_build_object('ok', false, 'code', 'no_club', 'message', 'Club not found.');
  end if;
  if not coalesce((select private.can_manage_club()), false) then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only club managers can link HR coaches.');
  end if;
  select c.club_id, c.profile_id into v_coach_club_id, v_existing_profile_id
  from public.coaches as c where c.id = p_coach_id for update;
  if v_coach_club_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'HR coach not found.');
  end if;
  if v_coach_club_id is distinct from v_club_id then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'HR coach is outside your club.');
  end if;
  if v_existing_profile_id is not null and v_existing_profile_id is distinct from p_profile_id then
    return jsonb_build_object('ok', false, 'code', 'already_linked', 'message', 'HR coach is already linked to another profile.');
  end if;
  select p.role, p.club_id, coalesce(p.coach_access, false)
  into v_target_role, v_target_club_id, v_target_coach_access
  from public.profiles as p where p.id = p_profile_id;
  if v_target_role is null then
    return jsonb_build_object('ok', false, 'code', 'profile_not_found', 'message', 'Profile not found.');
  end if;
  if v_target_coach_access is not true
     or v_target_club_id is distinct from v_club_id then
    return jsonb_build_object('ok', false, 'code', 'invalid_coach', 'message', 'Target must be a coach profile in the same club.');
  end if;
  if exists (
    select 1 from public.coaches as c
    where c.profile_id = p_profile_id and c.id is distinct from p_coach_id
  ) then
    return jsonb_build_object('ok', false, 'code', 'duplicate_link', 'message', 'Profile is already linked to another HR coach.');
  end if;
  update public.coaches as c
  set profile_id = p_profile_id
  where c.id = p_coach_id and c.club_id = v_club_id;
  return jsonb_build_object('ok', true, 'coach_id', p_coach_id, 'profile_id', p_profile_id);
end;
$$;

drop policy if exists "member_photos_insert_club_scoped" on storage.objects;
create policy "member_photos_insert_club_scoped"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'member-photos'
  and (storage.foldername(name))[1] = (
    select club_id::text
    from public.profiles
    where id = auth.uid()
  )
  and exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and (
        coalesce(p.is_owner, false) = true
        or p.role in ('owner', 'admin', 'superadmin')
      )
  )
  and (
    exists (
      select 1
      from public.members m
      join public.profiles p on p.id = auth.uid()
      where m.id::text = (storage.foldername(name))[2]
        and m.club_id = p.club_id
        and p.club_id is not null
    )
    or (
      (storage.foldername(name))[2] = 'coaches'
      and exists (
        select 1
        from public.coaches c
        join public.profiles p on p.id = auth.uid()
        where c.id::text = (storage.foldername(name))[3]
          and c.club_id = p.club_id
          and p.club_id is not null
      )
    )
  )
);

comment on column public.profiles.coach_access is
  'Explicit coach login capability. Independent of profiles.role so OWNER and administrator permissions can be preserved.';
comment on column public.coaches.member_id is
  'Explicit same-club Member link. Never inferred from email or name.';
comment on column public.coaches.photo_path is
  'Optional coach-specific photo in the existing member-photos bucket. Does not replace members.photo_path.';

drop policy if exists "coaches_delete_managers_same_club" on public.coaches;
create policy "coaches_delete_managers_same_club"
on public.coaches
for delete
to authenticated
using (
  club_id is not null
  and club_id = (select private.current_profile_club_id())
  and (
    (select private.current_profile_is_owner())
    or (select private.current_profile_role()) = 'owner'
  )
);

do $$
declare
  r record;
  v_def text;
begin
  for r in
    select
      n.nspname as schema_name,
      c.relname as table_name,
      con.conname as constraint_name,
      pg_get_constraintdef(con.oid) as constraint_def
    from pg_constraint as con
    join pg_class as c on c.oid = con.conrelid
    join pg_namespace as n on n.oid = c.relnamespace
    where con.contype = 'f'
      and con.confrelid = 'public.coaches'::regclass
      and con.confdeltype in ('c', 'n')
      and c.relname not in ('coaches_locations', 'notifications')
  loop
    v_def := regexp_replace(
      r.constraint_def,
      'ON DELETE (CASCADE|SET NULL)',
      'ON DELETE RESTRICT'
    );
    execute format(
      'alter table %I.%I drop constraint %I',
      r.schema_name,
      r.table_name,
      r.constraint_name
    );
    execute format(
      'alter table %I.%I add constraint %I %s',
      r.schema_name,
      r.table_name,
      r.constraint_name,
      v_def
    );
  end loop;
end
$$;

-- Location links and coach notifications stay club-cascade safe.
-- Delete Coach still blocks while those rows exist.
do $$
declare
  r record;
  v_def text;
begin
  for r in
    select
      n.nspname as schema_name,
      c.relname as table_name,
      con.conname as constraint_name,
      pg_get_constraintdef(con.oid) as constraint_def
    from pg_constraint as con
    join pg_class as c on c.oid = con.conrelid
    join pg_namespace as n on n.oid = c.relnamespace
    where con.contype = 'f'
      and con.confrelid = 'public.coaches'::regclass
      and c.relname in ('coaches_locations', 'notifications')
      and con.confdeltype = 'r'
  loop
    v_def := regexp_replace(
      r.constraint_def,
      'ON DELETE RESTRICT',
      'ON DELETE CASCADE'
    );
    execute format(
      'alter table %I.%I drop constraint %I',
      r.schema_name,
      r.table_name,
      r.constraint_name
    );
    execute format(
      'alter table %I.%I add constraint %I %s',
      r.schema_name,
      r.table_name,
      r.constraint_name,
      v_def
    );
  end loop;
end
$$;

commit;
