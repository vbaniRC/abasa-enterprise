-- Isolated C8 authorization and club-isolation checks.

do $$
declare
  club_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  club_b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  owner_a uuid := '11111111-1111-4111-8111-111111111111';
  admin_a uuid := '22222222-2222-4222-8222-222222222222';
  owner_coach_a uuid := '33333333-3333-4333-8333-333333333333';
  coach_a uuid := '44444444-4444-4444-8444-444444444444';
  member_a uuid := '55555555-5555-4555-8555-555555555555';
  owner_b uuid := '66666666-6666-4666-8666-666666666666';
  result jsonb;
  seen text;
begin
  insert into public.club (id, name) values
    (club_a, 'Club A'),
    (club_b, 'Club B');

  insert into public.profiles (id, club_id, role, is_owner, coach_access) values
    (owner_a, club_a, 'owner', true, false),
    (admin_a, club_a, 'admin', false, false),
    (owner_coach_a, club_a, 'coach', true, true),
    (coach_a, club_a, 'coach', false, true),
    (member_a, club_a, 'member', false, false),
    (owner_b, club_b, 'owner', true, false);

  -- Missing row defaults to coach.
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  if public.get_club_coach_terminology() is distinct from 'coach' then
    raise exception 'missing setting must default to coach';
  end if;

  result := public.save_club_coach_terminology('teacher');
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'owner must be able to save terminology';
  end if;
  if public.get_club_coach_terminology() is distinct from 'teacher' then
    raise exception 'owner save must be visible in the same club';
  end if;

  perform set_config('request.jwt.claim.sub', admin_a::text, true);
  result := public.save_club_coach_terminology('instructor');
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'administrator must be able to save terminology';
  end if;

  perform set_config('request.jwt.claim.sub', owner_coach_a::text, true);
  result := public.save_club_coach_terminology('mentor');
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'owner plus coach must retain terminology access';
  end if;

  perform set_config('request.jwt.claim.sub', coach_a::text, true);
  result := public.save_club_coach_terminology('leader');
  if result->>'code' is distinct from 'forbidden' then
    raise exception 'coach-only must not change terminology';
  end if;
  if public.get_club_coach_terminology() is distinct from 'mentor' then
    raise exception 'coach-only read must stay club scoped';
  end if;

  perform set_config('request.jwt.claim.sub', member_a::text, true);
  result := public.save_club_coach_terminology('trainer');
  if result->>'code' is distinct from 'forbidden' then
    raise exception 'member must not change terminology';
  end if;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  result := public.save_club_coach_terminology('wizard');
  if result->>'code' is distinct from 'invalid' then
    raise exception 'invalid terminology must be rejected';
  end if;

  result := public.save_club_coach_terminology('coach');
  if public.get_club_coach_terminology() is distinct from 'coach' then
    raise exception 'restore default must save coach';
  end if;

  result := public.save_club_coach_terminology('teacher');
  perform set_config('request.jwt.claim.sub', owner_b::text, true);
  if public.get_club_coach_terminology() is distinct from 'coach' then
    raise exception 'club B must keep its own default terminology';
  end if;
  result := public.save_club_coach_terminology('trainer');
  if public.get_club_coach_terminology() is distinct from 'trainer' then
    raise exception 'club B save must stay in club B';
  end if;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  if public.get_club_coach_terminology() is distinct from 'teacher' then
    raise exception 'club A terminology must not leak from club B';
  end if;

  select coach_terminology into seen
  from public.club_organization_settings
  where club_id = club_b;
  -- Direct table reads are constrained by RLS in the application path.
  -- This isolated check uses the security definer getter above.
  if seen is distinct from 'trainer' then
    raise exception 'club B row must store trainer';
  end if;
end;
$$;
