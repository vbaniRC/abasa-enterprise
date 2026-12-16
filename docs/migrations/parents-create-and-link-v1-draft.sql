-- Parent create-and-link v1
--
-- PREPARED FOR SEPARATE REVIEW. DO NOT APPLY.
--
-- This file is not under supabase/migrations. CI does not run it. Vercel does
-- not run it. The application does not call it. Parent creation stays blocked
-- until an owner approves a separate change that applies this function and
-- then enables PARENT_MANAGEMENT_WRITES_ENABLED.
--
-- One function inserts the parent contact and the member link. PostgreSQL
-- runs the function in the caller's transaction. There is no EXCEPTION
-- handler, so a failed link rolls the parent insert back.
--
-- club_id is taken from the member row after it matches p_club_id. The
-- function does not create Auth users, profiles, or login messages.
-- It does not read or write member-import settings.
--
-- A second successful call creates a second contact. Parents are not unique
-- by email, and this draft does not merge records. While the application
-- path stays blocked, retries create nothing.

begin;

create or replace function public.create_parent_contact_and_link(
  p_club_id uuid,
  p_member_id bigint,
  p_first_name text,
  p_last_name text,
  p_email text,
  p_phone text,
  p_relation text
) returns bigint
language plpgsql
set search_path = ''
as $function$
declare
  member_club uuid;
  new_parent_id bigint;
begin
  if p_club_id is null or p_member_id is null then
    raise exception 'parent contact requires a club and member'
      using errcode = '23514';
  end if;

  if btrim(coalesce(p_first_name, '')) = ''
    or btrim(coalesce(p_last_name, '')) = '' then
    raise exception 'parent contact requires a first and last name'
      using errcode = '23514';
  end if;

  if p_relation is null
    or p_relation not in ('parent', 'guardian', 'other') then
    raise exception 'parent link relation is not allowed'
      using errcode = '23514';
  end if;

  select members.club_id
  into member_club
  from public.members as members
  where members.id = p_member_id
  for update;

  if member_club is null then
    raise exception 'parent link requires an existing member'
      using errcode = '23514';
  end if;

  if member_club is distinct from p_club_id then
    raise exception 'cross-club parent link rejected'
      using errcode = '23514';
  end if;

  insert into public.parents (
    club_id,
    first_name,
    last_name,
    email,
    phone
  )
  values (
    member_club,
    btrim(p_first_name),
    btrim(p_last_name),
    nullif(btrim(coalesce(p_email, '')), ''),
    nullif(btrim(coalesce(p_phone, '')), '')
  )
  returning id into new_parent_id;

  insert into public.members_parents (member_id, parent_id, relation)
  values (p_member_id, new_parent_id, p_relation);

  return new_parent_id;
end;
$function$;

revoke all on function public.create_parent_contact_and_link(
  uuid,
  bigint,
  text,
  text,
  text,
  text,
  text
) from public;

do $revoke_client_execute$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.create_parent_contact_and_link(uuid, bigint, text, text, text, text, text) from anon';
  end if;

  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.create_parent_contact_and_link(uuid, bigint, text, text, text, text, text) from authenticated';
  end if;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.create_parent_contact_and_link(uuid, bigint, text, text, text, text, text) to service_role';
  end if;
end
$revoke_client_execute$;

comment on function public.create_parent_contact_and_link(
  uuid,
  bigint,
  text,
  text,
  text,
  text,
  text
) is
  'DRAFT. Do not apply. Atomic parent contact plus member link for one club.';

commit;
