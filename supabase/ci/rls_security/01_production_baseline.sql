-- CI-only reconstruction of owner-verified PRODUCTION baseline for
-- focused club RLS / GRANT hardening tests.
--
-- Source of truth: owner-verified abasa-sport metadata (not schema.sql).
-- Synthetic data only. Never run against production.
--
-- Confirmed production facts reproduced here:
-- - RLS enabled on priority tables; FORCE RLS off
-- - club policies:
--     "allow create_club for users without club" (PUBLIC INSERT)
--     "club_owner_can_update_logo" (PUBLIC UPDATE, auth.role()='authenticated')
-- - parents/payments/groups/members/members_* : RLS on, zero policies
-- - profiles: scoped own/admin/superadmin policies (minimal helpers)
-- - create_club(text) SECURITY DEFINER, EXECUTE for anon+authenticated
-- - broad table GRANTs including TRUNCATE/REFERENCES/TRIGGER

begin;

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;

-- ---------------------------------------------------------------------------
-- Tables (minimal production-shaped)
-- ---------------------------------------------------------------------------
create table if not exists public.club (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text,
  country text,
  created_at timestamptz default now(),
  club_type text default 'amateur',
  membership_type text,
  rental_type text,
  category text,
  mbs text,
  oib text,
  iban text,
  banka text,
  adresa_sjedista text,
  logo_url text,
  pecat_url text,
  potpis_predsjednika_url text,
  potpis_tajnika_url text,
  sluzbeni_email text,
  sluzbeni_telefon text
);

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  email text,
  role text not null default 'parent',
  club_id uuid references public.club (id) on delete set null,
  is_owner boolean default false,
  created_at timestamptz default now()
);

create table if not exists public.parents (
  id bigserial primary key,
  first_name text,
  last_name text,
  created_at timestamptz default now()
);

create table if not exists public.payments (
  id bigserial primary key,
  amount numeric,
  year int,
  month int,
  status text,
  created_at timestamptz default now()
);

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  club_id uuid references public.club (id) on delete cascade,
  created_at timestamptz default now()
);

create table if not exists public.members (
  id bigserial primary key,
  first_name text,
  last_name text,
  club_id uuid references public.club (id) on delete cascade,
  created_at timestamptz default now()
);

create table if not exists public.members_parents (
  member_id bigint not null references public.members (id) on delete cascade,
  parent_id bigint not null references public.parents (id) on delete cascade,
  relation text default 'parent',
  primary key (member_id, parent_id)
);

create table if not exists public.members_groups (
  member_id bigint not null references public.members (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  primary key (member_id, group_id)
);

-- ---------------------------------------------------------------------------
-- Private helpers used by profiles policies (production-shaped)
-- ---------------------------------------------------------------------------
create or replace function private.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid();
$$;

create or replace function private.current_profile_club_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.club_id from public.profiles as p where p.id = auth.uid();
$$;

create or replace function private.current_profile_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles as p where p.id = auth.uid();
$$;

create or replace function private.is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select private.current_profile_role()) = 'superadmin', false);
$$;

create or replace function private.is_club_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select private.current_profile_role()) = 'admin', false);
$$;

-- ---------------------------------------------------------------------------
-- Pre-hardening create_club (production-shaped; broad EXECUTE)
-- ---------------------------------------------------------------------------
create or replace function public.create_club(club_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_club_id uuid;
begin
  insert into public.club (name)
  values (club_name)
  returning id into new_club_id;

  update public.profiles
  set club_id = new_club_id,
      is_owner = true
  where id = auth.uid();

  return new_club_id;
end;
$$;

revoke all on function public.create_club(text) from public;
grant execute on function public.create_club(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- RLS enable (FORCE off)
-- ---------------------------------------------------------------------------
alter table public.club enable row level security;
alter table public.profiles enable row level security;
alter table public.parents enable row level security;
alter table public.payments enable row level security;
alter table public.groups enable row level security;
alter table public.members enable row level security;
alter table public.members_parents enable row level security;
alter table public.members_groups enable row level security;

alter table public.club no force row level security;
alter table public.profiles no force row level security;
alter table public.parents no force row level security;
alter table public.payments no force row level security;
alter table public.groups no force row level security;
alter table public.members no force row level security;
alter table public.members_parents no force row level security;
alter table public.members_groups no force row level security;

-- ---------------------------------------------------------------------------
-- Club policies (exact production names / predicates)
-- ---------------------------------------------------------------------------
drop policy if exists "allow create_club for users without club" on public.club;
create policy "allow create_club for users without club"
on public.club
for insert
to public
with check (
  coalesce(
    (select p.role = 'superadmin' from public.profiles as p where p.id = auth.uid()),
    false
  )
  or coalesce(
    (select p.club_id is null from public.profiles as p where p.id = auth.uid()),
    true
  )
);

drop policy if exists "club_owner_can_update_logo" on public.club;
create policy "club_owner_can_update_logo"
on public.club
for update
to public
using (auth.role() = 'authenticated')
with check (auth.role() = 'authenticated');

-- ---------------------------------------------------------------------------
-- Profiles policies (production-shaped subset)
-- ---------------------------------------------------------------------------
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
on public.profiles for select to authenticated
using (id = (select private.current_profile_id()));

drop policy if exists "profiles_select_admin_same_club" on public.profiles;
create policy "profiles_select_admin_same_club"
on public.profiles for select to authenticated
using (
  (select private.is_club_admin())
  and club_id is not null
  and club_id = (select private.current_profile_club_id())
);

drop policy if exists "profiles_select_superadmin" on public.profiles;
create policy "profiles_select_superadmin"
on public.profiles for select to authenticated
using ((select private.is_superadmin()));

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
on public.profiles for insert to authenticated
with check (id = (select private.current_profile_id()));

drop policy if exists "profiles_insert_superadmin" on public.profiles;
create policy "profiles_insert_superadmin"
on public.profiles for insert to authenticated
with check ((select private.is_superadmin()));

drop policy if exists "profiles_update_admin_same_club_non_owners" on public.profiles;
create policy "profiles_update_admin_same_club_non_owners"
on public.profiles for update to authenticated
using (
  (select private.is_club_admin())
  and club_id is not null
  and club_id = (select private.current_profile_club_id())
  and coalesce(is_owner, false) = false
)
with check (
  (select private.is_club_admin())
  and club_id is not null
  and club_id = (select private.current_profile_club_id())
  and coalesce(is_owner, false) = false
);

drop policy if exists "profiles_update_superadmin" on public.profiles;
create policy "profiles_update_superadmin"
on public.profiles for update to authenticated
using ((select private.is_superadmin()))
with check ((select private.is_superadmin()));

drop policy if exists "profiles_delete_superadmin" on public.profiles;
create policy "profiles_delete_superadmin"
on public.profiles for delete to authenticated
using ((select private.is_superadmin()));

-- parents/payments/groups/members/members_* : intentionally ZERO policies

-- ---------------------------------------------------------------------------
-- Broad GRANTs matching production overprivilege surface
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete, truncate, references, trigger
  on table public.club to anon, authenticated;
grant select, insert, update, delete, truncate, references, trigger
  on table public.profiles to anon, authenticated;
grant select, insert, update, delete, truncate, references, trigger
  on table public.parents to anon, authenticated;
grant select, insert, update, delete, truncate, references, trigger
  on table public.payments to anon, authenticated;
grant select, insert, update, delete, truncate, references, trigger
  on table public.groups to anon, authenticated;
grant select, insert, update, delete, truncate, references, trigger
  on table public.members to anon, authenticated;
grant select, insert, update, delete, truncate, references, trigger
  on table public.members_parents to anon, authenticated;
grant select, insert, update, delete, truncate, references, trigger
  on table public.members_groups to anon, authenticated;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- ---------------------------------------------------------------------------
-- Synthetic auth users + clubs (fixed UUIDs for tests)
-- ---------------------------------------------------------------------------
create or replace function private.ci_upsert_auth_user(p_id uuid, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into auth.users (
    instance_id,
    id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at
  )
  values (
    '00000000-0000-0000-0000-000000000000',
    p_id,
    'authenticated',
    'authenticated',
    p_email,
    extensions.crypt('ci-only-password', extensions.gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  )
  on conflict (id) do update
    set email = excluded.email;

  delete from auth.identities where user_id = p_id;
  insert into auth.identities (
    id,
    user_id,
    identity_data,
    provider,
    provider_id,
    last_sign_in_at,
    created_at,
    updated_at
  )
  values (
    p_id,
    p_id,
    jsonb_build_object('sub', p_id::text, 'email', p_email),
    'email',
    p_id::text,
    now(),
    now(),
    now()
  );
end;
$$;

select private.ci_upsert_auth_user('11111111-1111-1111-1111-111111111101', 'parent-noclub@ci.abasa.test');
select private.ci_upsert_auth_user('11111111-1111-1111-1111-111111111102', 'parent-club@ci.abasa.test');
select private.ci_upsert_auth_user('11111111-1111-1111-1111-111111111103', 'coach@ci.abasa.test');
select private.ci_upsert_auth_user('11111111-1111-1111-1111-111111111104', 'admin@ci.abasa.test');
select private.ci_upsert_auth_user('11111111-1111-1111-1111-111111111105', 'owner@ci.abasa.test');
select private.ci_upsert_auth_user('11111111-1111-1111-1111-111111111106', 'superadmin@ci.abasa.test');

insert into public.club (id, name)
values
  ('22222222-2222-2222-2222-222222222201', 'CI Club Alpha'),
  ('22222222-2222-2222-2222-222222222202', 'CI Club Beta')
on conflict (id) do update set name = excluded.name;

insert into public.profiles (id, email, role, club_id, is_owner)
values
  ('11111111-1111-1111-1111-111111111101', 'parent-noclub@ci.abasa.test', 'parent', null, false),
  ('11111111-1111-1111-1111-111111111102', 'parent-club@ci.abasa.test', 'parent', '22222222-2222-2222-2222-222222222201', false),
  ('11111111-1111-1111-1111-111111111103', 'coach@ci.abasa.test', 'coach', '22222222-2222-2222-2222-222222222201', false),
  ('11111111-1111-1111-1111-111111111104', 'admin@ci.abasa.test', 'admin', '22222222-2222-2222-2222-222222222201', false),
  ('11111111-1111-1111-1111-111111111105', 'owner@ci.abasa.test', 'owner', '22222222-2222-2222-2222-222222222201', true),
  ('11111111-1111-1111-1111-111111111106', 'superadmin@ci.abasa.test', 'superadmin', null, false)
on conflict (id) do update
  set email = excluded.email,
      role = excluded.role,
      club_id = excluded.club_id,
      is_owner = excluded.is_owner;

commit;
