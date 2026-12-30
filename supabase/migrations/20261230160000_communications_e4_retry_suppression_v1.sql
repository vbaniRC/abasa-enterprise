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
  update public.communication_send_jobs as j
    set status = case
          when j.attempt_count >= v_max then 'reconcile'
          when j.provider_attempt_started_at is not null then 'unknown'
          else 'retry'
        end,
        last_error_code = case
          when j.attempt_count >= v_max then coalesce(j.last_error_code, 'unknown_exhausted')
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

  select * into v_job
  from public.communication_send_jobs
  where id = p_job_id
  for update;

  if v_job.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  select * into v_message
  from public.communication_messages
  where id = v_job.message_id
  for update;

  select * into v_recipient
  from public.communication_recipients
  where id = v_job.recipient_id
  for update;

  select * into v_campaign
  from public.communication_campaigns
  where id = v_job.campaign_id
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

revoke all on function private.lock_communication_recipient_email(uuid, text) from public, anon, authenticated;

revoke all on function public.claim_communication_send_jobs(text, integer) from public, anon, authenticated;
revoke all on function public.complete_communication_send_job(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.revalidate_communication_send_job(uuid) from public, anon, authenticated;
revoke all on function public.record_communication_provider_event(text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.add_communication_suppression(text, text, text, uuid) from public, anon;
revoke all on function public.save_communication_preference(text, boolean, boolean, boolean) from public, anon;

grant execute on function public.claim_communication_send_jobs(text, integer) to service_role;
grant execute on function public.complete_communication_send_job(uuid, text, text, text) to service_role;
grant execute on function public.revalidate_communication_send_job(uuid) to service_role;
grant execute on function public.record_communication_provider_event(text, text, text, timestamptz) to service_role;
grant execute on function public.add_communication_suppression(text, text, text, uuid) to authenticated, service_role;
grant execute on function public.save_communication_preference(text, boolean, boolean, boolean) to authenticated, service_role;

commit;
