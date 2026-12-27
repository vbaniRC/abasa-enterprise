-- Member photo INSERT hotfix after Coaches & Staff C2.
-- Forward-only. Does not modify 20261227140000_coaches_staff_c2_identity_v1.sql.
--
-- C2 replaced the Storage INSERT member check with a direct public.members read.
-- public.members has RLS enabled and zero authenticated SELECT policies, so
-- member photo uploads fail closed with a row-level security violation.
--
-- This migration restores member-path authorization through the existing
-- SECURITY DEFINER helpers and keeps the C2 coach photo path.
-- It does not change SELECT, UPDATE, or DELETE policies, members RLS,
-- Auth roles, profiles, photographs, or financial write gates.
--
-- Apply only after explicit owner approval. Not executed by this change.

begin;

do $$
begin
  if to_regprocedure('private.can_manage_member_photos()') is null then
    raise exception 'BLOCKED: private.can_manage_member_photos() is missing';
  end if;

  if to_regprocedure('private.member_belongs_to_current_club(bigint)') is null then
    raise exception 'BLOCKED: private.member_belongs_to_current_club(bigint) is missing';
  end if;

  if to_regprocedure('private.current_profile_club_id()') is null then
    raise exception 'BLOCKED: private.current_profile_club_id() is missing';
  end if;
end
$$;

drop policy if exists "member_photos_insert_club_scoped" on storage.objects;

create policy "member_photos_insert_club_scoped"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'member-photos'
  and (storage.foldername(name))[1] = (select private.current_profile_club_id())::text
  and (select private.can_manage_member_photos())
  and name !~ '(^|/)\.\.(/|$)'
  and (
    case
      -- Member path: {clubId}/{memberId}/{filename}
      -- Guard the bigint cast so the coach folder name is never cast.
      when coalesce(array_length(storage.foldername(name), 1), 0) = 2
        and (storage.foldername(name))[2] ~ '^[1-9][0-9]*$'
      then coalesce(
        (
          select private.member_belongs_to_current_club(
            ((storage.foldername(name))[2])::bigint
          )
        ),
        false
      )
      -- Coach path: {clubId}/coaches/{coachId}/{filename}
      when coalesce(array_length(storage.foldername(name), 1), 0) = 3
        and (storage.foldername(name))[2] = 'coaches'
        and (storage.foldername(name))[3] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then exists (
        select 1
        from public.coaches as c
        where c.id = ((storage.foldername(name))[3])::uuid
          and c.club_id is not null
          and c.club_id = (select private.current_profile_club_id())
      )
      else false
    end
  )
);

commit;
