-- ABASA Communications 1.0 / E4D: controlled single-email test isolation.
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- Scope:
--   Dedicated claim and completion for one authorised E4D test job.
--   The existing batch claim cannot isolate one job, so this migration adds
--   a narrow claim and excludes the reserved E4D job from the batch worker.
--   Sending stays disabled. This migration does not send email, open gates,
--   create sender rows, or change Auth, membership, payments, or coaching data.
--
-- Isolation:
--   The reserved job is the Aura club message addressed to vesna@gkaura.com,
--   or any job whose idempotency key starts with e4d:.
--   The batch worker must not claim, retry, or release that job.

begin;

create or replace function private.communication_e4d_normalize_text(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(regexp_replace(coalesce(p_value, ''), '\s+', ' ', 'g'));
$$;

create or replace function private.communication_e4d_job_reserved(p_job_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.communication_send_jobs as j
    join public.communication_messages as m on m.id = j.message_id
    where j.id = p_job_id
      and (
        j.idempotency_key like 'e4d:%'
        or (
          j.club_id = '8d68c250-ee1d-4f72-b2f1-474078e4a177'::uuid
          and lower(btrim(coalesce(m.recipient_email, ''))) = 'vesna@gkaura.com'
          and btrim(coalesce(m.snapshot_subject, ''))
            = 'ABASA Communications E4D - Controlled Delivery Test'
        )
      )
  );
$$;

create or replace function private.communication_e4d_authorisation_code(p_job_id uuid)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_job public.communication_send_jobs%rowtype;
  v_message public.communication_messages%rowtype;
  v_recipient public.communication_recipients%rowtype;
  v_campaign public.communication_campaigns%rowtype;
  v_draft public.communication_drafts%rowtype;
  v_coach public.coaches%rowtype;
  v_controls public.communication_platform_controls%rowtype;
  v_selection jsonb;
  v_active integer;
  v_eligible integer;
  v_attachments integer;
  v_expected text := private.communication_e4d_normalize_text(
    'This is an authorised ABASA Communications E4D test message. Recipient: vesna@gkaura.com Purpose: Verification of Resend delivery and webhook processing. No action is required. ABASA Communications'
  );
begin
  select * into v_job from public.communication_send_jobs where id = p_job_id;
  if v_job.id is null then
    return 'not_found';
  end if;

  select count(*) into v_active
  from public.communication_send_jobs as j
  where j.status in ('queued', 'claimed', 'retry', 'unknown', 'reconcile');
  if v_active is distinct from 1 then
    return 'unrelated_jobs';
  end if;

  if v_job.club_id is distinct from '8d68c250-ee1d-4f72-b2f1-474078e4a177'::uuid then
    return 'wrong_club';
  end if;

  select * into v_message from public.communication_messages where id = v_job.message_id;
  select * into v_recipient from public.communication_recipients where id = v_job.recipient_id;
  select * into v_campaign from public.communication_campaigns where id = v_job.campaign_id;
  if v_message.id is null or v_recipient.id is null or v_campaign.id is null then
    return 'not_found';
  end if;

  select count(*) into v_eligible
  from public.communication_recipients as r
  where r.campaign_id = v_job.campaign_id
    and r.skip_reason is null
    and r.email_normalized is not null;
  if v_eligible is distinct from 1 then
    return 'recipient_count';
  end if;

  if lower(btrim(coalesce(v_message.recipient_email, ''))) is distinct from 'vesna@gkaura.com'
     or lower(btrim(coalesce(v_recipient.email_normalized, ''))) is distinct from 'vesna@gkaura.com' then
    return 'wrong_recipient';
  end if;

  if v_recipient.source_kind is distinct from 'coach'
     or v_recipient.coach_id is distinct from '933fc3d0-47f9-454e-a1bc-45e72c02cdb3'::uuid
     or v_recipient.member_id is not null
     or v_recipient.parent_id is not null
     or v_recipient.group_id is not null
     or v_recipient.program_id is not null then
    return 'wrong_source';
  end if;

  select * into v_coach
  from public.coaches
  where id = '933fc3d0-47f9-454e-a1bc-45e72c02cdb3'::uuid;
  if v_coach.id is null
     or v_coach.club_id is distinct from v_job.club_id
     or v_coach.active is not true
     or lower(btrim(coalesce(v_coach.email, ''))) is distinct from 'vesna@gkaura.com' then
    return 'wrong_source';
  end if;

  if v_campaign.draft_id is null then
    return 'audience_expansion';
  end if;
  select * into v_draft from public.communication_drafts where id = v_campaign.draft_id;
  if v_draft.id is null or v_draft.club_id is distinct from v_job.club_id then
    return 'audience_expansion';
  end if;

  v_selection := coalesce(v_draft.recipient_selection, '{}'::jsonb);
  if private.communication_selection_ids_bigint(v_selection, 'memberIds') <> '{}'::bigint[]
     or private.communication_selection_ids_bigint(v_selection, 'parentIds') <> '{}'::bigint[]
     or private.communication_selection_ids_uuid(v_selection, 'groupIds') <> '{}'::uuid[]
     or private.communication_selection_ids_uuid(v_selection, 'programIds') <> '{}'::uuid[]
     or private.communication_selection_ids_uuid(v_selection, 'coachIds')
          <> array['933fc3d0-47f9-454e-a1bc-45e72c02cdb3'::uuid]
     or coalesce((v_selection ->> 'includeLinkedGuardians')::boolean, true) is not false then
    return 'audience_expansion';
  end if;

  if v_campaign.category is distinct from 'operational'
     or v_message.category is distinct from 'operational' then
    return 'wrong_category';
  end if;
  if v_campaign.reply_mode is distinct from 'no_reply'
     or v_draft.reply_mode is distinct from 'no_reply'
     or v_message.reply_to_email is not null then
    return 'reply_not_allowed';
  end if;
  if v_draft.branding_enabled is not false then
    return 'branding_not_allowed';
  end if;
  if btrim(coalesce(v_message.snapshot_subject, ''))
       is distinct from 'ABASA Communications E4D - Controlled Delivery Test' then
    return 'wrong_subject';
  end if;
  if private.communication_e4d_normalize_text(v_message.snapshot_text) is distinct from v_expected
     or private.communication_e4d_normalize_text(
          regexp_replace(coalesce(v_message.snapshot_html, ''), '<[^>]+>', ' ', 'g')
        ) is distinct from v_expected then
    return 'wrong_body';
  end if;
  if v_message.snapshot_html ~* '<img\y'
     or v_message.snapshot_html ~* '\m(cc|bcc)\s*:'
     or v_message.snapshot_text ~* '\m(cc|bcc)\s*:' then
    return 'forbidden_content';
  end if;

  select count(*) into v_attachments
  from public.communication_attachments as a
  where a.message_id = v_message.id
     or a.draft_id = v_draft.id;
  if v_attachments <> 0 then
    return 'attachments_not_allowed';
  end if;

  select * into v_controls from public.communication_platform_controls where id;
  if lower(btrim(coalesce(v_controls.from_address, ''))) is distinct from 'notifications@mail.a-basa.com'
     or lower(btrim(coalesce(v_controls.verified_sending_domain, ''))) is distinct from 'mail.a-basa.com'
     or lower(btrim(coalesce(v_message.from_address, ''))) is distinct from 'notifications@mail.a-basa.com' then
    return 'sender_not_configured';
  end if;

  if v_message.provider_message_id is not null then
    return 'already_submitted';
  end if;

  return null;
end;
$$;

create or replace function public.claim_communication_e4d_test_job(
  p_worker_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.communication_send_jobs%rowtype;
  v_code text;
  v_active integer;
  v_eligible integer;
  v_attachments integer;
  v_selection jsonb;
begin
  if auth.uid() is not null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  perform pg_advisory_xact_lock(hashtext('communication_e4d_controlled_test')::bigint);

  -- An expired E4D lease is an ambiguous outcome. Reconcile it even when the
  -- sending gate is closed, and never release the job for another attempt.
  update public.communication_send_jobs as j
    set status = 'reconcile',
        last_error_code = coalesce(j.last_error_code, 'unknown_outcome'),
        provider_outcome_unknown = true,
        claimed_at = null,
        claimed_by = null,
        lease_expires_at = null,
        updated_at = now()
  where j.status = 'claimed'
    and j.lease_expires_at < now()
    and private.communication_e4d_job_reserved(j.id);

  if not private.communication_sending_enabled() then
    return jsonb_build_object('ok', false, 'code', 'sending_disabled');
  end if;

  select count(*) into v_active
  from public.communication_send_jobs as j
  where j.status in ('queued', 'claimed', 'retry', 'unknown', 'reconcile');

  if v_active is distinct from 1 then
    return jsonb_build_object('ok', false, 'code', 'unrelated_jobs');
  end if;

  select j.* into v_job
  from public.communication_send_jobs as j
  where j.status in ('queued', 'claimed', 'retry', 'unknown', 'reconcile')
  for update;

  if v_job.id is null then
    return jsonb_build_object('ok', false, 'code', 'unrelated_jobs');
  end if;

  if v_job.status is distinct from 'queued'
     or v_job.attempt_count <> 0
     or v_job.provider_attempt_started_at is not null then
    return jsonb_build_object('ok', false, 'code', 'already_attempted');
  end if;

  v_code := private.communication_e4d_authorisation_code(v_job.id);
  if v_code is not null then
    return jsonb_build_object('ok', false, 'code', v_code);
  end if;

  update public.communication_send_jobs
    set status = 'claimed',
        claimed_at = now(),
        claimed_by = left(coalesce(nullif(btrim(p_worker_id), ''), 'e4d-controlled-test'), 80),
        lease_expires_at = now() + interval '5 minutes',
        attempt_count = 1,
        provider_attempt_started_at = now(),
        idempotency_key = 'e4d:controlled-delivery:v1:vesna@gkaura.com',
        updated_at = now()
  where id = v_job.id
    and status = 'queued'
    and attempt_count = 0;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'already_attempted');
  end if;

  update public.communication_messages
    set idempotency_key = 'e4d:controlled-delivery:v1:vesna@gkaura.com'
  where id = v_job.message_id
    and (
      idempotency_key is null
      or idempotency_key = v_job.idempotency_key
      or idempotency_key = 'e4d:controlled-delivery:v1:vesna@gkaura.com'
    );

  if not found then
    raise exception 'e4d_idempotency_persist_failed';
  end if;

  select count(*) into v_eligible
  from public.communication_recipients as r
  where r.campaign_id = v_job.campaign_id
    and r.skip_reason is null
    and r.email_normalized is not null;

  select d.recipient_selection into v_selection
  from public.communication_campaigns as c
  join public.communication_drafts as d on d.id = c.draft_id
  where c.id = v_job.campaign_id;

  select count(*) into v_attachments
  from public.communication_attachments as a
  join public.communication_messages as m on m.id = v_job.message_id
  where a.message_id = m.id
     or a.draft_id = (
       select c.draft_id from public.communication_campaigns as c where c.id = v_job.campaign_id
     );

  return (
    select jsonb_build_object(
      'ok', true,
      'job_id', j.id,
      'club_id', j.club_id,
      'campaign_id', j.campaign_id,
      'message_id', j.message_id,
      'idempotency_key', j.idempotency_key,
      'attempt_count', j.attempt_count,
      'status', j.status,
      'provider_message_id', m.provider_message_id,
      'from_display_name', m.from_display_name,
      'from_address', m.from_address,
      'reply_to_email', m.reply_to_email,
      'recipient_email', m.recipient_email,
      'subject', m.snapshot_subject,
      'html', m.snapshot_html,
      'text', m.snapshot_text,
      'category', m.category,
      'reply_mode', c.reply_mode,
      'branding_enabled', d.branding_enabled,
      'recipient_selection', d.recipient_selection,
      'source_kind', r.source_kind,
      'coach_id', r.coach_id,
      'attachment_count', v_attachments,
      'eligible_recipient_count', v_eligible,
      'active_job_count', 1
    )
    from public.communication_send_jobs as j
    join public.communication_messages as m on m.id = j.message_id
    join public.communication_recipients as r on r.id = j.recipient_id
    join public.communication_campaigns as c on c.id = j.campaign_id
    join public.communication_drafts as d on d.id = c.draft_id
    where j.id = v_job.id
  );
end;
$$;

create or replace function public.complete_communication_e4d_test_job(
  p_job_id uuid,
  p_outcome text,
  p_provider_message_id text,
  p_error_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.communication_send_jobs%rowtype;
  v_outcome text := lower(btrim(coalesce(p_outcome, '')));
begin
  if auth.uid() is not null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  perform pg_advisory_xact_lock(hashtext('communication_e4d_controlled_test')::bigint);

  select * into v_job
  from public.communication_send_jobs
  where id = p_job_id
  for update;

  if v_job.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if not private.communication_e4d_job_reserved(v_job.id)
     or coalesce(v_job.claimed_by, '') not like 'e4d%' then
    return jsonb_build_object('ok', false, 'code', 'not_e4d_job');
  end if;

  if v_job.status = 'cancelled'
     or exists (
       select 1
       from public.communication_messages as m
       where m.id = v_job.message_id
         and m.status = 'cancelled'
     ) then
    if length(btrim(coalesce(p_provider_message_id, ''))) > 0 then
      perform pg_advisory_xact_lock(
        hashtext('communication_provider:' || btrim(p_provider_message_id))::bigint
      );
      update public.communication_messages
        set provider_message_id = btrim(p_provider_message_id)
      where id = v_job.message_id
        and (
          provider_message_id is null
          or provider_message_id = btrim(p_provider_message_id)
        );
      perform private.apply_unmatched_communication_events(btrim(p_provider_message_id));
      perform private.apply_pending_communication_events(v_job.message_id);
    end if;
    update public.communication_send_jobs
      set status = 'cancelled',
          lease_expires_at = null,
          updated_at = now()
    where id = v_job.id;
    return jsonb_build_object('ok', true, 'status', 'cancelled');
  end if;

  if v_outcome = 'submitted' then
    return public.complete_communication_send_job(
      p_job_id,
      'submitted',
      p_provider_message_id,
      null
    );
  end if;

  -- If the provider accepted the message, keep the id even when the job
  -- must reconcile. Advance the message so later webhooks can apply, and
  -- replay any event that arrived before the id was stored. Do not retry.
  if length(btrim(coalesce(p_provider_message_id, ''))) > 0 then
    perform pg_advisory_xact_lock(
      hashtext('communication_provider:' || btrim(p_provider_message_id))::bigint
    );

    update public.communication_messages
      set provider_message_id = btrim(p_provider_message_id)
    where id = v_job.message_id
      and (
        provider_message_id is null
        or provider_message_id = btrim(p_provider_message_id)
      );

    update public.communication_messages
      set status = 'sending'
    where id = v_job.message_id
      and status = 'queued';

    update public.communication_messages
      set status = 'sent',
          sent_at = coalesce(sent_at, now())
    where id = v_job.message_id
      and status = 'sending';

    perform private.apply_unmatched_communication_events(btrim(p_provider_message_id));
    perform private.apply_pending_communication_events(v_job.message_id);
  end if;

  -- Every non-acceptance outcome is terminal for E4D. Do not retry and do
  -- not release the job for another provider attempt.
  update public.communication_send_jobs
    set status = 'reconcile',
        last_error_code = coalesce(nullif(btrim(p_error_code), ''), 'reconcile'),
        provider_outcome_unknown = true,
        lease_expires_at = null,
        updated_at = now()
  where id = v_job.id
    and status is distinct from 'submitted';

  return jsonb_build_object(
    'ok', true,
    'status', 'reconcile',
    'code', coalesce(nullif(btrim(p_error_code), ''), 'reconcile')
  );
end;
$$;

-- Keep the batch worker from claiming, retrying, or releasing the reserved
-- E4D job. All other claim behaviour stays the same.
create or replace function public.claim_communication_send_jobs(
  p_worker_id text,
  p_limit integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 10), 25));
  v_max integer;
  v_ids uuid[];
begin
  if auth.uid() is not null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  if not private.communication_sending_enabled() then
    return jsonb_build_object('ok', false, 'code', 'sending_disabled', 'jobs', '[]'::jsonb);
  end if;

  select coalesce(c.max_retry_attempts, 5)
    into v_max
  from public.communication_platform_controls as c
  where c.id;
  v_max := coalesce(v_max, 5);

  update public.communication_send_jobs as j
    set status = case
          when j.attempt_count >= v_max then 'reconcile'
          when j.provider_attempt_started_at is not null then 'unknown'
          else 'retry'
        end,
        provider_outcome_unknown = case
          when j.provider_attempt_started_at is not null then true
          else j.provider_outcome_unknown
        end,
        last_error_code = case
          when j.provider_attempt_started_at is not null
               and j.last_error_code in ('timeout', 'unknown_outcome', 'unknown_exhausted')
            then j.last_error_code
          when j.attempt_count >= v_max and j.provider_attempt_started_at is not null
            then 'unknown_exhausted'
          when j.provider_attempt_started_at is not null
            then 'unknown_outcome'
          when j.attempt_count >= v_max
            then coalesce(j.last_error_code, 'unknown_exhausted')
          else j.last_error_code
        end,
        claimed_at = null,
        claimed_by = null,
        lease_expires_at = null,
        next_attempt_at = now(),
        updated_at = now()
  where j.status = 'claimed'
    and j.lease_expires_at < now()
    and not private.communication_e4d_job_reserved(j.id);

  update public.communication_send_jobs as j
    set status = 'reconcile',
        last_error_code = coalesce(j.last_error_code, 'unknown_exhausted'),
        claimed_at = null,
        claimed_by = null,
        lease_expires_at = null,
        updated_at = now()
  where j.status in ('unknown', 'retry')
    and j.attempt_count >= v_max
    and not private.communication_e4d_job_reserved(j.id);

  with picked as (
    select j.id
    from public.communication_send_jobs as j
    where j.status in ('queued', 'retry', 'unknown')
      and j.attempt_count < v_max
      and j.next_attempt_at <= now()
      and not private.communication_e4d_job_reserved(j.id)
    order by j.next_attempt_at, j.created_at
    for update skip locked
    limit v_limit
  ),
  claimed as (
    update public.communication_send_jobs as j
      set status = 'claimed',
          claimed_at = now(),
          claimed_by = left(coalesce(p_worker_id, 'worker'), 80),
          lease_expires_at = now() + make_interval(secs => greatest(300, v_limit * 20)),
          attempt_count = j.attempt_count + 1,
          provider_attempt_started_at = now(),
          provider_outcome_unknown = coalesce(j.provider_outcome_unknown, false)
            or j.status = 'unknown'
            or coalesce(j.last_error_code, '') in ('timeout', 'unknown_outcome', 'unknown_exhausted'),
          updated_at = now()
    from picked
    where j.id = picked.id
      and j.attempt_count < v_max
    returning j.id
  )
  select coalesce(array_agg(claimed.id), '{}'::uuid[])
    into v_ids
  from claimed;

  return jsonb_build_object(
    'ok', true,
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'job_id', j.id,
        'club_id', j.club_id,
        'campaign_id', j.campaign_id,
        'message_id', j.message_id,
        'idempotency_key', j.idempotency_key,
        'attempt_count', j.attempt_count,
        'status', j.status,
        'last_error_code', j.last_error_code,
        'prior_unknown', coalesce(j.provider_outcome_unknown, false)
          or coalesce(j.last_error_code, '') in ('timeout', 'unknown_outcome', 'unknown_exhausted'),
        'message_status', m.status,
        'provider_message_id', m.provider_message_id,
        'from_display_name', m.from_display_name,
        'from_address', m.from_address,
        'reply_to_email', m.reply_to_email,
        'recipient_email', m.recipient_email,
        'subject', m.snapshot_subject,
        'html', m.snapshot_html,
        'text', m.snapshot_text
      ))
      from public.communication_send_jobs as j
      join public.communication_messages as m on m.id = j.message_id
      where j.id = any (v_ids)
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function private.communication_e4d_normalize_text(text) from public, anon, authenticated;
revoke all on function private.communication_e4d_job_reserved(uuid) from public, anon, authenticated;
revoke all on function private.communication_e4d_authorisation_code(uuid) from public, anon, authenticated;
revoke all on function public.claim_communication_e4d_test_job(text) from public, anon, authenticated;
revoke all on function public.complete_communication_e4d_test_job(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.claim_communication_send_jobs(text, integer) from public, anon, authenticated;

grant execute on function public.claim_communication_e4d_test_job(text) to service_role;
grant execute on function public.complete_communication_e4d_test_job(uuid, text, text, text) to service_role;
grant execute on function public.claim_communication_send_jobs(text, integer) to service_role;

commit;
