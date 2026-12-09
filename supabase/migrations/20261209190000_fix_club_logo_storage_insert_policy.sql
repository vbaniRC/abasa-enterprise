-- Club Logo Storage INSERT policy for public bucket `club-logos`.
--
-- IMPORTANT:
-- This migration is NOT applied by the agent. Apply and verify manually in Supabase.
-- Do not re-apply older Member Photos / profiles migrations.
--
-- Confirmed application behaviour (LogoUpload):
-- - browser-authenticated upload via @/utils/supabase/client
-- - unique object path: {clubId}/{timestamp}-{safeName}.{ext}
-- - upsert: false (new object each save; no Storage UPDATE required)
-- - getPublicUrl → updateClubLogoAction → public.club.logo_url
-- - manager rule matches requireClub():
--     is_owner = true OR role in ('owner', 'admin', 'superadmin')
--
-- Security:
-- - INSERT only for authenticated managers into their own club folder
-- - no UPDATE / DELETE Storage policies in this migration
-- - no direct SELECT from public.profiles (avoids 42P17 recursion)
-- - reuses private SECURITY DEFINER helpers from
--   20261208160000_fix_profiles_rls_recursion_and_member_photos_helpers.sql

begin;

drop policy if exists "club_logos_insert_club_managers" on storage.objects;

create policy "club_logos_insert_club_managers"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'club-logos'
  and (storage.foldername(name))[1]
    = (select private.current_profile_club_id())::text
  and (
    (select private.current_profile_is_owner())
    or (select private.current_profile_role())
       in ('owner', 'admin', 'superadmin')
  )
);

commit;
