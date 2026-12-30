-- ABASA Communications 1.0 / E4: Resend sending and delivery tracking
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- Scope:
--   Additive delivery controls, send queue, recipient RPC restriction,
--   confirm/queue RPCs, webhook event recording, and suppression updates.
--   Sending stays disabled. This migration does not send email, activate
--   Resend, or change Auth, membership, payments, or coaching data.
--
-- Rollback considerations:
--   1. Drop E4 RPCs, queue table, and platform controls.
--   2. Restore E1 add_communication_recipient and transition RPCs if needed.
--   3. Existing E1-E3 Communications data stays intact.

begin;

create table if not exists public.communication_platform_controls (
  id boolean primary key default true,
  sending_enabled boolean not null default false,
  from_address text null,
  verified_sending_domain text null,
  club_daily_limit integer not null default 200,
  campaign_recipient_limit integer not null default 100,
  max_batch_size integer not null default 10,
  max_retry_attempts integer not null default 5,
  max_queued_per_club integer not null default 500,
  updated_at timestamptz not null default now(),
  constraint communication_platform_controls_singleton check (id),
  constraint communication_platform_controls_limits_check check (
    club_daily_limit > 0
    and campaign_recipient_limit > 0
    and max_batch_size > 0
    and max_retry_attempts > 0
    and max_queued_per_club > 0
  )
);

insert into public.communication_platform_controls (id, sending_enabled)
values (true, false)
on conflict (id) do nothing;

comment on table public.communication_platform_controls is
  'Platform delivery gate and shared sending limits. sending_enabled stays false until a separate activation approval.';

alter table public.communication_messages
  add column if not exists recipient_email text null,
  add column if not exists recipient_name text null,
  add column if not exists idempotency_key text null;

create unique index if not exists communication_messages_idempotency_key_uidx
  on public.communication_messages (idempotency_key)
  where idempotency_key is not null;

alter table public.communication_delivery_events
  drop constraint if exists communication_delivery_events_event_type_check;

alter table public.communication_delivery_events
  add constraint communication_delivery_events_event_type_check
  check (
    event_type in (
      'queued',
      'sending',
      'sent',
      'delivered',
      'bounced',
      'failed',
      'complained',
      'cancelled',
      'delayed',
      'ignored'
    )
  );

create table if not exists public.communication_send_jobs (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  campaign_id uuid not null references public.communication_campaigns(id) on delete restrict,
  message_id uuid not null references public.communication_messages(id) on delete restrict,
  recipient_id uuid not null references public.communication_recipients(id) on delete restrict,
  idempotency_key text not null,
  status text not null default 'queued',
  attempt_count integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  claimed_at timestamptz null,
  claimed_by text null,
  lease_expires_at timestamptz null,
  provider_attempt_started_at timestamptz null,
  last_error_code text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint communication_send_jobs_status_check
    check (status in ('queued', 'claimed', 'retry', 'submitted', 'unknown', 'dead', 'cancelled')),
  constraint communication_send_jobs_idempotency_unique unique (idempotency_key),
  constraint communication_send_jobs_message_unique unique (message_id),
  constraint communication_send_jobs_recipient_unique unique (campaign_id, recipient_id)
);

create index if not exists communication_send_jobs_claim_idx
  on public.communication_send_jobs (status, next_attempt_at, created_at);

create table if not exists public.communication_unmatched_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'resend',
  provider_message_id text not null,
  provider_event_id text not null,
  event_type text not null,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint communication_unmatched_provider_events_unique
    unique (provider, provider_event_id)
);

create index if not exists communication_unmatched_provider_events_message_idx
  on public.communication_unmatched_provider_events (provider, provider_message_id);

alter table public.communication_platform_controls enable row level security;
alter table public.communication_send_jobs enable row level security;
alter table public.communication_unmatched_provider_events enable row level security;

revoke all on table public.communication_platform_controls from public, anon, authenticated;
revoke all on table public.communication_send_jobs from public, anon, authenticated;
revoke all on table public.communication_unmatched_provider_events from public, anon, authenticated;
grant select on table public.communication_send_jobs to authenticated;
grant all on table public.communication_platform_controls to service_role;
grant all on table public.communication_send_jobs to service_role;
grant all on table public.communication_unmatched_provider_events to service_role;

drop policy if exists communication_send_jobs_select_managers on public.communication_send_jobs;
create policy communication_send_jobs_select_managers
on public.communication_send_jobs
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

create or replace function private.communication_sending_enabled()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select c.sending_enabled from public.communication_platform_controls as c where c.id),
    false
  );
$$;

create or replace function private.communication_escape_html(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select replace(
    replace(
      replace(
        replace(coalesce(p_value, ''), '&', '&amp;'),
        '<',
        '&lt;'
      ),
      '>',
      '&gt;'
    ),
    '"',
    '&quot;'
  );
$$;

create or replace function private.communication_personalize_text(
  p_value text,
  p_club_name text,
  p_member_first text,
  p_member_last text,
  p_parent_first text,
  p_parent_last text
)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_value text := coalesce(p_value, '');
begin
  v_value := replace(v_value, '{{club_name}}', coalesce(p_club_name, ''));
  v_value := replace(v_value, '{{ member_first_name }}', coalesce(p_member_first, 'Member'));
  v_value := replace(v_value, '{{member_first_name}}', coalesce(p_member_first, 'Member'));
  v_value := replace(v_value, '{{ member_last_name }}', coalesce(p_member_last, ''));
  v_value := replace(v_value, '{{member_last_name}}', coalesce(p_member_last, ''));
  v_value := replace(v_value, '{{ parent_first_name }}', coalesce(p_parent_first, 'Guardian'));
  v_value := replace(v_value, '{{parent_first_name}}', coalesce(p_parent_first, 'Guardian'));
  v_value := replace(v_value, '{{ parent_last_name }}', coalesce(p_parent_last, ''));
  v_value := replace(v_value, '{{parent_last_name}}', coalesce(p_parent_last, ''));
  v_value := replace(v_value, '{{ club_name }}', coalesce(p_club_name, ''));
  return v_value;
end;
$$;

create or replace function private.communication_personalize_html(
  p_value text,
  p_club_name text,
  p_member_first text,
  p_member_last text,
  p_parent_first text,
  p_parent_last text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select private.communication_personalize_text(
    p_value,
    private.communication_escape_html(p_club_name),
    private.communication_escape_html(coalesce(p_member_first, 'Member')),
    private.communication_escape_html(coalesce(p_member_last, '')),
    private.communication_escape_html(coalesce(p_parent_first, 'Guardian')),
    private.communication_escape_html(coalesce(p_parent_last, ''))
  );
$$;

create or replace function public.get_communication_delivery_controls()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_gate jsonb;
  v_controls public.communication_platform_controls%rowtype;
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  select * into v_controls
  from public.communication_platform_controls
  where id;

  return jsonb_build_object(
    'ok', true,
    'sending_enabled', coalesce(v_controls.sending_enabled, false),
    'from_configured', v_controls.from_address is not null,
    'club_daily_limit', coalesce(v_controls.club_daily_limit, 200),
    'campaign_recipient_limit', coalesce(v_controls.campaign_recipient_limit, 100),
    'max_batch_size', coalesce(v_controls.max_batch_size, 10),
    'max_retry_attempts', coalesce(v_controls.max_retry_attempts, 5),
    'max_queued_per_club', coalesce(v_controls.max_queued_per_club, 500)
  );
end;
$$;

create or replace function public.add_communication_recipient(
  p_campaign_id uuid,
  p_message_id uuid,
  p_email text,
  p_display_name text,
  p_source_kind text,
  p_member_id bigint,
  p_parent_id bigint,
  p_coach_id uuid,
  p_group_id uuid,
  p_program_id uuid,
  p_related_member_ids bigint[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gate jsonb;
  v_club uuid;
  v_campaign public.communication_campaigns%rowtype;
  v_email text;
  v_name text := p_display_name;
  v_skip text;
  v_id uuid;
  v_kind text := lower(btrim(coalesce(p_source_kind, '')));
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  v_club := (v_gate->>'club_id')::uuid;

  if v_kind not in ('member', 'parent', 'coach', 'group', 'program') then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  select *
    into v_campaign
  from public.communication_campaigns as c
  where c.id = p_campaign_id
  for update;

  if v_campaign.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_campaign.club_id is distinct from v_club then
    return jsonb_build_object('ok', false, 'code', 'cross_club');
  end if;

  if private.communication_campaign_is_locked(v_campaign.id) then
    return jsonb_build_object('ok', false, 'code', 'recipients_locked');
  end if;

  if p_message_id is not null and not exists (
    select 1
    from public.communication_messages as m
    where m.id = p_message_id
      and m.campaign_id = p_campaign_id
      and m.club_id = v_club
      and m.status = 'draft'
  ) then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  if v_kind = 'member' or v_kind = 'group' or v_kind = 'program' then
    select private.normalize_communication_email(m.email),
           coalesce(nullif(btrim(p_display_name), ''), btrim(m.first_name || ' ' || m.last_name))
      into v_email, v_name
    from public.members as m
    where m.id = p_member_id
      and m.club_id = v_club;
  elsif v_kind = 'parent' then
    select private.normalize_communication_email(p.email),
           coalesce(nullif(btrim(p_display_name), ''), btrim(p.first_name || ' ' || p.last_name))
      into v_email, v_name
    from public.parents as p
    where p.id = p_parent_id
      and p.club_id = v_club;
  elsif v_kind = 'coach' then
    select private.normalize_communication_email(c.email),
           coalesce(nullif(btrim(p_display_name), ''), btrim(c.first_name || ' ' || c.last_name))
      into v_email, v_name
    from public.coaches as c
    where c.id = p_coach_id
      and c.club_id = v_club;
  end if;

  if v_email is null and v_kind in ('member', 'parent', 'coach', 'group', 'program')
     and not exists (
       select 1
       where (v_kind in ('member', 'group', 'program') and p_member_id is not null)
          or (v_kind = 'parent' and p_parent_id is not null)
          or (v_kind = 'coach' and p_coach_id is not null)
     ) then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  if (v_kind in ('member', 'group', 'program') and not exists (
        select 1 from public.members as m where m.id = p_member_id and m.club_id = v_club
      ))
     or (v_kind = 'parent' and not exists (
        select 1 from public.parents as p where p.id = p_parent_id and p.club_id = v_club
      ))
     or (v_kind = 'coach' and not exists (
        select 1 from public.coaches as c where c.id = p_coach_id and c.club_id = v_club
      )) then
    return jsonb_build_object('ok', false, 'code', 'cross_club');
  end if;

  if exists (
    select 1
    from unnest(coalesce(p_related_member_ids, '{}'::bigint[])) as related(member_id)
    left join public.members as m
      on m.id = related.member_id
    where m.id is null
       or m.club_id is distinct from v_club
  ) then
    return jsonb_build_object('ok', false, 'code', 'cross_club');
  end if;

  -- Client-supplied p_email is ignored. The club record is authoritative.
  v_skip := private.communication_classify_email(v_club, v_campaign.category, v_email);

  if v_skip is null and v_email is not null and exists (
    select 1
    from public.communication_recipients as r
    where r.campaign_id = p_campaign_id
      and r.email_normalized = v_email
      and r.skip_reason is null
  ) then
    v_skip := 'duplicate';
  end if;

  insert into public.communication_recipients (
    club_id, campaign_id, message_id, email_original, email_normalized, display_name,
    source_kind, member_id, parent_id, coach_id, group_id, program_id,
    related_member_ids, skip_reason
  ) values (
    v_club, p_campaign_id, p_message_id, v_email, v_email, v_name,
    v_kind, p_member_id, p_parent_id, p_coach_id, p_group_id, p_program_id,
    coalesce(p_related_member_ids, '{}'::bigint[]), v_skip
  )
  returning id into v_id;

  return jsonb_build_object(
    'ok', true,
    'recipient_id', v_id,
    'skip_reason', v_skip
  );
exception
  when raise_exception then
    if sqlerrm = 'cross_club_reference' then
      return jsonb_build_object('ok', false, 'code', 'cross_club');
    end if;
    if sqlerrm = 'cross_campaign_reference' then
      return jsonb_build_object('ok', false, 'code', 'invalid');
    end if;
    if sqlerrm = 'recipients_locked' then
      return jsonb_build_object('ok', false, 'code', 'recipients_locked');
    end if;
    raise;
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

  -- Managers may cancel. Queueing and provider status changes stay on the server path.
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
    and status in ('queued', 'retry', 'claimed', 'unknown');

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

  -- Revalidate eligibility immediately before queueing.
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
    and j.status in ('queued', 'claimed', 'retry', 'unknown');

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
  v_ids uuid[];
begin
  if auth.uid() is not null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  if not private.communication_sending_enabled() then
    return jsonb_build_object('ok', false, 'code', 'sending_disabled', 'jobs', '[]'::jsonb);
  end if;

  update public.communication_send_jobs as j
    set status = case
          when j.provider_attempt_started_at is not null then 'unknown'
          else 'retry'
        end,
        claimed_at = null,
        claimed_by = null,
        lease_expires_at = null,
        next_attempt_at = now(),
        updated_at = now()
  where j.status = 'claimed'
    and j.lease_expires_at < now();

  with picked as (
    select j.id
    from public.communication_send_jobs as j
    where j.status in ('queued', 'retry', 'unknown')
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

  select * into v_controls from public.communication_platform_controls where id;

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

  if v_outcome = 'unknown' then
    update public.communication_send_jobs
      set status = 'unknown',
          last_error_code = coalesce(p_error_code, 'unknown_outcome'),
          next_attempt_at = now() + interval '15 minutes',
          lease_expires_at = null,
          updated_at = now()
    where id = v_job.id;
    return jsonb_build_object('ok', true, 'status', 'unknown');
  end if;

  if v_outcome = 'retry' and v_job.attempt_count < coalesce(v_controls.max_retry_attempts, 5) then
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
    set status = case
      when status in ('queued', 'sending') then 'failed'
      else status
    end
  where id = v_job.message_id;

  perform private.refresh_communication_campaign_status(v_job.campaign_id);
  return jsonb_build_object('ok', true, 'status', 'dead');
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

    -- Submission may have stored the provider id after the first lookup.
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
    if v_email is not null and not exists (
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

  return v_recorded;
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'duplicate_event');
end;
$$;

create or replace function private.apply_unmatched_communication_events(
  p_provider_message_id text
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  rec record;
  v_applied integer := 0;
begin
  for rec in
    select *
    from public.communication_unmatched_provider_events as e
    where e.provider = 'resend'
      and e.provider_message_id = btrim(coalesce(p_provider_message_id, ''))
    order by e.occurred_at, e.created_at, e.id
  loop
    perform public.record_communication_provider_event(
      rec.provider_message_id,
      rec.provider_event_id,
      rec.event_type,
      rec.occurred_at
    );
    delete from public.communication_unmatched_provider_events
    where id = rec.id;
    v_applied := v_applied + 1;
  end loop;
  return v_applied;
end;
$$;

create or replace function public.inspect_communication_send_job(
  p_job_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_job public.communication_send_jobs%rowtype;
  v_message_status text;
begin
  if auth.uid() is not null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  select * into v_job
  from public.communication_send_jobs
  where id = p_job_id;

  if v_job.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  select m.status into v_message_status
  from public.communication_messages as m
  where m.id = v_job.message_id;

  return jsonb_build_object(
    'ok', true,
    'status', v_job.status,
    'message_status', v_message_status
  );
end;
$$;

revoke all on function private.communication_sending_enabled() from public, anon, authenticated;
revoke all on function private.communication_escape_html(text) from public, anon, authenticated;
revoke all on function private.communication_personalize_text(text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function private.communication_personalize_html(text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function private.apply_unmatched_communication_events(text) from public, anon, authenticated;

revoke all on function public.get_communication_delivery_controls() from public, anon;
revoke all on function public.confirm_communication_campaign_send(uuid) from public, anon;
revoke all on function public.claim_communication_send_jobs(text, integer) from public, anon, authenticated;
revoke all on function public.complete_communication_send_job(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.record_communication_provider_event(text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.inspect_communication_send_job(uuid) from public, anon, authenticated;

grant execute on function public.get_communication_delivery_controls() to authenticated, service_role;
grant execute on function public.confirm_communication_campaign_send(uuid) to authenticated, service_role;
grant execute on function public.claim_communication_send_jobs(text, integer) to service_role;
grant execute on function public.complete_communication_send_job(uuid, text, text, text) to service_role;
grant execute on function public.record_communication_provider_event(text, text, text, timestamptz) to service_role;
grant execute on function public.inspect_communication_send_job(uuid) to service_role;

commit;
