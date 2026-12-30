-- ABASA Communications 1.0 / E4 security hotfix:
-- bounded unknown-outcome retries and send-time eligibility revalidation.
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- Scope:
--   Reuse E4 queue tables and max_retry_attempts.
--   Exhausted unknown outcomes move to reconcile, not a new logical send.
--   Revalidate suppression, preferences, consent, and address validity
--   immediately before provider submission.
--   Sending stays disabled. This migration does not send email or change
--   Auth, membership, payments, or coaching data.
--
-- Consistency guarantee:
--   Revalidation locks the job, message, and recipient, then takes an
--   advisory lock on club+email shared with suppression and preference
--   writes. That serializes eligibility reads with those writes.
--   The lock is released before the provider HTTP call. A suppression
--   committed after revalidation and before provider acceptance can still
--   race. Changes after provider submission cannot unsend the message.

begin;

alter table public.communication_send_jobs
  drop constraint if exists communication_send_jobs_status_check;

alter table public.communication_send_jobs
  add constraint communication_send_jobs_status_check
  check (status in (
    'queued', 'claimed', 'retry', 'submitted', 'unknown', 'dead', 'cancelled', 'reconcile'
  ));

-- Durable marker: a provider attempt may already have been accepted.
-- last_error_code is overwritten by later retries, so it cannot carry this fact.
alter table public.communication_send_jobs
  add column if not exists provider_outcome_unknown boolean not null default false;

-- E4 lease expiry can leave a job unknown while last_error_code still holds a
-- clean failure or null. Those existing rows must be treated as possibly sent.
update public.communication_send_jobs
  set provider_outcome_unknown = true
where provider_outcome_unknown is not true
  and (
    status = 'unknown'
    or last_error_code in ('timeout', 'unknown_outcome', 'unknown_exhausted')
  );

create or replace function private.lock_communication_recipient_email(
  p_club uuid,
  p_email text
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_email text := private.normalize_communication_email(p_email);
begin
  if p_club is null or v_email is null then
    return;
  end if;
  perform pg_advisory_xact_lock(
    hashtext('communication_recipient:' || p_club::text || ':' || v_email)::bigint
  );
end;
$$;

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

  -- Lease expiry never resets attempt_count. Exhausted claimed jobs become
  -- reconcile instead of returning to an unbounded unknown loop.
  -- A lease that expires after claim is an ambiguous provider outcome, even
  -- when last_error_code still holds an earlier clean failure such as rate_limited.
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
    and j.lease_expires_at < now();

  update public.communication_send_jobs as j
    set status = 'reconcile',
        last_error_code = coalesce(j.last_error_code, 'unknown_exhausted'),
        claimed_at = null,
        claimed_by = null,
        lease_expires_at = null,
        updated_at = now()
  where j.status in ('unknown', 'retry')
    and j.attempt_count >= v_max;

  with picked as (
    select j.id
    from public.communication_send_jobs as j
    where j.status in ('queued', 'retry', 'unknown')
      and j.attempt_count < v_max
      and j.next_attempt_at <= now()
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

create or replace function public.complete_communication_send_job(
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
  v_controls public.communication_platform_controls%rowtype;
  v_max integer;
begin
  if auth.uid() is not null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  select * into v_job
  from public.communication_send_jobs
  where id = p_job_id
  for update;

  if v_job.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_job.status = 'submitted' then
    return jsonb_build_object('ok', true, 'status', 'submitted', 'duplicate', true);
  end if;

  if v_job.status = 'reconcile' and v_outcome is distinct from 'submitted' then
    return jsonb_build_object('ok', true, 'status', 'reconcile', 'duplicate', true);
  end if;

  select * into v_controls from public.communication_platform_controls where id;
  v_max := coalesce(v_controls.max_retry_attempts, 5);

  if v_outcome = 'submitted' then
    if length(btrim(coalesce(p_provider_message_id, ''))) = 0 then
      return jsonb_build_object('ok', false, 'code', 'invalid');
    end if;

    perform pg_advisory_xact_lock(
      hashtext('communication_provider:' || btrim(p_provider_message_id))::bigint
    );

    -- Provider acceptance is irreversible. Persist the id even if a manager
    -- cancelled while the send was in flight, so later webhooks can match.
    update public.communication_messages
      set provider_message_id = btrim(p_provider_message_id)
    where id = v_job.message_id
      and (
        provider_message_id is null
        or provider_message_id = btrim(p_provider_message_id)
      );

    if v_job.status = 'cancelled'
       or exists (
         select 1
         from public.communication_messages as m
         where m.id = v_job.message_id
           and m.status = 'cancelled'
       ) then
      update public.communication_send_jobs
        set status = 'cancelled',
            lease_expires_at = null,
            updated_at = now()
      where id = v_job.id;
      perform private.apply_unmatched_communication_events(btrim(p_provider_message_id));
      perform private.apply_pending_communication_events(v_job.message_id);
      perform private.refresh_communication_campaign_status(v_job.campaign_id);
      return jsonb_build_object(
        'ok', true,
        'status', 'cancelled',
        'provider_message_id', btrim(p_provider_message_id)
      );
    end if;

    update public.communication_messages
      set status = case when status = 'queued' then 'sending' else status end
    where id = v_job.message_id;

    update public.communication_messages
      set status = 'sent',
          sent_at = coalesce(sent_at, now())
    where id = v_job.message_id
      and status = 'sending';

    update public.communication_send_jobs
      set status = 'submitted',
          last_error_code = null,
          provider_outcome_unknown = false,
          lease_expires_at = null,
          updated_at = now()
    where id = v_job.id;

    perform private.apply_unmatched_communication_events(btrim(p_provider_message_id));
    perform private.apply_pending_communication_events(v_job.message_id);
    perform private.refresh_communication_campaign_status(v_job.campaign_id);
    return jsonb_build_object('ok', true, 'status', 'submitted');
  end if;

  if v_job.status = 'cancelled' then
    return jsonb_build_object('ok', true, 'status', 'cancelled', 'duplicate', true);
  end if;

  if exists (
    select 1
    from public.communication_messages as m
    where m.id = v_job.message_id
      and m.status = 'cancelled'
  ) then
    update public.communication_send_jobs
      set status = 'cancelled',
          lease_expires_at = null,
          updated_at = now()
    where id = v_job.id;
    return jsonb_build_object('ok', true, 'status', 'cancelled');
  end if;

  if v_outcome = 'suppressed' then
    -- A prior unknown outcome may already have been accepted. Do not cancel
    -- or drop the chance to recover the provider id.
    if v_job.provider_outcome_unknown
       or v_job.last_error_code in ('timeout', 'unknown_outcome', 'unknown_exhausted') then
      update public.communication_send_jobs
        set status = 'reconcile',
            last_error_code = coalesce(p_error_code, 'suppressed_after_unknown'),
            provider_outcome_unknown = true,
            lease_expires_at = null,
            updated_at = now()
      where id = v_job.id;
      return jsonb_build_object(
        'ok', true,
        'status', 'reconcile',
        'code', 'suppressed_after_unknown'
      );
    end if;

    update public.communication_send_jobs
      set status = 'cancelled',
          last_error_code = coalesce(p_error_code, 'suppressed'),
          lease_expires_at = null,
          updated_at = now()
    where id = v_job.id;

    update public.communication_messages
      set status = 'cancelled'
    where id = v_job.message_id
      and status = 'queued';

    perform private.refresh_communication_campaign_status(v_job.campaign_id);
    return jsonb_build_object(
      'ok', true,
      'status', 'cancelled',
      'code', coalesce(p_error_code, 'suppressed')
    );
  end if;

  if v_outcome = 'unknown' then
    if v_job.attempt_count >= v_max then
      update public.communication_send_jobs
        set status = 'reconcile',
            last_error_code = coalesce(p_error_code, 'unknown_exhausted'),
            provider_outcome_unknown = true,
            lease_expires_at = null,
            updated_at = now()
      where id = v_job.id;
      return jsonb_build_object(
        'ok', true,
        'status', 'reconcile',
        'code', 'unknown_exhausted'
      );
    end if;

    update public.communication_send_jobs
      set status = 'unknown',
          last_error_code = coalesce(p_error_code, 'unknown_outcome'),
          provider_outcome_unknown = true,
          next_attempt_at = now() + interval '15 minutes',
          lease_expires_at = null,
          updated_at = now()
    where id = v_job.id;
    return jsonb_build_object('ok', true, 'status', 'unknown');
  end if;

  if v_outcome = 'retry' and v_job.attempt_count < v_max then
    update public.communication_send_jobs
      set status = 'retry',
          last_error_code = coalesce(p_error_code, 'retry'),
          next_attempt_at = now() + make_interval(secs => least(3600, (2 ^ least(v_job.attempt_count, 8))::integer)),
          lease_expires_at = null,
          provider_attempt_started_at = null,
          updated_at = now()
    where id = v_job.id;
    return jsonb_build_object('ok', true, 'status', 'retry');
  end if;

  if v_job.provider_outcome_unknown
     or v_job.last_error_code in ('timeout', 'unknown_outcome', 'unknown_exhausted') then
    update public.communication_send_jobs
      set status = 'reconcile',
          last_error_code = coalesce(p_error_code, 'unknown_exhausted'),
          provider_outcome_unknown = true,
          lease_expires_at = null,
          updated_at = now()
    where id = v_job.id;
    return jsonb_build_object(
      'ok', true,
      'status', 'reconcile',
      'code', 'unknown_exhausted'
    );
  end if;

  update public.communication_send_jobs
    set status = 'dead',
        last_error_code = coalesce(p_error_code, 'failed'),
        lease_expires_at = null,
        updated_at = now()
  where id = v_job.id;

  update public.communication_messages
    set status = 'sending'
  where id = v_job.message_id
    and status = 'queued';

  update public.communication_messages
    set status = 'failed'
  where id = v_job.message_id
    and status = 'sending';

  perform private.refresh_communication_campaign_status(v_job.campaign_id);
  return jsonb_build_object('ok', true, 'status', 'dead');
end;
$$;

create or replace function public.revalidate_communication_send_job(
  p_job_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.communication_send_jobs%rowtype;
  v_message public.communication_messages%rowtype;
  v_recipient public.communication_recipients%rowtype;
  v_campaign public.communication_campaigns%rowtype;
  v_email text;
  v_skip text;
begin
  if auth.uid() is not null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  -- Match manager cancellation lock order: campaign, message, then job.
  select * into v_job
  from public.communication_send_jobs
  where id = p_job_id;

  if v_job.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  select * into v_campaign
  from public.communication_campaigns
  where id = v_job.campaign_id
  for update;

  select * into v_message
  from public.communication_messages
  where id = v_job.message_id
  for update;

  select * into v_recipient
  from public.communication_recipients
  where id = v_job.recipient_id
  for update;

  select * into v_job
  from public.communication_send_jobs
  where id = p_job_id
  for update;

  if v_message.id is null or v_recipient.id is null or v_campaign.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_job.club_id is distinct from v_message.club_id
     or v_job.club_id is distinct from v_recipient.club_id
     or v_job.club_id is distinct from v_campaign.club_id then
    return jsonb_build_object('ok', false, 'code', 'cross_club');
  end if;

  if v_job.status = 'cancelled' or v_message.status = 'cancelled' then
    return jsonb_build_object(
      'ok', true,
      'eligible', false,
      'cancelled', true,
      'skip_reason', 'cancelled'
    );
  end if;

  if v_message.provider_message_id is not null then
    return jsonb_build_object(
      'ok', true,
      'eligible', true,
      'cancelled', false,
      'provider_message_id', v_message.provider_message_id
    );
  end if;

  v_email := private.normalize_communication_email(
    coalesce(v_message.recipient_email, v_recipient.email_normalized)
  );
  perform private.lock_communication_recipient_email(v_job.club_id, v_email);

  v_skip := private.communication_classify_email(
    v_job.club_id,
    v_campaign.category,
    v_email
  );

  if v_skip is null
     and v_recipient.email_normalized is not null
     and v_recipient.email_normalized is distinct from v_email then
    perform private.lock_communication_recipient_email(
      v_job.club_id,
      v_recipient.email_normalized
    );
    v_skip := private.communication_classify_email(
      v_job.club_id,
      v_campaign.category,
      v_recipient.email_normalized
    );
  end if;

  if v_skip is not null then
    return jsonb_build_object(
      'ok', true,
      'eligible', false,
      'cancelled', false,
      'skip_reason', v_skip
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'eligible', true,
    'cancelled', false,
    'skip_reason', null
  );
end;
$$;

create or replace function public.add_communication_suppression(
  p_email text,
  p_reason text,
  p_category text,
  p_source_message_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gate jsonb;
  v_club uuid;
  v_uid uuid;
  v_email text := private.normalize_communication_email(p_email);
  v_reason text := lower(btrim(coalesce(p_reason, '')));
  v_category text := nullif(lower(btrim(coalesce(p_category, ''))), '');
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  if not private.is_valid_communication_email(v_email) then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  if v_reason not in ('bounce', 'complaint', 'unsubscribe', 'preference') then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  if v_category is not null
     and v_category not in ('operational', 'financial', 'marketing') then
    return jsonb_build_object('ok', false, 'code', 'invalid_category');
  end if;

  v_club := (v_gate->>'club_id')::uuid;
  v_uid := (v_gate->>'user_id')::uuid;

  perform private.lock_communication_recipient_email(v_club, v_email);

  insert into public.communication_suppressions (
    club_id, email_normalized, reason, category, source_message_id, created_by
  ) values (
    v_club, v_email, v_reason, v_category, p_source_message_id, v_uid
  );

  return jsonb_build_object('ok', true);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  when raise_exception then
    if sqlerrm = 'cross_club_reference' then
      return jsonb_build_object('ok', false, 'code', 'cross_club');
    end if;
    raise;
end;
$$;

create or replace function public.save_communication_preference(
  p_email text,
  p_operational_allowed boolean,
  p_financial_allowed boolean,
  p_marketing_allowed boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gate jsonb;
  v_club uuid;
  v_uid uuid;
  v_email text := private.normalize_communication_email(p_email);
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  if not private.is_valid_communication_email(v_email) then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  v_club := (v_gate->>'club_id')::uuid;
  v_uid := (v_gate->>'user_id')::uuid;

  perform private.lock_communication_recipient_email(v_club, v_email);

  insert into public.communication_preferences (
    club_id,
    email_normalized,
    operational_allowed,
    financial_allowed,
    marketing_allowed,
    updated_by
  ) values (
    v_club,
    v_email,
    coalesce(p_operational_allowed, true),
    coalesce(p_financial_allowed, true),
    coalesce(p_marketing_allowed, false),
    v_uid
  )
  on conflict (club_id, email_normalized) do update
    set operational_allowed = excluded.operational_allowed,
        financial_allowed = excluded.financial_allowed,
        marketing_allowed = excluded.marketing_allowed,
        updated_by = excluded.updated_by,
        updated_at = now();

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.record_communication_provider_event(
  p_provider_message_id text,
  p_provider_event_id text,
  p_event_type text,
  p_occurred_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_message public.communication_messages%rowtype;
  v_event text := lower(btrim(coalesce(p_event_type, '')));
  v_recorded jsonb;
  v_email text;
begin
  if auth.uid() is not null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  if length(btrim(coalesce(p_provider_message_id, ''))) = 0
     or length(btrim(coalesce(p_provider_event_id, ''))) = 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  perform pg_advisory_xact_lock(
    hashtext('communication_provider:' || btrim(p_provider_message_id))::bigint
  );

  select * into v_message
  from public.communication_messages as m
  where m.provider = 'resend'
    and m.provider_message_id = btrim(p_provider_message_id);

  if v_message.id is null then
    insert into public.communication_unmatched_provider_events (
      provider, provider_message_id, provider_event_id, event_type, occurred_at
    ) values (
      'resend',
      btrim(p_provider_message_id),
      btrim(p_provider_event_id),
      v_event,
      coalesce(p_occurred_at, now())
    )
    on conflict (provider, provider_event_id) do nothing;

    select * into v_message
    from public.communication_messages as m
    where m.provider = 'resend'
      and m.provider_message_id = btrim(p_provider_message_id);

    if v_message.id is null then
      return jsonb_build_object('ok', true, 'unmatched', true);
    end if;
  end if;

  if v_event in ('delayed', 'ignored') then
    insert into public.communication_delivery_events (
      club_id, message_id, provider, provider_event_id, event_type, occurred_at
    ) values (
      v_message.club_id, v_message.id, 'resend', btrim(p_provider_event_id), v_event, coalesce(p_occurred_at, now())
    );
    delete from public.communication_unmatched_provider_events
    where provider = 'resend'
      and provider_event_id = btrim(p_provider_event_id);
    return jsonb_build_object('ok', true, 'status_changed', false);
  end if;

  v_recorded := public.record_communication_delivery_event(
    v_message.id, p_provider_event_id, v_event, p_occurred_at
  );

  if coalesce((v_recorded->>'ok')::boolean, false) is true
     or v_recorded->>'code' = 'duplicate_event' then
    delete from public.communication_unmatched_provider_events
    where provider = 'resend'
      and provider_event_id = btrim(p_provider_event_id);
  end if;

  if v_event in ('bounced', 'complained') then
    v_email := private.normalize_communication_email(v_message.recipient_email);
    if v_email is not null then
      perform private.lock_communication_recipient_email(v_message.club_id, v_email);
      if not exists (
        select 1
        from public.communication_suppressions as s
        where s.club_id = v_message.club_id
          and s.email_normalized = v_email
          and s.reason = case when v_event = 'bounced' then 'bounce' else 'complaint' end
          and s.category is null
      ) then
        insert into public.communication_suppressions (
          club_id, email_normalized, reason, category, source_message_id
        ) values (
          v_message.club_id,
          v_email,
          case when v_event = 'bounced' then 'bounce' else 'complaint' end,
          null,
          v_message.id
        );
      end if;
    end if;
  end if;

  return v_recorded;
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'duplicate_event');
end;
$$;

create or replace function public.transition_communication_message_status(
  p_message_id uuid,
  p_next_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gate jsonb;
  v_club uuid;
  v_message public.communication_messages%rowtype;
  v_campaign_id uuid;
  v_next text := lower(btrim(coalesce(p_next_status, '')));
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  if v_next is distinct from 'cancelled' then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  v_club := (v_gate->>'club_id')::uuid;

  select m.campaign_id into v_campaign_id
  from public.communication_messages as m
  where m.id = p_message_id;

  if v_campaign_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  perform 1 from public.communication_campaigns as c where c.id = v_campaign_id for update;

  select * into v_message
  from public.communication_messages as m
  where m.id = p_message_id
  for update;

  if v_message.club_id is distinct from v_club then
    return jsonb_build_object('ok', false, 'code', 'cross_club');
  end if;

  if not private.communication_status_can_transition(v_message.status, 'cancelled') then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition');
  end if;

  update public.communication_messages
    set status = 'cancelled'
  where id = v_message.id;

  update public.communication_send_jobs
    set status = 'cancelled',
        updated_at = now()
  where message_id = v_message.id
    and status in ('queued', 'retry', 'claimed', 'unknown', 'reconcile');

  perform private.refresh_communication_campaign_status(v_message.campaign_id);
  return jsonb_build_object('ok', true, 'status', 'cancelled');
end;
$$;

create or replace function public.confirm_communication_campaign_send(
  p_draft_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gate jsonb;
  v_club uuid;
  v_uid uuid;
  v_prepared jsonb;
  v_campaign_id uuid;
  v_draft public.communication_drafts%rowtype;
  v_campaign public.communication_campaigns%rowtype;
  v_controls public.communication_platform_controls%rowtype;
  v_settings jsonb;
  v_from text;
  v_domain text;
  v_reply text;
  v_club_name text;
  v_eligible integer := 0;
  v_sent_today integer := 0;
  v_queued integer := 0;
  rec record;
  v_message_id uuid;
  v_member_first text;
  v_member_last text;
  v_parent_first text;
  v_parent_last text;
  v_related_count integer;
  v_subject text;
  v_html text;
  v_text text;
  v_key text;
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  v_club := (v_gate->>'club_id')::uuid;
  v_uid := (v_gate->>'user_id')::uuid;

  select * into v_draft
  from public.communication_drafts as d
  where d.id = p_draft_id;

  if v_draft.id is null or v_draft.club_id is distinct from v_club then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  select * into v_controls from public.communication_platform_controls where id;
  if coalesce(v_controls.sending_enabled, false) is not true then
    return jsonb_build_object('ok', false, 'code', 'sending_disabled');
  end if;

  v_from := private.normalize_communication_email(v_controls.from_address);
  v_domain := lower(btrim(coalesce(v_controls.verified_sending_domain, '')));
  if v_from is null
     or v_domain = ''
     or v_domain = 'abasa.invalid'
     or split_part(v_from, '@', 2) is distinct from v_domain then
    return jsonb_build_object('ok', false, 'code', 'invalid_sender');
  end if;

  v_prepared := public.prepare_communication_campaign(p_draft_id);
  if coalesce((v_prepared->>'ok')::boolean, false) is not true then
    return v_prepared;
  end if;
  v_campaign_id := (v_prepared->>'campaign_id')::uuid;

  select * into v_draft from public.communication_drafts where id = p_draft_id;
  select * into v_campaign from public.communication_campaigns where id = v_campaign_id for update;

  if v_campaign.status is distinct from 'draft' or private.communication_campaign_is_locked(v_campaign_id) then
    return jsonb_build_object('ok', false, 'code', 'already_submitted');
  end if;

  v_settings := public.get_communication_sender_settings();
  if v_campaign.reply_mode = 'reply_enabled' then
    if coalesce((v_settings->>'reply_to_confirmed')::boolean, false) is not true
       or not private.is_valid_communication_email(v_settings->>'reply_to_email') then
      return jsonb_build_object('ok', false, 'code', 'missing_reply_to');
    end if;
    v_reply := v_settings->>'reply_to_email';
  else
    v_reply := null;
  end if;

  select c.name into v_club_name from public.club as c where c.id = v_club;

  select count(*) into v_eligible
  from public.communication_recipients as r
  where r.campaign_id = v_campaign_id
    and r.skip_reason is null
    and r.email_normalized is not null;

  for rec in
    select r.*
    from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.skip_reason is null
  loop
    if private.communication_classify_email(v_club, v_campaign.category, rec.email_normalized) is not null then
      return jsonb_build_object('ok', false, 'code', 'recipient_ineligible');
    end if;
  end loop;

  select count(*) into v_sent_today
  from public.communication_messages as m
  where m.club_id = v_club
    and m.submitted_at >= date_trunc('day', now());

  select count(*) into v_queued
  from public.communication_send_jobs as j
  where j.club_id = v_club
    and j.status in ('queued', 'claimed', 'retry', 'unknown', 'reconcile');

  if v_eligible <= 0 then
    return jsonb_build_object('ok', false, 'code', 'no_eligible_recipients');
  end if;
  if v_eligible > v_controls.campaign_recipient_limit then
    return jsonb_build_object('ok', false, 'code', 'campaign_limit');
  end if;
  if v_sent_today + v_eligible > v_controls.club_daily_limit then
    return jsonb_build_object('ok', false, 'code', 'daily_limit');
  end if;
  if v_queued + v_eligible > v_controls.max_queued_per_club then
    return jsonb_build_object('ok', false, 'code', 'queue_limit');
  end if;

  for rec in
    select r.*
    from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.skip_reason is null
      and r.email_normalized is not null
    order by r.email_normalized, r.id
  loop
    v_related_count := coalesce(array_length(rec.related_member_ids, 1), 0);
    v_member_first := 'Member';
    v_member_last := '';
    v_parent_first := 'Guardian';
    v_parent_last := '';

    if v_related_count = 1 then
      select m.first_name, m.last_name
        into v_member_first, v_member_last
      from public.members as m
      where m.id = rec.related_member_ids[1]
        and m.club_id = v_club;
    end if;

    if rec.parent_id is not null then
      select p.first_name, p.last_name
        into v_parent_first, v_parent_last
      from public.parents as p
      where p.id = rec.parent_id
        and p.club_id = v_club;
    end if;

    v_subject := private.communication_personalize_text(
      v_draft.subject, v_club_name, v_member_first, v_member_last, v_parent_first, v_parent_last
    );
    v_html := private.communication_personalize_html(
      v_draft.html_body, v_club_name, v_member_first, v_member_last, v_parent_first, v_parent_last
    );
    if coalesce(v_draft.branding_enabled, true)
       and coalesce((v_settings->>'branding_enabled')::boolean, true) then
      v_html := v_html
        || '<p>'
        || private.communication_escape_html(coalesce(v_settings->>'display_name', v_club_name, 'ABASA'))
        || '</p>';
      if private.is_valid_communication_email(v_settings->>'reply_to_candidate') then
        v_html := v_html
          || '<p>'
          || private.communication_escape_html(v_settings->>'reply_to_candidate')
          || '</p>';
      end if;
    end if;
    v_text := private.communication_personalize_text(
      v_draft.text_body, v_club_name, v_member_first, v_member_last, v_parent_first, v_parent_last
    );
    v_key := 'e4:' || v_club::text || ':' || v_campaign_id::text || ':' || rec.id::text;

    insert into public.communication_messages (
      club_id, campaign_id, status, category, snapshot_subject, snapshot_html, snapshot_text,
      from_display_name, from_address, reply_to_email, created_by, submitted_at,
      recipient_email, recipient_name, idempotency_key
    ) values (
      v_club, v_campaign_id, 'draft', v_campaign.category, v_subject, v_html, coalesce(v_text, ''),
      coalesce(v_settings->>'display_name', v_club_name, 'ABASA'),
      v_from, v_reply, v_uid, now(),
      rec.email_normalized, rec.display_name, v_key
    )
    returning id into v_message_id;

    update public.communication_recipients
      set message_id = v_message_id
    where id = rec.id;
  end loop;

  update public.communication_messages
    set status = 'queued'
  where campaign_id = v_campaign_id
    and status = 'draft'
    and idempotency_key is not null;

  insert into public.communication_send_jobs (
    club_id, campaign_id, message_id, recipient_id, idempotency_key, status
  )
  select
    m.club_id,
    m.campaign_id,
    m.id,
    r.id,
    m.idempotency_key,
    'queued'
  from public.communication_messages as m
  join public.communication_recipients as r
    on r.message_id = m.id
   and r.campaign_id = m.campaign_id
  where m.campaign_id = v_campaign_id
    and m.status = 'queued';

  perform private.refresh_communication_campaign_status(v_campaign_id);

  return jsonb_build_object(
    'ok', true,
    'campaign_id', v_campaign_id,
    'queued', v_eligible,
    'provider_called', false
  );
end;
$$;

revoke all on function private.lock_communication_recipient_email(uuid, text) from public, anon, authenticated;

revoke all on function public.claim_communication_send_jobs(text, integer) from public, anon, authenticated;
revoke all on function public.complete_communication_send_job(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.revalidate_communication_send_job(uuid) from public, anon, authenticated;
revoke all on function public.record_communication_provider_event(text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.add_communication_suppression(text, text, text, uuid) from public, anon;
revoke all on function public.save_communication_preference(text, boolean, boolean, boolean) from public, anon;
revoke all on function public.transition_communication_message_status(uuid, text) from public, anon;
revoke all on function public.confirm_communication_campaign_send(uuid) from public, anon;

grant execute on function public.claim_communication_send_jobs(text, integer) to service_role;
grant execute on function public.complete_communication_send_job(uuid, text, text, text) to service_role;
grant execute on function public.revalidate_communication_send_job(uuid) to service_role;
grant execute on function public.record_communication_provider_event(text, text, text, timestamptz) to service_role;
grant execute on function public.add_communication_suppression(text, text, text, uuid) to authenticated, service_role;
grant execute on function public.save_communication_preference(text, boolean, boolean, boolean) to authenticated, service_role;
grant execute on function public.transition_communication_message_status(uuid, text) to authenticated, service_role;
grant execute on function public.confirm_communication_campaign_send(uuid) to authenticated, service_role;

commit;
