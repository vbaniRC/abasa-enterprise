-- Isolated Coaches & Staff C2 identity checks.
-- Local database only. Does not use production credentials.

do $$
declare
  v_club uuid := '11111111-1111-4111-8111-111111111111';
  v_other uuid := '22222222-2222-4222-8222-222222222222';
  v_member bigint;
  v_other_member bigint;
  v_coach uuid;
  v_second uuid;
  v_owner uuid := '44444444-4444-4444-8444-444444444444';
begin
  insert into public.club (id, name) values
    (v_club, 'C2 Club'),
    (v_other, 'Other Club')
  on conflict (id) do nothing;

  insert into public.members (club_id, first_name, last_name, email, active)
  values (v_club, 'Ana', 'Horvat', 'shared@example.com', true)
  returning id into v_member;

  insert into public.members (club_id, first_name, last_name, email, active)
  values (v_other, 'Ana', 'Horvat', 'shared@example.com', true)
  returning id into v_other_member;

  insert into public.coaches (club_id, first_name, last_name, email, member_id)
  values (v_club, 'Ana', 'Horvat', 'coach-ana@example.com', v_member)
  returning id into v_coach;

  if not exists (
    select 1 from public.members where id = v_member and club_id = v_club
  ) then
    raise exception 'member record was not preserved';
  end if;

  begin
    insert into public.coaches (club_id, first_name, last_name, email, member_id)
    values (v_club, 'Ana', 'Horvat', 'dup@example.com', v_member);
    raise exception 'duplicate member link was accepted';
  exception
    when unique_violation then
      null;
  end;

  begin
    insert into public.coaches (club_id, first_name, last_name, email, member_id)
    values (v_club, 'Cross', 'Club', 'cross@example.com', v_other_member);
    raise exception 'cross-club member link was accepted';
  exception
    when others then
      if sqlerrm not like '%same club%' then
        raise;
      end if;
  end;

  insert into public.coaches (club_id, first_name, last_name, email)
  values (v_club, 'Email', 'Match', 'shared@example.com')
  returning id into v_second;

  if exists (
    select 1 from public.coaches
    where id = v_second and member_id is not null
  ) then
    raise exception 'email match created a member link';
  end if;

  insert into public.profiles (id, club_id, role, is_owner, coach_access)
  values (v_owner, v_club, 'owner', true, true)
  on conflict (id) do update
    set role = excluded.role,
        is_owner = excluded.is_owner,
        coach_access = excluded.coach_access,
        club_id = excluded.club_id;

  if not exists (
    select 1 from public.profiles
    where id = v_owner
      and role = 'owner'
      and is_owner = true
      and coach_access = true
  ) then
    raise exception 'OWNER coach access overwrote manager identity';
  end if;

  update public.coaches
  set member_id = null
  where id = v_coach;

  if not exists (select 1 from public.members where id = v_member) then
    raise exception 'unlink deleted the member';
  end if;

  if not exists (select 1 from public.coaches where id = v_coach) then
    raise exception 'unlink deleted the coach contact';
  end if;
end
$$;
