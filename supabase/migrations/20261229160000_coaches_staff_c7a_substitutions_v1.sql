-- Coaches & Staff 2.0 / C7a: Coach Substitutions
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- A substitution is an administrative action. It does not rewrite
-- training_session_coaches, duplicate a training session, duplicate
-- attendance, or create compensation records.
--
-- The original assignment stays in history. While a substitution is active,
-- the substitute is the effective coach for the replaced assignment.
-- Other assigned coaches who are neither the original nor the substitute
-- remain effective.
--
-- Work hours belong to the coach who actually conducts the session.
-- private.coach_work_actor_coach_id resolves that effective coach.
-- C4b, C5, and C6 continue to read coach_work_records.coach_id.
--
-- Substitution changes are allowed only before training begins:
-- the session is scheduled, attendance is not closed, no attendance row
-- exists, and no work record exists for the session.
-- After the first Present, Close Training, or a work-hour review, ordinary
-- substitution changes are rejected. Approved and rejected work records
-- are not rewritten.
--
-- Lock order, matching C4a attendance save and Close Training:
--   1. training_sessions row FOR UPDATE
--   2. active coach_training_substitutions row FOR UPDATE
--   3. original and substitute coaches FOR SHARE, ordered by coach id
-- Attendance save locks Session, then Profile, then linked HR Coach, then
-- rechecks can_record_attendance. Substitution does not lock Profile, and
-- it locks coaches only after the Session, so the two paths cannot deadlock.
-- Close Training locks the Session before the work record. Substitution
-- inspects attendance and work records only after the Session lock.
--
-- Rollback considerations:
--   1. Restore private.can_record_attendance,
--      private.coach_work_actor_coach_id,
--      public.get_assigned_session_roster_attendance,
--      and the training session / attendance SELECT policies from the
--      pre-C7a definitions.
--   2. Drop C7a RPCs, helper functions, audit table, and substitution table.
--   3. Existing training sessions, assignments, attendance, work records,
--      compensation agreements, and approved snapshots are left intact.

begin;

create schema if not exists private;
create extension if not exists pgcrypto;

create table if not exists public.coach_training_substitutions (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  training_session_id uuid not null,
  original_coach_id uuid not null,
  substitute_coach_id uuid not null,
  original_profile_id uuid not null,
  substitute_profile_id uuid not null,
  effective_at timestamptz not null default now(),
  reason text not null,
  status text not null default 'active',
  cancelled_at timestamptz null,
  cancelled_by uuid null,
  cancellation_reason text null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  constraint coach_training_substitutions_status_check
    check (status in ('active', 'cancelled')),
  constraint coach_training_substitutions_different_coaches
    check (original_coach_id <> substitute_coach_id),
  constraint coach_training_substitutions_reason_check
    check (length(btrim(reason)) >= 3 and length(reason) <= 500),
  constraint coach_training_substitutions_cancel_consistency
    check (
      (
        status = 'active'
        and cancelled_at is null
        and cancelled_by is null
        and cancellation_reason is null
      )
      or (
        status = 'cancelled'
        and cancelled_at is not null
        and cancelled_by is not null
        and cancellation_reason is not null
        and length(btrim(cancellation_reason)) >= 3
      )
    )
);

create table if not exists public.coach_training_substitution_audit (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  substitution_id uuid not null,
  training_session_id uuid not null,
  actor_id uuid not null,
  action text not null,
  before_values jsonb null,
  after_values jsonb null,
  reason text null,
  created_at timestamptz not null default now(),
  constraint coach_training_substitution_audit_action_check
    check (action in ('assigned', 'cancelled'))
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_training_substitutions_club_id_fkey'
  ) then
    alter table public.coach_training_substitutions
      add constraint coach_training_substitutions_club_id_fkey
      foreign key (club_id) references public.club (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_training_substitutions_session_id_fkey'
  ) then
    alter table public.coach_training_substitutions
      add constraint coach_training_substitutions_session_id_fkey
      foreign key (training_session_id)
      references public.training_sessions (id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_training_substitutions_original_coach_fkey'
  ) then
    alter table public.coach_training_substitutions
      add constraint coach_training_substitutions_original_coach_fkey
      foreign key (original_coach_id) references public.coaches (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_training_substitutions_substitute_coach_fkey'
  ) then
    alter table public.coach_training_substitutions
      add constraint coach_training_substitutions_substitute_coach_fkey
      foreign key (substitute_coach_id) references public.coaches (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_training_substitutions_original_profile_fkey'
  ) then
    alter table public.coach_training_substitutions
      add constraint coach_training_substitutions_original_profile_fkey
      foreign key (original_profile_id) references public.profiles (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_training_substitutions_substitute_profile_fkey'
  ) then
    alter table public.coach_training_substitutions
      add constraint coach_training_substitutions_substitute_profile_fkey
      foreign key (substitute_profile_id) references public.profiles (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_training_substitutions_created_by_fkey'
  ) then
    alter table public.coach_training_substitutions
      add constraint coach_training_substitutions_created_by_fkey
      foreign key (created_by) references public.profiles (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_training_substitutions_updated_by_fkey'
  ) then
    alter table public.coach_training_substitutions
      add constraint coach_training_substitutions_updated_by_fkey
      foreign key (updated_by) references public.profiles (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_training_substitutions_cancelled_by_fkey'
  ) then
    alter table public.coach_training_substitutions
      add constraint coach_training_substitutions_cancelled_by_fkey
      foreign key (cancelled_by) references public.profiles (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_training_substitution_audit_club_id_fkey'
  ) then
    alter table public.coach_training_substitution_audit
      add constraint coach_training_substitution_audit_club_id_fkey
      foreign key (club_id) references public.club (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_training_substitution_audit_substitution_fkey'
  ) then
    alter table public.coach_training_substitution_audit
      add constraint coach_training_substitution_audit_substitution_fkey
      foreign key (substitution_id)
      references public.coach_training_substitutions (id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_training_substitution_audit_session_fkey'
  ) then
    alter table public.coach_training_substitution_audit
      add constraint coach_training_substitution_audit_session_fkey
      foreign key (training_session_id)
      references public.training_sessions (id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_training_substitution_audit_actor_fkey'
  ) then
    alter table public.coach_training_substitution_audit
      add constraint coach_training_substitution_audit_actor_fkey
      foreign key (actor_id) references public.profiles (id) on delete restrict;
  end if;
end $$;

create unique index if not exists coach_training_substitutions_one_active_uidx
  on public.coach_training_substitutions (training_session_id)
  where status = 'active';

create index if not exists coach_training_substitutions_club_session_idx
  on public.coach_training_substitutions (club_id, training_session_id, created_at desc);

create index if not exists coach_training_substitutions_substitute_active_idx
  on public.coach_training_substitutions (substitute_coach_id, training_session_id)
  where status = 'active';

create index if not exists coach_training_substitutions_original_idx
  on public.coach_training_substitutions (original_coach_id, training_session_id);

create index if not exists coach_training_substitution_audit_session_idx
  on public.coach_training_substitution_audit (training_session_id, created_at desc);

create or replace function private.coach_training_substitution_snapshot(
  p_row public.coach_training_substitutions
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_row.id,
    'club_id', p_row.club_id,
    'training_session_id', p_row.training_session_id,
    'original_coach_id', p_row.original_coach_id,
    'substitute_coach_id', p_row.substitute_coach_id,
    'status', p_row.status,
    'reason', p_row.reason,
    'effective_at', p_row.effective_at,
    'cancelled_at', p_row.cancelled_at,
    'cancellation_reason', p_row.cancellation_reason
  );
$$;

create or replace function private.coach_training_session_has_started(
  p_session_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (
      select 1
      from public.training_sessions as ts
      where ts.id = p_session_id
        and ts.attendance_closed_at is not null
    )
    or exists (
      select 1
      from public.training_session_attendance as a
      where a.session_id = p_session_id
    )
    or exists (
      select 1
      from public.coach_work_records as r
      where r.training_session_id = p_session_id
    );
$$;

create or replace function private.coach_profile_is_effective_for_session(
  p_profile_id uuid,
  p_club_id uuid,
  p_session_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_coach_id uuid;
  v_linked_hr_active boolean;
  v_has_access boolean;
  v_original uuid;
  v_substitute uuid;
  v_original_profile uuid;
  v_assigned boolean;
begin
  if p_profile_id is null or p_club_id is null or p_session_id is null then
    return false;
  end if;

  select coalesce(p.coach_access, false) or p.role = 'coach'
    into v_has_access
  from public.profiles as p
  where p.id = p_profile_id
    and p.club_id = p_club_id;

  if not coalesce(v_has_access, false) then
    return false;
  end if;

  -- C2 attendance already allowed an assigned coach with no HR link.
  -- A missing link stays allowed. A cross-club or inactive link does not.
  if exists (
    select 1
    from public.coaches as c
    where c.profile_id = p_profile_id
      and c.club_id is distinct from p_club_id
  ) then
    return false;
  end if;

  select c.id, c.active
    into v_coach_id, v_linked_hr_active
  from public.coaches as c
  where c.profile_id = p_profile_id
    and c.club_id = p_club_id;

  if v_linked_hr_active is not null and v_linked_hr_active is not true then
    return false;
  end if;

  select s.original_coach_id, s.substitute_coach_id, s.original_profile_id
    into v_original, v_substitute, v_original_profile
  from public.coach_training_substitutions as s
  where s.training_session_id = p_session_id
    and s.club_id = p_club_id
    and s.status = 'active';

  if v_original_profile is not null and p_profile_id = v_original_profile then
    return false;
  end if;

  if v_original is not null and v_coach_id is not null and v_coach_id = v_original then
    return false;
  end if;

  if v_substitute is not null and v_coach_id is not null and v_coach_id = v_substitute then
    return true;
  end if;

  select exists (
    select 1
    from public.training_session_coaches as a
    where a.session_id = p_session_id
      and a.profile_id = p_profile_id
      and a.club_id = p_club_id
      and a.revoked_at is null
  ) into v_assigned;

  return coalesce(v_assigned, false);
end;
$$;

create or replace function private.has_active_session_substitute_access(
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
  v_coach_id uuid;
  v_active boolean;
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

  select c.id, c.active
    into v_coach_id, v_active
  from public.coaches as c
  where c.profile_id = v_uid
    and c.club_id = v_club_id;

  if v_coach_id is null or not coalesce(v_active, false) then
    return false;
  end if;

  return exists (
    select 1
    from public.coach_training_substitutions as s
    where s.training_session_id = p_session_id
      and s.club_id = v_club_id
      and s.substitute_coach_id = v_coach_id
      and s.status = 'active'
  );
end;
$$;

create or replace function private.has_session_coach_read_access(
  p_session_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select private.has_active_session_coach_assignment(p_session_id))
    or (select private.has_active_session_substitute_access(p_session_id)),
    false
  );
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
    (select private.coach_profile_is_effective_for_session(
      auth.uid(),
      v_club_id,
      p_session_id
    )),
    false
  );
end;
$$;

comment on function private.can_record_attendance(uuid) is
  'Manager same-Club OR effective Coach same-Club. An active substitution removes conduct rights from the original coach and grants them to the substitute. Call after Session lock in Save path.';

create or replace function private.coach_work_actor_coach_id(
  p_profile_id uuid,
  p_club_id uuid,
  p_session_id uuid
)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_coach_id uuid;
begin
  if not coalesce(
    (select private.coach_profile_is_effective_for_session(
      p_profile_id,
      p_club_id,
      p_session_id
    )),
    false
  ) then
    return null;
  end if;

  select c.id
    into v_coach_id
  from public.coaches as c
  where c.profile_id = p_profile_id
    and c.club_id = p_club_id
    and c.active = true;

  return v_coach_id;
end;
$$;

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
    or (select private.has_session_coach_read_access(p_session_id)),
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

create or replace function public.assign_training_session_substitute(
  p_session_id uuid,
  p_original_coach_id uuid,
  p_substitute_coach_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_is_manager boolean := false;
  v_session public.training_sessions%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_original public.coaches%rowtype;
  v_substitute public.coaches%rowtype;
  v_original_access boolean := false;
  v_substitute_access boolean := false;
  v_first uuid;
  v_second uuid;
  v_row public.coach_training_substitutions%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
  end if;

  if p_session_id is null or p_original_coach_id is null or p_substitute_coach_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Session and both coaches are required');
  end if;

  if length(v_reason) < 3 or length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'code', 'invalid_reason', 'message', 'Enter a substitution reason of at least 3 characters');
  end if;

  select p.club_id,
         coalesce(p.is_owner, false) or p.role in ('owner', 'admin', 'superadmin')
    into v_club, v_is_manager
  from public.profiles as p
  where p.id = v_uid;

  if v_club is null then
    return jsonb_build_object('ok', false, 'code', 'no_club', 'message', 'Club not found');
  end if;

  if not coalesce(v_is_manager, false) then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can assign a substitute');
  end if;

  -- Lock order: Session, then active substitution, then coaches by id.
  select * into v_session
  from public.training_sessions as ts
  where ts.id = p_session_id
    and ts.club_id = v_club
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Training session not found');
  end if;

  if v_session.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'code', 'cancelled', 'message', 'Cancelled training cannot receive a substitute');
  end if;

  perform 1
  from public.coach_training_substitutions as s
  where s.training_session_id = v_session.id
    and s.status = 'active'
  for update;

  if found then
    return jsonb_build_object('ok', false, 'code', 'conflict', 'message', 'This session already has an active substitute');
  end if;

  if private.coach_training_session_has_started(v_session.id) then
    return jsonb_build_object(
      'ok', false,
      'code', 'started',
      'message', 'A substitute cannot be assigned after attendance or work-hour tracking has started'
    );
  end if;

  if p_original_coach_id = p_substitute_coach_id then
    return jsonb_build_object('ok', false, 'code', 'same_coach', 'message', 'Original and substitute coaches must be different');
  end if;

  if p_original_coach_id < p_substitute_coach_id then
    v_first := p_original_coach_id;
    v_second := p_substitute_coach_id;
  else
    v_first := p_substitute_coach_id;
    v_second := p_original_coach_id;
  end if;

  perform 1 from public.coaches as c where c.id = v_first for share;
  perform 1 from public.coaches as c where c.id = v_second for share;

  select * into v_original
  from public.coaches as c
  where c.id = p_original_coach_id;

  select * into v_substitute
  from public.coaches as c
  where c.id = p_substitute_coach_id;

  if v_original.id is null or v_substitute.id is null then
    return jsonb_build_object('ok', false, 'code', 'coach_not_found', 'message', 'Coach not found');
  end if;

  if v_original.club_id is distinct from v_club
     or v_substitute.club_id is distinct from v_club then
    return jsonb_build_object('ok', false, 'code', 'cross_club', 'message', 'Both coaches must belong to this club');
  end if;

  if not coalesce(v_original.active, false) or not coalesce(v_substitute.active, false) then
    return jsonb_build_object('ok', false, 'code', 'inactive_coach', 'message', 'Both coaches must be active');
  end if;

  if v_original.profile_id is null or v_substitute.profile_id is null then
    return jsonb_build_object('ok', false, 'code', 'unlinked_coach', 'message', 'Both coaches must have a linked login');
  end if;

  select coalesce(p.coach_access, false) or p.role = 'coach'
    into v_original_access
  from public.profiles as p
  where p.id = v_original.profile_id
    and p.club_id = v_club;

  select coalesce(p.coach_access, false) or p.role = 'coach'
    into v_substitute_access
  from public.profiles as p
  where p.id = v_substitute.profile_id
    and p.club_id = v_club;

  if not coalesce(v_original_access, false) or not coalesce(v_substitute_access, false) then
    return jsonb_build_object('ok', false, 'code', 'coach_access', 'message', 'Both coaches must have coach access in this club');
  end if;

  if not exists (
    select 1
    from public.training_session_coaches as a
    where a.session_id = v_session.id
      and a.club_id = v_club
      and a.profile_id = v_original.profile_id
      and a.revoked_at is null
  ) then
    return jsonb_build_object('ok', false, 'code', 'not_assigned', 'message', 'The original coach must be assigned to this session');
  end if;

  begin
    insert into public.coach_training_substitutions (
      club_id,
      training_session_id,
      original_coach_id,
      substitute_coach_id,
      original_profile_id,
      substitute_profile_id,
      effective_at,
      reason,
      status,
      created_by,
      updated_by
    ) values (
      v_club,
      v_session.id,
      v_original.id,
      v_substitute.id,
      v_original.profile_id,
      v_substitute.profile_id,
      now(),
      v_reason,
      'active',
      v_uid,
      v_uid
    )
    returning * into v_row;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'code', 'conflict', 'message', 'This session already has an active substitute');
  end;

  insert into public.coach_training_substitution_audit (
    club_id,
    substitution_id,
    training_session_id,
    actor_id,
    action,
    before_values,
    after_values,
    reason
  ) values (
    v_club,
    v_row.id,
    v_session.id,
    v_uid,
    'assigned',
    null,
    private.coach_training_substitution_snapshot(v_row),
    v_reason
  );

  return jsonb_build_object(
    'ok', true,
    'substitution_id', v_row.id,
    'message', 'Substitute assigned'
  );
end;
$$;

create or replace function public.cancel_training_session_substitute(
  p_session_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_is_manager boolean := false;
  v_session public.training_sessions%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_row public.coach_training_substitutions%rowtype;
  v_before jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
  end if;

  if p_session_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Training session is required');
  end if;

  if length(v_reason) < 3 or length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'code', 'invalid_reason', 'message', 'Enter a cancellation reason of at least 3 characters');
  end if;

  select p.club_id,
         coalesce(p.is_owner, false) or p.role in ('owner', 'admin', 'superadmin')
    into v_club, v_is_manager
  from public.profiles as p
  where p.id = v_uid;

  if v_club is null then
    return jsonb_build_object('ok', false, 'code', 'no_club', 'message', 'Club not found');
  end if;

  if not coalesce(v_is_manager, false) then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can cancel a substitute');
  end if;

  -- Lock order: Session, then active substitution.
  select * into v_session
  from public.training_sessions as ts
  where ts.id = p_session_id
    and ts.club_id = v_club
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Training session not found');
  end if;

  select * into v_row
  from public.coach_training_substitutions as s
  where s.training_session_id = v_session.id
    and s.club_id = v_club
    and s.status = 'active'
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'No active substitute is assigned to this session');
  end if;

  if private.coach_training_session_has_started(v_session.id) then
    return jsonb_build_object(
      'ok', false,
      'code', 'started',
      'message', 'A substitute cannot be cancelled after attendance or work-hour tracking has started'
    );
  end if;

  v_before := private.coach_training_substitution_snapshot(v_row);

  update public.coach_training_substitutions
  set
    status = 'cancelled',
    cancelled_at = now(),
    cancelled_by = v_uid,
    cancellation_reason = v_reason,
    updated_by = v_uid,
    updated_at = now()
  where id = v_row.id
  returning * into v_row;

  insert into public.coach_training_substitution_audit (
    club_id,
    substitution_id,
    training_session_id,
    actor_id,
    action,
    before_values,
    after_values,
    reason
  ) values (
    v_club,
    v_row.id,
    v_session.id,
    v_uid,
    'cancelled',
    v_before,
    private.coach_training_substitution_snapshot(v_row),
    v_reason
  );

  return jsonb_build_object(
    'ok', true,
    'substitution_id', v_row.id,
    'message', 'Substitute cancelled'
  );
end;
$$;

create or replace function public.get_training_session_substitution_state(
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
  v_club uuid;
  v_is_manager boolean := false;
  v_session public.training_sessions%rowtype;
  v_can_read boolean := false;
  v_started boolean := false;
  v_active jsonb;
  v_history jsonb;
  v_audit jsonb;
  v_assigned jsonb;
  v_viewer_coach uuid;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
  end if;

  if p_session_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Training session is required');
  end if;

  select p.club_id,
         coalesce(p.is_owner, false) or p.role in ('owner', 'admin', 'superadmin')
    into v_club, v_is_manager
  from public.profiles as p
  where p.id = v_uid;

  if v_club is null then
    return jsonb_build_object('ok', false, 'code', 'no_club', 'message', 'Club not found');
  end if;

  select * into v_session
  from public.training_sessions as ts
  where ts.id = p_session_id
    and ts.club_id = v_club;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Training session not found');
  end if;

  v_can_read := coalesce(v_is_manager, false)
    or coalesce((select private.has_session_coach_read_access(p_session_id)), false);

  if not v_can_read then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'You cannot view this substitution');
  end if;

  v_started := private.coach_training_session_has_started(v_session.id);

  select c.id into v_viewer_coach
  from public.coaches as c
  where c.profile_id = v_uid
    and c.club_id = v_club;

  select jsonb_build_object(
    'id', s.id,
    'original_coach_id', s.original_coach_id,
    'substitute_coach_id', s.substitute_coach_id,
    'original_coach_name', btrim(concat_ws(' ', oc.first_name, oc.last_name)),
    'substitute_coach_name', btrim(concat_ws(' ', sc.first_name, sc.last_name)),
    'reason', s.reason,
    'effective_at', s.effective_at,
    'status', s.status,
    'created_by', s.created_by,
    'created_at', s.created_at
  )
    into v_active
  from public.coach_training_substitutions as s
  join public.coaches as oc on oc.id = s.original_coach_id
  join public.coaches as sc on sc.id = s.substitute_coach_id
  where s.training_session_id = v_session.id
    and s.club_id = v_club
    and s.status = 'active';

  select coalesce(jsonb_agg(item order by item ->> 'created_at' desc), '[]'::jsonb)
    into v_history
  from (
    select jsonb_build_object(
      'id', s.id,
      'original_coach_id', s.original_coach_id,
      'substitute_coach_id', s.substitute_coach_id,
      'original_coach_name', btrim(concat_ws(' ', oc.first_name, oc.last_name)),
      'substitute_coach_name', btrim(concat_ws(' ', sc.first_name, sc.last_name)),
      'reason', s.reason,
      'status', s.status,
      'effective_at', s.effective_at,
      'cancelled_at', s.cancelled_at,
      'cancellation_reason', s.cancellation_reason,
      'created_by', s.created_by,
      'created_at', s.created_at,
      'updated_at', s.updated_at
    ) as item
    from public.coach_training_substitutions as s
    join public.coaches as oc on oc.id = s.original_coach_id
    join public.coaches as sc on sc.id = s.substitute_coach_id
    where s.training_session_id = v_session.id
      and s.club_id = v_club
  ) as history_rows;

  if coalesce(v_is_manager, false) then
    select coalesce(jsonb_agg(item order by item ->> 'created_at' desc), '[]'::jsonb)
      into v_audit
    from (
      select jsonb_build_object(
        'id', a.id,
        'substitution_id', a.substitution_id,
        'action', a.action,
        'reason', a.reason,
        'actor_id', a.actor_id,
        'actor_name', p.full_name,
        'created_at', a.created_at,
        'original_coach_name', btrim(concat_ws(' ', oc.first_name, oc.last_name)),
        'substitute_coach_name', btrim(concat_ws(' ', sc.first_name, sc.last_name))
      ) as item
      from public.coach_training_substitution_audit as a
      join public.coach_training_substitutions as s on s.id = a.substitution_id
      join public.coaches as oc on oc.id = s.original_coach_id
      join public.coaches as sc on sc.id = s.substitute_coach_id
      left join public.profiles as p on p.id = a.actor_id
      where a.training_session_id = v_session.id
        and a.club_id = v_club
    ) as audit_rows;
  else
    v_audit := '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(item order by item ->> 'coach_name'), '[]'::jsonb)
    into v_assigned
  from (
    select jsonb_build_object(
      'coach_id', c.id,
      'profile_id', c.profile_id,
      'coach_name', btrim(concat_ws(' ', c.first_name, c.last_name)),
      'effective', private.coach_profile_is_effective_for_session(c.profile_id, v_club, v_session.id)
    ) as item
    from public.training_session_coaches as a
    join public.coaches as c
      on c.profile_id = a.profile_id
     and c.club_id = a.club_id
    where a.session_id = v_session.id
      and a.club_id = v_club
      and a.revoked_at is null
  ) as assigned_rows;

  return jsonb_build_object(
    'ok', true,
    'session_id', v_session.id,
    'session_status', v_session.status,
    'started', v_started,
    'can_manage', coalesce(v_is_manager, false),
    'can_conduct', coalesce(v_is_manager, false)
      or coalesce((select private.coach_profile_is_effective_for_session(v_uid, v_club, v_session.id)), false),
    'viewer_coach_id', v_viewer_coach,
    'active', v_active,
    'assigned', coalesce(v_assigned, '[]'::jsonb),
    'history', coalesce(v_history, '[]'::jsonb),
    'audit', coalesce(v_audit, '[]'::jsonb),
    'blocked_reason', case
      when v_session.status = 'cancelled' then 'Cancelled training cannot receive a substitute'
      when v_started then 'A substitute cannot be changed after attendance or work-hour tracking has started'
      else null
    end
  );
end;
$$;

alter table public.coach_training_substitutions enable row level security;
alter table public.coach_training_substitution_audit enable row level security;

drop policy if exists coach_training_substitutions_select_club
  on public.coach_training_substitutions;
create policy coach_training_substitutions_select_club
on public.coach_training_substitutions
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (
    (select private.can_manage_club())
    or original_profile_id = (select auth.uid())
    or substitute_profile_id = (select auth.uid())
  )
);

drop policy if exists coach_training_substitution_audit_select_managers
  on public.coach_training_substitution_audit;
create policy coach_training_substitution_audit_select_managers
on public.coach_training_substitution_audit
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

alter table public.training_sessions enable row level security;
alter table public.training_session_attendance enable row level security;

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
    or (select private.has_session_coach_read_access(id))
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
    or (select private.has_session_coach_read_access(session_id))
  )
);

revoke all on table public.coach_training_substitutions from public, anon, authenticated;
revoke all on table public.coach_training_substitution_audit from public, anon, authenticated;
grant select on table public.coach_training_substitutions to authenticated;
grant select on table public.coach_training_substitution_audit to authenticated;
grant all on table public.coach_training_substitutions to service_role;
grant all on table public.coach_training_substitution_audit to service_role;

revoke all on function private.coach_training_substitution_snapshot(public.coach_training_substitutions) from public, anon, authenticated;
revoke all on function private.coach_training_session_has_started(uuid) from public, anon, authenticated;
revoke all on function private.coach_profile_is_effective_for_session(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.has_active_session_substitute_access(uuid) from public, anon;
revoke all on function private.has_session_coach_read_access(uuid) from public, anon;
revoke all on function private.can_record_attendance(uuid) from public, anon;
revoke all on function private.coach_work_actor_coach_id(uuid, uuid, uuid) from public, anon, authenticated;

grant execute on function private.has_active_session_substitute_access(uuid) to authenticated, service_role;
grant execute on function private.has_session_coach_read_access(uuid) to authenticated, service_role;
grant execute on function private.can_record_attendance(uuid) to authenticated, service_role;

revoke all on function public.assign_training_session_substitute(uuid, uuid, uuid, text) from public, anon;
revoke all on function public.cancel_training_session_substitute(uuid, text) from public, anon;
revoke all on function public.get_training_session_substitution_state(uuid) from public, anon;
revoke all on function public.get_assigned_session_roster_attendance(uuid) from public, anon;

grant execute on function public.assign_training_session_substitute(uuid, uuid, uuid, text) to authenticated, service_role;
grant execute on function public.cancel_training_session_substitute(uuid, text) to authenticated, service_role;
grant execute on function public.get_training_session_substitution_state(uuid) to authenticated, service_role;
grant execute on function public.get_assigned_session_roster_attendance(uuid) to authenticated, service_role;

commit;
