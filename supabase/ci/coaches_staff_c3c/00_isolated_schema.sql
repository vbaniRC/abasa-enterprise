-- Isolated C3c login-role schema. Local disposable database only.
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

create table if not exists public.members (
  id bigint primary key,
  club_id uuid not null references public.club(id),
  first_name text not null,
  last_name text not null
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
  member_id bigint references public.members(id),
  profile_id uuid references public.profiles(id)
);

create table if not exists public.training_session_coaches (
  id uuid primary key,
  club_id uuid not null,
  profile_id uuid not null references public.profiles(id),
  revoked_at timestamptz
);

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

grant select, insert, update, delete on table public.profiles to authenticated;
grant select on table public.coaches to authenticated;
grant select on table public.members to authenticated;
grant select on table public.training_session_coaches to authenticated;
grant all on table public.profiles to service_role;
grant all on table public.coaches to service_role;
