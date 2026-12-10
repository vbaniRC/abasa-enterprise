-- Training Sessions Foundation v1
-- READ-REVIEW before applying in Supabase SQL Editor.
-- Introduces dated historical occurrences snapped from recurring Schedule templates.
-- Does not create Session roster or Attendance models.
-- Does not rewrite Schedule / Attendance / schedule_acceptance rows.

begin;

create table if not exists public.training_sessions (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  schedule_id uuid null,
  group_id uuid not null,
  location_id uuid not null,
  session_date date not null,
  start_time time without time zone not null,
  end_time time without time zone not null,
  status text not null default 'scheduled',
  notes text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz null,
  constraint training_sessions_end_after_start check (end_time > start_time),
  constraint training_sessions_status_check check (status in ('scheduled', 'cancelled')),
  constraint training_sessions_cancelled_at_consistency check (
    (status = 'cancelled' and cancelled_at is not null)
    or (status = 'scheduled' and cancelled_at is null)
  )
);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'training_sessions_club_id_fkey'
      and conrelid = 'public.training_sessions'::regclass
  ) then
    alter table public.training_sessions
      add constraint training_sessions_club_id_fkey
      foreign key (club_id)
      references public.club (id)
      on delete restrict;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'training_sessions_schedule_id_fkey'
      and conrelid = 'public.training_sessions'::regclass
  ) then
    alter table public.training_sessions
      add constraint training_sessions_schedule_id_fkey
      foreign key (schedule_id)
      references public.schedule (id)
      on delete restrict;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'training_sessions_group_id_fkey'
      and conrelid = 'public.training_sessions'::regclass
  ) then
    alter table public.training_sessions
      add constraint training_sessions_group_id_fkey
      foreign key (group_id)
      references public.groups (id)
      on delete restrict;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'training_sessions_location_id_fkey'
      and conrelid = 'public.training_sessions'::regclass
  ) then
    alter table public.training_sessions
      add constraint training_sessions_location_id_fkey
      foreign key (location_id)
      references public.locations (id)
      on delete restrict;
  end if;
end $$;

create index if not exists idx_training_sessions_club_session_date
  on public.training_sessions (club_id, session_date);

create index if not exists idx_training_sessions_group_session_date
  on public.training_sessions (group_id, session_date);

create unique index if not exists idx_training_sessions_template_date_unique
  on public.training_sessions (club_id, schedule_id, session_date)
  where schedule_id is not null;

comment on table public.training_sessions is
  'Concrete dated training occurrences. Values are snapshotted from Schedule templates and are not rewritten when the template later changes.';

comment on column public.training_sessions.schedule_id is
  'Source recurring Schedule when present. Nullable to allow a future ad-hoc Session path; v1 creates template-backed Sessions only.';

comment on column public.training_sessions.group_id is
  'Group snapshot at Session creation. Later Schedule Group edits do not rewrite this value.';

comment on column public.training_sessions.location_id is
  'Location snapshot at Session creation. Later Schedule Location edits do not rewrite this value.';

comment on column public.training_sessions.status is
  'scheduled | cancelled. Soft cancellation preserves the historical Session row.';

alter table public.training_sessions enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'training_sessions'
      and policyname = 'training_sessions_select_same_club'
  ) then
    create policy "training_sessions_select_same_club"
    on public.training_sessions
    for select
    to authenticated
    using (
      club_id is not null
      and club_id = (select private.current_profile_club_id())
    );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'training_sessions'
      and policyname = 'training_sessions_insert_managers'
  ) then
    create policy "training_sessions_insert_managers"
    on public.training_sessions
    for insert
    to authenticated
    with check (
      (select private.can_manage_member_photos())
      and club_id is not null
      and club_id = (select private.current_profile_club_id())
    );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'training_sessions'
      and policyname = 'training_sessions_update_managers'
  ) then
    create policy "training_sessions_update_managers"
    on public.training_sessions
    for update
    to authenticated
    using (
      (select private.can_manage_member_photos())
      and club_id is not null
      and club_id = (select private.current_profile_club_id())
    )
    with check (
      (select private.can_manage_member_photos())
      and club_id is not null
      and club_id = (select private.current_profile_club_id())
    );
  end if;
end $$;

-- No DELETE policy: historical Sessions are cancelled, not hard-deleted.

grant select, insert, update on table public.training_sessions to authenticated;
grant all on table public.training_sessions to service_role;

commit;
