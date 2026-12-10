-- Historical FK + Deletion Safety Hardening
-- READ-REVIEW before applying in Supabase SQL Editor.
-- Prerequisite for Training Sessions / Attendance v1.
--
-- Changes only public.schedule foreign-key ON DELETE actions:
--   group_id    CASCADE → RESTRICT
--   location_id CASCADE → RESTRICT
--   coach_id    CASCADE → SET NULL
--
-- Does not create Training Sessions, Session rosters, or Attendance redesign.
-- Does not rewrite Schedule/Group/Location/Member/Attendance rows or IDs.
-- Does not modify RLS or Storage.

begin;

-- ---------------------------------------------------------------------------
-- Pre-flight: refuse orphaned Schedule FK values
-- ---------------------------------------------------------------------------
do $$
declare
  orphan_groups integer;
  orphan_locations integer;
  orphan_coaches integer;
begin
  select count(*)::integer
  into orphan_groups
  from public.schedule as s
  left join public.groups as g on g.id = s.group_id
  where g.id is null;

  if orphan_groups > 0 then
    raise exception
      'historical_fk_deletion_safety: % schedule row(s) have unresolved group_id',
      orphan_groups;
  end if;

  select count(*)::integer
  into orphan_locations
  from public.schedule as s
  left join public.locations as l on l.id = s.location_id
  where l.id is null;

  if orphan_locations > 0 then
    raise exception
      'historical_fk_deletion_safety: % schedule row(s) have unresolved location_id',
      orphan_locations;
  end if;

  select count(*)::integer
  into orphan_coaches
  from public.schedule as s
  left join public.coaches as c on c.id = s.coach_id
  where s.coach_id is not null
    and c.id is null;

  if orphan_coaches > 0 then
    raise exception
      'historical_fk_deletion_safety: % schedule row(s) have unresolved coach_id',
      orphan_coaches;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Helper: drop + recreate one Schedule FK by source column
-- ---------------------------------------------------------------------------
-- confdeltype: a=NO ACTION, r=RESTRICT, c=CASCADE, n=SET NULL, d=SET DEFAULT

do $$
declare
  existing_name text;
  existing_deltype char;
  target_name constant text := 'schedule_group_id_fkey';
begin
  select c.conname, c.confdeltype
  into existing_name, existing_deltype
  from pg_constraint as c
  join lateral unnest(c.conkey) as cols(attnum) on true
  join pg_attribute as a
    on a.attrelid = c.conrelid
   and a.attnum = cols.attnum
  where c.conrelid = 'public.schedule'::regclass
    and c.contype = 'f'
    and a.attname = 'group_id'
  limit 1;

  if existing_name is not null and existing_deltype = 'r' and existing_name = target_name then
    return;
  end if;

  if existing_name is not null then
    execute format(
      'alter table public.schedule drop constraint %I',
      existing_name
    );
  end if;

  alter table public.schedule
    add constraint schedule_group_id_fkey
    foreign key (group_id)
    references public.groups (id)
    on delete restrict;
end $$;

do $$
declare
  existing_name text;
  existing_deltype char;
  target_name constant text := 'schedule_location_id_fkey';
begin
  select c.conname, c.confdeltype
  into existing_name, existing_deltype
  from pg_constraint as c
  join lateral unnest(c.conkey) as cols(attnum) on true
  join pg_attribute as a
    on a.attrelid = c.conrelid
   and a.attnum = cols.attnum
  where c.conrelid = 'public.schedule'::regclass
    and c.contype = 'f'
    and a.attname = 'location_id'
  limit 1;

  if existing_name is not null and existing_deltype = 'r' and existing_name = target_name then
    return;
  end if;

  if existing_name is not null then
    execute format(
      'alter table public.schedule drop constraint %I',
      existing_name
    );
  end if;

  alter table public.schedule
    add constraint schedule_location_id_fkey
    foreign key (location_id)
    references public.locations (id)
    on delete restrict;
end $$;

do $$
declare
  existing_name text;
  existing_deltype char;
  target_name constant text := 'schedule_coach_id_fkey';
begin
  select c.conname, c.confdeltype
  into existing_name, existing_deltype
  from pg_constraint as c
  join lateral unnest(c.conkey) as cols(attnum) on true
  join pg_attribute as a
    on a.attrelid = c.conrelid
   and a.attnum = cols.attnum
  where c.conrelid = 'public.schedule'::regclass
    and c.contype = 'f'
    and a.attname = 'coach_id'
  limit 1;

  if existing_name is not null and existing_deltype = 'n' and existing_name = target_name then
    return;
  end if;

  if existing_name is not null then
    execute format(
      'alter table public.schedule drop constraint %I',
      existing_name
    );
  end if;

  -- Nullable coach_id: Schedule survives removal of a legacy Coach row.
  alter table public.schedule
    add constraint schedule_coach_id_fkey
    foreign key (coach_id)
    references public.coaches (id)
    on delete set null;
end $$;

comment on constraint schedule_group_id_fkey on public.schedule is
  'RESTRICT: Group hard-delete must not cascade-destroy Schedules or future history.';

comment on constraint schedule_location_id_fkey on public.schedule is
  'RESTRICT: Location hard-delete must not cascade-destroy Schedules or future history.';

comment on constraint schedule_coach_id_fkey on public.schedule is
  'SET NULL: optional legacy coach reference; Schedule survives Coach removal.';

commit;
