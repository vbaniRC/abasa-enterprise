-- Isolated C4a work-hours schema. Local disposable database only.
-- Does not use production credentials or production records.

create extension if not exists pgcrypto;
create schema if not exists private;
create schema if not exists auth;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
end
$$;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema private to authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create table if not exists public.club (
  id uuid primary key,
  name text not null
);

create table if not exists public.profiles (
  id uuid primary key,
  full_name text,
  role text not null default 'parent',
  club_id uuid references public.club(id),
  is_owner boolean default false,
  coach_access boolean not null default false
);

create table if not exists public.coaches (
  id uuid primary key,
  club_id uuid not null references public.club(id),
  first_name text not null,
  last_name text not null,
  profile_id uuid references public.profiles(id),
  active boolean not null default true
);

create table if not exists public.training_sessions (
  id uuid primary key,
  club_id uuid not null references public.club(id),
  session_date date not null,
  start_time time not null,
  end_time time not null,
  status text not null default 'scheduled'
);

create table if not exists public.training_session_coaches (
  id uuid primary key,
  club_id uuid not null,
  session_id uuid not null references public.training_sessions(id),
  profile_id uuid not null references public.profiles(id),
  revoked_at timestamptz
);

create table if not exists public.training_session_attendance (
  session_id uuid not null references public.training_sessions(id),
  member_id bigint not null,
  club_id uuid not null references public.club(id),
  status text not null,
  recorded_by_profile_id uuid references public.profiles(id),
  recorded_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (session_id, member_id)
);

create table if not exists public.club_financial_settings (
  club_id uuid primary key references public.club(id),
  timezone text not null default 'UTC'
);

alter table public.profiles enable row level security;
alter table public.coaches enable row level security;
alter table public.training_sessions enable row level security;
alter table public.training_session_coaches enable row level security;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own
  on public.profiles
  for select
  to authenticated
  using (id = auth.uid());

drop policy if exists coaches_select_managers_same_club on public.coaches;
create policy coaches_select_managers_same_club
  on public.coaches
  for select
  to authenticated
  using (
    club_id = (select p.club_id from public.profiles as p where p.id = auth.uid())
    and exists (
      select 1
      from public.profiles as p
      where p.id = auth.uid()
        and (
          coalesce(p.is_owner, false)
          or p.role in ('owner', 'admin', 'superadmin')
        )
    )
  );

grant select on table public.profiles to authenticated;
grant select on table public.coaches to authenticated;
grant select on table public.training_sessions to authenticated;
grant select on table public.training_session_coaches to authenticated;
grant select on table public.club to authenticated;
revoke all on table public.club_financial_settings from authenticated, anon;
grant all on table public.profiles to service_role;
grant all on table public.coaches to service_role;
grant all on table public.training_sessions to service_role;
grant all on table public.training_session_coaches to service_role;
grant all on table public.club to service_role;
grant all on table public.club_financial_settings to service_role;

insert into public.club (id, name) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Club A'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Club B')
on conflict (id) do nothing;

insert into public.club_financial_settings (club_id, timezone) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Europe/Zagreb'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Europe/Zagreb')
on conflict (club_id) do nothing;

insert into public.profiles (id, full_name, role, club_id, is_owner, coach_access) values
  ('00000000-0000-4000-8000-000000000001', 'Owner A', 'owner', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true, false),
  ('00000000-0000-4000-8000-000000000002', 'Admin A', 'admin', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false, false),
  ('00000000-0000-4000-8000-000000000003', 'Coach A', 'coach', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false, true),
  ('00000000-0000-4000-8000-000000000004', 'Coach B', 'coach', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false, true),
  ('00000000-0000-4000-8000-000000000005', 'Member A', 'member', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false, false),
  ('00000000-0000-4000-8000-000000000006', 'Owner Coach A', 'owner', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true, true),
  ('00000000-0000-4000-8000-000000000007', 'Admin B', 'admin', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', false, false),
  ('00000000-0000-4000-8000-000000000008', 'Coach Club B', 'coach', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', false, true)
on conflict (id) do nothing;

insert into public.coaches (id, club_id, first_name, last_name, profile_id) values
  ('10000000-0000-4000-8000-000000000003', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Ana', 'Coach', '00000000-0000-4000-8000-000000000003'),
  ('10000000-0000-4000-8000-000000000004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Boris', 'Coach', '00000000-0000-4000-8000-000000000004'),
  ('10000000-0000-4000-8000-000000000006', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Owner', 'Coach', '00000000-0000-4000-8000-000000000006'),
  ('10000000-0000-4000-8000-000000000008', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'ClubB', 'Coach', '00000000-0000-4000-8000-000000000008')
on conflict (id) do nothing;

insert into public.training_sessions (id, club_id, session_date, start_time, end_time, status) values
  ('20000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-20', '18:00', '19:30', 'scheduled'),
  ('20000000-0000-4000-8000-000000000002', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '2026-12-20', '18:00', '19:30', 'scheduled')
on conflict (id) do nothing;

insert into public.training_session_coaches (id, club_id, session_id, profile_id, revoked_at) values
  ('30000000-0000-4000-8000-000000000003', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', null),
  ('30000000-0000-4000-8000-000000000004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004', null),
  ('30000000-0000-4000-8000-000000000006', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000006', null),
  ('30000000-0000-4000-8000-000000000008', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000008', null)
on conflict (id) do nothing;
