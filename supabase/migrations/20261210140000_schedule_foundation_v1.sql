-- Schedule Foundation v1
-- READ-REVIEW before applying in Supabase SQL Editor.
-- Evolves existing public.schedule; does not recreate the table or rewrite IDs.
-- Does not modify Attendance, schedule_acceptance, RLS, or Storage.
-- Schedule times are club-local wall-clock values (no timezone conversion).

-- A. club_id (nullable first, then backfill, then NOT NULL + FK)
alter table public.schedule
  add column if not exists club_id uuid;

update public.schedule as s
set club_id = g.club_id
from public.groups as g
where s.group_id = g.id
  and s.club_id is null;

do $$
declare
  unresolved_count integer;
begin
  select count(*)::integer
  into unresolved_count
  from public.schedule
  where club_id is null;

  if unresolved_count > 0 then
    raise exception
      'schedule_foundation_v1: % schedule row(s) could not resolve club_id via groups',
      unresolved_count;
  end if;
end $$;

alter table public.schedule
  alter column club_id set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'schedule_club_id_fkey'
      and conrelid = 'public.schedule'::regclass
  ) then
    -- RESTRICT: prefer preserving Schedule history over cascading Club deletes.
    alter table public.schedule
      add constraint schedule_club_id_fkey
      foreign key (club_id)
      references public.club (id)
      on delete restrict;
  end if;
end $$;

-- B. coach_id nullable (coach assignment workflow is not ready)
alter table public.schedule
  alter column coach_id drop not null;

-- C. active soft-status
alter table public.schedule
  add column if not exists active boolean not null default true;

-- D. notes
alter table public.schedule
  add column if not exists notes text null;

-- F. weekday 1–7 (Monday–Sunday)
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'schedule_weekday_range'
      and conrelid = 'public.schedule'::regclass
  ) then
    alter table public.schedule
      add constraint schedule_weekday_range
      check (weekday between 1 and 7);
  end if;
end $$;

-- G. end_time strictly after start_time (no midnight-crossing in v1)
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'schedule_end_after_start'
      and conrelid = 'public.schedule'::regclass
  ) then
    alter table public.schedule
      add constraint schedule_end_after_start
      check (end_time > start_time);
  end if;
end $$;

-- H. club-scoped list index (matches active-first, weekday, start_time ordering)
create index if not exists idx_schedule_club_active_weekday_start
  on public.schedule (club_id, active, weekday, start_time);

-- I. exact active duplicate protection
-- Different Groups at the same Location/weekday/time remain valid.
create unique index if not exists idx_schedule_active_exact_duplicate
  on public.schedule (
    club_id,
    group_id,
    location_id,
    weekday,
    start_time,
    end_time
  )
  where active = true;

comment on column public.schedule.club_id is
  'Owning Club derived from the Schedule Group. Required for club-scoped reads/writes.';

comment on column public.schedule.coach_id is
  'Optional legacy coach reference. Schedule Foundation v1 creates rows with coach_id null; coach UX is not ready.';

comment on column public.schedule.active is
  'Soft-active flag. Deactivated Schedules remain stored for history and may be reactivated.';

comment on column public.schedule.notes is
  'Optional free-text notes for the recurring weekly Schedule template.';

comment on column public.schedule.weekday is
  'ISO-like weekday: 1=Monday … 7=Sunday.';

comment on column public.schedule.start_time is
  'Club-local wall-clock start time for the recurring weekly template.';

comment on column public.schedule.end_time is
  'Club-local wall-clock end time. Must be strictly after start_time; midnight crossing unsupported in v1.';
