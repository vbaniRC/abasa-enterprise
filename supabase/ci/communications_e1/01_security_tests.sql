-- Isolated Communications E1 authorization, isolation, and integrity checks.

create or replace function private.e1_as(p_actor uuid)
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
  member_a uuid := '55555555-5555-4555-8555-555555555555';
  owner_b uuid := '66666666-6666-4666-8666-666666666666';
  member_a_id bigint;
  member_b_id bigint;
  parent_a_id bigint;
  result jsonb;
  template_a uuid;
  template_b uuid;
  draft_a uuid;
  campaign_a uuid;
  campaign_b uuid;
  campaign_extra uuid;
  campaign_cancel uuid;
  campaign_mix uuid;
  message_a uuid;
  message_extra uuid;
  message_cancel uuid;
  message_mix_sent uuid;
  message_mix_draft uuid;
  message_mix_failed uuid;
  reply_snapshot text;
  seen integer;
begin
  insert into public.club (id, name, sluzbeni_email) values
    (club_a, 'Club A', 'office-a@example.test'),
    (club_b, 'Club B', 'office-b@example.test');

  insert into public.profiles (id, club_id, role, is_owner, coach_access) values
    (owner_a, club_a, 'owner', true, false),
    (admin_a, club_a, 'admin', false, false),
    (owner_coach_a, club_a, 'coach', true, true),
    (coach_a, club_a, 'coach', false, true),
    (member_a, club_a, 'member', false, false),
    (owner_b, club_b, 'owner', true, false);

  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Ana', 'A', 'ana@example.test')
  returning id into member_a_id;

  insert into public.members (club_id, first_name, last_name, email)
  values (club_b, 'Boris', 'B', 'boris@example.test')
  returning id into member_b_id;

  insert into public.parents (club_id, first_name, last_name, email)
  values (club_a, 'Parent', 'A', 'family@example.test')
  returning id into parent_a_id;

  perform set_config('request.jwt.claim.sub', '', true);
  result := public.create_communication_template(
    'Welcome', 'operational', 'Hello', '<p>Hi</p>', 'Hi'
  );
  if result->>'code' is distinct from 'unauthenticated' then
    raise exception 'unauthenticated create must fail';
  end if;

  perform set_config('request.jwt.claim.sub', coach_a::text, true);
  result := public.create_communication_template(
    'Welcome', 'operational', 'Hello', '<p>Hi</p>', 'Hi'
  );
  if result->>'code' is distinct from 'forbidden' then
    raise exception 'coach-only must be denied';
  end if;

  perform set_config('request.jwt.claim.sub', member_a::text, true);
  result := public.create_communication_template(
    'Welcome', 'operational', 'Hello', '<p>Hi</p>', 'Hi'
  );
  if result->>'code' is distinct from 'forbidden' then
    raise exception 'member must be denied';
  end if;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  result := public.create_communication_template(
    'Welcome', 'newsletter', 'Hello', '<p>Hi</p>', 'Hi'
  );
  if result->>'code' is distinct from 'invalid_category' then
    raise exception 'invalid category must be rejected';
  end if;

  result := public.create_communication_template(
    'Welcome', 'operational', 'Hello', '<p>Hi</p>', 'Hi'
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'owner must create a template';
  end if;
  template_a := (result->>'template_id')::uuid;

  perform set_config('request.jwt.claim.sub', admin_a::text, true);
  result := public.create_communication_draft(
    'financial', 'reply_enabled', 'Invoice', '<p>Pay</p>', 'Pay', template_a
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'administrator must create a draft';
  end if;
  draft_a := (result->>'draft_id')::uuid;

  perform set_config('request.jwt.claim.sub', owner_coach_a::text, true);
  result := public.save_communication_sender_settings(
    'Club A', 'reply_enabled', 'office-a@example.test', true, true
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'owner plus coach must save sender settings';
  end if;
  if coalesce((result->>'reply_ready')::boolean, false) is not true then
    raise exception 'confirmed reply-to must be ready';
  end if;
  if result->>'reply_to_candidate' is distinct from 'office-a@example.test' then
    raise exception 'club official email must be the reply-to candidate';
  end if;

  result := public.create_communication_campaign(
    'operational', 'reply_enabled', 'camp-a-1', draft_a
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'owner coach must create a campaign';
  end if;
  campaign_a := (result->>'campaign_id')::uuid;

  result := public.create_communication_message(
    campaign_a, 'Hello', '<p>Hi</p>', 'Hi'
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'message create failed';
  end if;
  message_a := (result->>'message_id')::uuid;

  result := public.add_communication_recipient(
    campaign_a, message_a, 'family@example.test', 'Parent A', 'parent',
    member_a_id, parent_a_id, null, null, null, array[member_a_id]
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'recipient create failed';
  end if;

  result := public.add_communication_recipient(
    campaign_a, message_a, 'Family@example.test', 'Parent A again', 'parent',
    member_a_id, parent_a_id, null, null, null, array[member_a_id]
  );
  if result->>'skip_reason' is distinct from 'duplicate' then
    raise exception 'duplicate campaign email must be skipped';
  end if;

  result := public.add_communication_recipient(
    campaign_a, message_a, 'not-an-email', 'Bad', 'individual',
    null, null, null, null, null, '{}'::bigint[]
  );
  if result->>'skip_reason' is distinct from 'invalid_email' then
    raise exception 'invalid email must be skipped';
  end if;

  result := public.transition_communication_message_status(message_a, 'delivered');
  if result->>'code' is distinct from 'invalid_transition' then
    raise exception 'provider acceptance path must not jump to delivered';
  end if;

  result := public.transition_communication_message_status(message_a, 'queued');
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'draft to queued must succeed';
  end if;
  if not exists (
    select 1
    from public.communication_campaigns
    where id = campaign_a
      and status = 'queued'
      and queued_at is not null
  ) then
    raise exception 'campaign lifecycle must follow queued messages';
  end if;

  begin
    update public.communication_messages
      set snapshot_subject = 'Changed'
    where id = message_a;
    raise exception 'queued snapshot must be immutable';
  exception
    when raise_exception then
      if sqlerrm = 'queued snapshot must be immutable' then
        raise;
      end if;
      if sqlerrm is distinct from 'immutable_sent_snapshot' then
        raise;
      end if;
  end;

  result := public.transition_communication_message_status(message_a, 'sending');
  result := public.transition_communication_message_status(message_a, 'sent');
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'sending to sent must succeed';
  end if;

  -- Delivery events are recorded by the trusted server path with no user JWT.
  perform set_config('request.jwt.claim.sub', '', true);
  result := public.record_communication_delivery_event(
    message_a, 'evt-1', 'delivered', now()
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'delivery event must append';
  end if;

  result := public.record_communication_delivery_event(
    message_a, 'evt-1', 'delivered', now()
  );
  if result->>'code' is distinct from 'duplicate_event' then
    raise exception 'duplicate provider event must be rejected';
  end if;

  result := public.record_communication_delivery_event(
    message_a, 'evt-late-sent', 'sent', now()
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'late event may append';
  end if;
  if exists (
    select 1 from public.communication_messages
    where id = message_a and status is distinct from 'delivered'
  ) then
    raise exception 'late webhook must not downgrade delivered';
  end if;
  if not exists (
    select 1
    from public.communication_campaigns
    where id = campaign_a
      and status = 'delivered'
      and completed_at is not null
  ) then
    raise exception 'campaign lifecycle must follow delivered messages';
  end if;

  begin
    update public.communication_delivery_events
      set event_type = 'failed'
    where provider_event_id = 'evt-1';
    raise exception 'delivery events must be append-only';
  exception
    when raise_exception then
      if sqlerrm = 'delivery events must be append-only' then
        raise;
      end if;
      if sqlerrm is distinct from 'append_only' then
        raise;
      end if;
  end;

  perform set_config('request.jwt.claim.sub', owner_b::text, true);
  result := public.create_communication_template(
    'Club B', 'marketing', 'News', '<p>B</p>', 'B'
  );
  template_b := (result->>'template_id')::uuid;
  result := public.create_communication_campaign(
    'marketing', 'no_reply', 'camp-b-1', null
  );
  campaign_b := (result->>'campaign_id')::uuid;

  result := public.create_communication_message(campaign_a, 'Nope', '<p>x</p>', 'x');
  if result->>'code' is distinct from 'cross_club' then
    raise exception 'club B must not write club A campaign messages';
  end if;

  result := public.transition_communication_message_status(message_a, 'complained');
  if result->>'code' is distinct from 'cross_club' then
    raise exception 'club B must not change club A message status';
  end if;

  begin
    insert into public.communication_drafts (
      club_id, template_id, category, reply_mode, subject
    ) values (
      club_b, template_a, 'operational', 'no_reply', 'cross'
    );
    raise exception 'cross-tenant template reference must fail';
  exception
    when raise_exception then
      if sqlerrm = 'cross-tenant template reference must fail' then
        raise;
      end if;
      if sqlerrm is distinct from 'cross_club_reference' then
        raise;
      end if;
  end;

  begin
    insert into public.communication_recipients (
      club_id, campaign_id, email_normalized, source_kind, member_id
    ) values (
      club_b, campaign_b, 'boris@example.test', 'member', member_a_id
    );
    raise exception 'cross-tenant member reference must fail';
  exception
    when raise_exception then
      if sqlerrm = 'cross-tenant member reference must fail' then
        raise;
      end if;
      if sqlerrm is distinct from 'cross_club_reference' then
        raise;
      end if;
  end;

  -- Direct table access under authenticated RLS.
  perform private.e1_as(owner_a);
  select count(*) into seen from public.communication_templates;
  if seen <> 1 then
    raise exception 'club A manager must see only club A templates, saw %', seen;
  end if;

  select count(*) into seen
  from public.communication_templates
  where club_id = club_b;
  if seen <> 0 then
    raise exception 'club A must not read club B templates';
  end if;

  begin
    insert into public.communication_templates (
      club_id, name, category, subject
    ) values (
      club_b, 'Hijack', 'operational', 'Nope'
    );
    raise exception 'authenticated insert must be denied';
  exception
    when insufficient_privilege then
      null;
  end;

  begin
    update public.communication_templates
      set name = 'Hijacked'
    where id = template_b;
    raise exception 'authenticated update must be denied';
  exception
    when insufficient_privilege then
      null;
  end;

  perform private.e1_as(coach_a);
  select count(*) into seen from public.communication_templates;
  if seen <> 0 then
    raise exception 'coach-only must not read communications tables';
  end if;

  perform private.e1_as(member_a);
  select count(*) into seen from public.communication_messages;
  if seen <> 0 then
    raise exception 'member must not read communications tables';
  end if;

  execute 'set local role anon';
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.get_communication_sender_settings();
    raise exception 'anon must not execute communications RPCs';
  exception
    when insufficient_privilege then
      null;
  end;

  -- Reply-enabled sending fails closed without a confirmed Reply-To.
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', owner_b::text, true);
  result := public.create_communication_message(campaign_b, 'B', '<p>B</p>', 'B');
  -- campaign_b is no_reply, so queueing is allowed without reply-to.
  result := public.transition_communication_message_status(
    (result->>'message_id')::uuid, 'queued'
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'no-reply campaign may queue without reply-to';
  end if;

  result := public.create_communication_campaign(
    'operational', 'reply_enabled', 'camp-b-2', null
  );
  campaign_b := (result->>'campaign_id')::uuid;
  result := public.create_communication_message(campaign_b, 'Need reply', '<p>B</p>', 'B');
  result := public.transition_communication_message_status(
    (result->>'message_id')::uuid, 'queued'
  );
  if result->>'code' is distinct from 'missing_reply_to' then
    raise exception 'reply-enabled queue must fail closed without confirmed reply-to';
  end if;

  -- Club no-reply must not unlock a reply-enabled campaign.
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  result := public.save_communication_sender_settings(
    'Club A', 'no_reply', 'office-a@example.test', true, true
  );
  result := public.create_communication_campaign(
    'operational', 'reply_enabled', 'camp-a-reply-bypass', null
  );
  campaign_extra := (result->>'campaign_id')::uuid;
  result := public.create_communication_message(
    campaign_extra, 'Need reply', '<p>Hi</p>', 'Hi'
  );
  message_extra := (result->>'message_id')::uuid;
  result := public.save_communication_sender_settings(
    'Club A', 'no_reply', null, false, true
  );
  result := public.transition_communication_message_status(message_extra, 'queued');
  if result->>'code' is distinct from 'missing_reply_to' then
    raise exception 'club no-reply must not bypass campaign reply-to';
  end if;

  result := public.save_communication_sender_settings(
    'Club A', 'reply_enabled', 'office-a@example.test', true, true
  );
  result := public.transition_communication_message_status(message_extra, 'queued');
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'confirmed reply-to must allow queueing';
  end if;
  select reply_to_email into reply_snapshot
  from public.communication_messages
  where id = message_extra;
  if reply_snapshot is distinct from 'office-a@example.test' then
    raise exception 'queued snapshot must store the confirmed reply-to';
  end if;

  result := public.add_communication_recipient(
    campaign_extra, message_extra, 'late@example.test', 'Late', 'individual',
    null, null, null, null, null, '{}'::bigint[]
  );
  if result->>'code' is distinct from 'recipients_locked' then
    raise exception 'recipients must lock after queueing';
  end if;

  result := public.create_communication_campaign(
    'operational', 'no_reply', 'camp-a-mismatch', null
  );
  campaign_extra := (result->>'campaign_id')::uuid;
  result := public.add_communication_recipient(
    campaign_extra, message_a, 'mismatch@example.test', 'Mismatch', 'individual',
    null, null, null, null, null, '{}'::bigint[]
  );
  if result->>'code' is distinct from 'invalid' then
    raise exception 'recipient message must belong to the same campaign';
  end if;

  result := public.add_communication_recipient(
    campaign_extra, null, 'related@example.test', 'Related', 'member',
    member_a_id, null, null, null, null, array[member_b_id]
  );
  if result->>'code' is distinct from 'cross_club' then
    raise exception 'related member ids must stay in the caller club';
  end if;

  result := public.create_communication_campaign(
    'operational', 'no_reply', 'camp-a-early-event', null
  );
  campaign_extra := (result->>'campaign_id')::uuid;
  result := public.create_communication_message(
    campaign_extra, 'Early', '<p>Hi</p>', 'Hi'
  );
  message_extra := (result->>'message_id')::uuid;
  result := public.transition_communication_message_status(message_extra, 'queued');
  result := public.transition_communication_message_status(message_extra, 'sending');

  perform set_config('request.jwt.claim.sub', '', true);
  result := public.record_communication_delivery_event(
    message_extra, 'evt-early-delivered', 'delivered', now()
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'early delivery event must append';
  end if;
  if exists (
    select 1 from public.communication_messages
    where id = message_extra and status is distinct from 'sending'
  ) then
    raise exception 'early delivered event must not skip sent';
  end if;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  result := public.transition_communication_message_status(message_extra, 'sent');
  if result->>'status' is distinct from 'delivered' then
    raise exception 'pending delivered event must apply after sent';
  end if;

  -- Draft recipient delete must work, and later member deletion must not be blocked.
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  result := public.create_communication_campaign(
    'operational', 'no_reply', 'camp-a-delete', null
  );
  campaign_extra := (result->>'campaign_id')::uuid;
  result := public.create_communication_message(
    campaign_extra, 'Delete', '<p>Hi</p>', 'Hi'
  );
  message_extra := (result->>'message_id')::uuid;
  result := public.add_communication_recipient(
    campaign_extra, message_extra, 'ana@example.test', 'Ana', 'member',
    member_a_id, null, null, null, null, array[member_a_id]
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'draft recipient create must succeed';
  end if;

  delete from public.communication_recipients
  where id = (result->>'recipient_id')::uuid;

  result := public.add_communication_recipient(
    campaign_extra, message_extra, 'ana@example.test', 'Ana', 'member',
    member_a_id, null, null, null, null, array[member_a_id]
  );
  result := public.transition_communication_message_status(message_extra, 'queued');
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'queued campaign must lock new recipients';
  end if;

  delete from public.members where id = member_a_id;
  if exists (
    select 1
    from public.communication_recipients
    where campaign_id = campaign_extra
      and member_id is not null
  ) then
    raise exception 'member deletion must clear recipient member_id';
  end if;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  result := public.create_communication_campaign(
    'operational', 'no_reply', 'camp-a-cancel', null
  );
  campaign_cancel := (result->>'campaign_id')::uuid;
  result := public.create_communication_message(
    campaign_cancel, 'Cancel', '<p>Hi</p>', 'Hi'
  );
  message_cancel := (result->>'message_id')::uuid;
  result := public.transition_communication_message_status(message_cancel, 'cancelled');
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'draft cancellation must succeed';
  end if;
  if not exists (
    select 1
    from public.communication_campaigns
    where id = campaign_cancel
      and status = 'cancelled'
      and queued_at is null
  ) then
    raise exception 'cancelled drafts must not receive a queue timestamp';
  end if;

  result := public.create_communication_campaign(
    'operational', 'no_reply', 'camp-a-mix', null
  );
  campaign_mix := (result->>'campaign_id')::uuid;
  result := public.create_communication_message(
    campaign_mix, 'Sent', '<p>Hi</p>', 'Hi'
  );
  message_mix_sent := (result->>'message_id')::uuid;
  result := public.create_communication_message(
    campaign_mix, 'Draft', '<p>Hi</p>', 'Hi'
  );
  message_mix_draft := (result->>'message_id')::uuid;
  result := public.transition_communication_message_status(message_mix_sent, 'queued');
  result := public.transition_communication_message_status(message_mix_sent, 'sending');
  result := public.transition_communication_message_status(message_mix_sent, 'sent');
  if not exists (
    select 1
    from public.communication_campaigns
    where id = campaign_mix
      and status = 'sent'
      and completed_at is null
  ) then
    raise exception 'draft leftovers must not hide a sent campaign';
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  result := public.record_communication_delivery_event(
    message_mix_sent, 'evt-mix-delivered', 'delivered', now()
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'mixed campaign delivery event must append';
  end if;
  if not exists (
    select 1
    from public.communication_campaigns
    where id = campaign_mix
      and status = 'delivered'
      and completed_at is null
  ) then
    raise exception 'delivered campaigns must not regress to draft';
  end if;
  perform set_config('request.jwt.claim.sub', owner_a::text, true);

  result := public.create_communication_message(
    campaign_mix, 'Failed', '<p>Hi</p>', 'Hi'
  );
  if result->>'code' is distinct from 'recipients_locked' then
    raise exception 'locked campaign must not accept another message';
  end if;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  result := public.create_communication_campaign(
    'operational', 'no_reply', 'camp-a-partial', null
  );
  campaign_extra := (result->>'campaign_id')::uuid;
  result := public.create_communication_message(
    campaign_extra, 'Still sent', '<p>Hi</p>', 'Hi'
  );
  message_mix_sent := (result->>'message_id')::uuid;
  result := public.create_communication_message(
    campaign_extra, 'Will fail', '<p>Hi</p>', 'Hi'
  );
  message_mix_failed := (result->>'message_id')::uuid;
  result := public.transition_communication_message_status(message_mix_sent, 'queued');
  result := public.transition_communication_message_status(message_mix_sent, 'sending');
  result := public.transition_communication_message_status(message_mix_sent, 'sent');
  result := public.transition_communication_message_status(message_mix_failed, 'queued');
  result := public.transition_communication_message_status(message_mix_failed, 'sending');
  result := public.transition_communication_message_status(message_mix_failed, 'sent');

  perform set_config('request.jwt.claim.sub', '', true);
  result := public.record_communication_delivery_event(
    message_mix_failed, 'evt-mix-fail', 'failed', now()
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'failed delivery event must append';
  end if;
  if not exists (
    select 1
    from public.communication_campaigns
    where id = campaign_extra
      and status = 'sent'
      and completed_at is null
  ) then
    raise exception 'unfinished sends must outrank a failed sibling message';
  end if;

  result := public.record_communication_delivery_event(
    message_extra, '', 'sent', now()
  );
  if result->>'code' is distinct from 'invalid' then
    raise exception 'empty provider event id must be rejected';
  end if;
end;
$$;
