-- Session Roster Foundation v1 + Member deletion safety prerequisites
-- READ-REVIEW before applying in Supabase SQL Editor.
-- Freezes eligible Members for one Training Session via explicit Prepare roster.
-- Does not create Attendance models or backfill existing Sessions.

begin;

-- ---------------------------------------------------------------------------
-- Generic manager helper (same semantics as can_manage_member_photos)
-- ---------------------------------------------------------------------------

create or replace function private.can_manage_club()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select private.current_profile_is_owner())
    or (select private.current_profile_role()) in ('owner', 'admin', 'superadmin'),
    false
  );
$$;

revoke all on function private.can_manage_club() from public;
grant execute on function private.can_manage_club() to authenticated;
grant execute on function private.can_manage_club() to service_role;

-- ---------------------------------------------------------------------------
-- training_sessions.roster_prepared_at
-- ---------------------------------------------------------------------------

alter table public.training_sessions
  add column if not exists roster_prepared_at timestamptz null;

comment on column public.training_sessions.roster_prepared_at is
  'NULL = roster not prepared. NOT NULL = roster frozen (including zero-member prepared state).';

-- ---------------------------------------------------------------------------
-- training_session_members
-- ---------------------------------------------------------------------------

create table if not exists public.training_session_members (
  session_id uuid not null,
  member_id bigint not null,
  club_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (session_id, member_id)
);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'training_session_members_session_id_fkey'
      and conrelid = 'public.training_session_members'::regclass
  ) then
    alter table public.training_session_members
      add constraint training_session_members_session_id_fkey
      foreign key (session_id)
      references public.training_sessions (id)
      on delete restrict;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'training_session_members_member_id_fkey'
      and conrelid = 'public.training_session_members'::regclass
  ) then
    alter table public.training_session_members
      add constraint training_session_members_member_id_fkey
      foreign key (member_id)
      references public.members (id)
      on delete restrict;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'training_session_members_club_id_fkey'
      and conrelid = 'public.training_session_members'::regclass
  ) then
    alter table public.training_session_members
      add constraint training_session_members_club_id_fkey
      foreign key (club_id)
      references public.club (id)
      on delete restrict;
  end if;
end $$;

create index if not exists idx_training_session_members_member_id
  on public.training_session_members (member_id);

create index if not exists idx_training_session_members_club_session
  on public.training_session_members (club_id, session_id);

comment on table public.training_session_members is
  'Frozen historical eligibility roster for one Training Session. Immutable after preparation.';

-- ---------------------------------------------------------------------------
-- Roster RLS: same-club SELECT; no UPDATE/DELETE; no direct INSERT (RPC only)
-- ---------------------------------------------------------------------------

alter table public.training_session_members enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'training_session_members'
      and policyname = 'training_session_members_select_same_club'
  ) then
    create policy "training_session_members_select_same_club"
    on public.training_session_members
    for select
    to authenticated
    using (
      club_id is not null
      and club_id = (select private.current_profile_club_id())
    );
  end if;
end $$;

-- No INSERT/UPDATE/DELETE policies: preparation is atomic RPC; roster is immutable.

grant select on table public.training_session_members to authenticated;
grant all on table public.training_session_members to service_role;

-- ---------------------------------------------------------------------------
-- Training Session policy hardening: can_manage_club + same-club FK defence
-- ---------------------------------------------------------------------------

drop policy if exists "training_sessions_insert_managers" on public.training_sessions;
drop policy if exists "training_sessions_update_managers" on public.training_sessions;

create policy "training_sessions_insert_managers"
on public.training_sessions
for insert
to authenticated
with check (
  (select private.can_manage_club())
  and club_id is not null
  and club_id = (select private.current_profile_club_id())
  and exists (
    select 1
    from public.groups as g
    where g.id = group_id
      and g.club_id = club_id
  )
  and exists (
    select 1
    from public.locations as l
    where l.id = location_id
      and l.club_id = club_id
  )
  and (
    schedule_id is null
    or exists (
      select 1
      from public.schedule as s
      where s.id = schedule_id
        and s.club_id = club_id
    )
  )
);

create policy "training_sessions_update_managers"
on public.training_sessions
for update
to authenticated
using (
  (select private.can_manage_club())
  and club_id is not null
  and club_id = (select private.current_profile_club_id())
)
with check (
  (select private.can_manage_club())
  and club_id is not null
  and club_id = (select private.current_profile_club_id())
  and exists (
    select 1
    from public.groups as g
    where g.id = group_id
      and g.club_id = club_id
  )
  and exists (
    select 1
    from public.locations as l
    where l.id = location_id
      and l.club_id = club_id
  )
  and (
    schedule_id is null
    or exists (
      select 1
      from public.schedule as s
      where s.id = schedule_id
        and s.club_id = club_id
    )
  )
);

-- ---------------------------------------------------------------------------
-- Atomic Prepare roster RPC
-- ---------------------------------------------------------------------------

create or replace function public.prepare_training_session_roster(p_session_id uuid)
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
  v_group_id uuid;
  v_status text;
  v_prepared_at timestamptz;
  v_now timestamptz := now();
  v_count integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'unauthenticated',
      'message', 'Authentication required.'
    );
  end if;

  if not coalesce((select private.can_manage_club()), false) then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'You do not have permission to prepare training session rosters.'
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

  if p_session_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_session',
      'message', 'Invalid training session.'
    );
  end if;

  select
    ts.id,
    ts.club_id,
    ts.group_id,
    ts.status,
    ts.roster_prepared_at
  into
    v_session_id,
    v_session_club_id,
    v_group_id,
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

  if v_status = 'cancelled' then
    return jsonb_build_object(
      'ok', false,
      'code', 'cancelled',
      'message', 'A roster cannot be prepared for a cancelled training session.'
    );
  end if;

  if v_prepared_at is not null then
    return jsonb_build_object(
      'ok', false,
      'code', 'already_prepared',
      'message', 'This training session roster has already been prepared.'
    );
  end if;

  insert into public.training_session_members (
    session_id,
    member_id,
    club_id,
    created_at
  )
  select distinct
    v_session_id,
    m.id,
    v_session_club_id,
    v_now
  from public.members_groups as mg
  inner join public.members as m
    on m.id = mg.member_id
  where mg.group_id = v_group_id
    and m.club_id = v_session_club_id
    and m.active = true
  on conflict do nothing;

  get diagnostics v_count = row_count;

  update public.training_sessions as ts
  set
    roster_prepared_at = v_now,
    updated_at = v_now
  where ts.id = v_session_id
    and ts.club_id = v_club_id
    and ts.roster_prepared_at is null;

  -- FOR UPDATE should make this unreachable; raise to roll back any inserts.
  if not found then
    raise exception 'already_prepared'
      using errcode = 'P0001',
            hint = 'This training session roster has already been prepared.';
  end if;

  return jsonb_build_object(
    'ok', true,
    'roster_count', v_count,
    'prepared_at', v_now
  );
end;
$$;

revoke all on function public.prepare_training_session_roster(uuid) from public;
grant execute on function public.prepare_training_session_roster(uuid) to authenticated;
grant execute on function public.prepare_training_session_roster(uuid) to service_role;

comment on function public.prepare_training_session_roster(uuid) is
  'Atomically freezes active same-club Group Members into training_session_members and sets roster_prepared_at.';

commit;
