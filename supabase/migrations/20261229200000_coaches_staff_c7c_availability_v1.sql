-- Coaches & Staff 2.0 / C7c: Coach Availability Management
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- Advisory scheduling only. Availability warnings do not create, cancel, move,
-- or modify training sessions, and they do not replace existing authorization
-- or C7a lifecycle restrictions.
--
-- Not configured is distinct from Available. Missing weekly availability is
-- never treated as available.
--
-- Rollback considerations:
--   1. Restore the previous assign_training_session_coach and
--      assign_training_session_substitute definitions.
--   2. Drop C7c RPCs, helpers, audit trigger, and availability tables.
--   3. Existing coaches, assignments, substitutions, attendance, work records,
--      compensation, licenses, and membership payments stay intact.

begin;

create schema if not exists private;
create extension if not exists pgcrypto;

create table if not exists public.coach_weekly_schedules (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  coach_id uuid not null,
  effective_start date not null,
  effective_end date null,
  superseded_at timestamptz null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint coach_weekly_schedules_range_check
    check (effective_end is null or effective_end >= effective_start)
);

create table if not exists public.coach_weekly_availability (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null,
  club_id uuid not null,
  coach_id uuid not null,
  weekday smallint not null,
  start_time time not null,
  end_time time not null,
  constraint coach_weekly_availability_weekday_check
    check (weekday between 1 and 7),
  constraint coach_weekly_availability_time_check
    check (end_time > start_time)
);

create table if not exists public.coach_unavailability (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  coach_id uuid not null,
  category text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  full_day boolean not null default false,
  note text null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  cancelled_by uuid null,
  cancelled_at timestamptz null,
  constraint coach_unavailability_category_check
    check (category in ('vacation', 'sick_leave', 'personal', 'other')),
  constraint coach_unavailability_range_check
    check (ends_at > starts_at),
  constraint coach_unavailability_note_check
    check (note is null or length(note) <= 500),
  constraint coach_unavailability_cancel_consistency
    check (
      (cancelled_at is null and cancelled_by is null)
      or (cancelled_at is not null and cancelled_by is not null)
    )
);

create table if not exists public.coach_availability_audit (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  coach_id uuid null,
  actor_id uuid not null,
  action text not null,
  before_values jsonb null,
  after_values jsonb null,
  reason text null,
  created_at timestamptz not null default now(),
  constraint coach_availability_audit_action_check
    check (
      action in (
        'weekly_created',
        'weekly_replaced',
        'unavailability_created',
        'unavailability_cancelled',
        'warning_acknowledged'
      )
    )
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'coach_weekly_schedules_club_fkey') then
    alter table public.coach_weekly_schedules
      add constraint coach_weekly_schedules_club_fkey
      foreign key (club_id) references public.club (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'coach_weekly_schedules_coach_fkey') then
    alter table public.coach_weekly_schedules
      add constraint coach_weekly_schedules_coach_fkey
      foreign key (coach_id) references public.coaches (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'coach_weekly_schedules_created_by_fkey') then
    alter table public.coach_weekly_schedules
      add constraint coach_weekly_schedules_created_by_fkey
      foreign key (created_by) references public.profiles (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'coach_weekly_availability_schedule_fkey') then
    alter table public.coach_weekly_availability
      add constraint coach_weekly_availability_schedule_fkey
      foreign key (schedule_id) references public.coach_weekly_schedules (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'coach_weekly_availability_club_fkey') then
    alter table public.coach_weekly_availability
      add constraint coach_weekly_availability_club_fkey
      foreign key (club_id) references public.club (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'coach_weekly_availability_coach_fkey') then
    alter table public.coach_weekly_availability
      add constraint coach_weekly_availability_coach_fkey
      foreign key (coach_id) references public.coaches (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'coach_unavailability_club_fkey') then
    alter table public.coach_unavailability
      add constraint coach_unavailability_club_fkey
      foreign key (club_id) references public.club (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'coach_unavailability_coach_fkey') then
    alter table public.coach_unavailability
      add constraint coach_unavailability_coach_fkey
      foreign key (coach_id) references public.coaches (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'coach_unavailability_created_by_fkey') then
    alter table public.coach_unavailability
      add constraint coach_unavailability_created_by_fkey
      foreign key (created_by) references public.profiles (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'coach_unavailability_cancelled_by_fkey') then
    alter table public.coach_unavailability
      add constraint coach_unavailability_cancelled_by_fkey
      foreign key (cancelled_by) references public.profiles (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'coach_availability_audit_club_fkey') then
    alter table public.coach_availability_audit
      add constraint coach_availability_audit_club_fkey
      foreign key (club_id) references public.club (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'coach_availability_audit_coach_fkey') then
    alter table public.coach_availability_audit
      add constraint coach_availability_audit_coach_fkey
      foreign key (coach_id) references public.coaches (id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'coach_availability_audit_actor_fkey') then
    alter table public.coach_availability_audit
      add constraint coach_availability_audit_actor_fkey
      foreign key (actor_id) references public.profiles (id) on delete restrict;
  end if;
end $$;

create index if not exists coach_weekly_schedules_coach_idx
  on public.coach_weekly_schedules (club_id, coach_id, effective_start, effective_end);

create index if not exists coach_weekly_availability_schedule_idx
  on public.coach_weekly_availability (schedule_id, weekday, start_time);

create index if not exists coach_unavailability_coach_range_idx
  on public.coach_unavailability (club_id, coach_id, starts_at, ends_at)
  where cancelled_at is null;

create index if not exists coach_availability_audit_coach_idx
  on public.coach_availability_audit (club_id, coach_id, created_at desc);

create or replace function private.coach_availability_audit_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Availability audit history is append-only.';
end;
$$;

drop trigger if exists coach_availability_audit_guard on public.coach_availability_audit;
create trigger coach_availability_audit_guard
  before update or delete on public.coach_availability_audit
  for each row
  execute function private.coach_availability_audit_guard();

create or replace function private.coach_availability_require_manager()
returns table (actor_id uuid, club_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  select p.club_id into v_club
  from public.profiles as p
  where p.id = v_uid;

  if v_club is null or not coalesce((select private.can_manage_club()), false) then
    raise exception 'forbidden';
  end if;

  actor_id := v_uid;
  club_id := v_club;
  return next;
end;
$$;

create or replace function private.coach_availability_timezone(p_club_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if to_regprocedure('private.coach_work_club_timezone(uuid)') is not null then
    return private.coach_work_club_timezone(p_club_id);
  end if;
  return 'Europe/Zagreb';
end;
$$;

create or replace function private.coach_availability_local_bounds(
  p_session_date date,
  p_start time,
  p_end time,
  p_tz text
)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql
immutable
set search_path = ''
as $$
  select
    ((p_session_date + p_start) at time zone p_tz),
    case
      when p_end > p_start then ((p_session_date + p_end) at time zone p_tz)
      else (((p_session_date + 1) + p_end) at time zone p_tz)
    end;
$$;

create or replace function private.coach_is_effective_for_session(
  p_coach_id uuid,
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
      from public.coach_training_substitutions as s
      where s.training_session_id = p_session_id
        and s.status = 'active'
        and s.substitute_coach_id = p_coach_id
    )
    or (
      exists (
        select 1
        from public.coaches as c
        join public.training_session_coaches as a
          on a.profile_id = c.profile_id
         and a.session_id = p_session_id
         and a.revoked_at is null
        where c.id = p_coach_id
          and c.profile_id is not null
      )
      and not exists (
        select 1
        from public.coach_training_substitutions as s
        where s.training_session_id = p_session_id
          and s.status = 'active'
          and s.original_coach_id = p_coach_id
      )
    );
$$;

create or replace function private.coach_weekly_schedule_for_date(
  p_coach_id uuid,
  p_club_id uuid,
  p_date date
)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id
  from public.coach_weekly_schedules as s
  where s.coach_id = p_coach_id
    and s.club_id = p_club_id
    and s.superseded_at is null
    and s.effective_start <= p_date
    and (s.effective_end is null or s.effective_end >= p_date)
  order by s.effective_start desc, s.created_at desc
  limit 1;
$$;

create or replace function private.coach_availability_day_covered(
  p_schedule_id uuid,
  p_weekday smallint,
  p_seg_start timestamp,
  p_seg_end timestamp
)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_covered timestamp := p_seg_start;
  v_interval record;
begin
  if p_seg_end <= p_seg_start then
    return true;
  end if;

  for v_interval in
    select i.start_time, i.end_time
    from public.coach_weekly_availability as i
    where i.schedule_id = p_schedule_id
      and i.weekday = p_weekday
    order by i.start_time, i.end_time
  loop
    if (p_seg_start::date + v_interval.start_time) <= v_covered
       and (p_seg_start::date + v_interval.end_time) > v_covered then
      v_covered := p_seg_start::date + v_interval.end_time;
    end if;
    exit when v_covered >= p_seg_end;
  end loop;

  return v_covered >= p_seg_end;
end;
$$;

create or replace function private.evaluate_coach_availability(
  p_coach_id uuid,
  p_club_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_exclude_session_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text := private.coach_availability_timezone(p_club_id);
  v_reasons jsonb := '[]'::jsonb;
  v_status text := 'available';
  v_day date;
  v_last date;
  v_schedule uuid;
  v_configured boolean := true;
  v_local_start timestamp;
  v_local_end timestamp;
  v_seg_start timestamp;
  v_seg_end timestamp;
  v_overlap record;
  v_unavailable record;
  v_seen text[] := array[]::text[];
begin
  if p_coach_id is null or p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    return jsonb_build_object(
      'status', 'unavailable',
      'reasons', jsonb_build_array(jsonb_build_object('code', 'invalid_range', 'label', 'The time range is not valid')),
      'fingerprint', md5('invalid')
    );
  end if;

  v_local_start := p_starts_at at time zone v_tz;
  v_local_end := p_ends_at at time zone v_tz;
  v_day := v_local_start::date;
  v_last := (v_local_end - interval '1 microsecond')::date;

  while v_day <= v_last loop
    v_schedule := private.coach_weekly_schedule_for_date(p_coach_id, p_club_id, v_day);
    if v_schedule is null then
      v_configured := false;
      if not ('no_weekly_schedule' = any (v_seen)) then
        v_seen := array_append(v_seen, 'no_weekly_schedule');
        v_reasons := v_reasons || jsonb_build_array(jsonb_build_object(
          'code', 'no_weekly_schedule',
          'label', 'No weekly schedule configured'
        ));
      end if;
    else
      v_seg_start := case
        when v_day = v_local_start::date then v_local_start
        else v_day::timestamp
      end;
      v_seg_end := case
        when v_day = v_local_end::date then v_local_end
        else (v_day + 1)::timestamp
      end;

      if not exists (
        select 1 from public.coach_weekly_availability as i
        where i.schedule_id = v_schedule
          and i.weekday = extract(isodow from v_day)::smallint
      ) then
        if not ('unavailable_day' = any (v_seen)) then
          v_seen := array_append(v_seen, 'unavailable_day');
          v_reasons := v_reasons || jsonb_build_array(jsonb_build_object(
            'code', 'unavailable_day',
            'label', 'Unavailable'
          ));
        end if;
      elsif not private.coach_availability_day_covered(
        v_schedule,
        extract(isodow from v_day)::smallint,
        v_seg_start,
        v_seg_end
      ) then
        if not ('outside_weekly_availability' = any (v_seen)) then
          v_seen := array_append(v_seen, 'outside_weekly_availability');
          v_reasons := v_reasons || jsonb_build_array(jsonb_build_object(
            'code', 'outside_weekly_availability',
            'label', 'Outside weekly availability'
          ));
        end if;
      end if;
    end if;
    v_day := v_day + 1;
  end loop;

  for v_unavailable in
    select u.category
    from public.coach_unavailability as u
    where u.coach_id = p_coach_id
      and u.club_id = p_club_id
      and u.cancelled_at is null
      and tstzrange(u.starts_at, u.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')
    order by u.starts_at, u.id
  loop
    v_reasons := v_reasons || jsonb_build_array(jsonb_build_object(
      'code', v_unavailable.category,
      'label', case v_unavailable.category
        when 'vacation' then 'Vacation'
        when 'sick_leave' then 'Sick leave'
        when 'personal' then 'Personal unavailability'
        else 'Other unavailability'
      end
    ));
  end loop;

  if to_regclass('public.coach_training_substitutions') is not null then
    for v_overlap in
      select
        ts.id,
        ts.session_date,
        ts.start_time,
        ts.end_time
      from public.training_sessions as ts
      cross join lateral private.coach_availability_local_bounds(
        ts.session_date, ts.start_time, ts.end_time, v_tz
      ) as bounds
      where ts.club_id = p_club_id
        and ts.status <> 'cancelled'
        and (p_exclude_session_id is null or ts.id <> p_exclude_session_id)
        and ts.session_date between (v_local_start::date - 1) and (v_local_end::date + 1)
        and private.coach_is_effective_for_session(p_coach_id, ts.id)
        and tstzrange(bounds.starts_at, bounds.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')
      order by ts.session_date, ts.start_time, ts.id
    loop
      v_reasons := v_reasons || jsonb_build_array(jsonb_build_object(
        'code', 'overlapping_training_session',
        'label', 'Overlapping training session',
        'session_id', v_overlap.id,
        'session_date', v_overlap.session_date,
        'start_time', v_overlap.start_time,
        'end_time', v_overlap.end_time
      ));
    end loop;
  end if;

  if exists (
    select 1 from jsonb_array_elements(v_reasons) as r
    where r ->> 'code' = 'overlapping_training_session'
  ) then
    v_status := 'conflict';
  elsif exists (
    select 1 from jsonb_array_elements(v_reasons) as r
    where r ->> 'code' in ('vacation', 'sick_leave', 'personal', 'other')
  ) then
    v_status := 'unavailable';
  elsif not v_configured then
    v_status := 'not_configured';
  elsif jsonb_array_length(v_reasons) > 0 then
    v_status := 'unavailable';
  else
    v_status := 'available';
  end if;

  return jsonb_build_object(
    'status', v_status,
    'reasons', v_reasons,
    'timezone', v_tz,
    'fingerprint', md5(v_status || v_reasons::text || p_coach_id::text || p_starts_at::text || p_ends_at::text)
  );
end;
$$;

create or replace function private.coach_availability_warning_gate(
  p_coach_id uuid,
  p_club_id uuid,
  p_session_id uuid,
  p_ack text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.training_sessions%rowtype;
  v_tz text;
  v_bounds record;
  v_eval jsonb;
begin
  select * into v_session
  from public.training_sessions as ts
  where ts.id = p_session_id
    and ts.club_id = p_club_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Training session not found');
  end if;

  if p_coach_id is null then
    v_eval := jsonb_build_object(
      'status', 'not_configured',
      'reasons', jsonb_build_array(jsonb_build_object(
        'code', 'no_weekly_schedule',
        'label', 'No weekly schedule configured'
      )),
      'fingerprint', md5('missing-coach' || p_session_id::text)
    );
  else
    v_tz := private.coach_availability_timezone(p_club_id);
    select * into v_bounds
    from private.coach_availability_local_bounds(
      v_session.session_date, v_session.start_time, v_session.end_time, v_tz
    );
    v_eval := private.evaluate_coach_availability(
      p_coach_id, p_club_id, v_bounds.starts_at, v_bounds.ends_at, p_session_id
    );
  end if;

  if coalesce(v_eval ->> 'status', '') = 'available' then
    return jsonb_build_object('ok', true, 'evaluation', v_eval);
  end if;

  if p_ack is not null and p_ack = v_eval ->> 'fingerprint' then
    return jsonb_build_object('ok', true, 'evaluation', v_eval, 'acknowledged', true);
  end if;

  return jsonb_build_object(
    'ok', false,
    'code', 'availability_warning',
    'stale', p_ack is not null,
    'message', case
      when p_ack is not null then 'Availability changed. Review the updated warning before saving.'
      else 'Review the availability warning before saving.'
    end,
    'evaluation', v_eval
  );
end;
$$;

create or replace function private.coach_availability_require_coach(
  p_coach_id uuid,
  p_club_id uuid
)
returns public.coaches
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_coach public.coaches%rowtype;
begin
  select * into v_coach
  from public.coaches as c
  where c.id = p_coach_id;

  if v_coach.id is null then
    raise exception 'coach_not_found';
  end if;
  if v_coach.club_id is distinct from p_club_id then
    raise exception 'cross_club';
  end if;
  return v_coach;
end;
$$;

create or replace function public.save_coach_weekly_availability(
  p_coach_id uuid,
  p_effective_start date,
  p_effective_end date,
  p_intervals jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_coach public.coaches%rowtype;
  v_schedule_id uuid;
  v_item jsonb;
  v_weekday smallint;
  v_start time;
  v_end time;
  v_prev jsonb;
  v_existing record;
begin
  select * into v_actor from private.coach_availability_require_manager();
  if p_coach_id is null or p_effective_start is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Coach and effective start date are required.');
  end if;
  if p_effective_end is not null and p_effective_end < p_effective_start then
    return jsonb_build_object('ok', false, 'code', 'invalid_range', 'message', 'Effective end date must be on or after the start date.');
  end if;
  if p_intervals is null or jsonb_typeof(p_intervals) <> 'array' then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Weekly intervals must be a list.');
  end if;
  if jsonb_array_length(p_intervals) > 28 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Too many weekly intervals.');
  end if;

  v_coach := private.coach_availability_require_coach(p_coach_id, v_actor.club_id);
  perform 1 from public.coaches as c where c.id = v_coach.id for update;

  for v_item in select value from jsonb_array_elements(p_intervals)
  loop
    v_weekday := (v_item ->> 'weekday')::smallint;
    v_start := (v_item ->> 'start_time')::time;
    v_end := (v_item ->> 'end_time')::time;
    if v_weekday is null or v_weekday < 1 or v_weekday > 7 or v_start is null or v_end is null or v_end <= v_start then
      return jsonb_build_object('ok', false, 'code', 'invalid_range', 'message', 'Each interval needs a weekday and an end time after the start time.');
    end if;
  end loop;

  if exists (
    select 1
    from jsonb_array_elements(p_intervals) with ordinality as a(value, n)
    join jsonb_array_elements(p_intervals) with ordinality as b(value, n)
      on a.n < b.n
     and (a.value ->> 'weekday') = (b.value ->> 'weekday')
     and (a.value ->> 'start_time')::time < (b.value ->> 'end_time')::time
     and (b.value ->> 'start_time')::time < (a.value ->> 'end_time')::time
  ) then
    return jsonb_build_object('ok', false, 'code', 'overlap', 'message', 'Weekly availability intervals cannot overlap.');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'effective_start', s.effective_start,
    'effective_end', s.effective_end
  ) order by s.effective_start, s.id), '[]'::jsonb)
  into v_prev
  from public.coach_weekly_schedules as s
  where s.coach_id = v_coach.id
    and s.club_id = v_actor.club_id
    and s.superseded_at is null
    and (p_effective_end is null or s.effective_start <= p_effective_end)
    and (s.effective_end is null or s.effective_end >= p_effective_start);

  for v_existing in
    select s.id, s.effective_start, s.effective_end
    from public.coach_weekly_schedules as s
    where s.coach_id = v_coach.id
      and s.club_id = v_actor.club_id
      and s.superseded_at is null
      and (p_effective_end is null or s.effective_start <= p_effective_end)
      and (s.effective_end is null or s.effective_end >= p_effective_start)
    for update
  loop
    if v_existing.effective_start < p_effective_start then
      update public.coach_weekly_schedules
      set effective_end = p_effective_start - 1
      where id = v_existing.id;
    else
      update public.coach_weekly_schedules
      set superseded_at = now()
      where id = v_existing.id;
    end if;

    if p_effective_end is not null
       and (v_existing.effective_end is null or v_existing.effective_end > p_effective_end)
       and (
         v_existing.effective_start > p_effective_end
         or v_existing.effective_start <= p_effective_end
       ) then
      insert into public.coach_weekly_schedules (
        club_id, coach_id, effective_start, effective_end, created_by
      )
      select
        v_actor.club_id,
        v_coach.id,
        greatest(v_existing.effective_start, p_effective_end + 1),
        v_existing.effective_end,
        v_actor.actor_id
      returning id into v_schedule_id;

      insert into public.coach_weekly_availability (
        schedule_id, club_id, coach_id, weekday, start_time, end_time
      )
      select v_schedule_id, club_id, coach_id, weekday, start_time, end_time
      from public.coach_weekly_availability
      where schedule_id = v_existing.id;
    end if;
  end loop;

  insert into public.coach_weekly_schedules (
    club_id, coach_id, effective_start, effective_end, created_by
  ) values (
    v_actor.club_id, v_coach.id, p_effective_start, p_effective_end, v_actor.actor_id
  )
  returning id into v_schedule_id;

  insert into public.coach_weekly_availability (
    schedule_id, club_id, coach_id, weekday, start_time, end_time
  )
  select
    v_schedule_id,
    v_actor.club_id,
    v_coach.id,
    (item ->> 'weekday')::smallint,
    (item ->> 'start_time')::time,
    (item ->> 'end_time')::time
  from jsonb_array_elements(p_intervals) as item;

  insert into public.coach_availability_audit (
    club_id, coach_id, actor_id, action, before_values, after_values
  ) values (
    v_actor.club_id,
    v_coach.id,
    v_actor.actor_id,
    case when v_prev = '[]'::jsonb then 'weekly_created' else 'weekly_replaced' end,
    v_prev,
    jsonb_build_object(
      'schedule_id', v_schedule_id,
      'effective_start', p_effective_start,
      'effective_end', p_effective_end,
      'intervals', p_intervals
    )
  );

  return jsonb_build_object('ok', true, 'schedule_id', v_schedule_id);
exception
  when others then
    if sqlerrm in ('unauthenticated', 'forbidden', 'coach_not_found', 'cross_club') then
      return jsonb_build_object('ok', false, 'code', sqlerrm, 'message', 'Availability could not be saved.');
    end if;
    raise;
end;
$$;


create or replace function public.create_coach_unavailability(
  p_coach_id uuid,
  p_category text,
  p_start_date date,
  p_start_time time,
  p_end_date date,
  p_end_time time,
  p_full_day boolean,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_coach public.coaches%rowtype;
  v_tz text;
  v_start timestamptz;
  v_end timestamptz;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  select * into v_actor from private.coach_availability_require_manager();
  if p_coach_id is null or p_category is null or p_start_date is null or p_end_date is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Coach, category, and dates are required.');
  end if;
  if p_category not in ('vacation', 'sick_leave', 'personal', 'other') then
    return jsonb_build_object('ok', false, 'code', 'invalid_category', 'message', 'Choose a valid unavailability category.');
  end if;
  if v_note is not null and length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'invalid_note', 'message', 'The administrative note is too long.');
  end if;

  v_coach := private.coach_availability_require_coach(p_coach_id, v_actor.club_id);
  perform 1 from public.coaches as c where c.id = v_coach.id for update;
  v_tz := private.coach_availability_timezone(v_actor.club_id);

  if coalesce(p_full_day, false) then
    if p_end_date < p_start_date then
      return jsonb_build_object('ok', false, 'code', 'invalid_range', 'message', 'The end date must be on or after the start date.');
    end if;
    v_start := (p_start_date::timestamp at time zone v_tz);
    v_end := ((p_end_date + 1)::timestamp at time zone v_tz);
  else
    if p_start_time is null or p_end_time is null then
      return jsonb_build_object('ok', false, 'code', 'invalid_range', 'message', 'Partial-day unavailability needs a start time and an end time.');
    end if;
    v_start := ((p_start_date + p_start_time) at time zone v_tz);
    v_end := ((p_end_date + p_end_time) at time zone v_tz);
    if v_end <= v_start then
      return jsonb_build_object('ok', false, 'code', 'invalid_range', 'message', 'The end must be after the start.');
    end if;
  end if;

  if exists (
    select 1
    from public.coach_unavailability as u
    where u.coach_id = v_coach.id
      and u.club_id = v_actor.club_id
      and u.cancelled_at is null
      and u.category = p_category
      and u.starts_at = v_start
      and u.ends_at = v_end
  ) then
    return jsonb_build_object('ok', false, 'code', 'duplicate', 'message', 'This unavailability record already exists.');
  end if;

  insert into public.coach_unavailability (
    club_id, coach_id, category, starts_at, ends_at, full_day, note, created_by
  ) values (
    v_actor.club_id, v_coach.id, p_category, v_start, v_end, coalesce(p_full_day, false), v_note, v_actor.actor_id
  )
  returning id into v_id;

  insert into public.coach_availability_audit (
    club_id, coach_id, actor_id, action, before_values, after_values
  ) values (
    v_actor.club_id,
    v_coach.id,
    v_actor.actor_id,
    'unavailability_created',
    null,
    jsonb_build_object(
      'id', v_id,
      'category', p_category,
      'starts_at', v_start,
      'ends_at', v_end,
      'full_day', coalesce(p_full_day, false)
    )
  );

  return jsonb_build_object('ok', true, 'id', v_id, 'timezone', v_tz);
exception
  when others then
    if sqlerrm in ('unauthenticated', 'forbidden', 'coach_not_found', 'cross_club') then
      return jsonb_build_object('ok', false, 'code', sqlerrm, 'message', 'Unavailability could not be saved.');
    end if;
    raise;
end;
$$;

create or replace function public.cancel_coach_unavailability(p_unavailability_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_row public.coach_unavailability%rowtype;
begin
  select * into v_actor from private.coach_availability_require_manager();
  select * into v_row
  from public.coach_unavailability as u
  where u.id = p_unavailability_id
  for update;

  if v_row.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Unavailability record not found.');
  end if;
  if v_row.club_id is distinct from v_actor.club_id then
    return jsonb_build_object('ok', false, 'code', 'cross_club', 'message', 'Unavailability record not found.');
  end if;
  if v_row.cancelled_at is not null then
    return jsonb_build_object('ok', false, 'code', 'already_cancelled', 'message', 'This unavailability record is already cancelled.');
  end if;

  update public.coach_unavailability
  set cancelled_at = now(), cancelled_by = v_actor.actor_id
  where id = v_row.id;

  insert into public.coach_availability_audit (
    club_id, coach_id, actor_id, action, before_values, after_values
  ) values (
    v_actor.club_id,
    v_row.coach_id,
    v_actor.actor_id,
    'unavailability_cancelled',
    jsonb_build_object(
      'id', v_row.id,
      'category', v_row.category,
      'starts_at', v_row.starts_at,
      'ends_at', v_row.ends_at,
      'full_day', v_row.full_day
    ),
    jsonb_build_object('id', v_row.id, 'cancelled', true)
  );

  return jsonb_build_object('ok', true, 'id', v_row.id);
exception
  when others then
    if sqlerrm in ('unauthenticated', 'forbidden') then
      return jsonb_build_object('ok', false, 'code', sqlerrm, 'message', 'Unavailability could not be cancelled.');
    end if;
    raise;
end;
$$;

create or replace function public.evaluate_coach_availability(
  p_coach_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_exclude_session_id uuid default null
)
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
  select * into v_actor from private.coach_availability_require_manager();
  v_coach := private.coach_availability_require_coach(p_coach_id, v_actor.club_id);
  return jsonb_build_object(
    'ok', true,
    'evaluation', private.evaluate_coach_availability(
      v_coach.id, v_actor.club_id, p_starts_at, p_ends_at, p_exclude_session_id
    )
  );
exception
  when others then
    if sqlerrm in ('unauthenticated', 'forbidden', 'coach_not_found', 'cross_club') then
      return jsonb_build_object('ok', false, 'code', sqlerrm, 'message', 'Availability could not be evaluated.');
    end if;
    raise;
end;
$$;

create or replace function public.preview_training_session_coach_availability(
  p_session_id uuid,
  p_profile_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_coach_id uuid;
  v_gate jsonb;
begin
  select * into v_actor from private.coach_availability_require_manager();
  if not exists (
    select 1 from public.training_sessions as ts
    where ts.id = p_session_id and ts.club_id = v_actor.club_id
  ) then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Training session not found.');
  end if;

  select c.id into v_coach_id
  from public.coaches as c
  where c.profile_id = p_profile_id
    and c.club_id = v_actor.club_id
  limit 1;

  v_gate := private.coach_availability_warning_gate(v_coach_id, v_actor.club_id, p_session_id, null);
  return jsonb_build_object(
    'ok', true,
    'warning_required', coalesce(v_gate ->> 'code', '') = 'availability_warning',
    'evaluation', v_gate -> 'evaluation'
  );
exception
  when others then
    if sqlerrm in ('unauthenticated', 'forbidden') then
      return jsonb_build_object('ok', false, 'code', sqlerrm, 'message', 'Availability could not be evaluated.');
    end if;
    raise;
end;
$$;

create or replace function public.preview_training_session_substitute_availability(
  p_session_id uuid,
  p_substitute_coach_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_coach public.coaches%rowtype;
  v_gate jsonb;
begin
  select * into v_actor from private.coach_availability_require_manager();
  v_coach := private.coach_availability_require_coach(p_substitute_coach_id, v_actor.club_id);
  if not exists (
    select 1 from public.training_sessions as ts
    where ts.id = p_session_id and ts.club_id = v_actor.club_id
  ) then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Training session not found.');
  end if;

  v_gate := private.coach_availability_warning_gate(v_coach.id, v_actor.club_id, p_session_id, null);
  return jsonb_build_object(
    'ok', true,
    'warning_required', coalesce(v_gate ->> 'code', '') = 'availability_warning',
    'evaluation', v_gate -> 'evaluation'
  );
exception
  when others then
    if sqlerrm in ('unauthenticated', 'forbidden', 'coach_not_found', 'cross_club') then
      return jsonb_build_object('ok', false, 'code', sqlerrm, 'message', 'Availability could not be evaluated.');
    end if;
    raise;
end;
$$;

create or replace function public.get_coach_availability_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor record;
begin
  select * into v_actor from private.coach_availability_require_manager();
  return jsonb_build_object(
    'ok', true,
    'timezone', private.coach_availability_timezone(v_actor.club_id)
  );
exception
  when others then
    if sqlerrm in ('unauthenticated', 'forbidden') then
      return jsonb_build_object('ok', false, 'code', sqlerrm, 'message', 'Availability is not available.');
    end if;
    raise;
end;
$$;

create or replace function public.get_coach_availability(
  p_coach_id uuid,
  p_week_start date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_coach public.coaches%rowtype;
  v_tz text;
  v_week_start date;
  v_week_end date;
  v_start timestamptz;
  v_end timestamptz;
begin
  select * into v_actor from private.coach_availability_require_manager();
  v_coach := private.coach_availability_require_coach(p_coach_id, v_actor.club_id);
  v_tz := private.coach_availability_timezone(v_actor.club_id);
  v_week_start := coalesce(p_week_start, (now() at time zone v_tz)::date);
  v_week_start := v_week_start - ((extract(isodow from v_week_start)::int) - 1);
  v_week_end := v_week_start + 6;
  v_start := (v_week_start::timestamp at time zone v_tz);
  v_end := ((v_week_end + 1)::timestamp at time zone v_tz);

  return jsonb_build_object(
    'ok', true,
    'timezone', v_tz,
    'week_start', v_week_start,
    'week_end', v_week_end,
    'coach_id', v_coach.id,
    'coach_name', btrim(v_coach.first_name || ' ' || v_coach.last_name),
    'schedules', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'effective_start', s.effective_start,
        'effective_end', s.effective_end,
        'superseded_at', s.superseded_at,
        'intervals', coalesce((
          select jsonb_agg(jsonb_build_object(
            'weekday', i.weekday,
            'start_time', i.start_time,
            'end_time', i.end_time
          ) order by i.weekday, i.start_time)
          from public.coach_weekly_availability as i
          where i.schedule_id = s.id
        ), '[]'::jsonb)
      ) order by s.effective_start desc, s.created_at desc)
      from public.coach_weekly_schedules as s
      where s.coach_id = v_coach.id
        and s.club_id = v_actor.club_id
    ), '[]'::jsonb),
    'unavailability', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id,
        'category', u.category,
        'starts_at', u.starts_at,
        'ends_at', u.ends_at,
        'full_day', u.full_day,
        'note', u.note,
        'cancelled_at', u.cancelled_at
      ) order by u.starts_at desc, u.id)
      from public.coach_unavailability as u
      where u.coach_id = v_coach.id
        and u.club_id = v_actor.club_id
        and (
          u.cancelled_at is null
          or (u.starts_at < v_end and u.ends_at > v_start)
        )
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ts.id,
        'session_date', ts.session_date,
        'start_time', ts.start_time,
        'end_time', ts.end_time,
        'status', ts.status,
        'evaluation', private.evaluate_coach_availability(
          v_coach.id,
          v_actor.club_id,
          bounds.starts_at,
          bounds.ends_at,
          ts.id
        )
      ) order by ts.session_date, ts.start_time, ts.id)
      from public.training_sessions as ts
      cross join lateral private.coach_availability_local_bounds(
        ts.session_date, ts.start_time, ts.end_time, v_tz
      ) as bounds
      where ts.club_id = v_actor.club_id
        and ts.status <> 'cancelled'
        and ts.session_date between v_week_start - 1 and v_week_end + 1
        and bounds.starts_at < v_end
        and bounds.ends_at > v_start
        and private.coach_is_effective_for_session(v_coach.id, ts.id)
    ), '[]'::jsonb),
    'substitutions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'session_id', s.training_session_id,
        'original_coach_id', s.original_coach_id,
        'substitute_coach_id', s.substitute_coach_id,
        'status', s.status
      ) order by s.created_at, s.id)
      from public.coach_training_substitutions as s
      join public.training_sessions as ts on ts.id = s.training_session_id
      where s.club_id = v_actor.club_id
        and s.status = 'active'
        and ts.session_date between v_week_start and v_week_end
        and (s.original_coach_id = v_coach.id or s.substitute_coach_id = v_coach.id)
    ), '[]'::jsonb)
  );
exception
  when others then
    if sqlerrm in ('unauthenticated', 'forbidden', 'coach_not_found', 'cross_club') then
      return jsonb_build_object('ok', false, 'code', sqlerrm, 'message', 'Availability could not be loaded.');
    end if;
    raise;
end;
$$;

create or replace function public.list_coach_availability_overview(
  p_week_start date,
  p_coach_id uuid default null,
  p_status text default null,
  p_page integer default 1,
  p_page_size integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_tz text;
  v_week_start date;
  v_week_end date;
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_size integer := least(greatest(coalesce(p_page_size, 50), 1), 100);
  v_total integer;
  v_rows jsonb;
begin
  select * into v_actor from private.coach_availability_require_manager();
  v_tz := private.coach_availability_timezone(v_actor.club_id);
  v_week_start := coalesce(p_week_start, (now() at time zone v_tz)::date);
  v_week_start := v_week_start - ((extract(isodow from v_week_start)::int) - 1);
  v_week_end := v_week_start + 6;

  if (
    select count(*)
    from public.training_sessions as ts
    where ts.club_id = v_actor.club_id
      and ts.status <> 'cancelled'
      and ts.session_date between v_week_start - 1 and v_week_end + 1
  ) > 500 then
    return jsonb_build_object('ok', false, 'code', 'too_many', 'message', 'Narrow the week or coach filter before loading this schedule.');
  end if;

  with coaches as (
    select c.id, btrim(c.first_name || ' ' || c.last_name) as coach_name
    from public.coaches as c
    where c.club_id = v_actor.club_id
      and (p_coach_id is null or c.id = p_coach_id)
  ),
  evaluated as (
    select
      coaches.id,
      coaches.coach_name,
      public.get_coach_availability(coaches.id, v_week_start) as detail
    from coaches
  ),
  ranked as (
    select
      evaluated.id,
      evaluated.coach_name,
      evaluated.detail,
      case
        when exists (
          select 1
          from jsonb_array_elements(coalesce(evaluated.detail -> 'sessions', '[]'::jsonb)) as session
          where session -> 'evaluation' ->> 'status' = 'conflict'
        ) then 'conflict'
        when exists (
          select 1
          from jsonb_array_elements(coalesce(evaluated.detail -> 'sessions', '[]'::jsonb)) as session
          where session -> 'evaluation' ->> 'status' = 'unavailable'
        ) or exists (
          select 1
          from public.coach_unavailability as u
          where u.coach_id = evaluated.id
            and u.cancelled_at is null
            and u.starts_at < ((v_week_end + 1)::timestamp at time zone v_tz)
            and u.ends_at > (v_week_start::timestamp at time zone v_tz)
        ) then 'unavailable'
        when exists (
          select 1
          from jsonb_array_elements(coalesce(evaluated.detail -> 'sessions', '[]'::jsonb)) as session
          where session -> 'evaluation' ->> 'status' = 'not_configured'
        ) or exists (
          select 1
          from generate_series(v_week_start, v_week_end, interval '1 day') as day(value)
          where private.coach_weekly_schedule_for_date(
            evaluated.id, v_actor.club_id, day.value::date
          ) is null
        ) then 'not_configured'
        else 'available'
      end as status
    from evaluated
  ),
  filtered as (
    select * from ranked
    where p_status is null or p_status = '' or p_status = 'all' or ranked.status = p_status
  )
  select count(*) into v_total from filtered;

  with coaches as (
    select c.id, btrim(c.first_name || ' ' || c.last_name) as coach_name
    from public.coaches as c
    where c.club_id = v_actor.club_id
      and (p_coach_id is null or c.id = p_coach_id)
  ),
  evaluated as (
    select
      coaches.id,
      coaches.coach_name,
      public.get_coach_availability(coaches.id, v_week_start) as detail
    from coaches
  ),
  ranked as (
    select
      evaluated.id,
      evaluated.coach_name,
      evaluated.detail,
      case
        when exists (
          select 1
          from jsonb_array_elements(coalesce(evaluated.detail -> 'sessions', '[]'::jsonb)) as session
          where session -> 'evaluation' ->> 'status' = 'conflict'
        ) then 'conflict'
        when exists (
          select 1
          from jsonb_array_elements(coalesce(evaluated.detail -> 'sessions', '[]'::jsonb)) as session
          where session -> 'evaluation' ->> 'status' = 'unavailable'
        ) or exists (
          select 1
          from public.coach_unavailability as u
          where u.coach_id = evaluated.id
            and u.cancelled_at is null
            and u.starts_at < ((v_week_end + 1)::timestamp at time zone v_tz)
            and u.ends_at > (v_week_start::timestamp at time zone v_tz)
        ) then 'unavailable'
        when exists (
          select 1
          from jsonb_array_elements(coalesce(evaluated.detail -> 'sessions', '[]'::jsonb)) as session
          where session -> 'evaluation' ->> 'status' = 'not_configured'
        ) or exists (
          select 1
          from generate_series(v_week_start, v_week_end, interval '1 day') as day(value)
          where private.coach_weekly_schedule_for_date(
            evaluated.id, v_actor.club_id, day.value::date
          ) is null
        ) then 'not_configured'
        else 'available'
      end as status
    from evaluated
  ),
  filtered as (
    select * from ranked
    where p_status is null or p_status = '' or p_status = 'all' or ranked.status = p_status
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'coach_id', page.id,
    'coach_name', page.coach_name,
    'status', page.status,
    'schedules', page.detail -> 'schedules',
    'unavailability', (
      select coalesce(jsonb_agg(item - 'note'), '[]'::jsonb)
      from jsonb_array_elements(coalesce(page.detail -> 'unavailability', '[]'::jsonb)) as item
      where (item ->> 'starts_at')::timestamptz < ((v_week_end + 1)::timestamp at time zone v_tz)
        and (item ->> 'ends_at')::timestamptz > (v_week_start::timestamp at time zone v_tz)
    ),
    'sessions', page.detail -> 'sessions',
    'substitutions', page.detail -> 'substitutions'
  ) order by page.coach_name, page.id), '[]'::jsonb)
  into v_rows
  from (
    select * from filtered
    order by coach_name, id
    offset (v_page - 1) * v_size
    limit v_size
  ) as page;

  return jsonb_build_object(
    'ok', true,
    'timezone', v_tz,
    'week_start', v_week_start,
    'week_end', v_week_end,
    'page', v_page,
    'page_size', v_size,
    'total', v_total,
    'rows', v_rows
  );
exception
  when others then
    if sqlerrm in ('unauthenticated', 'forbidden') then
      return jsonb_build_object('ok', false, 'code', sqlerrm, 'message', 'Availability could not be loaded.');
    end if;
    raise;
end;
$$;

create or replace function public.list_coach_availability_history(
  p_coach_id uuid,
  p_page integer default 1,
  p_page_size integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor record;
  v_coach public.coaches%rowtype;
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_size integer := least(greatest(coalesce(p_page_size, 50), 1), 100);
  v_total integer;
begin
  select * into v_actor from private.coach_availability_require_manager();
  v_coach := private.coach_availability_require_coach(p_coach_id, v_actor.club_id);

  select count(*) into v_total
  from public.coach_availability_audit as a
  where a.coach_id = v_coach.id
    and a.club_id = v_actor.club_id;

  return jsonb_build_object(
    'ok', true,
    'page', v_page,
    'page_size', v_size,
    'total', v_total,
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', page.id,
        'action', page.action,
        'actor_id', page.actor_id,
        'created_at', page.created_at,
        'before_values', page.before_values,
        'after_values', page.after_values
      ) order by page.created_at desc, page.id desc)
      from (
        select a.*
        from public.coach_availability_audit as a
        where a.coach_id = v_coach.id
          and a.club_id = v_actor.club_id
        order by a.created_at desc, a.id desc
        offset (v_page - 1) * v_size
        limit v_size
      ) as page
    ), '[]'::jsonb)
  );
exception
  when others then
    if sqlerrm in ('unauthenticated', 'forbidden', 'coach_not_found', 'cross_club') then
      return jsonb_build_object('ok', false, 'code', sqlerrm, 'message', 'Availability history could not be loaded.');
    end if;
    raise;
end;
$$;

drop function if exists public.assign_training_session_coach(uuid, uuid);

create or replace function public.assign_training_session_coach(
  p_session_id uuid,
  p_profile_id uuid,
  p_availability_ack text default null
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
  v_coach_id uuid;
  v_gate jsonb;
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

  select c.id into v_coach_id
  from public.coaches as c
  where c.profile_id = p_profile_id
    and c.club_id = v_club_id
  limit 1;

  if v_coach_id is not null then
    perform 1 from public.coaches as c where c.id = v_coach_id for share;
  end if;

  v_gate := private.coach_availability_warning_gate(
    v_coach_id, v_club_id, v_session_id, p_availability_ack
  );
  if coalesce((v_gate ->> 'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  insert into public.training_session_coaches (
    session_id, profile_id, club_id, assigned_by_profile_id, assigned_at
  ) values (
    v_session_id, p_profile_id, v_session_club_id, v_uid, v_now
  ) returning id into v_assignment_id;

  if coalesce((v_gate ->> 'acknowledged')::boolean, false) then
    insert into public.coach_availability_audit (
      club_id, coach_id, actor_id, action, before_values, after_values
    ) values (
      v_club_id,
      v_coach_id,
      v_uid,
      'warning_acknowledged',
      null,
      jsonb_build_object(
        'session_id', v_session_id,
        'assignment_id', v_assignment_id,
        'profile_id', p_profile_id,
        'status', v_gate -> 'evaluation' ->> 'status',
        'reasons', v_gate -> 'evaluation' -> 'reasons'
      )
    );
  end if;

  return jsonb_build_object('ok', true, 'assignment_id', v_assignment_id, 'assigned_at', v_now);
end;
$$;

drop function if exists public.assign_training_session_substitute(uuid, uuid, uuid, text);

create or replace function public.assign_training_session_substitute(
  p_session_id uuid,
  p_original_coach_id uuid,
  p_substitute_coach_id uuid,
  p_reason text,
  p_availability_ack text default null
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
  v_gate jsonb;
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
  -- Availability is read after those locks and is not locked for update.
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

  v_gate := private.coach_availability_warning_gate(
    v_substitute.id, v_club, v_session.id, p_availability_ack
  );
  if coalesce((v_gate ->> 'ok')::boolean, false) is not true then
    return v_gate;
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

  if coalesce((v_gate ->> 'acknowledged')::boolean, false) then
    insert into public.coach_availability_audit (
      club_id, coach_id, actor_id, action, before_values, after_values
    ) values (
      v_club,
      v_substitute.id,
      v_uid,
      'warning_acknowledged',
      null,
      jsonb_build_object(
        'session_id', v_session.id,
        'substitution_id', v_row.id,
        'status', v_gate -> 'evaluation' ->> 'status',
        'reasons', v_gate -> 'evaluation' -> 'reasons'
      )
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'substitution_id', v_row.id,
    'message', 'Substitute assigned'
  );
end;
$$;

alter table public.coach_weekly_schedules enable row level security;
alter table public.coach_weekly_availability enable row level security;
alter table public.coach_unavailability enable row level security;
alter table public.coach_availability_audit enable row level security;

drop policy if exists coach_weekly_schedules_select_managers on public.coach_weekly_schedules;
create policy coach_weekly_schedules_select_managers
on public.coach_weekly_schedules
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists coach_weekly_availability_select_managers on public.coach_weekly_availability;
create policy coach_weekly_availability_select_managers
on public.coach_weekly_availability
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists coach_unavailability_select_managers on public.coach_unavailability;
create policy coach_unavailability_select_managers
on public.coach_unavailability
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists coach_availability_audit_select_managers on public.coach_availability_audit;
create policy coach_availability_audit_select_managers
on public.coach_availability_audit
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

revoke all on table public.coach_weekly_schedules from public, anon, authenticated;
revoke all on table public.coach_weekly_availability from public, anon, authenticated;
revoke all on table public.coach_unavailability from public, anon, authenticated;
revoke all on table public.coach_availability_audit from public, anon, authenticated;
grant select on table public.coach_weekly_schedules to authenticated;
grant select on table public.coach_weekly_availability to authenticated;
grant select on table public.coach_unavailability to authenticated;
grant select on table public.coach_availability_audit to authenticated;
grant all on table public.coach_weekly_schedules to service_role;
grant all on table public.coach_weekly_availability to service_role;
grant all on table public.coach_unavailability to service_role;
grant select, insert on table public.coach_availability_audit to service_role;

revoke all on function private.coach_availability_audit_guard() from public, anon, authenticated;
revoke all on function private.coach_availability_require_manager() from public, anon, authenticated;
revoke all on function private.coach_availability_timezone(uuid) from public, anon, authenticated;
revoke all on function private.coach_availability_local_bounds(date, time, time, text) from public, anon, authenticated;
revoke all on function private.coach_is_effective_for_session(uuid, uuid) from public, anon, authenticated;
revoke all on function private.coach_weekly_schedule_for_date(uuid, uuid, date) from public, anon, authenticated;
revoke all on function private.coach_availability_day_covered(uuid, smallint, timestamp, timestamp) from public, anon, authenticated;
revoke all on function private.evaluate_coach_availability(uuid, uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;
revoke all on function private.coach_availability_warning_gate(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function private.coach_availability_require_coach(uuid, uuid) from public, anon, authenticated;

revoke all on function public.save_coach_weekly_availability(uuid, date, date, jsonb) from public, anon;
revoke all on function public.create_coach_unavailability(uuid, text, date, time, date, time, boolean, text) from public, anon;
revoke all on function public.cancel_coach_unavailability(uuid) from public, anon;
revoke all on function public.evaluate_coach_availability(uuid, timestamptz, timestamptz, uuid) from public, anon;
revoke all on function public.preview_training_session_coach_availability(uuid, uuid) from public, anon;
revoke all on function public.preview_training_session_substitute_availability(uuid, uuid) from public, anon;
revoke all on function public.get_coach_availability_context() from public, anon;
revoke all on function public.get_coach_availability(uuid, date) from public, anon;
revoke all on function public.list_coach_availability_overview(date, uuid, text, integer, integer) from public, anon;
revoke all on function public.list_coach_availability_history(uuid, integer, integer) from public, anon;
revoke all on function public.assign_training_session_coach(uuid, uuid, text) from public, anon;
revoke all on function public.assign_training_session_substitute(uuid, uuid, uuid, text, text) from public, anon;

grant execute on function public.save_coach_weekly_availability(uuid, date, date, jsonb) to authenticated, service_role;
grant execute on function public.create_coach_unavailability(uuid, text, date, time, date, time, boolean, text) to authenticated, service_role;
grant execute on function public.cancel_coach_unavailability(uuid) to authenticated, service_role;
grant execute on function public.evaluate_coach_availability(uuid, timestamptz, timestamptz, uuid) to authenticated, service_role;
grant execute on function public.preview_training_session_coach_availability(uuid, uuid) to authenticated, service_role;
grant execute on function public.preview_training_session_substitute_availability(uuid, uuid) to authenticated, service_role;
grant execute on function public.get_coach_availability_context() to authenticated, service_role;
grant execute on function public.get_coach_availability(uuid, date) to authenticated, service_role;
grant execute on function public.list_coach_availability_overview(date, uuid, text, integer, integer) to authenticated, service_role;
grant execute on function public.list_coach_availability_history(uuid, integer, integer) to authenticated, service_role;
grant execute on function public.assign_training_session_coach(uuid, uuid, text) to authenticated, service_role;
grant execute on function public.assign_training_session_substitute(uuid, uuid, uuid, text, text) to authenticated, service_role;

commit;
