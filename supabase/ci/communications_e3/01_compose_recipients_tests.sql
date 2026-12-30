-- Isolated Communications E3 compose and recipient checks. Local database only.

create or replace function private.e3_as(p_actor uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_actor::text, ''), true);
  execute 'set local role authenticated';
end;
$$;

do $$
declare
  club_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  club_b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  owner_a uuid := '11111111-1111-4111-8111-111111111111';
  admin_a uuid := '22222222-2222-4222-8222-222222222222';
  owner_coach_a uuid := '33333333-3333-4333-8333-333333333333';
  coach_a uuid := '44444444-4444-4444-8444-444444444444';
  member_user uuid := '55555555-5555-4555-8555-555555555555';
  owner_b uuid := '66666666-6666-4666-8666-666666666666';
  program_a uuid := '77777777-7777-4777-8777-777777777777';
  program_b uuid := '88888888-8888-4888-8888-888888888888';
  group_a uuid := '99999999-9999-4999-8999-999999999999';
  group_b uuid := 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  coach_row uuid := 'bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  member_ana bigint;
  member_boris bigint;
  member_missing bigint;
  member_invalid bigint;
  member_other bigint;
  parent_shared bigint;
  parent_ok bigint;
  draft_id uuid;
  result jsonb;
  v_campaign_id uuid;
  eligible integer;
  skipped integer;
  messages_before integer;
  events_before integer;
begin
  insert into public.club (id, name, sluzbeni_email) values
    (club_a, 'Club A', 'office-a@example.test'),
    (club_b, 'Club B', 'office-b@example.test')
  on conflict (id) do nothing;

  insert into public.profiles (id, club_id, role, is_owner, coach_access) values
    (owner_a, club_a, 'owner', true, false),
    (admin_a, club_a, 'admin', false, false),
    (owner_coach_a, club_a, 'coach', true, true),
    (coach_a, club_a, 'coach', false, true),
    (member_user, club_a, 'member', false, false),
    (owner_b, club_b, 'owner', true, false)
  on conflict (id) do nothing;

  insert into public.programs (id, club_id, name) values
    (program_a, club_a, 'Youth'),
    (program_b, club_a, 'Juniors');
  insert into public.groups (id, club_id, program_id, name) values
    (group_a, club_a, program_a, 'U12'),
    (group_b, club_a, program_b, 'U14');

  insert into public.members (club_id, first_name, last_name, email, active)
  values (club_a, 'Ana', 'Anic', 'Ana@Example.TEST', true)
  returning id into member_ana;
  insert into public.members (club_id, first_name, last_name, email, active)
  values (club_a, 'Boris', 'Boric', 'shared@example.test', true)
  returning id into member_boris;
  insert into public.members (club_id, first_name, last_name, email, active)
  values (club_a, 'Cvita', 'Cvic', null, true)
  returning id into member_missing;
  insert into public.members (club_id, first_name, last_name, email, active)
  values (club_a, 'Dina', 'Dinic', 'not-an-email', true)
  returning id into member_invalid;
  insert into public.members (club_id, first_name, last_name, email, active)
  values (club_b, 'Other', 'Club', 'other@example.test', true)
  returning id into member_other;

  insert into public.parents (club_id, first_name, last_name, email)
  values (club_a, 'Ivana', 'Anic', 'shared@example.test')
  returning id into parent_shared;
  insert into public.parents (club_id, first_name, last_name, email)
  values (club_a, 'Petar', 'Anic', 'petar@example.test')
  returning id into parent_ok;

  insert into public.members_groups (member_id, group_id) values
    (member_boris, group_a);
  insert into public.members_parents (member_id, parent_id, relation) values
    (member_ana, parent_shared, 'mother'),
    (member_boris, parent_shared, 'mother'),
    (member_ana, parent_ok, 'father');

  insert into public.coaches (id, club_id, first_name, last_name, email, active)
  values (coach_row, club_a, 'Coach', 'One', 'coach@example.test', true);

  select count(*) into messages_before from public.communication_messages;
  select count(*) into events_before from public.communication_delivery_events;

  perform set_config('request.jwt.claim.sub', '', true);
  result := public.prepare_communication_campaign(gen_random_uuid());
  if result->>'code' is distinct from 'unauthenticated' then
    raise exception 'unauthenticated prepare must fail';
  end if;

  perform private.e3_as(coach_a);
  result := public.prepare_communication_campaign(gen_random_uuid());
  if result->>'code' is distinct from 'forbidden' then
    raise exception 'coach prepare must fail';
  end if;

  perform private.e3_as(member_user);
  result := public.update_communication_compose(
    gen_random_uuid(), 'operational', 'no_reply', 'Hi', '<p>Hi</p>', 'Hi', true, '{}'::jsonb
  );
  if result->>'code' is distinct from 'forbidden' then
    raise exception 'member compose must fail';
  end if;

  perform private.e3_as(owner_a);
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Hello', '<p>Hello</p>', 'Hello', null
  );
  draft_id := (result->>'draft_id')::uuid;

  result := public.update_communication_compose(
    draft_id,
    'operational',
    'no_reply',
    'Hello club',
    '<p>Hello</p>',
    'Hello',
    true,
    jsonb_build_object(
      'memberIds', jsonb_build_array(member_ana, member_missing, member_invalid),
      'parentIds', jsonb_build_array(parent_ok),
      'coachIds', jsonb_build_array(coach_row),
      'groupIds', jsonb_build_array(group_a),
      'programIds', jsonb_build_array(program_b),
      'includeLinkedGuardians', true
    )
  );
  if result->>'ok' is distinct from 'true' then
    raise exception 'owner compose save failed: %', result;
  end if;

  result := public.update_communication_compose(
    draft_id,
    'operational',
    'no_reply',
    'Hello club',
    '<p>Hello</p>',
    'Hello',
    true,
    jsonb_build_object('memberIds', jsonb_build_array(member_other))
  );
  if result->>'ok' is distinct from 'true' then
    raise exception 'cross club ids can be stored only until prepare';
  end if;

  result := public.prepare_communication_campaign(draft_id);
  if result->>'code' is distinct from 'cross_club' then
    raise exception 'cross club prepare must fail, got %', result;
  end if;

  result := public.update_communication_compose(
    draft_id,
    'marketing',
    'reply_enabled',
    'Hello club',
    '<p>Hello {{member_first_name}}</p>',
    'Hello',
    true,
    jsonb_build_object(
      'memberIds', jsonb_build_array(member_ana, member_boris, member_missing, member_invalid),
      'parentIds', jsonb_build_array(parent_shared),
      'coachIds', jsonb_build_array(coach_row),
      'groupIds', jsonb_build_array(group_a),
      'includeLinkedGuardians', true,
      'email', 'attacker@example.test'
    )
  );
  if result->>'code' is distinct from 'invalid_selection' then
    raise exception 'client emails must be rejected';
  end if;

  perform public.save_communication_preference('ana@example.test', true, true, true);
  perform public.add_communication_suppression('coach@example.test', 'unsubscribe', 'marketing', null);

  result := public.update_communication_compose(
    draft_id,
    'operational',
    'reply_enabled',
    'Hello club',
    '<p>Hello</p>',
    'Hello',
    true,
    jsonb_build_object(
      'memberIds', jsonb_build_array(member_ana, member_boris, member_missing, member_invalid),
      'parentIds', jsonb_build_array(parent_shared),
      'coachIds', jsonb_build_array(coach_row),
      'groupIds', jsonb_build_array(group_a),
      'includeLinkedGuardians', true
    )
  );
  if result->>'ok' is distinct from 'true' then
    raise exception 'marketing compose save failed: %', result;
  end if;

  result := public.prepare_communication_campaign(draft_id);
  if result->>'ok' is distinct from 'true' or result->>'status' is distinct from 'draft' then
    raise exception 'prepare must stay draft: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;

  execute 'reset role';

  if exists (
    select 1 from public.communication_campaigns
    where id = v_campaign_id and (status is distinct from 'draft' or queued_at is not null)
  ) then
    raise exception 'campaign entered a delivery state';
  end if;

  if (select count(*) from public.communication_messages) <> messages_before then
    raise exception 'prepare created messages';
  end if;
  if (select count(*) from public.communication_delivery_events) <> events_before then
    raise exception 'prepare created delivery events';
  end if;
  if exists (
    select 1 from public.communication_messages where provider_message_id is not null
  ) then
    raise exception 'provider id generated';
  end if;

  select count(*) into eligible
  from public.communication_recipients as r
  where r.campaign_id = v_campaign_id and r.skip_reason is null;
  select count(*) into skipped
  from public.communication_recipients as r
  where r.campaign_id = v_campaign_id and r.skip_reason is not null;

  if eligible < 1 then
    raise exception 'expected at least one eligible marketing recipient';
  end if;
  if skipped < 1 then
    raise exception 'excluded recipients were discarded';
  end if;
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id and r.skip_reason = 'missing_email'
  ) then
    raise exception 'missing email not classified';
  end if;
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id and r.skip_reason = 'invalid_email'
  ) then
    raise exception 'invalid email not classified';
  end if;
  -- Operational prepare classifies delivery problems. Marketing consent is checked below.
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.email_normalized = 'shared@example.test'
      and r.skip_reason is null
  ) then
    raise exception 'shared address missing eligible row';
  end if;
  if (
    select count(*) from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.email_normalized = 'shared@example.test'
      and r.skip_reason is null
  ) <> 1 then
    raise exception 'shared address was not deduplicated';
  end if;
  if exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.email_normalized = 'shared@example.test'
      and r.skip_reason is null
      and r.member_id is not null
      and coalesce(array_length(r.related_member_ids, 1), 0) > 1
  ) then
    raise exception 'shared address kept a single member identity';
  end if;
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.parent_id = parent_shared
      and r.related_member_ids @> array[member_ana, member_boris]
  ) then
    raise exception 'explicit shared parent missed a linked member';
  end if;

  perform private.e3_as(owner_b);
  result := public.prepare_communication_campaign(draft_id);
  if result->>'code' is distinct from 'not_found' then
    raise exception 'other club must not prepare foreign draft';
  end if;

  perform private.e3_as(admin_a);
  result := public.prepare_communication_campaign(draft_id);
  if result->>'ok' is distinct from 'true' then
    raise exception 'administrator prepare failed';
  end if;

  perform private.e3_as(owner_a);
  result := public.update_communication_compose(
    draft_id, 'marketing', 'no_reply', 'Hello club', '<p>Hello</p>', 'Hello', true,
    jsonb_build_object(
      'memberIds', jsonb_build_array(member_ana, member_boris),
      'coachIds', jsonb_build_array(coach_row),
      'includeLinkedGuardians', false
    )
  );
  if result->>'ok' is distinct from 'true' then
    raise exception 'marketing compose save failed';
  end if;
  result := public.prepare_communication_campaign(draft_id);
  if result->>'ok' is distinct from 'true' then
    raise exception 'marketing prepare failed: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;
  execute 'reset role';
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.email_normalized = 'ana@example.test'
      and r.skip_reason is null
  ) then
    raise exception 'marketing consent recipient missing';
  end if;
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.email_normalized = 'shared@example.test'
      and r.skip_reason = 'preference'
  ) then
    raise exception 'marketing consent was not fail-closed';
  end if;
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id and r.skip_reason = 'unsubscribed'
  ) then
    raise exception 'unsubscribe not classified';
  end if;

  perform private.e3_as(owner_coach_a);
  result := public.update_communication_compose(
    draft_id, 'operational', 'no_reply', 'Hello club', '<p>Hello</p>', 'Hello', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_ana), 'includeLinkedGuardians', false)
  );
  if result->>'ok' is distinct from 'true' then
    raise exception 'owner+coach compose failed';
  end if;

  execute 'reset role';
  insert into public.members_parents (member_id, parent_id, relation)
  values (member_other, parent_ok, 'guardian');

  perform private.e3_as(owner_a);
  result := public.update_communication_compose(
    draft_id, 'operational', 'no_reply', 'Hello club', '<p>Hello</p>', 'Hello', true,
    jsonb_build_object(
      'memberIds', jsonb_build_array(member_ana),
      'includeLinkedGuardians', true
    )
  );
  if result->>'ok' is distinct from 'true' then
    raise exception 'audience compose save failed';
  end if;
  result := public.prepare_communication_campaign(draft_id);
  if result->>'ok' is distinct from 'true' then
    raise exception 'cross-club parent link aborted prepare: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;
  execute 'reset role';
  if exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and member_other = any (r.related_member_ids)
  ) then
    raise exception 'foreign member leaked into related members';
  end if;
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.parent_id = parent_shared
      and r.related_member_ids @> array[member_ana]
      and not (r.related_member_ids @> array[member_boris])
  ) then
    raise exception 'linked guardian was not scoped to the selected audience';
  end if;
end;
$$;
