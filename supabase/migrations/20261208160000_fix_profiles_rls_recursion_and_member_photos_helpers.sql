-- Corrective follow-up for profiles RLS recursion (42P17) that breaks Member Photos Storage INSERT.
--
-- IMPORTANT:
-- This migration is NOT applied by the agent. Apply and verify manually in Supabase.
-- Do not rewrite 20261208140000_member_photos_storage_policies.sql (already applied).
--
-- Root cause:
-- Member Photos Storage policies SELECT from public.profiles. Live profiles policies
-- themselves subquery public.profiles (role/club_id), which re-enters profiles RLS and
-- raises SQLSTATE 42P17 (infinite recursion).
--
-- Fix:
-- private SECURITY DEFINER helpers (search_path locked) read profiles/members without
-- re-entering RLS. Profiles and Member Photos policies call those helpers only.
--
-- Confirmed production facts used by this migration:
-- - public.profiles: RLS on, FORCE RLS off
-- - public.members: RLS on, FORCE RLS off, ZERO policies (left unchanged here)
-- - Live "user can view and update own profile" is SELECT-only; no own-profile UPDATE is added
--
-- Intentional behaviour change vs live "superadmin can do everything" (FOR ALL):
-- That policy's USING was (auth.uid() = id OR role = 'superadmin'), so the
-- auth.uid() = id branch could also permit ordinary users to UPDATE/DELETE their
-- own profile row. This corrective migration does NOT preserve own-row UPDATE or
-- DELETE. Own UPDATE/DELETE should only be added later as a separately reviewed
-- product rule. Superadmin "everything" is preserved via explicit SELECT/INSERT/
-- UPDATE/DELETE policies (including profiles_insert_superadmin).

begin;

create schema if not exists private;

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
  select p.club_id
  from public.profiles as p
  where p.id = auth.uid();
$$;

create or replace function private.current_profile_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles as p
  where p.id = auth.uid();
$$;

create or replace function private.current_profile_is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p.is_owner, false)
  from public.profiles as p
  where p.id = auth.uid();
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

create or replace function private.can_manage_member_photos()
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

create or replace function private.member_belongs_to_current_club(p_member_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.members as m
    where m.id = p_member_id
      and m.club_id is not null
      and m.club_id = (select private.current_profile_club_id())
  );
$$;

revoke all on function private.current_profile_id() from public;
revoke all on function private.current_profile_club_id() from public;
revoke all on function private.current_profile_role() from public;
revoke all on function private.current_profile_is_owner() from public;
revoke all on function private.is_superadmin() from public;
revoke all on function private.is_club_admin() from public;
revoke all on function private.can_manage_member_photos() from public;
revoke all on function private.member_belongs_to_current_club(bigint) from public;

grant usage on schema private to authenticated;

grant execute on function private.current_profile_id() to authenticated;
grant execute on function private.current_profile_club_id() to authenticated;
grant execute on function private.current_profile_role() to authenticated;
grant execute on function private.current_profile_is_owner() to authenticated;
grant execute on function private.is_superadmin() to authenticated;
grant execute on function private.is_club_admin() to authenticated;
grant execute on function private.can_manage_member_photos() to authenticated;
grant execute on function private.member_belongs_to_current_club(bigint) to authenticated;

-- Drop live recursive profiles policies (exact production names).
drop policy if exists "admin can update profiles in own club" on public.profiles;
drop policy if exists "admin can view profiles in own club" on public.profiles;
drop policy if exists "allow inserts for authenticated users" on public.profiles;
drop policy if exists "superadmin can do everything" on public.profiles;
drop policy if exists "user can view and update own profile" on public.profiles;

-- Drop repo baseline permissive profiles policies if present.
drop policy if exists "authenticated read profiles" on public.profiles;
drop policy if exists "authenticated write profiles" on public.profiles;

-- Drop helper-backed names if re-applying this migration.
drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_select_admin_same_club" on public.profiles;
drop policy if exists "profiles_select_superadmin" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_insert_superadmin" on public.profiles;
drop policy if exists "profiles_update_admin_same_club_non_owners" on public.profiles;
drop policy if exists "profiles_update_superadmin" on public.profiles;
drop policy if exists "profiles_delete_superadmin" on public.profiles;

create policy "profiles_select_own"
on public.profiles
for select
to authenticated
using (id = (select private.current_profile_id()));

create policy "profiles_select_admin_same_club"
on public.profiles
for select
to authenticated
using (
  (select private.is_club_admin())
  and club_id is not null
  and club_id = (select private.current_profile_club_id())
);

create policy "profiles_select_superadmin"
on public.profiles
for select
to authenticated
using ((select private.is_superadmin()));

create policy "profiles_insert_own"
on public.profiles
for insert
to authenticated
with check (id = (select private.current_profile_id()));

create policy "profiles_insert_superadmin"
on public.profiles
for insert
to authenticated
with check ((select private.is_superadmin()));

-- Preserves live admin UPDATE intent: same club, role admin, target is_owner = false.
-- No own-profile UPDATE/DELETE policies (not confirmed product requirements).
create policy "profiles_update_admin_same_club_non_owners"
on public.profiles
for update
to authenticated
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

create policy "profiles_update_superadmin"
on public.profiles
for update
to authenticated
using ((select private.is_superadmin()))
with check ((select private.is_superadmin()));

create policy "profiles_delete_superadmin"
on public.profiles
for delete
to authenticated
using ((select private.is_superadmin()));

-- Rebuild Member Photos Storage policies to use non-recursive helpers.
drop policy if exists "member_photos_select_club_scoped" on storage.objects;
drop policy if exists "member_photos_insert_club_scoped" on storage.objects;
drop policy if exists "member_photos_delete_club_managers" on storage.objects;
drop policy if exists "member_photos_update_club_managers" on storage.objects;

create policy "member_photos_select_club_scoped"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'member-photos'
  and (storage.foldername(name))[1] = (select private.current_profile_club_id())::text
);

create policy "member_photos_insert_club_scoped"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'member-photos'
  and (storage.foldername(name))[1] = (select private.current_profile_club_id())::text
  and (select private.can_manage_member_photos())
  and (select private.member_belongs_to_current_club(
    nullif((storage.foldername(name))[2], '')::bigint
  ))
);

-- DELETE: club folder + manager role only; members row may already be gone.
create policy "member_photos_delete_club_managers"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'member-photos'
  and (storage.foldername(name))[1] = (select private.current_profile_club_id())::text
  and (select private.can_manage_member_photos())
);

commit;
