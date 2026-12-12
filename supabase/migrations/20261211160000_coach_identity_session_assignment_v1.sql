-- Coach Identity + Session Assignment v1 (PR2b)
-- READ-REVIEW before applying in Supabase SQL Editor.
-- Adds optional HR/profile bridge, historical Session Coach assignments,
-- manager assign/revoke/link RPCs, Coach authorisation helpers, Session/
-- Attendance SELECT extensions, Coach roster read RPC, and Attendance Save
-- lock-order fix. Does NOT create accounts, assignments, or Attendance rows.
-- No business-data DML.

begin;

-- ---------------------------------------------------------------------------
-- Optional HR bridge: coaches.profile_id
-- ---------------------------------------------------------------------------

alter table public.coaches
  add column if not exists profile_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'coaches_profile_id_fkey'
      and conrelid = 'public.coaches'::regclass
  ) then
    alter table public.coaches
      add constraint coaches_profile_id_fkey
      foreign key (profile_id)
      references public.profiles(id)
      on delete set null;
  end if;
end;
$$;

create unique index if not exists idx_coaches_profile_id_unique
  on public.coaches (profile_id)
  where profile_id is not null;

comment on column public.coaches.profile_id is
  'Optional link from HR Coach to authenticated profile. Not login identity. NULL allowed.';

-- ---------------------------------------------------------------------------
-- training_sessions (id, club_id) unique — composite FK target
-- ---------------------------------------------------------------------------

create unique index if not exists idx_training_sessions_id_club_unique
  on public.training_sessions (id, club_id);

-- ---------------------------------------------------------------------------
-- Assignment history table
-- ---------------------------------------------------------------------------

create table if not exists public.training_session_coaches (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  profile_id uuid null,
  club_id uuid not null,
  assigned_by_profile_id uuid null,
  assigned_at timestamptz not null default now(),
  revoked_at timestamptz null,
  constraint training_session_coaches_session_club_fkey
    foreign key (session_id, club_id)
    references public.training_sessions (id, club_id)
    on delete restrict,
  constraint training_session_coaches_session_id_fkey
    foreign key (session_id)
    references public.training_sessions (id)
    on delete restrict,
  constraint training_session_coaches_club_id_fkey
    foreign key (club_id)
    references public.club (id)
    on delete restrict,
  constraint training_session_coaches_profile_id_fkey
    foreign key (profile_id)
    references public.profiles (id)
    on delete set null,
  constraint training_session_coaches_assigned_by_fkey
    foreign key (assigned_by_profile_id)
    references public.profiles (id)
    on delete set null,
  constraint training_session_coaches_revoked_after_assigned check (
    revoked_at is null or revoked_at >= assigned_at
  )
);

comment on table public.training_session_coaches is
  'Historical Training Session Coach assignments. Append-only; revoke sets revoked_at. Login identity is profiles.id.';

create unique index if not exists idx_training_session_coaches_active_unique
  on public.training_session_coaches (session_id, profile_id)
  where revoked_at is null and profile_id is not null;

create index if not exists idx_training_session_coaches_profile_active
  on public.training_session_coaches (profile_id, revoked_at)
  where profile_id is not null;

create index if not exists idx_training_session_coaches_session_club
  on public.training_session_coaches (session_id, club_id);

-- ---------------------------------------------------------------------------
-- Profile deletion: revoke active assignments (preserve history rows)
-- ---------------------------------------------------------------------------

create or replace function private.revoke_active_session_coach_assignments_for_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.training_session_coaches as tsc
  set revoked_at = now()
  where tsc.profile_id = old.id
    and tsc.revoked_at is null;

  return old;
end;
$$;

drop trigger if exists trg_profiles_revoke_session_coach_assignments
  on public.profiles;

create trigger trg_profiles_revoke_session_coach_assignments
before delete on public.profiles
for each row
execute function private.revoke_active_session_coach_assignments_for_profile();

revoke all on function private.revoke_active_session_coach_assignments_for_profile() from public;

-- ---------------------------------------------------------------------------
-- Inactive HR unlink/delete: revoke active Session assignments (Option B)
-- Closes restore-via-unlink bypass. Never-linked and active-HR unlink unchanged.
-- Trigger updates training_session_coaches only (no Session locks) so it does
-- not invert Save's Session → Profile → HR lock order; Save holding HR waits
-- unlink/delete, then next Save rechecks and denies.
-- ---------------------------------------------------------------------------

create or replace function private.revoke_assignments_on_inactive_hr_unlink()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
begin
  -- Only inactive (or null-active) linked HR rows.
  if old.profile_id is null or old.active is true then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    -- Revoke only when the HR link is removed or reassigned away from OLD.profile_id.
    if new.profile_id is not distinct from old.profile_id then
      return new;
    end if;
    v_profile_id := old.profile_id;
  else
    -- DELETE of inactive linked HR.
    v_profile_id := old.profile_id;
  end if;

  update public.training_session_coaches as tsc
  set revoked_at = now()
  where tsc.profile_id = v_profile_id
    and tsc.revoked_at is null;

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_coaches_revoke_on_inactive_hr_unlink
  on public.coaches;
drop trigger if exists trg_coaches_revoke_on_inactive_hr_delete
  on public.coaches;

create trigger trg_coaches_revoke_on_inactive_hr_unlink
before update of profile_id on public.coaches
for each row
execute function private.revoke_assignments_on_inactive_hr_unlink();

create trigger trg_coaches_revoke_on_inactive_hr_delete
before delete on public.coaches
for each row
execute function private.revoke_assignments_on_inactive_hr_unlink();

revoke all on function private.revoke_assignments_on_inactive_hr_unlink() from public;

comment on function private.revoke_assignments_on_inactive_hr_unlink() is
  'When an inactive linked HR Coach is unlinked or deleted, revoke active Session Coach assignments for that profile. Preserves history. Does not fire on unrelated HR field edits or active-HR unlink.';

-- ---------------------------------------------------------------------------
-- Coach assignment helpers
-- ---------------------------------------------------------------------------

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
  v_role text;
  v_session_club_id uuid;
  v_linked_hr_active boolean;
begin
  if v_uid is null or p_session_id is null then
    return false;
  end if;

  v_club_id := (select private.current_profile_club_id());
  v_role := (select private.current_profile_role());

  if v_club_id is null or v_role is distinct from 'coach' then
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

  -- Cross-Club HR linkage is a security error: never ignore it.
  if exists (
    select 1
    from public.coaches as c
    where c.profile_id = v_uid
      and c.club_id is distinct from v_club_id
  ) then
    return false;
  end if;

  -- If an HR Coach is linked to this profile in the same Club, it must be active.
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

revoke all on function private.has_active_session_coach_assignment(uuid) from public;
grant execute on function private.has_active_session_coach_assignment(uuid) to authenticated;
grant execute on function private.has_active_session_coach_assignment(uuid) to service_role;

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
  if auth.uid() is null then
    return false;
  end if;

  if p_session_id is null then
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

  if v_session_club_id is null then
    return false;
  end if;

  if v_session_club_id is distinct from v_club_id then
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

comment on function private.can_record_attendance(uuid) is
  'Manager same-Club OR active assigned Coach same-Club. Call after Session lock in Save path.';

-- ---------------------------------------------------------------------------
-- Attendance Save — lock Session before authorisation
-- ---------------------------------------------------------------------------

create or replace function public.save_training_session_attendance(
  p_session_id uuid,
  p_marks jsonb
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
  v_status text;
  v_prepared_at timestamptz;
  v_now timestamptz := now();
  v_item jsonb;
  v_member_id bigint;
  v_op text;
  v_seen bigint[] := array[]::bigint[];
  v_mark_member_ids bigint[] := array[]::bigint[];
  v_clear_member_ids bigint[] := array[]::bigint[];
  v_mark_statuses text[] := array[]::text[];
  v_idx int;
  v_roster_count int;
  v_present int;
  v_absent int;
  v_justified int;
  v_marked int;
  v_profile_id uuid;
  v_locked_club_id uuid;
  v_hr_id uuid;
  v_hr_club_id uuid;
begin
  if v_uid is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'unauthenticated',
      'message', 'You must be signed in to save attendance.'
    );
  end if;

  if p_session_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_session',
      'message', 'Invalid training session.'
    );
  end if;

  if p_marks is null or jsonb_typeof(p_marks) <> 'array' then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_payload',
      'message', 'Attendance payload must be a JSON array.'
    );
  end if;

  if jsonb_array_length(p_marks) > 500 then
    return jsonb_build_object(
      'ok', false,
      'code', 'payload_too_large',
      'message', 'Attendance payload exceeds the maximum of 500 marks.'
    );
  end if;

  -- Provisional Club for Session lock targeting only (not final authority).
  v_club_id := (select private.current_profile_club_id());
  if v_club_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'no_club',
      'message', 'Club not found.'
    );
  end if;

  -- Lock order: Session → Profile → linked HR Coach → fresh authorisation.
  select
    ts.id,
    ts.club_id,
    ts.status,
    ts.roster_prepared_at
  into
    v_session_id,
    v_session_club_id,
    v_status,
    v_prepared_at
  from public.training_sessions as ts
  where ts.id = p_session_id
    and ts.club_id = v_club_id
  for update;

  if v_session_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'not_found',
      'message', 'Training session not found.'
    );
  end if;

  -- Lock caller Profile (blocks role / club_id / is_owner races).
  select
    p.id,
    p.club_id
  into
    v_profile_id,
    v_locked_club_id
  from public.profiles as p
  where p.id = v_uid
  for no key update;

  if v_profile_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'profile_missing',
      'message', 'Profile not found.'
    );
  end if;

  if v_locked_club_id is null
     or v_locked_club_id is distinct from v_session_club_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'club_mismatch',
      'message', 'Club membership no longer matches this training session.'
    );
  end if;

  -- Authoritative Club after Profile lock.
  v_club_id := v_locked_club_id;

  -- Lock linked HR Coach by profile_id (no client Coach ID). Cross-Club link is deny.
  select
    c.id,
    c.club_id
  into
    v_hr_id,
    v_hr_club_id
  from public.coaches as c
  where c.profile_id = v_uid
  for no key update;

  if v_hr_id is not null
     and v_hr_club_id is distinct from v_club_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'inconsistent_hr_link',
      'message', 'Coach HR link is inconsistent with the current club.'
    );
  end if;

  -- Fresh authorisation under Session + Profile (+ HR) locks.
  if not coalesce((select private.can_record_attendance(v_session_id)), false) then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'You do not have permission to record attendance for this training session.'
    );
  end if;

  if v_status = 'cancelled' then
    return jsonb_build_object(
      'ok', false,
      'code', 'cancelled',
      'message', 'Attendance cannot be changed for a cancelled training session.'
    );
  end if;

  if v_prepared_at is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'roster_unprepared',
      'message', 'Prepare the training session roster before recording Attendance.'
    );
  end if;

  for v_item in
    select value
    from jsonb_array_elements(p_marks) as t(value)
  loop
    if jsonb_typeof(v_item) <> 'object' then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_payload',
        'message', 'Each attendance mark must be an object.'
      );
    end if;

    if v_item ? 'club_id'
       or v_item ? 'coach_id'
       or v_item ? 'recorded_by_profile_id'
       or v_item ? 'recorded_at'
       or v_item ? 'updated_at'
       or v_item ? 'session_id' then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_payload',
        'message', 'Attendance payload contains disallowed fields.'
      );
    end if;

    if not (v_item ? 'member_id') or not (v_item ? 'status') then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_payload',
        'message', 'Each attendance mark requires member_id and status.'
      );
    end if;

    if jsonb_typeof(v_item -> 'member_id') <> 'number' then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_payload',
        'message', 'member_id must be a number.'
      );
    end if;

    v_member_id := (v_item ->> 'member_id')::bigint;
    if v_member_id is null or v_member_id <= 0 then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_payload',
        'message', 'member_id must be a positive integer.'
      );
    end if;

    if v_member_id = any (v_seen) then
      return jsonb_build_object(
        'ok', false,
        'code', 'duplicate_member',
        'message', 'Duplicate member_id in attendance payload.'
      );
    end if;
    v_seen := array_append(v_seen, v_member_id);

    if jsonb_typeof(v_item -> 'status') <> 'string' then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_status',
        'message', 'Attendance status must be a string.'
      );
    end if;

    v_op := v_item ->> 'status';
    if v_op not in ('present', 'absent', 'justified', 'clear') then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_status',
        'message', 'Attendance status must be present, absent, justified, or clear.'
      );
    end if;

    if not exists (
      select 1
      from public.training_session_members as tsm
      where tsm.session_id = v_session_id
        and tsm.member_id = v_member_id
        and tsm.club_id = v_club_id
    ) then
      return jsonb_build_object(
        'ok', false,
        'code', 'not_on_roster',
        'message', 'Attendance can only be recorded for members on the frozen session roster.'
      );
    end if;

    if v_op = 'clear' then
      v_clear_member_ids := array_append(v_clear_member_ids, v_member_id);
    else
      v_mark_member_ids := array_append(v_mark_member_ids, v_member_id);
      v_mark_statuses := array_append(v_mark_statuses, v_op);
    end if;
  end loop;

  if coalesce(array_length(v_mark_member_ids, 1), 0) > 0 then
    for v_idx in 1 .. array_length(v_mark_member_ids, 1) loop
      insert into public.training_session_attendance as tsa (
        session_id,
        member_id,
        club_id,
        status,
        recorded_by_profile_id,
        recorded_at,
        updated_at
      )
      values (
        v_session_id,
        v_mark_member_ids[v_idx],
        v_club_id,
        v_mark_statuses[v_idx],
        v_uid,
        v_now,
        v_now
      )
      on conflict (session_id, member_id) do update
      set
        status = excluded.status,
        recorded_by_profile_id = excluded.recorded_by_profile_id,
        recorded_at = excluded.recorded_at,
        updated_at = excluded.updated_at
      where tsa.status is distinct from excluded.status;
    end loop;
  end if;

  if coalesce(array_length(v_clear_member_ids, 1), 0) > 0 then
    delete from public.training_session_attendance as tsa
    where tsa.session_id = v_session_id
      and tsa.club_id = v_club_id
      and tsa.member_id = any (v_clear_member_ids);
  end if;

  select count(*)::int
  into v_roster_count
  from public.training_session_members as tsm
  where tsm.session_id = v_session_id
    and tsm.club_id = v_club_id;

  select
    count(*) filter (where tsa.status = 'present')::int,
    count(*) filter (where tsa.status = 'absent')::int,
    count(*) filter (where tsa.status = 'justified')::int,
    count(*)::int
  into
    v_present,
    v_absent,
    v_justified,
    v_marked
  from public.training_session_attendance as tsa
  where tsa.session_id = v_session_id
    and tsa.club_id = v_club_id;

  return jsonb_build_object(
    'ok', true,
    'roster_count', v_roster_count,
    'present', coalesce(v_present, 0),
    'absent', coalesce(v_absent, 0),
    'justified', coalesce(v_justified, 0),
    'unmarked', greatest(v_roster_count - coalesce(v_marked, 0), 0)
  );
end;
$$;

revoke all on function public.save_training_session_attendance(uuid, jsonb) from public;
grant execute on function public.save_training_session_attendance(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Assignment RPCs
-- ---------------------------------------------------------------------------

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
  v_assignment_id uuid;
  v_now timestamptz := now();
begin
  if v_uid is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'unauthenticated',
      'message', 'You must be signed in.'
    );
  end if;

  if p_session_id is null or p_profile_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_input',
      'message', 'Session and coach profile are required.'
    );
  end if;

  v_club_id := (select private.current_profile_club_id());
  if v_club_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'no_club',
      'message', 'Club not found.'
    );
  end if;

  if not coalesce((select private.can_manage_club()), false) then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'Only club managers can assign coaches.'
    );
  end if;

  if p_profile_id = v_uid then
    return jsonb_build_object(
      'ok', false,
      'code', 'self_assignment',
      'message', 'Managers cannot self-assign as session coaches.'
    );
  end if;

  select ts.id, ts.club_id
  into v_session_id, v_session_club_id
  from public.training_sessions as ts
  where ts.id = p_session_id
    and ts.club_id = v_club_id
  for update;

  if v_session_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'not_found',
      'message', 'Training session not found.'
    );
  end if;

  select p.role, p.club_id
  into v_target_role, v_target_club_id
  from public.profiles as p
  where p.id = p_profile_id;

  if v_target_role is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'profile_not_found',
      'message', 'Coach profile not found.'
    );
  end if;

  if v_target_role is distinct from 'coach'
     or v_target_club_id is distinct from v_session_club_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_coach',
      'message', 'Target must be a coach profile in the same club.'
    );
  end if;

  if exists (
    select 1
    from public.training_session_coaches as tsc
    where tsc.session_id = v_session_id
      and tsc.profile_id = p_profile_id
      and tsc.revoked_at is null
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'duplicate_active',
      'message', 'This coach is already actively assigned to the session.'
    );
  end if;

  insert into public.training_session_coaches (
    session_id,
    profile_id,
    club_id,
    assigned_by_profile_id,
    assigned_at
  )
  values (
    v_session_id,
    p_profile_id,
    v_session_club_id,
    v_uid,
    v_now
  )
  returning id into v_assignment_id;

  return jsonb_build_object(
    'ok', true,
    'assignment_id', v_assignment_id,
    'assigned_at', v_now
  );
end;
$$;

create or replace function public.revoke_training_session_coach(
  p_assignment_id uuid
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
  v_assignment_club_id uuid;
  v_revoked_at timestamptz;
  v_now timestamptz := now();
begin
  if v_uid is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'unauthenticated',
      'message', 'You must be signed in.'
    );
  end if;

  if p_assignment_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_input',
      'message', 'Assignment id is required.'
    );
  end if;

  v_club_id := (select private.current_profile_club_id());
  if v_club_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'no_club',
      'message', 'Club not found.'
    );
  end if;

  if not coalesce((select private.can_manage_club()), false) then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'Only club managers can revoke coach assignments.'
    );
  end if;

  select tsc.session_id, tsc.club_id, tsc.revoked_at
  into v_session_id, v_assignment_club_id, v_revoked_at
  from public.training_session_coaches as tsc
  where tsc.id = p_assignment_id;

  if v_session_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'not_found',
      'message', 'Assignment not found.'
    );
  end if;

  if v_assignment_club_id is distinct from v_club_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'Assignment is outside your club.'
    );
  end if;

  -- Lock the Session before mutating assignment (same lock order as Save).
  perform 1
  from public.training_sessions as ts
  where ts.id = v_session_id
    and ts.club_id = v_club_id
  for update;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'not_found',
      'message', 'Training session not found.'
    );
  end if;

  if v_revoked_at is not null then
    return jsonb_build_object(
      'ok', false,
      'code', 'already_revoked',
      'message', 'Assignment is already revoked.'
    );
  end if;

  update public.training_session_coaches as tsc
  set revoked_at = v_now
  where tsc.id = p_assignment_id
    and tsc.club_id = v_club_id
    and tsc.revoked_at is null;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'already_revoked',
      'message', 'Assignment is already revoked.'
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'assignment_id', p_assignment_id,
    'revoked_at', v_now
  );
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
begin
  if v_uid is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'unauthenticated',
      'message', 'You must be signed in.'
    );
  end if;

  if p_coach_id is null or p_profile_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_input',
      'message', 'Coach and profile are required.'
    );
  end if;

  v_club_id := (select private.current_profile_club_id());
  if v_club_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'no_club',
      'message', 'Club not found.'
    );
  end if;

  if not coalesce((select private.can_manage_club()), false) then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'Only club managers can link HR coaches.'
    );
  end if;

  select c.club_id, c.profile_id
  into v_coach_club_id, v_existing_profile_id
  from public.coaches as c
  where c.id = p_coach_id
  for update;

  if v_coach_club_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'not_found',
      'message', 'HR coach not found.'
    );
  end if;

  if v_coach_club_id is distinct from v_club_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'HR coach is outside your club.'
    );
  end if;

  if v_existing_profile_id is not null
     and v_existing_profile_id is distinct from p_profile_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'already_linked',
      'message', 'HR coach is already linked to another profile.'
    );
  end if;

  select p.role, p.club_id
  into v_target_role, v_target_club_id
  from public.profiles as p
  where p.id = p_profile_id;

  if v_target_role is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'profile_not_found',
      'message', 'Profile not found.'
    );
  end if;

  if v_target_role is distinct from 'coach'
     or v_target_club_id is distinct from v_club_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_coach',
      'message', 'Target must be a coach profile in the same club.'
    );
  end if;

  if exists (
    select 1
    from public.coaches as c
    where c.profile_id = p_profile_id
      and c.id is distinct from p_coach_id
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'duplicate_link',
      'message', 'Profile is already linked to another HR coach.'
    );
  end if;

  update public.coaches as c
  set profile_id = p_profile_id
  where c.id = p_coach_id
    and c.club_id = v_club_id;

  return jsonb_build_object(
    'ok', true,
    'coach_id', p_coach_id,
    'profile_id', p_profile_id
  );
end;
$$;

revoke all on function public.assign_training_session_coach(uuid, uuid) from public;
revoke all on function public.revoke_training_session_coach(uuid) from public;
revoke all on function public.link_hr_coach_profile(uuid, uuid) from public;
grant execute on function public.assign_training_session_coach(uuid, uuid) to authenticated;
grant execute on function public.revoke_training_session_coach(uuid) to authenticated;
grant execute on function public.link_hr_coach_profile(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Coach roster + attendance read RPC (narrow Member fields)
-- ---------------------------------------------------------------------------

create or replace function public.get_assigned_session_roster_attendance(
  p_session_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club_id uuid;
  v_session_id uuid;
  v_status text;
  v_prepared_at timestamptz;
  v_members jsonb;
begin
  if v_uid is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'unauthenticated',
      'message', 'You must be signed in.'
    );
  end if;

  if p_session_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_session',
      'message', 'Invalid training session.'
    );
  end if;

  v_club_id := (select private.current_profile_club_id());
  if v_club_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'no_club',
      'message', 'Club not found.'
    );
  end if;

  if not coalesce(
    (select private.can_manage_club())
    or (select private.has_active_session_coach_assignment(p_session_id)),
    false
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'You do not have access to this training session roster.'
    );
  end if;

  select ts.id, ts.status, ts.roster_prepared_at
  into v_session_id, v_status, v_prepared_at
  from public.training_sessions as ts
  where ts.id = p_session_id
    and ts.club_id = v_club_id;

  if v_session_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'not_found',
      'message', 'Training session not found.'
    );
  end if;

  if v_prepared_at is null then
    return jsonb_build_object(
      'ok', true,
      'session_id', v_session_id,
      'session_status', v_status,
      'prepared', false,
      'prepared_at', null,
      'members', '[]'::jsonb
    );
  end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.member_id), '[]'::jsonb)
  into v_members
  from (
    select
      tsm.member_id,
      m.first_name,
      m.last_name,
      m.photo_path,
      tsa.status as attendance_status
    from public.training_session_members as tsm
    inner join public.members as m
      on m.id = tsm.member_id
     and m.club_id = tsm.club_id
    left join public.training_session_attendance as tsa
      on tsa.session_id = tsm.session_id
     and tsa.member_id = tsm.member_id
     and tsa.club_id = tsm.club_id
    where tsm.session_id = v_session_id
      and tsm.club_id = v_club_id
  ) as x;

  return jsonb_build_object(
    'ok', true,
    'session_id', v_session_id,
    'session_status', v_status,
    'prepared', true,
    'prepared_at', v_prepared_at,
    'members', v_members
  );
end;
$$;

revoke all on function public.get_assigned_session_roster_attendance(uuid) from public;
grant execute on function public.get_assigned_session_roster_attendance(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Assignment RLS
-- ---------------------------------------------------------------------------

alter table public.training_session_coaches enable row level security;

drop policy if exists "training_session_coaches_select_managers"
  on public.training_session_coaches;
drop policy if exists "training_session_coaches_select_own"
  on public.training_session_coaches;

create policy "training_session_coaches_select_managers"
on public.training_session_coaches
for select
to authenticated
using (
  club_id is not null
  and club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

create policy "training_session_coaches_select_own"
on public.training_session_coaches
for select
to authenticated
using (
  profile_id is not null
  and profile_id = (select private.current_profile_id())
  and club_id is not null
  and club_id = (select private.current_profile_club_id())
);

-- ---------------------------------------------------------------------------
-- Session / Attendance SELECT — manager OR active assigned Coach
-- ---------------------------------------------------------------------------

drop policy if exists "training_sessions_select_managers"
  on public.training_sessions;
drop policy if exists "training_sessions_select_managers_or_assigned_coaches"
  on public.training_sessions;

create policy "training_sessions_select_managers_or_assigned_coaches"
on public.training_sessions
for select
to authenticated
using (
  club_id is not null
  and club_id = (select private.current_profile_club_id())
  and (
    (select private.can_manage_club())
    or (select private.has_active_session_coach_assignment(id))
  )
);

drop policy if exists "training_session_attendance_select_managers"
  on public.training_session_attendance;
drop policy if exists "training_session_attendance_select_managers_or_assigned_coaches"
  on public.training_session_attendance;

create policy "training_session_attendance_select_managers_or_assigned_coaches"
on public.training_session_attendance
for select
to authenticated
using (
  club_id is not null
  and club_id = (select private.current_profile_club_id())
  and (
    (select private.can_manage_club())
    or (select private.has_active_session_coach_assignment(session_id))
  )
);

-- Roster SELECT stays manager-only; Coaches use get_assigned_session_roster_attendance.

-- ---------------------------------------------------------------------------
-- Grants (after any broad GRANT ALL dump blocks in greenfield)
-- ---------------------------------------------------------------------------

revoke all on table public.training_session_coaches from anon;
revoke all on table public.training_session_coaches from authenticated;
grant select on table public.training_session_coaches to authenticated;
grant all on table public.training_session_coaches to service_role;

-- Session/Attendance/Coach RPCs: strip anon EXECUTE restored by greenfield
-- GRANT ALL ON ALL FUNCTIONS … TO anon; keep authenticated EXECUTE.
revoke execute on function public.save_training_session_attendance(uuid, jsonb) from anon;
revoke execute on function public.assign_training_session_coach(uuid, uuid) from anon;
revoke execute on function public.revoke_training_session_coach(uuid) from anon;
revoke execute on function public.link_hr_coach_profile(uuid, uuid) from anon;
revoke execute on function public.get_assigned_session_roster_attendance(uuid) from anon;
grant execute on function public.save_training_session_attendance(uuid, jsonb) to authenticated;
grant execute on function public.assign_training_session_coach(uuid, uuid) to authenticated;
grant execute on function public.revoke_training_session_coach(uuid) to authenticated;
grant execute on function public.link_hr_coach_profile(uuid, uuid) to authenticated;
grant execute on function public.get_assigned_session_roster_attendance(uuid) to authenticated;

commit;
