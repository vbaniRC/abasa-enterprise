-- Isolated E4D controlled-activation checks. Local database only.

do $$
declare
  club_id uuid := '8d68c250-ee1d-4f72-b2f1-474078e4a177';
  other_club uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  owner_id uuid := '11111111-1111-4111-8111-111111111111';
  other_owner uuid := '22222222-2222-4222-8222-222222222222';
  coach_id uuid := '933fc3d0-47f9-454e-a1bc-45e72c02cdb3';
  other_coach uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  draft_id uuid := '2e3f98a5-deeb-4e70-99bd-10522705c9f9';
  campaign_id uuid := '2b391b43-afcf-4344-a4da-ee8fa449c0d4';
  other_draft uuid := '33333333-3333-4333-8333-333333333333';
  other_campaign uuid := '44444444-4444-4444-8444-444444444444';
  selection jsonb := jsonb_build_object(
    'memberIds', '[]'::jsonb,
    'parentIds', '[]'::jsonb,
    'coachIds', jsonb_build_array('933fc3d0-47f9-454e-a1bc-45e72c02cdb3'),
    'groupIds', '[]'::jsonb,
    'programIds', '[]'::jsonb,
    'includeLinkedGuardians', false
  );
  body text := 'This is an authorised ABASA Communications E4D test message. Recipient: vesna@gkaura.com Purpose: Verification of Resend delivery and webhook processing. No action is required. ABASA Communications';
  html text := '<p>This is an authorised ABASA Communications E4D test message.</p><p>Recipient: vesna@gkaura.com</p><p>Purpose: Verification of Resend delivery and webhook processing.</p><p>No action is required.</p><p>ABASA Communications</p>';
  subject text := 'ABASA Communications E4D - Controlled Delivery Test';
  result jsonb;
  claimed jsonb;
begin
  insert into public.club (id, name, sluzbeni_email)
  values
    (club_id, 'GIMNASTICKI KLUB AURA', 'office@example.test'),
    (other_club, 'Other Club', 'other@example.test')
  on conflict (id) do nothing;

  insert into public.coaches (id, club_id, first_name, last_name, email, active)
  values
    (coach_id, club_id, 'Vesna', 'Crevatini', 'vesna@gkaura.com', true),
    (other_coach, club_id, 'Other', 'Coach', 'other-coach@example.test', true)
  on conflict (id) do nothing;

  insert into auth.users (id) values (owner_id), (other_owner)
  on conflict (id) do nothing;

  insert into public.profiles (id, club_id, role, is_owner, coach_access)
  values
    (owner_id, club_id, 'owner', true, false),
    (other_owner, other_club, 'owner', true, false)
  on conflict (id) do nothing;

  if exists (select 1 from public.communication_platform_controls where sending_enabled or e4d_only_confirm) then
    raise exception 'activation flags must stay closed by default';
  end if;

  truncate public.communication_send_jobs, public.communication_recipients, public.communication_messages, public.communication_campaigns, public.communication_attachments, public.communication_drafts cascade;

  insert into public.communication_drafts (
    id, club_id, category, reply_mode, subject, html_body, text_body,
    recipient_selection, branding_enabled
  ) values (
    draft_id, club_id, 'operational', 'no_reply', subject, html, body, selection, false
  );

  insert into public.communication_campaigns (
    id, club_id, draft_id, category, status, reply_mode, idempotency_key
  ) values (
    campaign_id, club_id, draft_id, 'operational', 'draft', 'no_reply', 'e3-draft-' || draft_id::text
  );

  insert into public.communication_recipients (
    club_id, campaign_id, email_original, email_normalized, display_name,
    source_kind, coach_id
  ) values (
    club_id, campaign_id, 'vesna@gkaura.com', 'vesna@gkaura.com', 'Vesna Crevatini', 'coach', coach_id
  );

  insert into public.communication_drafts (
    id, club_id, category, reply_mode, subject, html_body, text_body,
    recipient_selection, branding_enabled
  ) values (
    other_draft, club_id, 'operational', 'no_reply', 'Ordinary notice', '<p>Ordinary</p>', 'Ordinary',
    jsonb_build_object(
      'memberIds', '[]'::jsonb,
      'parentIds', '[]'::jsonb,
      'coachIds', jsonb_build_array(other_coach),
      'groupIds', '[]'::jsonb,
      'programIds', '[]'::jsonb,
      'includeLinkedGuardians', false
    ),
    false
  );

  insert into public.communication_campaigns (
    id, club_id, draft_id, category, status, reply_mode, idempotency_key
  ) values (
    other_campaign, club_id, other_draft, 'operational', 'draft', 'no_reply', 'e3-draft-' || other_draft::text
  );

  perform set_config('request.jwt.claim.sub', owner_id::text, true);

  result := public.confirm_communication_e4d_campaign_send(draft_id);
  if result->>'code' is distinct from 'e4d_inactive' then
    raise exception 'E4D confirm must refuse while the confirm flag is closed: %', result;
  end if;

  update public.communication_platform_controls
    set e4d_only_confirm = true,
        sending_enabled = false,
        from_address = 'notifications@mail.a-basa.com',
        verified_sending_domain = 'mail.a-basa.com'
  where id;

  result := public.confirm_communication_e4d_campaign_send(draft_id);
  if result->>'code' is distinct from 'sending_disabled' then
    raise exception 'closed database gate must reject E4D confirm: %', result;
  end if;
  if exists (select 1 from public.communication_send_jobs) then
    raise exception 'closed database gate must not queue a job';
  end if;

  result := public.confirm_communication_campaign_send(other_draft);
  if result->>'code' is distinct from 'e4d_confirm_required' then
    raise exception 'general confirm must stay blocked during E4D activation: %', result;
  end if;

  update public.communication_platform_controls
    set sending_enabled = true,
        from_address = null,
        verified_sending_domain = null
  where id;

  result := public.confirm_communication_e4d_campaign_send(draft_id);
  if result->>'code' is distinct from 'sender_not_configured' then
    raise exception 'missing sender configuration must reject E4D confirm: %', result;
  end if;

  update public.communication_platform_controls
    set from_address = 'notifications@mail.a-basa.com',
        verified_sending_domain = 'mail.a-basa.com'
  where id;

  result := public.confirm_communication_e4d_campaign_send(other_draft);
  if result->>'code' is distinct from 'not_authorised' then
    raise exception 'unapproved draft must be rejected: %', result;
  end if;

  perform set_config('request.jwt.claim.sub', other_owner::text, true);
  result := public.confirm_communication_e4d_campaign_send(draft_id);
  if result->>'code' is distinct from 'not_found' then
    raise exception 'foreign manager must not learn coach state: %', result;
  end if;
  perform set_config('request.jwt.claim.sub', owner_id::text, true);

  update public.communication_drafts
    set branding_enabled = true
  where id = draft_id;
  result := public.confirm_communication_e4d_campaign_send(draft_id);
  if result->>'code' is distinct from 'branding_not_allowed' then
    raise exception 'branding-enabled draft must be rejected: %', result;
  end if;
  update public.communication_drafts
    set branding_enabled = false
  where id = draft_id;

  insert into public.communication_recipients (
    club_id, campaign_id, email_original, email_normalized, display_name,
    source_kind, coach_id
  ) values (
    club_id, campaign_id, 'other-coach@example.test', 'other-coach@example.test', 'Other Coach', 'coach', other_coach
  );
  result := public.confirm_communication_e4d_campaign_send(draft_id);
  if result->>'code' is distinct from 'recipient_count' then
    raise exception 'additional recipients must be rejected: %', result;
  end if;
  delete from public.communication_recipients as r
  where r.campaign_id = '2b391b43-afcf-4344-a4da-ee8fa449c0d4'::uuid
    and r.email_normalized = 'other-coach@example.test';

  insert into public.communication_recipients (
    club_id, campaign_id, email_original, email_normalized, display_name, source_kind, coach_id
  ) values (
    club_id, other_campaign, 'other-coach@example.test', 'other-coach@example.test', 'Other', 'coach', other_coach
  );
  insert into public.communication_messages (
    club_id, campaign_id, status, category, snapshot_subject, snapshot_html, snapshot_text,
    from_display_name, from_address, recipient_email, recipient_name, idempotency_key
  ) values (
    club_id, other_campaign, 'draft', 'operational', 'Ordinary notice', '<p>Ordinary</p>', 'Ordinary',
    'ABASA', 'notifications@mail.a-basa.com', 'other-coach@example.test', 'Other', 'e4:unrelated'
  );
  update public.communication_recipients as r
    set message_id = m.id
  from public.communication_messages as m
  where r.campaign_id = other_campaign
    and m.campaign_id = other_campaign;
  insert into public.communication_send_jobs (
    club_id, campaign_id, message_id, recipient_id, idempotency_key, status
  )
  select m.club_id, other_campaign, m.id, r.id, 'e4:unrelated', 'queued'
  from public.communication_messages as m
  join public.communication_recipients as r on r.message_id = m.id
  where m.campaign_id = other_campaign;

  result := public.confirm_communication_e4d_campaign_send(draft_id);
  if result->>'code' is distinct from 'active_jobs' then
    raise exception 'existing active jobs must reject E4D confirm: %', result;
  end if;

  delete from public.communication_send_jobs as j where j.campaign_id = other_campaign;
  delete from public.communication_recipients as r where r.campaign_id = other_campaign;
  delete from public.communication_messages as m where m.campaign_id = other_campaign;

  update public.coaches
    set email = 'changed-coach@example.test'
  where id = coach_id;
  result := public.confirm_communication_e4d_campaign_send(draft_id);
  if result->>'code' is distinct from 'wrong_source'
     and result->>'code' is distinct from 'wrong_recipient' then
    raise exception 'refreshed coach address must reject E4D confirm: %', result;
  end if;
  if exists (select 1 from public.communication_send_jobs)
     or exists (select 1 from public.communication_messages) then
    raise exception 'rejected E4D confirm must not leave a queued job';
  end if;
  update public.coaches
    set email = 'vesna@gkaura.com'
  where id = coach_id;
  update public.communication_recipients as r
    set email_original = 'vesna@gkaura.com',
        email_normalized = 'vesna@gkaura.com'
  where r.campaign_id = '2b391b43-afcf-4344-a4da-ee8fa449c0d4'::uuid;

  result := public.confirm_communication_e4d_campaign_send(draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'approved E4D campaign must confirm: %', result;
  end if;
  if (result->>'campaign_id') is distinct from campaign_id::text
     or coalesce((result->>'queued')::integer, 0) <> 1
     or coalesce((result->>'provider_called')::boolean, true) is not false then
    raise exception 'E4D confirm must queue one message without calling the provider: %', result;
  end if;
  if (select count(*) from public.communication_messages as m where m.campaign_id = '2b391b43-afcf-4344-a4da-ee8fa449c0d4'::uuid) <> 1
     or (select count(*) from public.communication_send_jobs as j where j.campaign_id = '2b391b43-afcf-4344-a4da-ee8fa449c0d4'::uuid) <> 1 then
    raise exception 'E4D confirm must create exactly one message and one queue job';
  end if;

  result := public.confirm_communication_e4d_campaign_send(draft_id);
  if result->>'code' is distinct from 'already_submitted' then
    raise exception 'duplicate confirmation must be rejected: %', result;
  end if;
  if (select count(*) from public.communication_send_jobs as j where j.campaign_id = '2b391b43-afcf-4344-a4da-ee8fa449c0d4'::uuid) <> 1 then
    raise exception 'duplicate confirmation must not create a second job';
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
  claimed := public.claim_communication_send_jobs('batch-worker', 10);
  if jsonb_array_length(coalesce(claimed->'jobs', '[]'::jsonb)) <> 0 then
    raise exception 'batch worker must not claim the E4D job: %', claimed;
  end if;

  result := public.claim_communication_e4d_test_job('e4d-controlled-test');
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'authorised E4D job must be claimed once: %', result;
  end if;
  result := public.claim_communication_e4d_test_job('e4d-controlled-test');
  if result->>'code' is distinct from 'already_attempted' then
    raise exception 'second worker claim must be rejected: %', result;
  end if;

  update public.communication_platform_controls
    set sending_enabled = false,
        e4d_only_confirm = false
  where id;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  result := public.confirm_communication_e4d_campaign_send(draft_id);
  if result->>'code' is distinct from 'e4d_inactive' then
    raise exception 'rollback must close the E4D confirm path: %', result;
  end if;
end;
$$;
