-- Isolated E4 retry-ceiling and send-time eligibility checks. Local database only.

do $$
declare
  club_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  club_b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  owner_a uuid := '11111111-1111-4111-8111-111111111111';
  owner_b uuid := '66666666-6666-4666-8666-666666666666';
  member_retry_id bigint;
  member_unknown_suppress_id bigint;
  member_lease_id bigint;
  member_bounce_id bigint;
  member_complaint_id bigint;
  member_unsub_id bigint;
  member_category_id bigint;
  member_global_id bigint;
  member_cross_id bigint;
  member_race_id bigint;
  member_pref_id bigint;
  member_market_id bigint;
  draft_id uuid;
  v_campaign_id uuid;
  message_id uuid;
  job_id uuid;
  result jsonb;
  claimed jsonb;
  v_key text;
  v_attempts integer;
begin
  update public.communication_platform_controls
    set sending_enabled = true,
        from_address = 'noreply@mail.abasa.test',
        verified_sending_domain = 'mail.abasa.test',
        max_retry_attempts = 2
  where id;

  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Retry', 'Case', 'retry-case@example.test')
  returning id into member_retry_id;
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'UnknownSuppress', 'Case', 'unknown-suppress@example.test')
  returning id into member_unknown_suppress_id;
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Lease', 'Case', 'lease-case@example.test')
  returning id into member_lease_id;
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Bounce', 'Case', 'bounce-case@example.test')
  returning id into member_bounce_id;
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Complaint', 'Case', 'complaint-case@example.test')
  returning id into member_complaint_id;
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Unsub', 'Case', 'unsub-case@example.test')
  returning id into member_unsub_id;
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Category', 'Case', 'category-case@example.test')
  returning id into member_category_id;
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Global', 'Case', 'global-case@example.test')
  returning id into member_global_id;
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Cross', 'Case', 'cross-case@example.test')
  returning id into member_cross_id;
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Race', 'Case', 'race-case@example.test')
  returning id into member_race_id;
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Pref', 'Case', 'pref-case@example.test')
  returning id into member_pref_id;
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Market', 'Case', 'market-case@example.test')
  returning id into member_market_id;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';

  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Retry', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  result := public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Retry', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_retry_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'retry confirm must queue: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;

  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';

  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  v_key := (claimed->'jobs'->0)->>'idempotency_key';
  if job_id is null or v_key is null then
    raise exception 'first unknown claim must return the job';
  end if;
  if ((claimed->'jobs'->0)->>'attempt_count')::integer <> 1 then
    raise exception 'first claim must increment attempt_count to 1';
  end if;

  result := public.complete_communication_send_job(job_id, 'unknown', null, 'timeout');
  if result->>'status' is distinct from 'unknown' then
    raise exception 'first ambiguous timeout must stay unknown: %', result;
  end if;

  update public.communication_send_jobs
    set next_attempt_at = now()
  where id = job_id;

  claimed := public.claim_communication_send_jobs('worker-b', 10);
  if ((claimed->'jobs'->0)->>'job_id')::uuid is distinct from job_id then
    raise exception 'unknown retry must reclaim the same job';
  end if;
  if (claimed->'jobs'->0)->>'idempotency_key' is distinct from v_key then
    raise exception 'unknown retry must keep the same idempotency key';
  end if;
  if ((claimed->'jobs'->0)->>'attempt_count')::integer <> 2 then
    raise exception 'retry claim must increment attempt_count';
  end if;

  result := public.complete_communication_send_job(job_id, 'unknown', null, 'timeout');
  if result->>'status' is distinct from 'reconcile' then
    raise exception 'exhausted unknown outcome must require reconciliation: %', result;
  end if;
  if not exists (
    select 1 from public.communication_send_jobs
    where id = job_id
      and status = 'reconcile'
      and attempt_count = 2
      and last_error_code = 'timeout'
      and idempotency_key = v_key
  ) then
    raise exception 'reconcile must preserve attempts, reason, and idempotency key';
  end if;

  claimed := public.claim_communication_send_jobs('worker-a', 10);
  if jsonb_array_length(coalesce(claimed->'jobs', '[]'::jsonb)) <> 0 then
    raise exception 'exhausted jobs must not be submitted again';
  end if;

  update public.communication_platform_controls
    set max_queued_per_club = 1
  where id;
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Queue limit', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Queue limit', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_lease_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if result->>'code' is distinct from 'queue_limit' then
    raise exception 'reconcile jobs must still consume the club queue limit: %', result;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  update public.communication_platform_controls
    set max_queued_per_club = 500
  where id;
  claimed := public.claim_communication_send_jobs('worker-b', 10);
  if jsonb_array_length(coalesce(claimed->'jobs', '[]'::jsonb)) <> 0 then
    raise exception 'concurrent workers must not bypass the retry ceiling';
  end if;

  result := public.complete_communication_send_job(job_id, 'unknown', null, 'timeout');
  if result->>'status' is distinct from 'reconcile' then
    raise exception 'reconcile completion must stay terminal: %', result;
  end if;

  -- Unknown outcome followed by suppression must reconcile, not cancel.
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Unknown suppress', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Unknown suppress', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_unknown_suppress_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'unknown-suppress confirm must queue: %', result;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.complete_communication_send_job(job_id, 'unknown', null, 'timeout');
  update public.communication_send_jobs set next_attempt_at = now() where id = job_id;
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  if coalesce((claimed->'jobs'->0->>'prior_unknown')::boolean, false) is not true then
    raise exception 'unknown retry claim must expose prior_unknown';
  end if;
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.add_communication_suppression('unknown-suppress@example.test', 'bounce', null, null);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  result := public.revalidate_communication_send_job(job_id);
  if result->>'skip_reason' is distinct from 'suppressed' then
    raise exception 'unknown retry must still see later suppression: %', result;
  end if;
  result := public.complete_communication_send_job(job_id, 'suppressed', null, 'suppressed');
  if result->>'status' is distinct from 'reconcile' then
    raise exception 'suppressed unknown retry must reconcile rather than cancel: %', result;
  end if;
  if exists (
    select 1 from public.communication_messages as m
    join public.communication_send_jobs as j on j.message_id = m.id
    where j.id = job_id and (m.status = 'cancelled' or j.status = 'cancelled')
  ) then
    raise exception 'unknown retry must not cancel a possibly accepted send';
  end if;
  result := public.complete_communication_send_job(job_id, 'dead', null, 'eligibility_unavailable');
  if result->>'status' is distinct from 'reconcile' then
    raise exception 'eligibility failure after unknown must stay reconcilable: %', result;
  end if;

  -- Lease expiry must not reset attempts.
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Lease', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  result := public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Lease', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_lease_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'lease confirm must queue: %', result;
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  select attempt_count into v_attempts from public.communication_send_jobs where id = job_id;
  update public.communication_send_jobs
    set lease_expires_at = now() - interval '1 second'
  where id = job_id;
  claimed := public.claim_communication_send_jobs('worker-b', 10);
  if ((claimed->'jobs'->0)->>'job_id')::uuid is distinct from job_id then
    raise exception 'expired lease must be reclaimable under the ceiling';
  end if;
  if ((claimed->'jobs'->0)->>'attempt_count')::integer <> v_attempts + 1 then
    raise exception 'lease expiry must not reset attempt_count';
  end if;
  result := public.complete_communication_send_job(job_id, 'submitted', 're_lease', null);
  if result->>'status' is distinct from 'submitted' then
    raise exception 'lease recovery submit must succeed: %', result;
  end if;
  result := public.complete_communication_send_job(job_id, 'submitted', 're_lease', null);
  if coalesce((result->>'duplicate')::boolean, false) is not true then
    raise exception 'existing provider id completion must stay idempotent';
  end if;

  -- Send-time suppression cases.
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';

  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Bounce', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Bounce', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_bounce_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'bounce confirm must queue: %', result;
  end if;
  result := public.add_communication_suppression('bounce-case@example.test', 'bounce', null, null);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'bounce suppression must save: %', result;
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.revalidate_communication_send_job(job_id);
  if coalesce((result->>'eligible')::boolean, true) is not false
     or result->>'skip_reason' is distinct from 'suppressed' then
    raise exception 'bounce suppression must block send-time eligibility: %', result;
  end if;
  result := public.complete_communication_send_job(job_id, 'suppressed', null, 'suppressed');
  if result->>'status' is distinct from 'cancelled' then
    raise exception 'suppressed job must become cancelled: %', result;
  end if;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Complaint', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Complaint', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_complaint_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  result := public.add_communication_suppression('complaint-case@example.test', 'complaint', null, null);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.revalidate_communication_send_job(job_id);
  if result->>'skip_reason' is distinct from 'suppressed' then
    raise exception 'complaint suppression must block send: %', result;
  end if;
  perform public.complete_communication_send_job(job_id, 'suppressed', null, 'suppressed');

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Unsub', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Unsub', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_unsub_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  result := public.add_communication_suppression('unsub-case@example.test', 'unsubscribe', 'operational', null);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.revalidate_communication_send_job(job_id);
  if result->>'skip_reason' is distinct from 'unsubscribed' then
    raise exception 'unsubscribe suppression must block send: %', result;
  end if;
  perform public.complete_communication_send_job(job_id, 'suppressed', null, 'unsubscribed');

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Category', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Category', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_category_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  result := public.add_communication_suppression('category-case@example.test', 'preference', 'operational', null);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.revalidate_communication_send_job(job_id);
  if result->>'skip_reason' is distinct from 'suppressed' then
    raise exception 'category suppression must block send: %', result;
  end if;
  perform public.complete_communication_send_job(job_id, 'suppressed', null, 'suppressed');

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'financial', 'reply_enabled', 'Global', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'financial', 'reply_enabled',
    'Global', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_global_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  result := public.add_communication_suppression('global-case@example.test', 'bounce', null, null);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.revalidate_communication_send_job(job_id);
  if result->>'skip_reason' is distinct from 'suppressed' then
    raise exception 'club-wide suppression must block send: %', result;
  end if;
  perform public.complete_communication_send_job(job_id, 'suppressed', null, 'suppressed');

  -- Cross-club suppression must not affect club A.
  perform set_config('request.jwt.claim.sub', owner_b::text, true);
  execute 'set local role authenticated';
  result := public.add_communication_suppression('cross-case@example.test', 'bounce', null, null);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'club B suppression must save: %', result;
  end if;
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Cross', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Cross', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_cross_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'cross-club confirm must queue: %', result;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.revalidate_communication_send_job(job_id);
  if coalesce((result->>'eligible')::boolean, false) is not true then
    raise exception 'other-club suppression must not block this club: %', result;
  end if;
  perform public.complete_communication_send_job(job_id, 'submitted', 're_cross', null);

  -- Suppression after queue, during worker processing.
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Race', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Race', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_race_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.revalidate_communication_send_job(job_id);
  if coalesce((result->>'eligible')::boolean, false) is not true then
    raise exception 'queued recipient must start eligible: %', result;
  end if;
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.add_communication_suppression('race-case@example.test', 'complaint', null, null);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'race suppression must save: %', result;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  result := public.revalidate_communication_send_job(job_id);
  if result->>'skip_reason' is distinct from 'suppressed' then
    raise exception 'suppression during processing must fail closed: %', result;
  end if;
  perform public.complete_communication_send_job(job_id, 'suppressed', null, 'suppressed');

  -- Preferences and marketing consent.
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.save_communication_preference('pref-case@example.test', false, true, false);
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Pref', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Pref', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_pref_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if result->>'code' is distinct from 'no_eligible_recipients' then
    raise exception 'preference block at confirm is expected before queue: %', result;
  end if;

  result := public.save_communication_preference('market-case@example.test', true, true, true);
  result := public.create_communication_draft(
    'marketing', 'reply_enabled', 'Market', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'marketing', 'reply_enabled',
    'Market', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_market_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'marketing confirm must queue while consent is present: %', result;
  end if;
  perform public.save_communication_preference('market-case@example.test', true, true, false);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.revalidate_communication_send_job(job_id);
  if result->>'skip_reason' is distinct from 'preference' then
    raise exception 'marketing consent withdrawal must block send: %', result;
  end if;
  perform public.complete_communication_send_job(job_id, 'suppressed', null, 'preference');

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  begin
    result := public.revalidate_communication_send_job(job_id);
    raise exception 'managers must not revalidate send jobs: %', result;
  exception
    when insufficient_privilege then
      null;
  end;

  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  result := public.revalidate_communication_send_job(gen_random_uuid());
  if result->>'code' is distinct from 'not_found' then
    raise exception 'missing job revalidation must fail closed: %', result;
  end if;

  -- Cancellation remains terminal after the hotfix.
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Cancel keep', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Cancel keep', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_pref_id), 'includeLinkedGuardians', false)
  );
  -- pref member is opted out; use lease member is already submitted. Insert a fresh member.
end;
$$;

do $$
declare
  club_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  owner_a uuid := '11111111-1111-4111-8111-111111111111';
  member_cancel_id bigint;
  draft_id uuid;
  v_campaign_id uuid;
  message_id uuid;
  job_id uuid;
  result jsonb;
  claimed jsonb;
begin
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Cancel', 'Keep', 'cancel-keep@example.test')
  returning id into member_cancel_id;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Cancel keep', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Cancel keep', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_cancel_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  v_campaign_id := (result->>'campaign_id')::uuid;
  select id into message_id
  from public.communication_messages
  where campaign_id = v_campaign_id
  limit 1;
  result := public.transition_communication_message_status(message_id, 'cancelled');
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'cancel must remain available: %', result;
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  if jsonb_array_length(coalesce(claimed->'jobs', '[]'::jsonb)) <> 0 then
    raise exception 'cancelled jobs must stay unclaimable';
  end if;
  select id into job_id from public.communication_send_jobs where campaign_id = v_campaign_id;
  result := public.complete_communication_send_job(job_id, 'unknown', null, 'timeout');
  if result->>'status' is distinct from 'cancelled' then
    raise exception 'cancelled job must remain terminal: %', result;
  end if;
end;
$$;

-- Bugbot regressions: unknown state must survive lease expiry and later skip reasons,
-- and a clean eligibility retry must not be treated as a prior unknown send.
do $$
declare
  club_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  owner_a uuid := '11111111-1111-4111-8111-111111111111';
  member_lease_unknown_id bigint;
  member_suppress_retry_id bigint;
  member_clean_lookup_id bigint;
  member_clean_dead_id bigint;
  draft_id uuid;
  job_id uuid;
  result jsonb;
  claimed jsonb;
begin
  update public.communication_platform_controls
    set sending_enabled = true,
        max_retry_attempts = 5
  where id;

  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'LeaseUnknown', 'Case', 'lease-unknown@example.test')
  returning id into member_lease_unknown_id;
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'SuppressRetry', 'Case', 'suppress-retry@example.test')
  returning id into member_suppress_retry_id;
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'CleanLookup', 'Case', 'clean-lookup@example.test')
  returning id into member_clean_lookup_id;
  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'CleanDead', 'Case', 'clean-dead@example.test')
  returning id into member_clean_dead_id;

  -- rate_limited, then lease expiry after the retry claim, must stay prior_unknown.
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Lease unknown', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Lease unknown', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_lease_unknown_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'lease-unknown confirm must queue: %', result;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';

  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.complete_communication_send_job(job_id, 'retry', null, 'rate_limited');
  if result->>'status' is distinct from 'retry' then
    raise exception 'clean rate limit must retry: %', result;
  end if;
  update public.communication_send_jobs set next_attempt_at = now() where id = job_id;
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  if coalesce((claimed->'jobs'->0->>'prior_unknown')::boolean, false) is not false then
    raise exception 'clean retry claim must not look like a prior unknown send';
  end if;
  update public.communication_send_jobs
    set lease_expires_at = now() - interval '1 second'
  where id = job_id;
  claimed := public.claim_communication_send_jobs('worker-b', 10);
  if ((claimed->'jobs'->0)->>'job_id')::uuid is distinct from job_id then
    raise exception 'expired retry lease must be reclaimable';
  end if;
  if coalesce((claimed->'jobs'->0->>'prior_unknown')::boolean, false) is not true then
    raise exception 'lease expiry after a provider attempt must expose prior_unknown';
  end if;
  if not exists (
    select 1 from public.communication_send_jobs
    where id = job_id
      and provider_outcome_unknown
      and last_error_code = 'unknown_outcome'
  ) then
    raise exception 'lease expiry must record the unknown outcome instead of the earlier clean failure';
  end if;
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.add_communication_suppression('lease-unknown@example.test', 'bounce', null, null);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  result := public.complete_communication_send_job(job_id, 'suppressed', null, 'suppressed');
  if result->>'status' is distinct from 'reconcile' then
    raise exception 'suppression after lease-expired unknown outcome must reconcile: %', result;
  end if;

  -- Unknown outcome, then suppression recorded as unknown/'suppressed', must stay reconcilable
  -- even when attempt_count is still below the ceiling.
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Suppress retry', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Suppress retry', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_suppress_retry_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'suppress-retry confirm must queue: %', result;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.complete_communication_send_job(job_id, 'unknown', null, 'timeout');
  update public.communication_send_jobs set next_attempt_at = now() where id = job_id;
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  if coalesce((claimed->'jobs'->0->>'prior_unknown')::boolean, false) is not true then
    raise exception 'unknown retry must expose prior_unknown before suppression';
  end if;
  -- Simulate the previous worker path that overwrote last_error_code with the skip reason.
  result := public.complete_communication_send_job(job_id, 'unknown', null, 'suppressed');
  if result->>'status' is distinct from 'unknown' then
    raise exception 'below-ceiling unknown completion must stay unknown: %', result;
  end if;
  update public.communication_send_jobs set next_attempt_at = now() where id = job_id;
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  if coalesce((claimed->'jobs'->0->>'prior_unknown')::boolean, false) is not true then
    raise exception 'overwriting last_error_code must not clear prior_unknown';
  end if;
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.add_communication_suppression('suppress-retry@example.test', 'complaint', null, null);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  result := public.complete_communication_send_job(job_id, 'suppressed', null, 'suppressed');
  if result->>'status' is distinct from 'reconcile' then
    raise exception 'later suppression after a lost skip-reason overwrite must reconcile: %', result;
  end if;
  if exists (
    select 1 from public.communication_messages as m
    join public.communication_send_jobs as j on j.message_id = m.id
    where j.id = job_id and (m.status = 'cancelled' or j.status = 'cancelled')
  ) then
    raise exception 'unknown send must not be cancelled after a later suppression';
  end if;

  -- Clean eligibility lookup failure is not a prior unknown send.
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Clean lookup', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Clean lookup', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_clean_lookup_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'clean-lookup confirm must queue: %', result;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.complete_communication_send_job(job_id, 'retry', null, 'eligibility_unavailable');
  if result->>'status' is distinct from 'retry' then
    raise exception 'clean eligibility failure must retry: %', result;
  end if;
  update public.communication_send_jobs set next_attempt_at = now() where id = job_id;
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  if coalesce((claimed->'jobs'->0->>'prior_unknown')::boolean, true) is not false then
    raise exception 'clean eligibility retry must not look like a prior unknown send';
  end if;
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.add_communication_suppression('clean-lookup@example.test', 'unsubscribe', 'operational', null);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  result := public.complete_communication_send_job(job_id, 'suppressed', null, 'unsubscribed');
  if result->>'status' is distinct from 'cancelled' then
    raise exception 'never-sent suppressed recipient must cancel: %', result;
  end if;

  update public.communication_platform_controls
    set max_retry_attempts = 1
  where id;
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Clean dead', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Clean dead', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_clean_dead_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'clean-dead confirm must queue: %', result;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.complete_communication_send_job(job_id, 'dead', null, 'eligibility_unavailable');
  if result->>'status' is distinct from 'dead' then
    raise exception 'never-sent eligibility exhaustion must dead-letter: %', result;
  end if;
end;
$$;

-- Pre-hotfix unknown jobs can keep a clean last_error_code after lease expiry.
do $$
declare
  club_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  owner_a uuid := '11111111-1111-4111-8111-111111111111';
  member_legacy_id bigint;
  draft_id uuid;
  job_id uuid;
  result jsonb;
  claimed jsonb;
begin
  update public.communication_platform_controls
    set sending_enabled = true,
        max_retry_attempts = 5
  where id;

  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'LegacyUnknown', 'Case', 'legacy-unknown@example.test')
  returning id into member_legacy_id;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Legacy unknown', '<p>Hi</p>', 'Hi', null
  );
  draft_id := (result->>'draft_id')::uuid;
  perform public.update_communication_compose(
    draft_id, 'operational', 'reply_enabled',
    'Legacy unknown', '<p>Hi</p>', 'Hi', true,
    jsonb_build_object('memberIds', jsonb_build_array(member_legacy_id), 'includeLinkedGuardians', false)
  );
  result := public.confirm_communication_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'legacy-unknown confirm must queue: %', result;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';

  claimed := public.claim_communication_send_jobs('worker-a', 10);
  job_id := ((claimed->'jobs'->0)->>'job_id')::uuid;
  result := public.complete_communication_send_job(job_id, 'retry', null, 'rate_limited');
  -- Simulate an E4 lease-expiry unknown that never recorded an unknown error code.
  update public.communication_send_jobs
    set status = 'unknown',
        last_error_code = 'rate_limited',
        provider_outcome_unknown = false,
        next_attempt_at = now(),
        provider_attempt_started_at = now()
  where id = job_id;

  update public.communication_send_jobs
    set provider_outcome_unknown = true
  where provider_outcome_unknown is not true
    and (
      status = 'unknown'
      or last_error_code in ('timeout', 'unknown_outcome', 'unknown_exhausted')
    );
  if not exists (
    select 1 from public.communication_send_jobs
    where id = job_id and provider_outcome_unknown
  ) then
    raise exception 'existing unknown jobs must be backfilled as possibly sent';
  end if;

  -- Also prove claim promotes a missed backfill.
  update public.communication_send_jobs
    set provider_outcome_unknown = false
  where id = job_id;
  claimed := public.claim_communication_send_jobs('worker-b', 10);
  if ((claimed->'jobs'->0)->>'job_id')::uuid is distinct from job_id then
    raise exception 'legacy unknown job must be reclaimable';
  end if;
  if coalesce((claimed->'jobs'->0->>'prior_unknown')::boolean, false) is not true then
    raise exception 'claim must treat a pre-hotfix unknown job as prior_unknown';
  end if;
  if not exists (
    select 1 from public.communication_send_jobs
    where id = job_id and provider_outcome_unknown
  ) then
    raise exception 'claim must persist prior unknown for a pre-hotfix unknown job';
  end if;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.add_communication_suppression('legacy-unknown@example.test', 'bounce', null, null);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'reset role';
  result := public.complete_communication_send_job(job_id, 'suppressed', null, 'suppressed');
  if result->>'status' is distinct from 'reconcile' then
    raise exception 'suppression of a pre-hotfix unknown send must reconcile: %', result;
  end if;
end;
$$;
