-- Isolated Communications E4 delivery checks. Local database only.

create or replace function private.e4_as(p_actor uuid)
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
  member_a_id bigint;
  member_race_id bigint;
  member_b_id bigint;
  parent_a_id bigint;
  draft_id uuid;
  v_campaign_id uuid;
  message_id uuid;
  result jsonb;
  claimed jsonb;
  job_id uuid;
begin
  insert into public.club (id, name, sluzbeni_email) values
    (club_a, 'Club A', 'office-a@example.test'),
    (club_b, 'Club B', 'office-b@example.test');

  insert into public.profiles (id, club_id, role, is_owner, coach_access) values
    (owner_a, club_a, 'owner', true, false),
    (admin_a, club_a, 'admin', false, false),
    (owner_coach_a, club_a, 'coach', true, true),
    (coach_a, club_a, 'coach', false, true),
    (member_user, club_a, 'member', false, false),
    (owner_b, club_b, 'owner', true, false);

  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Ana', 'A', 'ana@example.test')
  returning id into member_a_id;

  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Ria', 'Race', 'cancel-race@example.test')
  returning id into member_race_id;

  insert into public.members (club_id, first_name, last_name, email)
  values (club_b, 'Boris', 'B', 'boris@example.test')
  returning id into member_b_id;

  insert into public.parents (club_id, first_name, last_name, email)
  values (club_a, 'Parent', 'A', 'family@example.test')
  returning id into parent_a_id;

  if exists (select 1 from public.communication_platform_controls where sending_enabled) then
    raise exception 'sending must stay disabled by default';
  end if;

  perform set_config('request.jwt.claim.sub', coach_a::text, true);
  result := public.get_communication_delivery_controls();
  if result->>'code' is distinct from 'forbidden' then
    raise exception 'coach-only must be denied';
  end if;

  perform set_config('request.jwt.claim.sub', member_user::text, true);
  result := public.confirm_communication_campaign_send(gen_random_uuid());
  if result->>'code' is distinct from 'forbidden' then
    raise exception 'member must be denied';
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  result := public.confirm_communication_campaign_send(gen_random_uuid());
  if result->>'code' is distinct from 'unauthenticated' then
    raise exception 'unauthenticated confirm must fail';
  end if;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  result := public.save_communication_sender_settings(
    'Club A', 'reply_enabled', 'office-a@example.test', true, true
  );
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Hello {{member_first_name}}', '<p>Hi {{member_first_name}}</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  result := public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Hello {{member_first_name}}', '<p>Hi {{member_first_name}}</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_a_id), 'includeLinkedGuardians', false)
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'compose update must succeed';
  end if;

  result := public.confirm_communication_campaign_send(draft_id);
  if result->>'code' is distinct from 'sending_disabled' then
    raise exception 'confirm must refuse while sending is disabled';
  end if;
  if exists (select 1 from public.communication_send_jobs) then
    raise exception 'disabled confirm must not queue jobs';
  end if;

  result := public.create_communication_campaign(
    'operational', 'no_reply', 'camp-e4-rpc', null
  );
  v_campaign_id := (result->>'campaign_id')::uuid;
  result := public.add_communication_recipient(
    v_campaign_id, null, 'attacker@evil.test', 'Spoof', 'individual',
    null, null, null, null, null, '{}'::bigint[]
  );
  if result->>'code' is distinct from 'invalid' then
    raise exception 'client-supplied individual emails must be rejected';
  end if;

  result := public.add_communication_recipient(
    v_campaign_id, null, 'attacker@evil.test', 'Ana', 'member',
    member_a_id, null, null, null, null, array[member_a_id]
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'member recipient must resolve from club records';
  end if;
  if exists (
    select 1 from public.communication_recipients
    where public.communication_recipients.campaign_id = v_campaign_id
      and email_normalized = 'attacker@evil.test'
  ) then
    raise exception 'client email must not be stored';
  end if;
  if not exists (
    select 1 from public.communication_recipients
    where public.communication_recipients.campaign_id = v_campaign_id
      and email_normalized = 'ana@example.test'
      and skip_reason is null
  ) then
    raise exception 'resolved member email must be stored';
  end if;

  result := public.add_communication_recipient(
    v_campaign_id, null, 'boris@example.test', 'Boris', 'member',
    member_b_id, null, null, null, null, array[member_b_id]
  );
  if result->>'code' is distinct from 'cross_club' then
    raise exception 'cross-club member recipient must fail';
  end if;

  perform set_config('request.jwt.claim.sub', owner_b::text, true);
  result := public.confirm_communication_campaign_send(draft_id);
  if result->>'code' is distinct from 'not_found' then
    raise exception 'other club must not confirm a foreign draft';
  end if;

  -- Isolated tests may open the database gate. Application code still refuses to send.
  update public.communication_platform_controls
    set sending_enabled = true,
        from_address = 'noreply@mail.abasa.test',
        verified_sending_domain = 'mail.abasa.test'
  where id;

  perform set_config('request.jwt.claim.sub', admin_a::text, true);
  result := public.confirm_communication_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'administrator confirm must queue when the isolated gate is open: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;

  if not exists (
    select 1 from public.communication_messages
    where public.communication_messages.campaign_id = v_campaign_id
      and status = 'queued'
      and recipient_email = 'ana@example.test'
      and snapshot_subject = 'Hello Ana'
      and snapshot_html like '%Club A%'
      and snapshot_html like '%office-a@example.test%'
      and from_address = 'noreply@mail.abasa.test'
      and reply_to_email = 'office-a@example.test'
  ) then
    raise exception 'queued snapshot must preserve personalized content and sender identity';
  end if;

  result := public.confirm_communication_campaign_send(draft_id);
  if result->>'code' is distinct from 'recipients_locked' and result->>'code' is distinct from 'already_submitted' then
    raise exception 'repeat confirm must not create a second send';
  end if;

  select id into message_id
  from public.communication_messages
    where public.communication_messages.campaign_id = v_campaign_id
  limit 1;

  begin
    update public.communication_messages
      set snapshot_html = '<p>changed</p>'
    where id = message_id;
    raise exception 'queued snapshot must stay immutable';
  exception
    when raise_exception then
      if sqlerrm = 'queued snapshot must stay immutable' then
        raise;
      end if;
      if sqlerrm is distinct from 'immutable_sent_snapshot' then
        raise;
      end if;
  end;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.transition_communication_message_status(message_id, 'cancelled');
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'manager must cancel a queued message: %', result;
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  if jsonb_array_length(coalesce(claimed->'jobs', '[]'::jsonb)) <> 0 then
    raise exception 'cancelled jobs must not be claimed';
  end if;

  select j.id into job_id
  from public.communication_send_jobs as j
  where j.campaign_id = v_campaign_id
  limit 1;
  result := public.complete_communication_send_job(job_id, 'unknown', null, 'timeout');
  if result->>'status' is distinct from 'cancelled' then
    raise exception 'cancelled job must not be requeued: %', result;
  end if;
  if exists (
    select 1 from public.communication_send_jobs
    where id = job_id and status is distinct from 'cancelled'
  ) then
    raise exception 'cancelled job status must stay cancelled';
  end if;

  -- Re-open a fresh queued campaign for the remaining delivery checks.
  update public.communication_platform_controls
    set sending_enabled = true
  where id;
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Hello {{member_first_name}}', '<p>Hi {{member_first_name}}</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  result := public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Hello {{member_first_name}}', '<p>Hi {{member_first_name}}</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_a_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'second confirm must queue after cancellation coverage: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;
  select id into message_id
  from public.communication_messages
  where public.communication_messages.campaign_id = v_campaign_id
  limit 1;

  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  if coalesce((claimed->>'ok')::boolean, false) is not true then
    raise exception 'service role must claim jobs';
  end if;
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  if job_id is null then
    raise exception 'claim must return the queued job';
  end if;

  claimed := public.claim_communication_send_jobs('worker-b', 10);
  if jsonb_array_length(coalesce(claimed->'jobs', '[]'::jsonb)) <> 0 then
    raise exception 'concurrent worker must not claim the same job';
  end if;

  result := public.complete_communication_send_job(job_id, 'unknown', null, 'timeout');
  if result->>'status' is distinct from 'unknown' then
    raise exception 'ambiguous timeout must be stored as unknown';
  end if;

  update public.communication_send_jobs
    set next_attempt_at = now()
  where id = job_id;

  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.record_communication_provider_event('re_123', 'evt-early-delivered', 'delivered', now());
  if coalesce((result->>'unmatched')::boolean, false) is not true then
    raise exception 'webhook before provider id must be stored unmatched';
  end if;
  result := public.complete_communication_send_job(job_id, 'submitted', 're_123', null);
  if result->>'status' is distinct from 'submitted' then
    raise exception 'provider acceptance must record submitted';
  end if;
  if not exists (
    select 1 from public.communication_messages
    where id = message_id and status = 'delivered' and provider_message_id = 're_123'
  ) then
    raise exception 'early delivered webhook must apply after provider acceptance';
  end if;

  result := public.complete_communication_send_job(job_id, 'submitted', 're_123', null);
  if coalesce((result->>'duplicate')::boolean, false) is not true then
    raise exception 'duplicate completion must be idempotent';
  end if;

  result := public.record_communication_provider_event('re_123', 'evt-delivered', 'delivered', now());
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'delivered event must apply';
  end if;
  result := public.record_communication_provider_event('re_123', 'evt-delivered', 'delivered', now());
  if result->>'code' is distinct from 'duplicate_event' then
    raise exception 'duplicate webhook event must be rejected';
  end if;
  result := public.record_communication_provider_event('re_123', 'evt-late-sent', 'sent', now());
  if exists (
    select 1 from public.communication_messages
    where id = message_id and status is distinct from 'delivered'
  ) then
    raise exception 'late sent event must not downgrade delivered';
  end if;

  result := public.record_communication_provider_event('re_early', 'evt-early', 'delivered', now());
  if coalesce((result->>'unmatched')::boolean, false) is not true then
    raise exception 'early webhook must be stored until the provider id exists';
  end if;
  if exists (
    select 1 from public.communication_messages
    where club_id = club_b and status = 'delivered'
  ) then
    raise exception 'unknown provider id must not update another club';
  end if;

  result := public.record_communication_provider_event('re_123', 'evt-complaint', 'complained', now());
  if not exists (
    select 1 from public.communication_suppressions
    where club_id = club_a
      and email_normalized = 'ana@example.test'
      and reason = 'complaint'
  ) then
    raise exception 'complaint must create a club suppression';
  end if;

  insert into public.communication_unmatched_provider_events (
    provider, provider_message_id, provider_event_id, event_type, occurred_at
  ) values (
    'resend', 're_123', 'evt-leftover-delivered', 'delivered', now()
  );
  result := public.record_communication_provider_event('re_123', 'evt-leftover-delivered', 'delivered', now());
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'leftover unmatched event must apply after the provider id exists: %', result;
  end if;
  if exists (
    select 1 from public.communication_unmatched_provider_events
    where provider_event_id = 'evt-leftover-delivered'
  ) then
    raise exception 'applied unmatched event must leave the unmatched buffer';
  end if;

  update public.communication_platform_controls
    set sending_enabled = true
  where id;
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Cancel race', '<p>Hi {{member_first_name}}</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  result := public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Cancel race', '<p>Hi {{member_first_name}}</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_race_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'cancel-race confirm must queue: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;
  select id into message_id
  from public.communication_messages
  where public.communication_messages.campaign_id = v_campaign_id
  limit 1;

  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  if job_id is null then
    raise exception 'cancel-race claim must return the queued job';
  end if;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.transition_communication_message_status(message_id, 'cancelled');
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'manager must cancel a claimed queued message: %', result;
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  result := public.complete_communication_send_job(job_id, 'submitted', 're_cancel_late', null);
  if result->>'status' is distinct from 'cancelled' then
    raise exception 'late provider acceptance must keep the cancelled job terminal: %', result;
  end if;
  if not exists (
    select 1 from public.communication_messages
    where id = message_id
      and status = 'cancelled'
      and provider_message_id = 're_cancel_late'
  ) then
    raise exception 'cancelled acceptance must still store the provider message id';
  end if;
  result := public.record_communication_provider_event('re_cancel_late', 'evt-cancel-bounce', 'bounced', now());
  if not exists (
    select 1 from public.communication_suppressions
    where club_id = club_a
      and email_normalized = 'cancel-race@example.test'
      and reason = 'bounce'
  ) then
    raise exception 'bounce after cancelled acceptance must still suppress: %', result;
  end if;

  perform set_config('request.jwt.claim.sub', owner_coach_a::text, true);
  result := public.get_communication_delivery_controls();
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'owner plus coach must read delivery controls';
  end if;
end;
$$;
