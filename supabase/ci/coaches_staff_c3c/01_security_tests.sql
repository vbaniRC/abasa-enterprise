-- Isolated C3c login-role security tests. Synthetic identities only.

create or replace function private.c3c_call(p_actor uuid, p_coach uuid, p_profile uuid default null)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
  v_profile uuid;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_actor::text, ''), true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  select c.profile_id into v_profile from public.coaches as c where c.id = p_coach;
  set local role authenticated;
  v_result := public.change_login_role_member_to_coach(
    p_coach,
    coalesce(p_profile, v_profile, '00000000-0000-4000-8000-000000000099')
  );
  reset role;
  return v_result;
exception
  when insufficient_privilege then
    reset role;
    return jsonb_build_object('ok', false, 'code', 'privilege', 'message', sqlerrm);
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'code', 'error', 'message', sqlerrm);
end;
$$;

create or replace function private.c3c_reset_member_coach()
returns void
language plpgsql
as $$
begin
  update public.profiles
  set role = 'member', coach_access = true, is_owner = false, club_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  where id = '00000000-0000-4000-8000-000000000003';

  update public.coaches
  set profile_id = '00000000-0000-4000-8000-000000000003',
      member_id = 4,
      club_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  where id = '10000000-0000-4000-8000-000000000003';
end;
$$;

do $$
declare
  v_club uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_other uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  v_owner uuid := '00000000-0000-4000-8000-000000000001';
  v_admin uuid := '00000000-0000-4000-8000-000000000002';
  v_member uuid := '00000000-0000-4000-8000-000000000003';
  v_plain uuid := '00000000-0000-4000-8000-000000000004';
  v_coach_only uuid := '00000000-0000-4000-8000-000000000005';
  v_other_admin uuid := '00000000-0000-4000-8000-000000000006';
  v_super uuid := '00000000-0000-4000-8000-000000000007';
  v_owner_role uuid := '00000000-0000-4000-8000-000000000008';
  v_admin_target uuid := '00000000-0000-4000-8000-000000000009';
  v_coach uuid := '10000000-0000-4000-8000-000000000003';
  v_unlinked uuid := '10000000-0000-4000-8000-000000000099';
  v_result jsonb;
  v_member_count integer;
  v_coach_count integer;
  v_link_member bigint;
  v_link_profile uuid;
  v_active integer;
  v_revoked integer;
begin
  insert into public.club (id, name) values
    (v_club, 'C3c Club'),
    (v_other, 'Other Club')
  on conflict (id) do nothing;

  insert into public.members (id, club_id, first_name, last_name) values
    (4, v_club, 'Synthetic', 'MemberCoach'),
    (9, v_other, 'Other', 'Club')
  on conflict (id) do nothing;

  insert into public.profiles (id, full_name, role, club_id, is_owner, coach_access) values
    (v_owner, 'Owner Coach', 'coach', v_club, true, true),
    (v_admin, 'Admin Coach', 'admin', v_club, false, true),
    (v_member, 'Member Coach', 'member', v_club, false, true),
    (v_plain, 'Plain Member', 'member', v_club, false, false),
    (v_coach_only, 'Coach Only', 'coach', v_club, false, true),
    (v_other_admin, 'Other Admin', 'admin', v_other, false, false),
    (v_super, 'Superadmin', 'superadmin', v_club, false, false),
    (v_owner_role, 'Owner Role', 'owner', v_club, false, true),
    (v_admin_target, 'Admin Target', 'admin', v_club, false, true)
  on conflict (id) do update
    set role = excluded.role,
        club_id = excluded.club_id,
        is_owner = excluded.is_owner,
        coach_access = excluded.coach_access,
        full_name = excluded.full_name;

  insert into public.coaches (id, club_id, first_name, last_name, member_id, profile_id) values
    (v_coach, v_club, 'Synthetic', 'MemberCoach', 4, v_member),
    (v_unlinked, v_club, 'Unlinked', 'Coach', null, null),
    ('10000000-0000-4000-8000-000000000001', v_club, 'Owner', 'Coach', null, v_owner),
    ('10000000-0000-4000-8000-000000000009', v_club, 'Admin', 'Target', null, v_admin_target),
    ('10000000-0000-4000-8000-000000000007', v_club, 'Super', 'Target', null, v_super),
    ('10000000-0000-4000-8000-000000000008', v_club, 'OwnerRole', 'Target', null, v_owner_role),
    ('10000000-0000-4000-8000-000000000004', v_club, 'NoAccess', 'Target', null, v_plain),
    ('10000000-0000-4000-8000-000000000002', v_club, 'AdminSelf', 'Coach', null, v_admin)
  on conflict (id) do update
    set profile_id = excluded.profile_id,
        member_id = excluded.member_id,
        club_id = excluded.club_id;

  insert into public.training_session_coaches (id, club_id, profile_id, revoked_at) values
    ('20000000-0000-4000-8000-000000000001', v_club, v_member, null),
    ('20000000-0000-4000-8000-000000000002', v_club, v_member, now())
  on conflict (id) do nothing;

  -- 1. OWNER changes eligible Member → Coach
  perform private.c3c_reset_member_coach();
  v_result := private.c3c_call(v_owner, v_coach);
  if coalesce((v_result ->> 'ok')::boolean, false) is not true then
    raise exception 'CASE1_FAIL: OWNER could not change eligible member: %', v_result;
  end if;
  if not exists (
    select 1 from public.profiles
    where id = v_member and role = 'coach' and coach_access = true
  ) then
    raise exception 'CASE1_FAIL: OWNER transition did not persist coach role and access';
  end if;
  raise notice 'PASS 1 OWNER changes eligible Member to Coach';

  -- 16-20 preservation after OWNER success
  select count(*) into v_member_count from public.members where id = 4;
  select count(*) into v_coach_count from public.coaches where id = v_coach;
  select member_id, profile_id into v_link_member, v_link_profile
  from public.coaches where id = v_coach;
  select count(*) filter (where revoked_at is null),
         count(*) filter (where revoked_at is not null)
    into v_active, v_revoked
  from public.training_session_coaches
  where profile_id = v_member;
  if v_member_count <> 1 or v_coach_count <> 1 then
    raise exception 'CASE17_FAIL: member or coach contact missing';
  end if;
  if v_link_member is distinct from 4 or v_link_profile is distinct from v_member then
    raise exception 'CASE18_FAIL: coach links changed';
  end if;
  if v_active <> 1 or v_revoked <> 1 then
    raise exception 'CASE20_FAIL: training assignments changed';
  end if;
  raise notice 'PASS 16-20 coach access, member, coach, linkage, assignments preserved';

  -- 2. ADMINISTRATOR changes eligible Member → Coach
  perform private.c3c_reset_member_coach();
  v_result := private.c3c_call(v_admin, v_coach);
  if coalesce((v_result ->> 'ok')::boolean, false) is not true then
    raise exception 'CASE2_FAIL: ADMINISTRATOR could not change eligible member: %', v_result;
  end if;
  raise notice 'PASS 2 ADMINISTRATOR changes eligible Member to Coach';

  -- 3. Cross-club operation is rejected
  perform private.c3c_reset_member_coach();
  v_result := private.c3c_call(v_other_admin, v_coach);
  if coalesce((v_result ->> 'ok')::boolean, false) is true then
    raise exception 'CASE3_FAIL: cross-club change succeeded';
  end if;
  raise notice 'PASS 3 cross-club operation rejected';

  -- 4. Member actor is rejected
  v_result := private.c3c_call(v_plain, v_coach);
  if coalesce((v_result ->> 'ok')::boolean, false) is true then
    raise exception 'CASE4_FAIL: member actor succeeded';
  end if;
  raise notice 'PASS 4 member actor rejected';

  -- 5. Coach-only actor is rejected
  v_result := private.c3c_call(v_coach_only, v_coach);
  if coalesce((v_result ->> 'ok')::boolean, false) is true then
    raise exception 'CASE5_FAIL: coach-only actor succeeded';
  end if;
  raise notice 'PASS 5 coach-only actor rejected';

  -- 6. OWNER target is rejected
  v_result := private.c3c_call(v_admin, '10000000-0000-4000-8000-000000000001');
  if coalesce((v_result ->> 'ok')::boolean, false) is true then
    raise exception 'CASE6_FAIL: OWNER target succeeded';
  end if;
  raise notice 'PASS 6 OWNER target rejected';

  -- 7. ADMINISTRATOR target is rejected
  v_result := private.c3c_call(v_owner, '10000000-0000-4000-8000-000000000009');
  if coalesce((v_result ->> 'ok')::boolean, false) is true then
    raise exception 'CASE7_FAIL: ADMINISTRATOR target succeeded';
  end if;
  raise notice 'PASS 7 ADMINISTRATOR target rejected';

  -- 8. SUPERADMIN target is rejected
  v_result := private.c3c_call(v_admin, '10000000-0000-4000-8000-000000000007');
  if coalesce((v_result ->> 'ok')::boolean, false) is true then
    raise exception 'CASE8_FAIL: SUPERADMIN target succeeded';
  end if;
  raise notice 'PASS 8 SUPERADMIN target rejected';

  -- 9. is_owner = true target is rejected (OWNER actor row already covered; also owner-role text)
  v_result := private.c3c_call(v_admin, '10000000-0000-4000-8000-000000000008');
  if coalesce((v_result ->> 'ok')::boolean, false) is true then
    raise exception 'CASE9_FAIL: owner-role target succeeded';
  end if;
  raise notice 'PASS 9 is_owner/owner-role target rejected';

  -- 10. Self-role change is rejected
  v_result := private.c3c_call(v_admin, '10000000-0000-4000-8000-000000000002');
  if coalesce((v_result ->> 'ok')::boolean, false) is true then
    raise exception 'CASE10_FAIL: self-role change succeeded';
  end if;
  raise notice 'PASS 10 self-role change rejected';

  -- 11. Target without coach access is rejected
  v_result := private.c3c_call(v_admin, '10000000-0000-4000-8000-000000000004');
  if coalesce((v_result ->> 'ok')::boolean, false) is true then
    raise exception 'CASE11_FAIL: target without coach access succeeded';
  end if;
  raise notice 'PASS 11 target without coach access rejected';

  -- 12. Unlinked coach contact is rejected
  v_result := private.c3c_call(v_admin, v_unlinked);
  if coalesce((v_result ->> 'ok')::boolean, false) is true then
    raise exception 'CASE12_FAIL: unlinked coach succeeded';
  end if;
  raise notice 'PASS 12 unlinked login rejected';

  -- 13. Missing coach record is rejected
  v_result := private.c3c_call(v_admin, '10000000-0000-4000-8000-00000000ffff');
  if coalesce((v_result ->> 'ok')::boolean, false) is true then
    raise exception 'CASE13_FAIL: missing coach succeeded';
  end if;
  raise notice 'PASS 13 missing coach rejected';

  -- 15. Stale eligibility fails closed
  perform private.c3c_reset_member_coach();
  update public.profiles set role = 'coach' where id = v_member;
  v_result := private.c3c_call(v_admin, v_coach);
  if coalesce((v_result ->> 'ok')::boolean, false) is true then
    raise exception 'CASE15_FAIL: stale coach role succeeded';
  end if;
  raise notice 'PASS 15 stale eligibility fails closed';

  -- Stale coach-to-login link fails closed
  perform private.c3c_reset_member_coach();
  v_result := private.c3c_call(
    v_admin,
    v_coach,
    '00000000-0000-4000-8000-000000000004'
  );
  if coalesce((v_result ->> 'ok')::boolean, false) is true then
    raise exception 'STALE_LINK_FAIL: mismatched profile id succeeded';
  end if;
  if exists (
    select 1 from public.profiles
    where id = v_member and role = 'coach'
  ) then
    raise exception 'STALE_LINK_FAIL: mismatched profile id changed the login role';
  end if;
  raise notice 'PASS stale coach-to-login link fails closed';

  -- An unverified missing profile id must not be reported as profile_not_found.
  perform private.c3c_reset_member_coach();
  v_result := private.c3c_call(
    v_admin,
    v_coach,
    '00000000-0000-4000-8000-00000000abcd'
  );
  if coalesce(v_result ->> 'code', '') is distinct from 'stale_link' then
    raise exception 'PROFILE_PROBE_FAIL: missing profile id returned %', v_result;
  end if;
  if exists (
    select 1 from public.profiles
    where id = v_member and role = 'coach'
  ) then
    raise exception 'PROFILE_PROBE_FAIL: missing profile id changed the login role';
  end if;
  raise notice 'PASS unverified profile id fails closed without an existence signal';

  -- 21-22 OWNER + COACH and Administrator + Coach unchanged
  if not exists (
    select 1 from public.profiles
    where id = v_owner and role = 'coach' and is_owner = true and coach_access = true
  ) then
    raise exception 'CASE21_FAIL: OWNER + COACH changed';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = v_admin and role = 'admin' and coach_access = true
  ) then
    raise exception 'CASE22_FAIL: Administrator + Coach changed';
  end if;
  raise notice 'PASS 21-22 OWNER + COACH and Administrator + Coach unchanged';

  -- Arbitrary role assignment is impossible: function has no role argument
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'change_login_role_member_to_coach'
      and pg_get_function_identity_arguments(p.oid) <> 'p_coach_id uuid, p_profile_id uuid'
  ) then
    raise exception 'ARBITRARY_FAIL: function signature is not coach-id only';
  end if;
  raise notice 'PASS arbitrary role assignment is not exposed';
end
$$;

-- 23. Unauthorized users cannot invoke the privileged database operation
do $$
declare
  denied boolean := false;
begin
  begin
    set local role anon;
    perform public.change_login_role_member_to_coach(
      '10000000-0000-4000-8000-000000000003',
      '00000000-0000-4000-8000-000000000003'
    );
    reset role;
  exception when insufficient_privilege then
    denied := true;
    reset role;
  end;
  if not denied then
    raise exception 'CASE23_FAIL: anon executed the role-change function';
  end if;
  raise notice 'PASS 23 anon cannot execute the privileged function';
end
$$;

do $$
declare
  denied boolean := false;
begin
  begin
    set local role service_role;
    perform public.change_login_role_member_to_coach(
      '10000000-0000-4000-8000-000000000003',
      '00000000-0000-4000-8000-000000000003'
    );
    reset role;
  exception when insufficient_privilege then
    denied := true;
    reset role;
  end;
  if not denied then
    raise exception 'CASE23_FAIL: service_role executed the role-change function';
  end if;
  raise notice 'PASS 23 service_role cannot execute the privileged function';
end
$$;
