-- Coaches & Staff 2.0 / C4a: Coach Work Hours Foundation
-- READ-REVIEW before applying in Supabase SQL Editor.
-- Creating this file is authorized. Executing it in production is NOT authorized.
--
-- A scheduled Training Session is not automatically completed work.
-- Training work starts when an assigned coach successfully marks the first
-- Present, and ends when that same coach successfully closes attendance.
-- Close Training by a manager does not invent end timestamps for coaches
-- who did not perform that close.
--
-- Club timezone policy:
--   Timestamps are stored as timestamptz (UTC instants).
--   Local date/time input is interpreted in the club timezone.
--   Prefer club_financial_settings.timezone when that row exists and the
--   value is a recognized IANA timezone; otherwise Europe/Zagreb, matching
--   the existing Training Sessions club-local convention.
--   Duration is always computed from started_at and ended_at, including
--   work that crosses midnight. Local wall-clock subtraction is not used.
--
-- Maximum duration: 1440 minutes (24 hours) for one continuous work record.
-- Zero or negative durations are rejected.
--
-- Duplicate prevention: one work record per coach and Training Session.
-- OTHER work may have multiple records. Rejected session work is corrected
-- in place rather than duplicated.

begin;

create table if not exists public.coach_work_records (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  coach_id uuid not null,
  training_session_id uuid null,
  work_date date not null,
  started_at timestamptz not null,
  ended_at timestamptz null,
  duration_minutes integer null,
  measured_started_at timestamptz null,
  measured_ended_at timestamptz null,
  work_type text not null,
  description text null,
  status text not null default 'draft',
  submitted_at timestamptz null,
  submitted_by uuid null,
  approved_at timestamptz null,
  approved_by uuid null,
  rejected_at timestamptz null,
  rejected_by uuid null,
  rejection_reason text null,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  updated_at timestamptz not null default now(),
  updated_by uuid not null,
  constraint coach_work_records_work_type_check
    check (work_type in ('TRAINING', 'OTHER')),
  constraint coach_work_records_status_check
    check (status in ('draft', 'submitted', 'approved', 'rejected')),
  constraint coach_work_records_duration_positive
    check (duration_minutes is null or duration_minutes > 0),
  constraint coach_work_records_duration_max
    check (duration_minutes is null or duration_minutes <= 1440),
  constraint coach_work_records_end_after_start
    check (ended_at is null or ended_at > started_at),
  constraint coach_work_records_closed_fields
    check (
      status = 'draft'
      or (ended_at is not null and duration_minutes is not null)
    ),
  constraint coach_work_records_training_session_required
    check (
      (work_type = 'TRAINING' and training_session_id is not null)
      or (work_type = 'OTHER' and training_session_id is null)
    ),
  constraint coach_work_records_other_description
    check (
      work_type <> 'OTHER'
      or (description is not null and length(btrim(description)) >= 3)
    ),
  constraint coach_work_records_submitted_consistency
    check (
      (status = 'draft' and submitted_at is null and submitted_by is null)
      or (status <> 'draft' and submitted_at is not null and submitted_by is not null)
    ),
  constraint coach_work_records_approved_consistency
    check (
      (status = 'approved' and approved_at is not null and approved_by is not null)
      or (status <> 'approved' and approved_at is null and approved_by is null)
    ),
  constraint coach_work_records_rejected_consistency
    check (
      (
        status = 'rejected'
        and rejected_at is not null
        and rejected_by is not null
        and rejection_reason is not null
        and length(btrim(rejection_reason)) >= 3
      )
      or (
        status <> 'rejected'
        and rejected_at is null
        and rejected_by is null
        and rejection_reason is null
      )
    )
);

create table if not exists public.coach_work_record_audit (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  work_record_id uuid not null,
  actor_id uuid not null,
  action text not null,
  before_values jsonb null,
  after_values jsonb null,
  reason text null,
  created_at timestamptz not null default now(),
  constraint coach_work_record_audit_action_check
    check (
      action in (
        'created',
        'draft_edited',
        'submitted',
        'approved',
        'rejected',
        'resubmitted',
        'corrected',
        'timer_started',
        'closed'
      )
    )
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_work_records_club_id_fkey'
      and conrelid = 'public.coach_work_records'::regclass
  ) then
    alter table public.coach_work_records
      add constraint coach_work_records_club_id_fkey
      foreign key (club_id) references public.club (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_work_records_coach_id_fkey'
      and conrelid = 'public.coach_work_records'::regclass
  ) then
    alter table public.coach_work_records
      add constraint coach_work_records_coach_id_fkey
      foreign key (coach_id) references public.coaches (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_work_records_training_session_id_fkey'
      and conrelid = 'public.coach_work_records'::regclass
  ) then
    alter table public.coach_work_records
      add constraint coach_work_records_training_session_id_fkey
      foreign key (training_session_id)
      references public.training_sessions (id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_work_records_created_by_fkey'
      and conrelid = 'public.coach_work_records'::regclass
  ) then
    alter table public.coach_work_records
      add constraint coach_work_records_created_by_fkey
      foreign key (created_by) references public.profiles (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_work_record_audit_club_id_fkey'
      and conrelid = 'public.coach_work_record_audit'::regclass
  ) then
    alter table public.coach_work_record_audit
      add constraint coach_work_record_audit_club_id_fkey
      foreign key (club_id) references public.club (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'coach_work_record_audit_work_record_id_fkey'
      and conrelid = 'public.coach_work_record_audit'::regclass
  ) then
    alter table public.coach_work_record_audit
      add constraint coach_work_record_audit_work_record_id_fkey
      foreign key (work_record_id)
      references public.coach_work_records (id)
      on delete restrict;
  end if;
end $$;

create unique index if not exists coach_work_records_coach_session_uidx
  on public.coach_work_records (coach_id, training_session_id)
  where training_session_id is not null;

create index if not exists coach_work_records_club_date_idx
  on public.coach_work_records (club_id, work_date desc, created_at desc);

create index if not exists coach_work_records_coach_date_idx
  on public.coach_work_records (coach_id, work_date desc, created_at desc);

create index if not exists coach_work_records_club_submitted_idx
  on public.coach_work_records (club_id, submitted_at desc)
  where status = 'submitted';

create index if not exists coach_work_record_audit_record_idx
  on public.coach_work_record_audit (work_record_id, created_at desc);

create index if not exists coach_work_record_audit_club_idx
  on public.coach_work_record_audit (club_id, created_at desc);

alter table public.coach_work_records enable row level security;
alter table public.coach_work_record_audit enable row level security;

revoke all on table public.coach_work_records from public, anon, authenticated;
revoke all on table public.coach_work_record_audit from public, anon, authenticated;
grant select on table public.coach_work_records to authenticated;
grant select on table public.coach_work_record_audit to authenticated;
grant all on table public.coach_work_records to service_role;
grant all on table public.coach_work_record_audit to service_role;

create schema if not exists private;

create or replace function private.coach_work_club_timezone(p_club_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
begin
  if to_regclass('public.club_financial_settings') is not null then
    execute
      'select timezone from public.club_financial_settings where club_id = $1'
      into v_tz
      using p_club_id;
  end if;

  if v_tz is not null and exists (
    select 1 from pg_catalog.pg_timezone_names where name = v_tz
  ) then
    return v_tz;
  end if;

  return 'Europe/Zagreb';
end;
$$;

create or replace function private.coach_work_duration_minutes(
  p_started_at timestamptz,
  p_ended_at timestamptz
)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_minutes integer;
begin
  if p_started_at is null or p_ended_at is null then
    raise exception 'Work start and end timestamps are required';
  end if;

  v_minutes := floor(extract(epoch from (p_ended_at - p_started_at)) / 60)::integer;

  if v_minutes <= 0 then
    raise exception 'Work duration must be greater than zero';
  end if;

  if v_minutes > 1440 then
    raise exception 'Work duration cannot exceed 24 hours';
  end if;

  return v_minutes;
end;
$$;

create or replace function private.coach_work_local_bounds(
  p_club_id uuid,
  p_work_date date,
  p_start_local time,
  p_end_local time,
  out started_at timestamptz,
  out ended_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_end_date date;
begin
  if p_work_date is null or p_start_local is null or p_end_local is null then
    raise exception 'Work date, start time, and end time are required';
  end if;

  if p_end_local = p_start_local then
    raise exception 'Work duration must be greater than zero';
  end if;

  v_tz := private.coach_work_club_timezone(p_club_id);
  v_end_date := case
    when p_end_local < p_start_local then p_work_date + 1
    else p_work_date
  end;

  started_at := (p_work_date + p_start_local) at time zone v_tz;
  ended_at := (v_end_date + p_end_local) at time zone v_tz;
end;
$$;

create or replace function private.coach_work_actor()
returns table (
  profile_id uuid,
  club_id uuid,
  is_manager boolean,
  has_coach_access boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  return query
  select
    p.id,
    p.club_id,
    (
      coalesce(p.is_owner, false)
      or p.role in ('owner', 'admin', 'superadmin')
    ) as is_manager,
    (
      coalesce(p.coach_access, false)
      or p.role = 'coach'
    ) as has_coach_access
  from public.profiles as p
  where p.id = v_uid
    and p.club_id is not null;
end;
$$;

create or replace function private.coach_work_snapshot(p_row public.coach_work_records)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_row.id,
    'club_id', p_row.club_id,
    'coach_id', p_row.coach_id,
    'training_session_id', p_row.training_session_id,
    'work_date', p_row.work_date,
    'started_at', p_row.started_at,
    'ended_at', p_row.ended_at,
    'duration_minutes', p_row.duration_minutes,
    'measured_started_at', p_row.measured_started_at,
    'measured_ended_at', p_row.measured_ended_at,
    'work_type', p_row.work_type,
    'description', p_row.description,
    'status', p_row.status,
    'submitted_at', p_row.submitted_at,
    'submitted_by', p_row.submitted_by,
    'approved_at', p_row.approved_at,
    'approved_by', p_row.approved_by,
    'rejected_at', p_row.rejected_at,
    'rejected_by', p_row.rejected_by,
    'rejection_reason', p_row.rejection_reason
  );
$$;

create or replace function private.coach_work_write_audit(
  p_club_id uuid,
  p_work_record_id uuid,
  p_actor_id uuid,
  p_action text,
  p_before jsonb,
  p_after jsonb,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.coach_work_record_audit (
    club_id,
    work_record_id,
    actor_id,
    action,
    before_values,
    after_values,
    reason
  ) values (
    p_club_id,
    p_work_record_id,
    p_actor_id,
    p_action,
    p_before,
    p_after,
    p_reason
  );
end;
$$;

create or replace function private.coach_work_row_visible(
  p_club_id uuid,
  p_coach_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_is_manager boolean;
  v_has_coach_access boolean;
begin
  if v_uid is null or p_club_id is null or p_coach_id is null then
    return false;
  end if;

  select
    p.club_id,
    (
      coalesce(p.is_owner, false)
      or p.role in ('owner', 'admin', 'superadmin')
    ),
    (
      coalesce(p.coach_access, false)
      or p.role = 'coach'
    )
  into v_club, v_is_manager, v_has_coach_access
  from public.profiles as p
  where p.id = v_uid;

  if v_club is null or v_club is distinct from p_club_id then
    return false;
  end if;

  -- Work-hour rows are administrative. Coaches must not read them,
  -- including their own records, even when the UI hides the fields.
  return v_is_manager;
end;
$$;

create or replace function private.coach_work_assert_session(
  p_club_id uuid,
  p_coach_id uuid,
  p_session_id uuid,
  p_is_manager boolean
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_session_club uuid;
  v_profile_id uuid;
  v_assigned boolean := false;
begin
  select s.club_id
    into v_session_club
  from public.training_sessions as s
  where s.id = p_session_id;

  if v_session_club is null or v_session_club is distinct from p_club_id then
    raise exception 'Training Session is not available in this club';
  end if;

  select c.profile_id
    into v_profile_id
  from public.coaches as c
  where c.id = p_coach_id
    and c.club_id = p_club_id;

  if not found then
    raise exception 'Coach is not available in this club';
  end if;

  if v_profile_id is not null then
    select exists (
      select 1
      from public.training_session_coaches as a
      where a.session_id = p_session_id
        and a.profile_id = v_profile_id
        and a.club_id = p_club_id
        and a.revoked_at is null
    ) into v_assigned;
  end if;

  -- Coaches may link only sessions assigned to their login identity.
  -- Managers may record Training work for a club coach and club session,
  -- including coaches who do not yet have a linked login.
  if not p_is_manager and not v_assigned then
    raise exception 'Coach is not assigned to this Training Session';
  end if;
end;
$$;

-- Do not grant coaches SELECT on public.coaches. That table includes
-- manager-only HR columns. Identity is resolved by a narrow RPC instead.
drop policy if exists coaches_select_own_linked on public.coaches;

drop policy if exists coach_work_records_select on public.coach_work_records;
create policy coach_work_records_select
  on public.coach_work_records
  for select
  to authenticated
  using (
    private.coach_work_row_visible(club_id, coach_id)
  );

drop policy if exists coach_work_record_audit_select on public.coach_work_record_audit;
create policy coach_work_record_audit_select
  on public.coach_work_record_audit
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.profiles as p
      where p.id = auth.uid()
        and p.club_id = coach_work_record_audit.club_id
        and (
          coalesce(p.is_owner, false)
          or p.role in ('owner', 'admin', 'superadmin')
        )
    )
  );

create or replace function public.save_coach_work_draft(
  p_record_id uuid,
  p_coach_id uuid,
  p_training_session_id uuid,
  p_work_date date,
  p_start_local time,
  p_end_local time,
  p_work_type text,
  p_description text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_coach public.coaches%rowtype;
  v_existing public.coach_work_records%rowtype;
  v_row public.coach_work_records%rowtype;
  v_started timestamptz;
  v_ended timestamptz;
  v_duration integer;
  v_type text := upper(btrim(coalesce(p_work_type, '')));
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_session_id uuid := p_training_session_id;
  v_coach_id uuid;
  v_is_self boolean := false;
begin
  select * into v_actor from private.coach_work_actor();
  if v_actor.profile_id is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
  end if;

  if v_type not in ('TRAINING', 'OTHER') then
    return jsonb_build_object('ok', false, 'code', 'invalid_type', 'message', 'Work type must be TRAINING or OTHER');
  end if;

  if v_type = 'OTHER' then
    v_session_id := null;
    if v_description is null or length(v_description) < 3 then
      return jsonb_build_object('ok', false, 'code', 'description_required', 'message', 'Other work requires a description');
    end if;
  elsif v_session_id is null then
    return jsonb_build_object('ok', false, 'code', 'session_required', 'message', 'Training work requires a Training Session');
  end if;

  if v_actor.is_manager then
    v_coach_id := p_coach_id;
  else
    if not v_actor.has_coach_access then
      return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Coach access is required');
    end if;

    select c.id into v_coach_id
    from public.coaches as c
    where c.profile_id = v_actor.profile_id
      and c.club_id = v_actor.club_id;

    if v_coach_id is null then
      return jsonb_build_object('ok', false, 'code', 'coach_unlinked', 'message', 'This login is not linked to a coach record');
    end if;

    if p_coach_id is not null and p_coach_id is distinct from v_coach_id then
      return jsonb_build_object('ok', false, 'code', 'impersonation', 'message', 'A coach cannot record work for another coach');
    end if;

    v_is_self := true;
  end if;

  select * into v_coach
  from public.coaches as c
  where c.id = v_coach_id
    and c.club_id = v_actor.club_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'coach_not_found', 'message', 'Coach is not available in this club');
  end if;

  if v_session_id is not null then
    begin
      perform private.coach_work_assert_session(
        v_actor.club_id,
        v_coach.id,
        v_session_id,
        v_actor.is_manager
      );
    exception
      when others then
        return jsonb_build_object('ok', false, 'code', 'invalid_session', 'message', sqlerrm);
    end;
  end if;

  begin
    select b.started_at, b.ended_at
      into v_started, v_ended
    from private.coach_work_local_bounds(
      v_actor.club_id,
      p_work_date,
      p_start_local,
      p_end_local
    ) as b;
    v_duration := private.coach_work_duration_minutes(v_started, v_ended);
  exception
    when others then
      return jsonb_build_object('ok', false, 'code', 'invalid_duration', 'message', sqlerrm);
  end;

  if p_record_id is not null then
    select * into v_existing
    from public.coach_work_records as r
    where r.id = p_record_id
    for update;

    if not found or v_existing.club_id is distinct from v_actor.club_id then
      return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Work record was not found');
    end if;

    if v_is_self and v_existing.coach_id is distinct from v_coach.id then
      return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'A coach can edit only their own work records');
    end if;

    if v_existing.status not in ('draft', 'rejected') then
      return jsonb_build_object('ok', false, 'code', 'locked', 'message', 'Only draft or rejected work can be edited');
    end if;

    update public.coach_work_records
    set
      training_session_id = v_session_id,
      work_date = p_work_date,
      started_at = v_started,
      ended_at = v_ended,
      duration_minutes = v_duration,
      work_type = v_type,
      description = v_description,
      updated_at = now(),
      updated_by = v_actor.profile_id
    where id = v_existing.id
    returning * into v_row;

    perform private.coach_work_write_audit(
      v_row.club_id,
      v_row.id,
      v_actor.profile_id,
      'draft_edited',
      private.coach_work_snapshot(v_existing),
      private.coach_work_snapshot(v_row),
      null
    );
  else
    insert into public.coach_work_records (
      club_id,
      coach_id,
      training_session_id,
      work_date,
      started_at,
      ended_at,
      duration_minutes,
      work_type,
      description,
      status,
      created_by,
      updated_by
    ) values (
      v_actor.club_id,
      v_coach.id,
      v_session_id,
      p_work_date,
      v_started,
      v_ended,
      v_duration,
      v_type,
      v_description,
      'draft',
      v_actor.profile_id,
      v_actor.profile_id
    )
    returning * into v_row;

    perform private.coach_work_write_audit(
      v_row.club_id,
      v_row.id,
      v_actor.profile_id,
      'created',
      null,
      private.coach_work_snapshot(v_row),
      null
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'record', private.coach_work_snapshot(v_row)
  );
exception
  when unique_violation then
    return jsonb_build_object(
      'ok', false,
      'code', 'duplicate_session',
      'message', 'This coach already has a work record for that Training Session'
    );
end;
$$;

create or replace function public.submit_coach_work_record(p_record_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_existing public.coach_work_records%rowtype;
  v_row public.coach_work_records%rowtype;
  v_self_coach uuid;
  v_action text;
begin
  select * into v_actor from private.coach_work_actor();
  if v_actor.profile_id is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
  end if;

  select * into v_existing
  from public.coach_work_records as r
  where r.id = p_record_id
  for update;

  if not found or v_existing.club_id is distinct from v_actor.club_id then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Work record was not found');
  end if;

  if v_actor.is_manager then
    null;
  elsif v_actor.has_coach_access then
    select c.id into v_self_coach
    from public.coaches as c
    where c.profile_id = v_actor.profile_id
      and c.club_id = v_actor.club_id;

    if v_self_coach is null or v_existing.coach_id is distinct from v_self_coach then
      return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'A coach can submit only their own work records');
    end if;
  else
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Not authorized to submit work records');
  end if;

  if v_existing.status not in ('draft', 'rejected') then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition', 'message', 'Only draft or rejected work can be submitted');
  end if;

  v_action := case when v_existing.status = 'rejected' then 'resubmitted' else 'submitted' end;

  update public.coach_work_records
  set
    status = 'submitted',
    submitted_at = now(),
    submitted_by = v_actor.profile_id,
    rejected_at = null,
    rejected_by = null,
    rejection_reason = null,
    approved_at = null,
    approved_by = null,
    updated_at = now(),
    updated_by = v_actor.profile_id
  where id = v_existing.id
  returning * into v_row;

  perform private.coach_work_write_audit(
    v_row.club_id,
    v_row.id,
    v_actor.profile_id,
    v_action,
    private.coach_work_snapshot(v_existing),
    private.coach_work_snapshot(v_row),
    null
  );

  return jsonb_build_object('ok', true, 'record', private.coach_work_snapshot(v_row));
end;
$$;

create or replace function public.approve_coach_work_record(p_record_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_existing public.coach_work_records%rowtype;
  v_row public.coach_work_records%rowtype;
begin
  select * into v_actor from private.coach_work_actor();
  if v_actor.profile_id is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
  end if;

  if not v_actor.is_manager then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can approve work');
  end if;

  select * into v_existing
  from public.coach_work_records as r
  where r.id = p_record_id
  for update;

  if not found or v_existing.club_id is distinct from v_actor.club_id then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Work record was not found');
  end if;

  if v_existing.status <> 'submitted' then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition', 'message', 'Only submitted work can be approved');
  end if;

  if v_existing.submitted_by = v_actor.profile_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'self_approval',
      'message', 'A person cannot approve work they submitted'
    );
  end if;

  update public.coach_work_records
  set
    status = 'approved',
    approved_at = now(),
    approved_by = v_actor.profile_id,
    updated_at = now(),
    updated_by = v_actor.profile_id
  where id = v_existing.id
  returning * into v_row;

  perform private.coach_work_write_audit(
    v_row.club_id,
    v_row.id,
    v_actor.profile_id,
    'approved',
    private.coach_work_snapshot(v_existing),
    private.coach_work_snapshot(v_row),
    null
  );

  return jsonb_build_object('ok', true, 'record', private.coach_work_snapshot(v_row));
end;
$$;

create or replace function public.reject_coach_work_record(
  p_record_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_existing public.coach_work_records%rowtype;
  v_row public.coach_work_records%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_actor from private.coach_work_actor();
  if v_actor.profile_id is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
  end if;

  if not v_actor.is_manager then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can reject work');
  end if;

  if v_reason is null or length(v_reason) < 3 then
    return jsonb_build_object('ok', false, 'code', 'reason_required', 'message', 'A rejection reason is required');
  end if;

  select * into v_existing
  from public.coach_work_records as r
  where r.id = p_record_id
  for update;

  if not found or v_existing.club_id is distinct from v_actor.club_id then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Work record was not found');
  end if;

  if v_existing.status <> 'submitted' then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition', 'message', 'Only submitted work can be rejected');
  end if;

  update public.coach_work_records
  set
    status = 'rejected',
    rejected_at = now(),
    rejected_by = v_actor.profile_id,
    rejection_reason = v_reason,
    approved_at = null,
    approved_by = null,
    updated_at = now(),
    updated_by = v_actor.profile_id
  where id = v_existing.id
  returning * into v_row;

  perform private.coach_work_write_audit(
    v_row.club_id,
    v_row.id,
    v_actor.profile_id,
    'rejected',
    private.coach_work_snapshot(v_existing),
    private.coach_work_snapshot(v_row),
    v_reason
  );

  return jsonb_build_object('ok', true, 'record', private.coach_work_snapshot(v_row));
end;
$$;

create or replace function public.correct_approved_coach_work_record(
  p_record_id uuid,
  p_work_date date,
  p_start_local time,
  p_end_local time,
  p_description text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_existing public.coach_work_records%rowtype;
  v_row public.coach_work_records%rowtype;
  v_started timestamptz;
  v_ended timestamptz;
  v_duration integer;
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_actor from private.coach_work_actor();
  if v_actor.profile_id is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
  end if;

  if not v_actor.is_manager then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can correct approved work');
  end if;

  if v_reason is null or length(v_reason) < 3 then
    return jsonb_build_object('ok', false, 'code', 'reason_required', 'message', 'A correction reason is required');
  end if;

  select * into v_existing
  from public.coach_work_records as r
  where r.id = p_record_id
  for update;

  if not found or v_existing.club_id is distinct from v_actor.club_id then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Work record was not found');
  end if;

  if v_existing.status not in ('draft', 'submitted', 'approved', 'rejected') then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition', 'message', 'Only draft, submitted, approved, or rejected work can be corrected');
  end if;

  if v_existing.status = 'draft' and v_existing.measured_started_at is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition', 'message', 'Only automatically measured draft work can be corrected');
  end if;

  if v_existing.status = 'draft' then
    if v_existing.training_session_id is null
       or not exists (
         select 1
         from public.training_sessions as ts
         where ts.id = v_existing.training_session_id
           and ts.club_id = v_existing.club_id
           and ts.attendance_closed_at is not null
       ) then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_transition',
        'message', 'Draft work can be corrected only after attendance is closed'
      );
    end if;
  end if;

  if v_existing.work_type = 'OTHER' and (v_description is null or length(v_description) < 3) then
    return jsonb_build_object('ok', false, 'code', 'description_required', 'message', 'Other work requires a description');
  end if;

  begin
    select b.started_at, b.ended_at
      into v_started, v_ended
    from private.coach_work_local_bounds(
      v_actor.club_id,
      p_work_date,
      p_start_local,
      p_end_local
    ) as b;
    v_duration := private.coach_work_duration_minutes(v_started, v_ended);
  exception
    when others then
      return jsonb_build_object('ok', false, 'code', 'invalid_duration', 'message', sqlerrm);
  end;

  update public.coach_work_records
  set
    work_date = p_work_date,
    started_at = v_started,
    ended_at = v_ended,
    duration_minutes = v_duration,
    description = coalesce(v_description, v_existing.description),
    status = case
      when v_existing.status in ('rejected', 'draft') then 'submitted'
      else v_existing.status
    end,
    submitted_at = case
      when v_existing.status = 'draft' then coalesce(v_existing.submitted_at, now())
      else v_existing.submitted_at
    end,
    submitted_by = case
      when v_existing.status = 'draft' then coalesce(v_existing.submitted_by, v_existing.created_by)
      else v_existing.submitted_by
    end,
    rejected_at = case when v_existing.status = 'rejected' then null else v_existing.rejected_at end,
    rejected_by = case when v_existing.status = 'rejected' then null else v_existing.rejected_by end,
    rejection_reason = case when v_existing.status = 'rejected' then null else v_existing.rejection_reason end,
    updated_at = now(),
    updated_by = v_actor.profile_id
  where id = v_existing.id
  returning * into v_row;

  perform private.coach_work_write_audit(
    v_row.club_id,
    v_row.id,
    v_actor.profile_id,
    'corrected',
    private.coach_work_snapshot(v_existing),
    private.coach_work_snapshot(v_row),
    v_reason
  );

  return jsonb_build_object('ok', true, 'record', private.coach_work_snapshot(v_row));
end;
$$;

create or replace function public.get_coach_work_club_timezone()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor record;
begin
  select * into v_actor from private.coach_work_actor();
  if v_actor.profile_id is null or v_actor.club_id is null then
    return 'Europe/Zagreb';
  end if;

  if not v_actor.is_manager and not v_actor.has_coach_access then
    return 'Europe/Zagreb';
  end if;

  return private.coach_work_club_timezone(v_actor.club_id);
end;
$$;

create or replace function public.get_own_coach_work_identity()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_coach public.coaches%rowtype;
begin
  select * into v_actor from private.coach_work_actor();
  if v_actor.profile_id is null or v_actor.club_id is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated');
  end if;

  if not v_actor.has_coach_access then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  select * into v_coach
  from public.coaches as c
  where c.profile_id = v_actor.profile_id
    and c.club_id = v_actor.club_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'coach_unlinked');
  end if;

  return jsonb_build_object(
    'ok', true,
    'coach_id', v_coach.id,
    'first_name', v_coach.first_name,
    'last_name', v_coach.last_name
  );
end;
$$;

revoke all on function private.coach_work_club_timezone(uuid) from public, anon, authenticated;
revoke all on function private.coach_work_duration_minutes(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function private.coach_work_local_bounds(uuid, date, time, time) from public, anon, authenticated;
revoke all on function private.coach_work_actor() from public, anon, authenticated;
revoke all on function private.coach_work_snapshot(public.coach_work_records) from public, anon, authenticated;
revoke all on function private.coach_work_write_audit(uuid, uuid, uuid, text, jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function private.coach_work_assert_session(uuid, uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function private.coach_work_row_visible(uuid, uuid) from public, anon;
grant execute on function private.coach_work_row_visible(uuid, uuid) to authenticated;
grant usage on schema private to authenticated;

revoke all on function public.save_coach_work_draft(uuid, uuid, uuid, date, time, time, text, text) from public, anon;
revoke all on function public.submit_coach_work_record(uuid) from public, anon;
revoke all on function public.approve_coach_work_record(uuid) from public, anon;
revoke all on function public.reject_coach_work_record(uuid, text) from public, anon;
revoke all on function public.correct_approved_coach_work_record(uuid, date, time, time, text, text) from public, anon;
revoke all on function public.get_coach_work_club_timezone() from public, anon;
revoke all on function public.get_own_coach_work_identity() from public, anon;

revoke all on function public.save_coach_work_draft(uuid, uuid, uuid, date, time, time, text, text) from authenticated;
revoke all on function public.submit_coach_work_record(uuid) from authenticated;
grant execute on function public.approve_coach_work_record(uuid) to authenticated;
grant execute on function public.reject_coach_work_record(uuid, text) to authenticated;
grant execute on function public.correct_approved_coach_work_record(uuid, date, time, time, text, text) to authenticated;
grant execute on function public.get_coach_work_club_timezone() to authenticated;
grant execute on function public.get_own_coach_work_identity() to authenticated;

grant execute on function public.save_coach_work_draft(uuid, uuid, uuid, date, time, time, text, text) to service_role;
grant execute on function public.submit_coach_work_record(uuid) to service_role;
grant execute on function public.approve_coach_work_record(uuid) to service_role;
grant execute on function public.reject_coach_work_record(uuid, text) to service_role;
grant execute on function public.correct_approved_coach_work_record(uuid, date, time, time, text, text) to service_role;
grant execute on function public.get_coach_work_club_timezone() to service_role;
grant execute on function public.get_own_coach_work_identity() to service_role;

alter table public.training_sessions
  add column if not exists attendance_closed_at timestamptz null;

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
  v_active boolean;
  v_has_access boolean;
begin
  if p_profile_id is null or p_club_id is null or p_session_id is null then
    return null;
  end if;

  select
    coalesce(p.coach_access, false) or p.role = 'coach'
  into v_has_access
  from public.profiles as p
  where p.id = p_profile_id
    and p.club_id = p_club_id;

  if not coalesce(v_has_access, false) then
    return null;
  end if;

  select c.id, c.active
    into v_coach_id, v_active
  from public.coaches as c
  where c.profile_id = p_profile_id
    and c.club_id = p_club_id;

  if v_coach_id is null or not coalesce(v_active, false) then
    return null;
  end if;

  if not exists (
    select 1
    from public.training_session_coaches as a
    where a.session_id = p_session_id
      and a.profile_id = p_profile_id
      and a.club_id = p_club_id
      and a.revoked_at is null
  ) then
    return null;
  end if;

  return v_coach_id;
end;
$$;

create or replace function private.coach_work_start_from_present()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_coach_id uuid;
  v_now timestamptz := now();
  v_work_date date;
  v_row public.coach_work_records%rowtype;
begin
  if new.status is distinct from 'present' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status is not distinct from 'present' then
    return new;
  end if;

  v_coach_id := private.coach_work_actor_coach_id(
    new.recorded_by_profile_id,
    new.club_id,
    new.session_id
  );
  if v_coach_id is null then
    return new;
  end if;

  select (v_now at time zone private.coach_work_club_timezone(new.club_id))::date
    into v_work_date;

  insert into public.coach_work_records (
    club_id,
    coach_id,
    training_session_id,
    work_date,
    started_at,
    measured_started_at,
    work_type,
    status,
    created_by,
    updated_by
  ) values (
    new.club_id,
    v_coach_id,
    new.session_id,
    v_work_date,
    v_now,
    v_now,
    'TRAINING',
    'draft',
    new.recorded_by_profile_id,
    new.recorded_by_profile_id
  )
  on conflict (coach_id, training_session_id) where training_session_id is not null
  do nothing
  returning * into v_row;

  if v_row.id is not null then
    perform private.coach_work_write_audit(
      v_row.club_id,
      v_row.id,
      new.recorded_by_profile_id,
      'timer_started',
      null,
      private.coach_work_snapshot(v_row),
      null
    );
  end if;

  return new;
end;
$$;

create or replace function private.coach_work_reject_closed_attendance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_closed timestamptz;
  v_session uuid;
begin
  v_session := coalesce(new.session_id, old.session_id);
  select ts.attendance_closed_at
    into v_closed
  from public.training_sessions as ts
  where ts.id = v_session;

  if v_closed is not null then
    raise exception 'Attendance cannot be changed after Close Training';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.training_session_attendance') is not null then
    drop trigger if exists coach_work_start_from_present on public.training_session_attendance;
    create trigger coach_work_start_from_present
      after insert or update of status on public.training_session_attendance
      for each row
      execute function private.coach_work_start_from_present();

    drop trigger if exists coach_work_reject_closed_attendance on public.training_session_attendance;
    create trigger coach_work_reject_closed_attendance
      before insert or update or delete on public.training_session_attendance
      for each row
      execute function private.coach_work_reject_closed_attendance();
  end if;
end $$;

create or replace function public.close_training_session_attendance(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_session public.training_sessions%rowtype;
  v_coach_id uuid;
  v_row public.coach_work_records%rowtype;
  v_now timestamptz := now();
  v_duration integer;
  v_is_manager boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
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
    and ts.club_id = v_club
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Training session not found');
  end if;

  if v_session.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'code', 'cancelled', 'message', 'Cancelled training cannot be closed');
  end if;

  v_coach_id := private.coach_work_actor_coach_id(v_uid, v_club, p_session_id);

  if not v_is_manager and v_coach_id is null then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'You cannot close this training session');
  end if;

  -- Only the coach who performs Close Training can finalize their own timer.
  -- A manager close does not invent end timestamps for other coaches.
  if v_coach_id is not null then
    select * into v_row
    from public.coach_work_records as r
    where r.coach_id = v_coach_id
      and r.training_session_id = p_session_id
    for update;

    if found and v_row.status = 'draft' and v_row.ended_at is null then
      v_duration := floor(extract(epoch from (v_now - v_row.started_at)) / 60)::integer;

      -- A close in the same minute cannot produce a valid duration.
      -- Leave the timer open so Close Training can be retried, even if
      -- another coach or a manager already closed attendance.
      if v_duration <= 0 then
        return jsonb_build_object(
          'ok', false,
          'code', 'too_soon',
          'closed', v_session.attendance_closed_at is not null,
          'work_submitted', false,
          'message', 'Training cannot be closed yet. Try Close Training again shortly.'
        );
      end if;
    end if;
  end if;

  if v_session.attendance_closed_at is null then
    update public.training_sessions
    set attendance_closed_at = v_now
    where id = v_session.id;
  end if;

  if v_coach_id is not null then
    select * into v_row
    from public.coach_work_records as r
    where r.coach_id = v_coach_id
      and r.training_session_id = p_session_id
    for update;

    if found and v_row.status = 'draft' and v_row.ended_at is null then
      begin
        v_duration := private.coach_work_duration_minutes(v_row.started_at, v_now);
      exception
        when others then
          -- Over-limit timers stay draft with the original measured start.
          -- Managers can correct the draft; coaches are not shown duration.
          return jsonb_build_object(
            'ok', true,
            'closed', true,
            'work_submitted', false,
            'message', 'Training closed.'
          );
      end;

      update public.coach_work_records
      set
        ended_at = v_now,
        duration_minutes = v_duration,
        measured_ended_at = coalesce(measured_ended_at, v_now),
        status = 'submitted',
        submitted_at = v_now,
        submitted_by = v_uid,
        updated_at = v_now,
        updated_by = v_uid
      where id = v_row.id
      returning * into v_row;

      perform private.coach_work_write_audit(
        v_row.club_id,
        v_row.id,
        v_uid,
        'closed',
        null,
        private.coach_work_snapshot(v_row),
        null
      );
    end if;
  end if;

  return jsonb_build_object('ok', true, 'closed', true, 'work_submitted', v_row.status = 'submitted');
end;
$$;

create or replace function public.reopen_training_session_attendance(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_is_manager boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
  end if;

  select p.club_id,
         coalesce(p.is_owner, false) or p.role in ('owner', 'admin', 'superadmin')
    into v_club, v_is_manager
  from public.profiles as p
  where p.id = v_uid;

  if not coalesce(v_is_manager, false) or v_club is null then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can reopen attendance');
  end if;

  update public.training_sessions
  set attendance_closed_at = null
  where id = p_session_id
    and club_id = v_club
    and status = 'scheduled';

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Training session not found');
  end if;

  return jsonb_build_object('ok', true, 'closed', false);
end;
$$;

revoke all on function private.coach_work_actor_coach_id(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.coach_work_start_from_present() from public, anon, authenticated;
revoke all on function private.coach_work_reject_closed_attendance() from public, anon, authenticated;
revoke all on function public.close_training_session_attendance(uuid) from public, anon;
revoke all on function public.reopen_training_session_attendance(uuid) from public, anon;
grant execute on function public.close_training_session_attendance(uuid) to authenticated;
grant execute on function public.reopen_training_session_attendance(uuid) to authenticated;
grant execute on function public.close_training_session_attendance(uuid) to service_role;
grant execute on function public.reopen_training_session_attendance(uuid) to service_role;

commit;
