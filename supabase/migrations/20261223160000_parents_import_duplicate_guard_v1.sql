-- Parents Import duplicate guard v1
--
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this file's
-- presence under supabase/migrations. Owner applies it manually after review.
--
-- Replaces public.apply_parent_import_batch so a confirm rechecks club-scoped
-- parent email and phone matches inside one transaction. A transaction-level
-- advisory lock serializes imports for the same club. The existing
-- UNIQUE (club_id, idempotency_key) on parent_import_batches stays in place.
--
-- This migration does not add a UNIQUE constraint on parents.email or
-- parents.phone. Shared family phones are legitimate, and existing duplicate
-- contacts have not been reviewed.
--
-- Security consequences:
-- - anon and authenticated still cannot execute the function.
-- - The function still rejects a member or parent from another club.
-- - An email match blocks create. A phone match blocks create unless the
--   write carries sharedContactConfirmed = true.
-- - A failed write rolls back the whole batch, including the batch record.
-- - No RLS policy is added. No table grant is widened.
--
-- CI quarantines supabase/migrations and does not apply this file.
-- Vercel deploys the application only.

begin;

create or replace function public.parent_import_phone_key(p_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $function$
declare
  raw text := btrim(coalesce(p_phone, ''));
  digits text;
  national text;
begin
  if raw = '' then
    return null;
  end if;

  digits := regexp_replace(raw, '\D', '', 'g');

  if digits like '00%' then
    digits := substr(digits, 3);
  end if;

  if length(digits) < 8 or length(digits) > 15 then
    return null;
  end if;

  if digits like '385%' then
    national := substr(digits, 4);
    if national like '0%' then
      national := substr(national, 2);
    end if;
    if length(national) < 8 or length(national) > 9 then
      return null;
    end if;
    return '385' || national;
  end if;

  if digits like '0%' and length(digits) between 9 and 10 then
    return '385' || substr(digits, 2);
  end if;

  return digits;
end
$function$;

create or replace function public.apply_parent_import_batch(
  p_club_id uuid,
  p_idempotency_key text,
  p_actor_profile_id uuid,
  p_writes jsonb
) returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  existing_status text;
  write_item jsonb;
  created_count integer := 0;
  linked_count integer := 0;
  skipped_count integer := 0;
  member_club uuid;
  parent_club uuid;
  created_parents jsonb := '{}'::jsonb;
  new_parent_id bigint;
  batch_parent_id bigint;
  email_matches integer;
  phone_matches integer;
  phone_key text;
begin
  if p_club_id is null or btrim(coalesce(p_idempotency_key, '')) = '' then
    raise exception 'parent import requires a club and idempotency key'
      using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_club_id::text, 0));

  select batches.status
  into existing_status
  from public.parent_import_batches as batches
  where batches.club_id = p_club_id
    and batches.idempotency_key = p_idempotency_key;

  if existing_status = 'confirmed' then
    return jsonb_build_object('ok', true, 'replayed', true);
  end if;

  for write_item in
    select value
    from jsonb_array_elements(coalesce(p_writes, '[]'::jsonb))
  loop
    if write_item->>'kind' = 'skip' then
      skipped_count := skipped_count + 1;
      continue;
    end if;

    select members.club_id
    into member_club
    from public.members as members
    where members.id = (write_item->>'memberId')::bigint;

    if member_club is distinct from p_club_id then
      raise exception 'cross-club parent import rejected'
        using errcode = '23514';
    end if;

    if write_item->>'kind' = 'link' then
      select parents.club_id
      into parent_club
      from public.parents as parents
      where parents.id = (write_item->>'parentId')::bigint;

      if parent_club is distinct from p_club_id then
        raise exception 'cross-club parent import rejected'
          using errcode = '23514';
      end if;

      insert into public.members_parents (member_id, parent_id, relation)
      values (
        (write_item->>'memberId')::bigint,
        (write_item->>'parentId')::bigint,
        write_item->>'relation'
      )
      on conflict (member_id, parent_id) do nothing;

      linked_count := linked_count + 1;
      continue;
    end if;

    if write_item->>'kind' = 'create_and_link' then
      if btrim(coalesce(write_item->>'batchKey', '')) = '' then
        raise exception 'parent import write is not allowed'
          using errcode = '23514';
      end if;

      if btrim(coalesce(write_item->>'email', '')) <> '' then
        select count(*)
        into email_matches
        from public.parents as parents
        where parents.club_id = p_club_id
          and lower(btrim(parents.email)) = lower(btrim(write_item->>'email'));

        if email_matches > 0 then
          raise exception 'parent import identity conflict'
            using errcode = '23514';
        end if;
      end if;

      phone_key := public.parent_import_phone_key(write_item->>'phone');

      if phone_key is not null then
        select count(*)
        into phone_matches
        from public.parents as parents
        where parents.club_id = p_club_id
          and public.parent_import_phone_key(parents.phone) = phone_key;

        if phone_matches > 0
          and coalesce(write_item->>'sharedContactConfirmed', 'false') <> 'true' then
          raise exception 'parent import identity conflict'
            using errcode = '23514';
        end if;
      end if;

      new_parent_id := public.create_parent_contact_and_link(
        p_club_id,
        (write_item->>'memberId')::bigint,
        write_item->>'firstName',
        write_item->>'lastName',
        write_item->>'email',
        write_item->>'phone',
        write_item->>'relation'
      );
      created_parents := created_parents || jsonb_build_object(write_item->>'batchKey', new_parent_id);
      created_count := created_count + 1;
      linked_count := linked_count + 1;
      continue;
    end if;

    if write_item->>'kind' = 'link_batch' then
      batch_parent_id := (created_parents ->> (write_item->>'batchKey'))::bigint;

      if batch_parent_id is null then
        raise exception 'parent import write is not allowed'
          using errcode = '23514';
      end if;

      select parents.club_id
      into parent_club
      from public.parents as parents
      where parents.id = batch_parent_id;

      if parent_club is distinct from p_club_id then
        raise exception 'cross-club parent import rejected'
          using errcode = '23514';
      end if;

      insert into public.members_parents (member_id, parent_id, relation)
      values (
        (write_item->>'memberId')::bigint,
        batch_parent_id,
        write_item->>'relation'
      )
      on conflict (member_id, parent_id) do nothing;

      linked_count := linked_count + 1;
      continue;
    end if;

    raise exception 'parent import write is not allowed'
      using errcode = '23514';
  end loop;

  insert into public.parent_import_batches (
    club_id,
    idempotency_key,
    status,
    created_parent_count,
    linked_count,
    skipped_count,
    actor_profile_id,
    completed_at
  )
  values (
    p_club_id,
    p_idempotency_key,
    'confirmed',
    created_count,
    linked_count,
    skipped_count,
    p_actor_profile_id,
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'replayed', false,
    'created', created_count,
    'linked', linked_count,
    'skipped', skipped_count
  );
end
$function$;

revoke all on function public.parent_import_phone_key(text) from public, anon, authenticated;
revoke all on function public.apply_parent_import_batch(uuid, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.parent_import_phone_key(text) to service_role;
grant execute on function public.apply_parent_import_batch(uuid, text, uuid, jsonb) to service_role;

commit;

-- Rollback. Commented only. Do not run from CI, Vercel, or this file's presence.
--
-- This rollback restores public.apply_parent_import_batch to the Parents &
-- Guardians 1.0 body and drops public.parent_import_phone_key. It does not
-- delete parents, members, links, audit rows, or import batches.
-- Restoring the earlier function removes the transactional email and phone
-- recheck. Apply that rollback only after a separate owner review.
--
-- begin;
-- drop function if exists public.parent_import_phone_key(text);
-- create or replace function public.apply_parent_import_batch(
--   p_club_id uuid,
--   p_idempotency_key text,
--   p_actor_profile_id uuid,
--   p_writes jsonb
-- ) returns jsonb
-- language plpgsql
-- set search_path = ''
-- as $rollback$
-- declare
--   existing_status text;
--   write_item jsonb;
--   created_count integer := 0;
--   linked_count integer := 0;
--   skipped_count integer := 0;
--   member_club uuid;
--   parent_club uuid;
--   created_parents jsonb := '{}'::jsonb;
--   new_parent_id bigint;
--   batch_parent_id bigint;
-- begin
--   if p_club_id is null or btrim(coalesce(p_idempotency_key, '')) = '' then
--     raise exception 'parent import requires a club and idempotency key'
--       using errcode = '23514';
--   end if;
--
--   select batches.status
--   into existing_status
--   from public.parent_import_batches as batches
--   where batches.club_id = p_club_id
--     and batches.idempotency_key = p_idempotency_key;
--
--   if existing_status = 'confirmed' then
--     return jsonb_build_object('ok', true, 'replayed', true);
--   end if;
--
--   for write_item in
--     select value
--     from jsonb_array_elements(coalesce(p_writes, '[]'::jsonb))
--   loop
--     if write_item->>'kind' = 'skip' then
--       skipped_count := skipped_count + 1;
--       continue;
--     end if;
--
--     select members.club_id
--     into member_club
--     from public.members as members
--     where members.id = (write_item->>'memberId')::bigint;
--
--     if member_club is distinct from p_club_id then
--       raise exception 'cross-club parent import rejected'
--         using errcode = '23514';
--     end if;
--
--     if write_item->>'kind' = 'link' then
--       select parents.club_id
--       into parent_club
--       from public.parents as parents
--       where parents.id = (write_item->>'parentId')::bigint;
--
--       if parent_club is distinct from p_club_id then
--         raise exception 'cross-club parent import rejected'
--           using errcode = '23514';
--       end if;
--
--       insert into public.members_parents (member_id, parent_id, relation)
--       values (
--         (write_item->>'memberId')::bigint,
--         (write_item->>'parentId')::bigint,
--         write_item->>'relation'
--       )
--       on conflict (member_id, parent_id) do nothing;
--
--       linked_count := linked_count + 1;
--       continue;
--     end if;
--
--     if write_item->>'kind' = 'create_and_link' then
--       if btrim(coalesce(write_item->>'batchKey', '')) = '' then
--         raise exception 'parent import write is not allowed'
--           using errcode = '23514';
--       end if;
--
--       new_parent_id := public.create_parent_contact_and_link(
--         p_club_id,
--         (write_item->>'memberId')::bigint,
--         write_item->>'firstName',
--         write_item->>'lastName',
--         write_item->>'email',
--         write_item->>'phone',
--         write_item->>'relation'
--       );
--       created_parents := created_parents || jsonb_build_object(write_item->>'batchKey', new_parent_id);
--       created_count := created_count + 1;
--       linked_count := linked_count + 1;
--       continue;
--     end if;
--
--     if write_item->>'kind' = 'link_batch' then
--       batch_parent_id := (created_parents ->> (write_item->>'batchKey'))::bigint;
--
--       if batch_parent_id is null then
--         raise exception 'parent import write is not allowed'
--           using errcode = '23514';
--       end if;
--
--       select parents.club_id
--       into parent_club
--       from public.parents as parents
--       where parents.id = batch_parent_id;
--
--       if parent_club is distinct from p_club_id then
--         raise exception 'cross-club parent import rejected'
--           using errcode = '23514';
--       end if;
--
--       insert into public.members_parents (member_id, parent_id, relation)
--       values (
--         (write_item->>'memberId')::bigint,
--         batch_parent_id,
--         write_item->>'relation'
--       )
--       on conflict (member_id, parent_id) do nothing;
--
--       linked_count := linked_count + 1;
--       continue;
--     end if;
--
--     raise exception 'parent import write is not allowed'
--       using errcode = '23514';
--   end loop;
--
--   insert into public.parent_import_batches (
--     club_id,
--     idempotency_key,
--     status,
--     created_parent_count,
--     linked_count,
--     skipped_count,
--     actor_profile_id,
--     completed_at
--   )
--   values (
--     p_club_id,
--     p_idempotency_key,
--     'confirmed',
--     created_count,
--     linked_count,
--     skipped_count,
--     p_actor_profile_id,
--     now()
--   );
--
--   return jsonb_build_object(
--     'ok', true,
--     'replayed', false,
--     'created', created_count,
--     'linked', linked_count,
--     'skipped', skipped_count
--   );
-- end
-- $rollback$;
-- revoke all on function public.apply_parent_import_batch(uuid, text, uuid, jsonb) from public, anon, authenticated;
-- grant execute on function public.apply_parent_import_batch(uuid, text, uuid, jsonb) to service_role;
-- commit;
