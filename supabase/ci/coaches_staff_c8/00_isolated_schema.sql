-- Isolated C8 terminology schema. Local disposable database only.

create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role;
  end if;
end;
$$;

create schema if not exists auth;
create schema if not exists private;

create table if not exists auth.users (
  id uuid primary key
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

create table if not exists public.club (
  id uuid primary key,
  name text not null
);

create table if not exists public.profiles (
  id uuid primary key,
  club_id uuid references public.club(id),
  role text not null,
  is_owner boolean not null default false,
  coach_access boolean not null default false
);

create or replace function private.current_profile_club_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.club_id
  from public.profiles as p
  where p.id = auth.uid();
$$;

create or replace function private.can_manage_club()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select coalesce(p.is_owner, false)
        or p.role in ('owner', 'admin', 'superadmin')
      from public.profiles as p
      where p.id = auth.uid()
    ),
    false
  );
$$;

grant usage on schema private to authenticated, service_role;
grant execute on function private.current_profile_club_id() to authenticated, service_role;
grant execute on function private.can_manage_club() to authenticated, service_role;
