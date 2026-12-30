-- Isolated E4D controlled-test checks. Local database only.

create or replace function private.e4d_seed_job(
  p_email text,
  p_coach uuid,
  p_selection jsonb,
  p_subject text,
  p_body text,
  p_key text
)
returns uuid
language plpgsql
as $$
declare
  v_club uuid := '8d68c250-ee1d-4f72-b2f1-474078e4a177';
  v_draft uuid;
  v_campaign uuid;
  v_message uuid;
  v_recipient uuid;
  v_job uuid;
begin
  insert into public.communication_drafts (
    club_id, category, reply_mode, subject, html_body, text_body,
    recipient_selection, branding_enabled
  ) values (
    v_club, 'operational', 'no_reply', p_subject, '<p>' || p_body || '</p>', p_body,
    p_selection, false
  )
  returning id into v_draft;

  insert into public.communication_campaigns (
    club_id, draft_id, category, status, reply_mode, idempotency_key
  ) values (
    v_club, v_draft, 'operational', 'draft', 'no_reply', p_key || ':campaign'
  )
  returning id into v_campaign;

  insert into public.communication_recipients (
    club_id, campaign_id, email_original, email_normalized, display_name,
    source_kind, coach_id
  ) values (
    v_club, v_campaign, p_email, lower(p_email), 'Vesna', 'coach', p_coach
  )
  returning id into v_recipient;

  insert into public.communication_messages (
    club_id, campaign_id, status, category, snapshot_subject, snapshot_html, snapshot_text,
    from_display_name, from_address, reply_to_email, recipient_email, recipient_name, idempotency_key
  ) values (
    v_club, v_campaign, 'draft', 'operational', p_subject, '<p>' || p_body || '</p>', p_body,
    'ABASA', 'notifications@mail.a-basa.com', null, p_email, 'Vesna', p_key
  )
  returning id into v_message;

  update public.communication_recipients
    set message_id = v_message
  where id = v_recipient;

  update public.communication_messages
    set status = 'queued'
  where id = v_message;

  update public.communication_campaigns
    set status = 'queued'
  where id = v_campaign;

  insert into public.communication_send_jobs (
    club_id, campaign_id, message_id, recipient_id, idempotency_key, status
  ) values (
    v_club, v_campaign, v_message, v_recipient, p_key, 'queued'
  )
  returning id into v_job;

  return v_job;
end;
$$;

do $$
declare
  club_id uuid := '8d68c250-ee1d-4f72-b2f1-474078e4a177';
  coach_id uuid := '933fc3d0-47f9-454e-a1bc-45e72c02cdb3';
  other_coach uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  selection jsonb := jsonb_build_object(
    'memberIds', '[]'::jsonb,
    'parentIds', '[]'::jsonb,
    'coachIds', jsonb_build_array('933fc3d0-47f9-454e-a1bc-45e72c02cdb3'),
    'groupIds', '[]'::jsonb,
    'programIds', '[]'::jsonb,
    'includeLinkedGuardians', false
  );
  body text := 'This is an authorised ABASA Communications E4D test message. Recipient: vesna@gkaura.com Purpose: Verification of Resend delivery and webhook processing. No action is required. ABASA Communications';
  subject text := 'ABASA Communications E4D - Controlled Delivery Test';
  job_id uuid;
  other_job uuid;
  result jsonb;
  claimed jsonb;
begin
  insert into public.club (id, name, sluzbeni_email)
  values (club_id, 'GIMNASTICKI KLUB AURA', 'office@example.test');

  insert into public.coaches (id, club_id, first_name, last_name, email, active)
  values
    (coach_id, club_id, 'Vesna', 'Test', 'vesna@gkaura.com', true),
    (other_coach, club_id, 'Other', 'Coach', 'other-coach@example.test', true);

  if exists (select 1 from public.communication_platform_controls where sending_enabled) then
    raise exception 'sending must stay disabled by default';
  end if;

  job_id := private.e4d_seed_job(
    'vesna@gkaura.com', coach_id, selection, subject, body, 'e4:seed:authorised'
  );

  perform set_config('request.jwt.claim.sub', '', true);
  result := public.claim_communication_e4d_test_job('e4d-controlled-test');
  if result->>'code' is distinct from 'sending_disabled' then
    raise exception 'E4D claim must refuse while the database gate is closed: %', result;
  end if;

  update public.communication_send_jobs
    set status = 'claimed',
        claimed_by = 'e4d-controlled-test',
        claimed_at = now() - interval '10 minutes',
        lease_expires_at = now() - interval '1 minute',
        attempt_count = 1,
        provider_attempt_started_at = now() - interval '10 minutes'
  where id = job_id;

  result := public.claim_communication_e4d_test_job('e4d-controlled-test');
  if result->>'code' is distinct from 'sending_disabled' then
    raise exception 'closed gate must still refuse a new E4D claim: %', result;
  end if;
  if not exists (
    select 1 from public.communication_send_jobs
    where id = job_id and status = 'reconcile' and provider_outcome_unknown
  ) then
    raise exception 'expired E4D lease must reconcile even while the gate is closed';
  end if;

  update public.communication_send_jobs
    set status = 'queued',
        claimed_by = null,
        claimed_at = null,
        lease_expires_at = null,
        attempt_count = 0,
        provider_attempt_started_at = null,
        provider_outcome_unknown = false,
        last_error_code = null
  where id = job_id;

  update public.communication_platform_controls
    set sending_enabled = true,
        from_address = null,
        verified_sending_domain = null
  where id;

  result := public.claim_communication_e4d_test_job('e4d-controlled-test');
  if result->>'code' is distinct from 'sender_not_configured' then
    raise exception 'E4D claim must refuse missing sender configuration: %', result;
  end if;

  update public.communication_platform_controls
    set from_address = 'notifications@mail.a-basa.com',
        verified_sending_domain = 'mail.a-basa.com'
  where id;

  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
  result := public.claim_communication_e4d_test_job('e4d-controlled-test');
  if result->>'code' is distinct from 'forbidden' then
    raise exception 'authenticated callers must not claim the E4D job: %', result;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  claimed := public.claim_communication_send_jobs('batch-worker', 10);
  if jsonb_array_length(coalesce(claimed->'jobs', '[]'::jsonb)) <> 0 then
    raise exception 'batch worker must not claim the reserved E4D job: %', claimed;
  end if;
  if not exists (
    select 1 from public.communication_send_jobs
    where id = job_id and status = 'queued' and attempt_count = 0
  ) then
    raise exception 'reserved E4D job must stay queued after a batch claim';
  end if;

  result := public.claim_communication_e4d_test_job('e4d-controlled-test');
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'authorised E4D job must be claimed: %', result;
  end if;
  if result->>'recipient_email' is distinct from 'vesna@gkaura.com'
     or result->>'idempotency_key' is distinct from 'e4d:controlled-delivery:v1:vesna@gkaura.com'
     or (result->>'attempt_count')::integer is distinct from 1 then
    raise exception 'claimed E4D job must persist the stable attempt: %', result;
  end if;

  result := public.claim_communication_e4d_test_job('e4d-controlled-test');
  if result->>'code' is distinct from 'already_attempted' then
    raise exception 'second E4D claim must fail: %', result;
  end if;

  result := public.record_communication_provider_event('re_e4d_early', 'evt-e4d-early', 'delivered', now());
  result := public.complete_communication_e4d_test_job(job_id, 'reconcile', 're_e4d_early', 'submit_persist_failed');
  if not exists (
    select 1 from public.communication_messages
    where recipient_email = 'vesna@gkaura.com'
      and provider_message_id = 're_e4d_early'
      and status = 'delivered'
  ) then
    raise exception 'accepted E4D reconcile must keep the provider id and apply the early webhook';
  end if;
  if not exists (
    select 1 from public.communication_send_jobs
    where id = job_id and status = 'reconcile' and attempt_count = 1
  ) then
    raise exception 'accepted E4D reconcile must not release the job for retry';
  end if;

  truncate public.communication_send_jobs, public.communication_recipients, public.communication_messages, public.communication_campaigns, public.communication_drafts, public.communication_delivery_events, public.communication_unmatched_provider_events cascade;

  job_id := private.e4d_seed_job(
    'vesna@gkaura.com', coach_id, selection, subject, body, 'e4:seed:timeout'
  );
  result := public.claim_communication_e4d_test_job('e4d-controlled-test');
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'timeout fixture must be claimed: %', result;
  end if;

  update public.communication_send_jobs
    set status = 'cancelled'
  where id = job_id;
  result := public.record_communication_provider_event('re_e4d_cancel', 'evt-e4d-cancel', 'bounced', now());
  result := public.complete_communication_e4d_test_job(job_id, 'reconcile', 're_e4d_cancel', 'cancelled');
  if not exists (
    select 1 from public.communication_messages
    where id = (
      select message_id from public.communication_send_jobs where id = job_id
    )
      and provider_message_id = 're_e4d_cancel'
  ) then
    raise exception 'cancelled E4D completion must keep the accepted provider id';
  end if;
  if exists (
    select 1 from public.communication_unmatched_provider_events
    where provider_message_id = 're_e4d_cancel'
  ) then
    raise exception 'cancelled E4D completion must apply the early webhook';
  end if;
  result := public.complete_communication_e4d_test_job(job_id, 'reconcile', null, 'cancelled');
  if result->>'status' is distinct from 'cancelled' then
    raise exception 'reconcile must not overwrite a cancelled E4D job: %', result;
  end if;
  if not exists (
    select 1 from public.communication_send_jobs
    where id = job_id and status = 'cancelled'
  ) then
    raise exception 'cancelled E4D job must stay cancelled';
  end if;

  update public.communication_send_jobs
    set status = 'claimed',
        claimed_by = 'e4d-controlled-test'
  where id = job_id;

  result := public.complete_communication_e4d_test_job(job_id, 'reconcile', null, 'timeout');
  if result->>'status' is distinct from 'reconcile' then
    raise exception 'timeout must reconcile the E4D job: %', result;
  end if;
  if not exists (
    select 1 from public.communication_send_jobs
    where id = job_id
      and status = 'reconcile'
      and provider_outcome_unknown
      and attempt_count = 1
  ) then
    raise exception 'reconciled E4D job must not be released for retry';
  end if;

  claimed := public.claim_communication_send_jobs('batch-worker', 10);
  if jsonb_array_length(coalesce(claimed->'jobs', '[]'::jsonb)) <> 0 then
    raise exception 'batch worker must not retry a reconciled E4D job: %', claimed;
  end if;

  truncate public.communication_send_jobs, public.communication_recipients, public.communication_messages, public.communication_campaigns, public.communication_drafts cascade;

  other_job := private.e4d_seed_job(
    'other-coach@example.test', other_coach, selection, subject, body, 'e4:seed:other'
  );
  result := public.claim_communication_e4d_test_job('e4d-controlled-test');
  if result->>'code' is distinct from 'wrong_club'
     and result->>'code' is distinct from 'wrong_recipient'
     and result->>'code' is distinct from 'wrong_source' then
    raise exception 'another address must be rejected: %', result;
  end if;

  truncate public.communication_send_jobs, public.communication_recipients, public.communication_messages, public.communication_campaigns, public.communication_drafts cascade;

  job_id := private.e4d_seed_job(
    'vesna@gkaura.com', coach_id, selection, subject, body, 'e4:seed:authorised-2'
  );
  other_job := private.e4d_seed_job(
    'other-coach@example.test', other_coach,
    jsonb_build_object(
      'memberIds', '[]'::jsonb,
      'parentIds', '[]'::jsonb,
      'coachIds', jsonb_build_array(other_coach),
      'groupIds', '[]'::jsonb,
      'programIds', '[]'::jsonb,
      'includeLinkedGuardians', false
    ),
    subject, body, 'e4:seed:unrelated'
  );
  result := public.claim_communication_e4d_test_job('e4d-controlled-test');
  if result->>'code' is distinct from 'unrelated_jobs' then
    raise exception 'unrelated queue jobs must block the E4D claim: %', result;
  end if;
  if exists (
    select 1 from public.communication_send_jobs
    where id in (job_id, other_job) and status is distinct from 'queued'
  ) then
    raise exception 'blocked E4D claim must not claim either job';
  end if;

  truncate public.communication_send_jobs, public.communication_recipients, public.communication_messages, public.communication_campaigns, public.communication_drafts cascade;

  job_id := private.e4d_seed_job(
    'vesna@gkaura.com', coach_id, selection, 'Ordinary club notice', body, 'e4:seed:ordinary'
  );
  claimed := public.claim_communication_send_jobs('batch-worker', 10);
  if ((claimed->'jobs'->0)->>'job_id')::uuid is distinct from job_id then
    raise exception 'ordinary mail to the test recipient must remain claimable: %', claimed;
  end if;

  update public.communication_platform_controls
    set sending_enabled = false
  where id;
end;
$$;
