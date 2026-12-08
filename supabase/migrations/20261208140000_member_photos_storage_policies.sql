-- Member photos Storage policies for private bucket `member-photos`.
--
-- IMPORTANT:
-- This migration is NOT applied by the agent. Apply and verify manually in Supabase.
--
-- Manual policy names currently observed in the project (generated suffixes):
--   "Authenticated users can view member photos n2mp78_0"
--   "Authenticated users can upload member photos n2mp78_0"
--
-- Those exact names are dropped below so the migration can replace them with
-- stable names. If the Dashboard regenerated different suffixes before you apply
-- this file, update the DROP POLICY statements to match the live names first.
--
-- Desired end state:
--   SELECT : authenticated user, same club folder
--   INSERT : owner/admin/superadmin/is_owner, same club folder, member exists in same club
--   DELETE : owner/admin/superadmin/is_owner, same club folder, no member-existence requirement
--   UPDATE : intentionally not granted because the application uses unique-path
--            replacement instead of Storage overwrite/upsert
--
-- Why DELETE does NOT require the members row to still exist:
--   Member deletion intentionally removes the public.members row first, then
--   best-effort cleans Storage. Requiring members.exists in the DELETE policy
--   would reject that cleanup and leave orphaned objects after a successful
--   member delete. Second-folder/member ownership is enforced in the server
--   action before the member row is removed.

begin;

-- Idempotent: photo_path already exists in the current live database (added via SQL Editor).
alter table public.members
add column if not exists photo_path text;

-- Drop known manually created policies (generated suffix dependency documented above).
drop policy if exists "Authenticated users can view member photos n2mp78_0" on storage.objects;
drop policy if exists "Authenticated users can upload member photos n2mp78_0" on storage.objects;

-- Also drop stable names if re-applying this migration.
drop policy if exists "member_photos_select_club_scoped" on storage.objects;
drop policy if exists "member_photos_insert_club_scoped" on storage.objects;
drop policy if exists "member_photos_update_club_managers" on storage.objects;
drop policy if exists "member_photos_delete_club_managers" on storage.objects;

create policy "member_photos_select_club_scoped"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'member-photos'
  and (storage.foldername(name))[1] = (
    select club_id::text
    from public.profiles
    where id = auth.uid()
  )
);

-- INSERT keeps the club-folder isolation of the manual policy and additionally
-- requires owner/admin/superadmin (or is_owner) so Storage matches app write rules.
create policy "member_photos_insert_club_scoped"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'member-photos'
  and (storage.foldername(name))[1] = (
    select club_id::text
    from public.profiles
    where id = auth.uid()
  )
  and exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and (
        coalesce(p.is_owner, false) = true
        or p.role in ('owner', 'admin', 'superadmin')
      )
  )
  and exists (
    select 1
    from public.members m
    join public.profiles p on p.id = auth.uid()
    where m.id::text = (storage.foldername(name))[2]
      and m.club_id = p.club_id
      and p.club_id is not null
  )
);

-- DELETE intentionally omits members-row existence checks (see header comment).
create policy "member_photos_delete_club_managers"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'member-photos'
  and (storage.foldername(name))[1] = (
    select club_id::text
    from public.profiles
    where id = auth.uid()
  )
  and exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and (
        coalesce(p.is_owner, false) = true
        or p.role in ('owner', 'admin', 'superadmin')
      )
  )
);

commit;
