-- Coaches & Staff 2.0 Phase C3c — explicit Member → Coach login-role transition.
-- Apply only after explicit owner approval. Not executed by this change.
--
-- Changes only profiles.role from member to coach for one eligible linked login.
-- Does not modify members, coaches links, Auth users, training assignments,
-- photographs, attendance, or financial records.
-- Does not create a general role-update capability.
--
-- Rollback considerations:
--   1. Drop function public.change_login_role_member_to_coach(uuid, uuid).
--   Existing profile roles changed after apply are left intact by rollback.

begin;

drop function if exists public.change_login_role_member_to_coach(uuid);

create or replace function public.change_login_role_member_to_coach(
  p_coach_id uuid,
  p_profile_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_actor_role text;
  v_actor_club_id uuid;
  v_actor_is_owner boolean;
  v_coach_club_id uuid;
  v_coach_profile_id uuid;
  v_target_id uuid;
  v_target_role text;
  v_target_club_id uuid;
  v_target_is_owner boolean;
  v_target_coach_access boolean;
  v_updated_id uuid;
  v_updated_role text;
  v_updated_coach_access boolean;
begin
  if v_uid is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'unauthenticated',
      'message', 'You must be signed in.'
    );
  end if;

  if p_coach_id is null or p_profile_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_input',
      'message', 'Coach contact and linked login are required.'
    );
  end if;

  select p.role, p.club_id, coalesce(p.is_owner, false)
  into v_actor_role, v_actor_club_id, v_actor_is_owner
  from public.profiles as p
  where p.id = v_uid
  for no key update;

  if v_actor_role is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'You do not have permission to change this login role.'
    );
  end if;

  if v_actor_club_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'no_club',
      'message', 'Club not found.'
    );
  end if;

  if v_actor_role = 'superadmin'
     or not (
       v_actor_is_owner
       or v_actor_role in ('owner', 'admin')
     ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'Only the club OWNER or an administrator can change a login role to Coach.'
    );
  end if;

  -- Read the coach link before locking a login. An unverified profile id is
  -- neither locked nor used to reveal whether that profile exists.
  select c.club_id, c.profile_id
  into v_coach_club_id, v_coach_profile_id
  from public.coaches as c
  where c.id = p_coach_id;

  if v_coach_club_id is null
     or v_coach_club_id is distinct from v_actor_club_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'not_found',
      'message', 'Coach not found.'
    );
  end if;

  if v_coach_profile_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'unlinked',
      'message', 'This coach contact has no linked login.'
    );
  end if;

  if v_coach_profile_id = v_uid then
    return jsonb_build_object(
      'ok', false,
      'code', 'self_change',
      'message', 'You cannot change your own login role.'
    );
  end if;

  if v_coach_profile_id is distinct from p_profile_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'stale_link',
      'message', 'This login role could not be changed. Refresh and try again.'
    );
  end if;

  -- Profile then Coach. FOR NO KEY UPDATE matches attendance saves and does
  -- not conflict with the foreign-key KEY SHARE taken when a login is linked.
  select
    p.id,
    p.role,
    p.club_id,
    coalesce(p.is_owner, false),
    coalesce(p.coach_access, false)
  into
    v_target_id,
    v_target_role,
    v_target_club_id,
    v_target_is_owner,
    v_target_coach_access
  from public.profiles as p
  where p.id = p_profile_id
    and p.club_id = v_actor_club_id
  for no key update;

  if v_target_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'stale',
      'message', 'This login role could not be changed. Refresh and try again.'
    );
  end if;

  select c.club_id, c.profile_id
  into v_coach_club_id, v_coach_profile_id
  from public.coaches as c
  where c.id = p_coach_id
    and c.club_id = v_actor_club_id
    and c.profile_id = p_profile_id
  for no key update;

  if v_coach_club_id is null
     or v_coach_profile_id is distinct from p_profile_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'stale_link',
      'message', 'This login role could not be changed. Refresh and try again.'
    );
  end if;

  if v_coach_profile_id = v_uid then
    return jsonb_build_object(
      'ok', false,
      'code', 'self_change',
      'message', 'You cannot change your own login role.'
    );
  end if;

  if v_target_club_id is distinct from v_actor_club_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'That login is outside this club.'
    );
  end if;

  if v_target_is_owner
     or v_target_role in ('owner', 'admin', 'superadmin') then
    return jsonb_build_object(
      'ok', false,
      'code', 'protected_role',
      'message', 'OWNER, administrator, and superadmin logins cannot be changed here.'
    );
  end if;

  if v_target_role is distinct from 'member' then
    return jsonb_build_object(
      'ok', false,
      'code', 'ineligible_role',
      'message', 'Only a Member login role can be changed to Coach.'
    );
  end if;

  if v_target_coach_access is not true then
    return jsonb_build_object(
      'ok', false,
      'code', 'coach_access_required',
      'message', 'Coach access must already be enabled before changing the login role.'
    );
  end if;

  update public.profiles as p
  set role = 'coach'
  where p.id = v_target_id
    and p.club_id = v_actor_club_id
    and p.role = 'member'
    and p.coach_access = true
    and coalesce(p.is_owner, false) = false
    and exists (
      select 1
      from public.coaches as c
      where c.id = p_coach_id
        and c.club_id = v_actor_club_id
        and c.profile_id = p.id
        and c.profile_id = p_profile_id
    )
  returning p.id, p.role, p.coach_access
  into v_updated_id, v_updated_role, v_updated_coach_access;

  if v_updated_id is null
     or v_updated_role is distinct from 'coach'
     or v_updated_coach_access is not true then
    return jsonb_build_object(
      'ok', false,
      'code', 'stale',
      'message', 'This login role could not be changed. Refresh and try again.'
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'coach_id', p_coach_id,
    'profile_id', v_updated_id,
    'role', v_updated_role,
    'coach_access', v_updated_coach_access
  );
end;
$$;

comment on function public.change_login_role_member_to_coach(uuid, uuid) is
  'OWNER or administrator transition of one same-club linked Member login to Coach. Preserves coach access, member/coach links, and training history.';

revoke all on function public.change_login_role_member_to_coach(uuid, uuid) from public;
revoke all on function public.change_login_role_member_to_coach(uuid, uuid) from anon;
revoke all on function public.change_login_role_member_to_coach(uuid, uuid) from service_role;
grant execute on function public.change_login_role_member_to_coach(uuid, uuid) to authenticated;

commit;
