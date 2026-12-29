-- ABASA Communications 1.0 / E1: Foundation
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- Scope:
--   Club-scoped Communications storage, RLS, manager RPCs, lifecycle rules,
--   sender settings, suppressions, and preferences.
--   No live delivery, no automatic retention deletion, no Auth email changes.
--
-- Authorization:
--   Club identity comes from the authenticated profile.
--   OWNER, ADMINISTRATOR, and OWNER + COACH may manage Communications.
--   COACH-only and MEMBER are denied.
--   Client-provided club IDs are not accepted.
--
-- Retention:
--   Timestamps and retain_until metadata are stored for later policy work.
--   Five years is a provisional planning assumption only.
--   No deletion job is created.
--
-- Rollback considerations:
--   1. Drop Communications RPCs and private helpers created here.
--   2. Drop Communications tables in dependency order.
--   3. Existing membership, payments, coaching, and Auth data stay intact.

begin;

create schema if not exists private;

create or replace function private.normalize_communication_email(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(lower(btrim(coalesce(p_email, ''))), '');
$$;

create or replace function private.is_valid_communication_email(p_email text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select private.normalize_communication_email(p_email) is not null
    and private.normalize_communication_email(p_email)
      ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$';
$$;

create or replace function private.communication_status_can_transition(
  p_from text,
  p_to text
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_from is null or p_to is null or p_from = p_to then false
    when p_from = 'draft' then p_to in ('queued', 'cancelled')
    when p_from = 'queued' then p_to in ('sending', 'cancelled')
    when p_from = 'sending' then p_to in ('sent', 'failed')
    when p_from = 'sent' then p_to in ('delivered', 'bounced', 'complained', 'failed')
    when p_from = 'delivered' then p_to = 'complained'
    else false
  end;
$$;

create table if not exists public.communication_sender_settings (
  club_id uuid primary key references public.club(id) on delete restrict,
  display_name text not null,
  from_local_part text not null default 'noreply',
  reply_mode text not null default 'reply_enabled',
  reply_to_email text null,
  reply_to_confirmed_at timestamptz null,
  branding_enabled boolean not null default true,
  custom_sending_domain text null,
  custom_sending_domain_status text not null default 'none',
  updated_by uuid null references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint communication_sender_settings_from_local_part_check
    check (from_local_part = 'noreply'),
  constraint communication_sender_settings_reply_mode_check
    check (reply_mode in ('no_reply', 'reply_enabled')),
  constraint communication_sender_settings_custom_domain_status_check
    check (custom_sending_domain_status in ('none', 'pending', 'verified')),
  constraint communication_sender_settings_reply_to_email_check
    check (
      reply_to_email is null
      or private.is_valid_communication_email(reply_to_email)
    )
);

comment on table public.communication_sender_settings is
  'Club sender identity. From address stays on the verified ABASA domain. Reply-To must be confirmed before reply-enabled sending.';

create table if not exists public.communication_templates (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  name text not null,
  category text not null,
  subject text not null,
  html_body text not null default '',
  text_body text not null default '',
  created_by uuid null references public.profiles(id) on delete set null,
  updated_by uuid null references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  retain_until timestamptz null,
  constraint communication_templates_category_check
    check (category in ('operational', 'financial', 'marketing')),
  constraint communication_templates_name_check
    check (length(btrim(name)) > 0)
);

create table if not exists public.communication_drafts (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  template_id uuid null references public.communication_templates(id) on delete set null,
  category text not null,
  reply_mode text not null default 'reply_enabled',
  subject text not null default '',
  html_body text not null default '',
  text_body text not null default '',
  recipient_selection jsonb not null default '{}'::jsonb,
  created_by uuid null references public.profiles(id) on delete set null,
  updated_by uuid null references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint communication_drafts_category_check
    check (category in ('operational', 'financial', 'marketing')),
  constraint communication_drafts_reply_mode_check
    check (reply_mode in ('no_reply', 'reply_enabled'))
);

create table if not exists public.communication_campaigns (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  draft_id uuid null references public.communication_drafts(id) on delete set null,
  category text not null,
  status text not null default 'draft',
  reply_mode text not null default 'reply_enabled',
  initiated_by uuid null references public.profiles(id) on delete set null,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  queued_at timestamptz null,
  started_at timestamptz null,
  completed_at timestamptz null,
  retain_until timestamptz null,
  constraint communication_campaigns_category_check
    check (category in ('operational', 'financial', 'marketing')),
  constraint communication_campaigns_status_check
    check (
      status in (
        'draft',
        'queued',
        'sending',
        'sent',
        'delivered',
        'bounced',
        'failed',
        'complained',
        'cancelled'
      )
    ),
  constraint communication_campaigns_reply_mode_check
    check (reply_mode in ('no_reply', 'reply_enabled')),
  constraint communication_campaigns_idempotency_key_unique
    unique (club_id, idempotency_key)
);

create table if not exists public.communication_messages (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  campaign_id uuid not null references public.communication_campaigns(id) on delete restrict,
  status text not null default 'draft',
  category text not null,
  snapshot_subject text not null,
  snapshot_html text not null,
  snapshot_text text not null default '',
  from_display_name text not null,
  from_address text not null,
  reply_to_email text null,
  provider text not null default 'resend',
  provider_message_id text null,
  created_by uuid null references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  submitted_at timestamptz null,
  sent_at timestamptz null,
  delivered_at timestamptz null,
  retain_until timestamptz null,
  constraint communication_messages_category_check
    check (category in ('operational', 'financial', 'marketing')),
  constraint communication_messages_status_check
    check (
      status in (
        'draft',
        'queued',
        'sending',
        'sent',
        'delivered',
        'bounced',
        'failed',
        'complained',
        'cancelled'
      )
    ),
  constraint communication_messages_provider_check
    check (provider in ('resend'))
);

create unique index if not exists communication_messages_provider_message_id_uidx
  on public.communication_messages (provider, provider_message_id)
  where provider_message_id is not null;

create table if not exists public.communication_recipients (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  campaign_id uuid not null references public.communication_campaigns(id) on delete restrict,
  message_id uuid null references public.communication_messages(id) on delete restrict,
  email_original text null,
  email_normalized text null,
  display_name text null,
  source_kind text not null,
  member_id bigint null references public.members(id) on delete set null,
  parent_id bigint null references public.parents(id) on delete set null,
  coach_id uuid null references public.coaches(id) on delete set null,
  group_id uuid null references public.groups(id) on delete set null,
  program_id uuid null references public.programs(id) on delete set null,
  related_member_ids bigint[] not null default '{}'::bigint[],
  skip_reason text null,
  created_at timestamptz not null default now(),
  constraint communication_recipients_source_kind_check
    check (
      source_kind in (
        'member',
        'parent',
        'coach',
        'group',
        'program',
        'individual'
      )
    ),
  constraint communication_recipients_skip_reason_check
    check (
      skip_reason is null
      or skip_reason in (
        'missing_email',
        'invalid_email',
        'duplicate',
        'suppressed',
        'preference'
      )
    )
);

create unique index if not exists communication_recipients_campaign_email_uidx
  on public.communication_recipients (campaign_id, email_normalized)
  where email_normalized is not null and skip_reason is null;

create table if not exists public.communication_delivery_events (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  message_id uuid not null references public.communication_messages(id) on delete restrict,
  provider text not null default 'resend',
  provider_event_id text not null,
  event_type text not null,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint communication_delivery_events_provider_check
    check (provider in ('resend')),
  constraint communication_delivery_events_event_type_check
    check (
      event_type in (
        'queued',
        'sending',
        'sent',
        'delivered',
        'bounced',
        'failed',
        'complained',
        'cancelled'
      )
    ),
  constraint communication_delivery_events_provider_event_unique
    unique (provider, provider_event_id)
);

create table if not exists public.communication_attachments (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  draft_id uuid null references public.communication_drafts(id) on delete cascade,
  message_id uuid null references public.communication_messages(id) on delete restrict,
  storage_path text not null,
  file_name text not null,
  mime_type text not null,
  byte_size integer not null,
  checksum_sha256 text null,
  created_by uuid null references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  retain_until timestamptz null,
  constraint communication_attachments_owner_check
    check (draft_id is not null or message_id is not null),
  constraint communication_attachments_byte_size_check
    check (byte_size > 0)
);

create table if not exists public.communication_suppressions (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  email_normalized text not null,
  reason text not null,
  category text null,
  source_message_id uuid null references public.communication_messages(id) on delete set null,
  created_by uuid null references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint communication_suppressions_reason_check
    check (reason in ('bounce', 'complaint', 'unsubscribe', 'preference')),
  constraint communication_suppressions_category_check
    check (
      category is null
      or category in ('operational', 'financial', 'marketing')
    ),
  constraint communication_suppressions_email_check
    check (private.is_valid_communication_email(email_normalized))
);

create unique index if not exists communication_suppressions_unique_idx
  on public.communication_suppressions (
    club_id,
    email_normalized,
    reason,
    coalesce(category, '')
  );

create table if not exists public.communication_preferences (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  email_normalized text not null,
  operational_allowed boolean not null default true,
  financial_allowed boolean not null default true,
  marketing_allowed boolean not null default false,
  updated_by uuid null references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint communication_preferences_email_check
    check (private.is_valid_communication_email(email_normalized)),
  constraint communication_preferences_unique
    unique (club_id, email_normalized)
);

create index if not exists communication_templates_club_id_idx
  on public.communication_templates (club_id, updated_at desc);
create index if not exists communication_drafts_club_id_idx
  on public.communication_drafts (club_id, updated_at desc);
create index if not exists communication_campaigns_club_id_idx
  on public.communication_campaigns (club_id, created_at desc);
create index if not exists communication_messages_club_id_idx
  on public.communication_messages (club_id, created_at desc);
create index if not exists communication_messages_campaign_id_idx
  on public.communication_messages (campaign_id);
create index if not exists communication_recipients_campaign_id_idx
  on public.communication_recipients (campaign_id);
create index if not exists communication_recipients_member_id_idx
  on public.communication_recipients (member_id);
create index if not exists communication_delivery_events_message_id_idx
  on public.communication_delivery_events (message_id, occurred_at);
create index if not exists communication_attachments_club_id_idx
  on public.communication_attachments (club_id);
create index if not exists communication_suppressions_club_email_idx
  on public.communication_suppressions (club_id, email_normalized);

create or replace function private.communication_assert_same_club(
  p_expected uuid,
  p_actual uuid
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_actual is distinct from p_expected then
    raise exception 'cross_club_reference';
  end if;
end;
$$;

create or replace function private.enforce_communication_draft_club()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_club uuid;
begin
  if new.template_id is not null then
    select t.club_id into v_club
    from public.communication_templates as t
    where t.id = new.template_id;
    perform private.communication_assert_same_club(new.club_id, v_club);
  end if;
  return new;
end;
$$;

create or replace function private.enforce_communication_campaign_club()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_club uuid;
begin
  if new.draft_id is not null then
    select d.club_id into v_club
    from public.communication_drafts as d
    where d.id = new.draft_id;
    perform private.communication_assert_same_club(new.club_id, v_club);
  end if;
  return new;
end;
$$;

create or replace function private.enforce_communication_message_club()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_club uuid;
begin
  select c.club_id into v_club
  from public.communication_campaigns as c
  where c.id = new.campaign_id;
  perform private.communication_assert_same_club(new.club_id, v_club);
  return new;
end;
$$;

create or replace function private.enforce_communication_recipient_club()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_club uuid;
begin
  select c.club_id into v_club
  from public.communication_campaigns as c
  where c.id = new.campaign_id;
  perform private.communication_assert_same_club(new.club_id, v_club);

  if new.message_id is not null then
    select m.club_id into v_club
    from public.communication_messages as m
    where m.id = new.message_id
      and m.campaign_id = new.campaign_id;
    if v_club is null then
      raise exception 'cross_campaign_reference';
    end if;
    perform private.communication_assert_same_club(new.club_id, v_club);
  end if;

  if tg_op = 'INSERT' then
    if exists (
      select 1
      from unnest(coalesce(new.related_member_ids, '{}'::bigint[])) as related(member_id)
      left join public.members as m
        on m.id = related.member_id
      where m.id is null
         or m.club_id is distinct from new.club_id
    ) then
      raise exception 'cross_club_reference';
    end if;
  else
    if exists (
      select 1
      from unnest(coalesce(new.related_member_ids, '{}'::bigint[])) as related(member_id)
      left join public.members as m
        on m.id = related.member_id
      where not (related.member_id = any (coalesce(old.related_member_ids, '{}'::bigint[])))
        and (
          m.id is null
          or m.club_id is distinct from new.club_id
        )
    ) then
      raise exception 'cross_club_reference';
    end if;
  end if;

  if new.member_id is not null then
    select m.club_id into v_club
    from public.members as m
    where m.id = new.member_id;
    perform private.communication_assert_same_club(new.club_id, v_club);
  end if;

  if new.parent_id is not null then
    select p.club_id into v_club
    from public.parents as p
    where p.id = new.parent_id;
    perform private.communication_assert_same_club(new.club_id, v_club);
  end if;

  if new.coach_id is not null then
    select c.club_id into v_club
    from public.coaches as c
    where c.id = new.coach_id;
    perform private.communication_assert_same_club(new.club_id, v_club);
  end if;

  if new.group_id is not null then
    select g.club_id into v_club
    from public.groups as g
    where g.id = new.group_id;
    perform private.communication_assert_same_club(new.club_id, v_club);
  end if;

  if new.program_id is not null then
    select p.club_id into v_club
    from public.programs as p
    where p.id = new.program_id;
    perform private.communication_assert_same_club(new.club_id, v_club);
  end if;

  return new;
end;
$$;

create or replace function private.enforce_communication_event_club()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_club uuid;
begin
  select m.club_id into v_club
  from public.communication_messages as m
  where m.id = new.message_id;
  perform private.communication_assert_same_club(new.club_id, v_club);
  return new;
end;
$$;

create or replace function private.enforce_communication_attachment_club()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_club uuid;
begin
  if new.draft_id is not null then
    select d.club_id into v_club
    from public.communication_drafts as d
    where d.id = new.draft_id;
    perform private.communication_assert_same_club(new.club_id, v_club);
  end if;
  if new.message_id is not null then
    select m.club_id into v_club
    from public.communication_messages as m
    where m.id = new.message_id;
    perform private.communication_assert_same_club(new.club_id, v_club);
  end if;
  return new;
end;
$$;

create or replace function private.enforce_communication_suppression_club()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_club uuid;
begin
  if new.source_message_id is not null then
    select m.club_id into v_club
    from public.communication_messages as m
    where m.id = new.source_message_id;
    perform private.communication_assert_same_club(new.club_id, v_club);
  end if;
  return new;
end;
$$;

create or replace function private.enforce_communication_message_integrity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.club_id is distinct from old.club_id
       or new.campaign_id is distinct from old.campaign_id
       or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at then
      raise exception 'immutable_message_identity';
    end if;

    if old.status is distinct from 'draft' and (
      new.snapshot_subject is distinct from old.snapshot_subject
      or new.snapshot_html is distinct from old.snapshot_html
      or new.snapshot_text is distinct from old.snapshot_text
      or new.from_display_name is distinct from old.from_display_name
      or new.from_address is distinct from old.from_address
      or new.reply_to_email is distinct from old.reply_to_email
      or new.category is distinct from old.category
    ) then
      raise exception 'immutable_sent_snapshot';
    end if;

    if new.status is distinct from old.status
       and not private.communication_status_can_transition(old.status, new.status) then
      raise exception 'invalid_status_transition';
    end if;
  end if;

  return new;
end;
$$;

create or replace function private.enforce_communication_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'append_only';
end;
$$;

create or replace function private.communication_campaign_is_locked(p_campaign_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.communication_messages as m
    where m.campaign_id = p_campaign_id
      and m.status is distinct from 'draft'
  );
$$;

create or replace function private.enforce_communication_recipient_mutable()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_campaign_id uuid;
  v_message_id uuid;
begin
  if tg_op = 'DELETE' then
    v_campaign_id := old.campaign_id;
    v_message_id := old.message_id;
  else
    v_campaign_id := new.campaign_id;
    v_message_id := new.message_id;
  end if;

  if private.communication_campaign_is_locked(v_campaign_id)
     or (
       v_message_id is not null
       and exists (
         select 1
         from public.communication_messages as m
         where m.id = v_message_id
           and m.status is distinct from 'draft'
       )
     ) then
    -- Allow referential cleanup after send, but keep the recorded audience immutable.
    if tg_op = 'UPDATE'
       and new.club_id is not distinct from old.club_id
       and new.campaign_id is not distinct from old.campaign_id
       and new.message_id is not distinct from old.message_id
       and new.email_original is not distinct from old.email_original
       and new.email_normalized is not distinct from old.email_normalized
       and new.display_name is not distinct from old.display_name
       and new.source_kind is not distinct from old.source_kind
       and new.skip_reason is not distinct from old.skip_reason
       and (new.member_id is not distinct from old.member_id or new.member_id is null)
       and (new.parent_id is not distinct from old.parent_id or new.parent_id is null)
       and (new.coach_id is not distinct from old.coach_id or new.coach_id is null)
       and (new.group_id is not distinct from old.group_id or new.group_id is null)
       and (new.program_id is not distinct from old.program_id or new.program_id is null)
       and new.related_member_ids <@ old.related_member_ids then
      return new;
    end if;

    raise exception 'recipients_locked';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

create or replace function private.refresh_communication_campaign_status(p_campaign_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_status text := 'draft';
  v_has_messages boolean := false;
  v_all_cancelled boolean := false;
  v_any_sending boolean := false;
  v_any_queued boolean := false;
  v_any_draft boolean := false;
  v_any_complained boolean := false;
  v_any_bounced boolean := false;
  v_any_failed boolean := false;
  v_all_delivered boolean := false;
  v_any_delivered boolean := false;
  v_any_sent boolean := false;
  v_any_progressed boolean := false;
  v_queued boolean := false;
begin
  select
    count(*) > 0,
    bool_and(m.status = 'cancelled')
  into
    v_has_messages,
    v_all_cancelled
  from public.communication_messages as m
  where m.campaign_id = p_campaign_id;

  select
    coalesce(bool_or(m.status = 'sending'), false),
    coalesce(bool_or(m.status = 'queued'), false),
    coalesce(bool_or(m.status = 'draft'), false),
    coalesce(bool_or(m.status = 'complained'), false),
    coalesce(bool_or(m.status = 'bounced'), false),
    coalesce(bool_or(m.status = 'failed'), false),
    coalesce(bool_and(m.status = 'delivered'), false),
    coalesce(bool_or(m.status = 'delivered'), false),
    coalesce(bool_or(m.status = 'sent'), false),
    coalesce(bool_or(m.status is distinct from 'draft'), false)
  into
    v_any_sending,
    v_any_queued,
    v_any_draft,
    v_any_complained,
    v_any_bounced,
    v_any_failed,
    v_all_delivered,
    v_any_delivered,
    v_any_sent,
    v_any_progressed
  from public.communication_messages as m
  where m.campaign_id = p_campaign_id
    and m.status is distinct from 'cancelled';

  select exists (
    select 1
    from public.communication_messages as m
    where m.campaign_id = p_campaign_id
      and (
        m.submitted_at is not null
        or m.status in ('queued', 'sending', 'sent', 'delivered', 'bounced', 'failed', 'complained')
      )
  )
    into v_queued;

  if not v_has_messages then
    v_status := 'draft';
  elsif v_all_cancelled then
    v_status := 'cancelled';
  elsif v_any_sending then
    v_status := 'sending';
  elsif v_any_queued then
    v_status := 'queued';
  elsif v_any_sent then
    v_status := 'sent';
  elsif not v_any_progressed then
    v_status := 'draft';
  elsif v_any_complained then
    v_status := 'complained';
  elsif v_any_bounced then
    v_status := 'bounced';
  elsif v_any_failed then
    v_status := 'failed';
  elsif v_all_delivered or v_any_delivered then
    v_status := 'delivered';
  elsif v_any_progressed then
    v_status := 'sent';
  end if;

  update public.communication_campaigns as c
    set status = v_status,
        queued_at = case
          when v_queued then coalesce(c.queued_at, now())
          else c.queued_at
        end,
        started_at = case
          when exists (
            select 1
            from public.communication_messages as m
            where m.campaign_id = p_campaign_id
              and (
                m.sent_at is not null
                or m.status in ('sending', 'sent', 'delivered', 'bounced', 'failed', 'complained')
              )
          )
            then coalesce(c.started_at, now())
          else c.started_at
        end,
        completed_at = case
          when v_has_messages
            and not v_any_draft
            and not v_any_queued
            and not v_any_sending
            and not exists (
              select 1
              from public.communication_messages as m
              where m.campaign_id = p_campaign_id
                and m.status = 'sent'
            )
            then coalesce(c.completed_at, now())
          else c.completed_at
        end
  where c.id = p_campaign_id;
end;
$$;

create or replace function private.apply_pending_communication_events(p_message_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
  v_event text;
  v_changed boolean := false;
begin
  loop
    select m.status
      into v_status
    from public.communication_messages as m
    where m.id = p_message_id;

    select e.event_type
      into v_event
    from public.communication_delivery_events as e
    where e.message_id = p_message_id
      and private.communication_status_can_transition(v_status, e.event_type)
    order by e.occurred_at, e.created_at, e.id
    limit 1;

    exit when v_event is null;

    update public.communication_messages
      set status = v_event,
          sent_at = case when v_event = 'sent' then coalesce(sent_at, now()) else sent_at end,
          delivered_at = case when v_event = 'delivered' then coalesce(delivered_at, now()) else delivered_at end
    where id = p_message_id;

    v_changed := true;
    v_event := null;
  end loop;

  perform private.refresh_communication_campaign_status(
    (select m.campaign_id from public.communication_messages as m where m.id = p_message_id)
  );

  return v_changed;
end;
$$;

drop trigger if exists communication_drafts_same_club on public.communication_drafts;
create trigger communication_drafts_same_club
before insert or update on public.communication_drafts
for each row execute function private.enforce_communication_draft_club();

drop trigger if exists communication_campaigns_same_club on public.communication_campaigns;
create trigger communication_campaigns_same_club
before insert or update on public.communication_campaigns
for each row execute function private.enforce_communication_campaign_club();

drop trigger if exists communication_messages_same_club on public.communication_messages;
create trigger communication_messages_same_club
before insert or update on public.communication_messages
for each row execute function private.enforce_communication_message_club();

drop trigger if exists communication_messages_integrity on public.communication_messages;
create trigger communication_messages_integrity
before update on public.communication_messages
for each row execute function private.enforce_communication_message_integrity();

drop trigger if exists communication_recipients_same_club on public.communication_recipients;
create trigger communication_recipients_same_club
before insert or update on public.communication_recipients
for each row execute function private.enforce_communication_recipient_club();

drop trigger if exists communication_recipients_mutable on public.communication_recipients;
create trigger communication_recipients_mutable
before insert or update or delete on public.communication_recipients
for each row execute function private.enforce_communication_recipient_mutable();

drop trigger if exists communication_delivery_events_same_club on public.communication_delivery_events;
create trigger communication_delivery_events_same_club
before insert on public.communication_delivery_events
for each row execute function private.enforce_communication_event_club();

drop trigger if exists communication_delivery_events_append_only on public.communication_delivery_events;
create trigger communication_delivery_events_append_only
before update or delete on public.communication_delivery_events
for each row execute function private.enforce_communication_append_only();

drop trigger if exists communication_attachments_same_club on public.communication_attachments;
create trigger communication_attachments_same_club
before insert or update on public.communication_attachments
for each row execute function private.enforce_communication_attachment_club();

drop trigger if exists communication_suppressions_same_club on public.communication_suppressions;
create trigger communication_suppressions_same_club
before insert or update on public.communication_suppressions
for each row execute function private.enforce_communication_suppression_club();

alter table public.communication_sender_settings enable row level security;
alter table public.communication_templates enable row level security;
alter table public.communication_drafts enable row level security;
alter table public.communication_campaigns enable row level security;
alter table public.communication_messages enable row level security;
alter table public.communication_recipients enable row level security;
alter table public.communication_delivery_events enable row level security;
alter table public.communication_attachments enable row level security;
alter table public.communication_suppressions enable row level security;
alter table public.communication_preferences enable row level security;

revoke all on table public.communication_sender_settings from public, anon, authenticated;
revoke all on table public.communication_templates from public, anon, authenticated;
revoke all on table public.communication_drafts from public, anon, authenticated;
revoke all on table public.communication_campaigns from public, anon, authenticated;
revoke all on table public.communication_messages from public, anon, authenticated;
revoke all on table public.communication_recipients from public, anon, authenticated;
revoke all on table public.communication_delivery_events from public, anon, authenticated;
revoke all on table public.communication_attachments from public, anon, authenticated;
revoke all on table public.communication_suppressions from public, anon, authenticated;
revoke all on table public.communication_preferences from public, anon, authenticated;

grant select on table public.communication_sender_settings to authenticated;
grant select on table public.communication_templates to authenticated;
grant select on table public.communication_drafts to authenticated;
grant select on table public.communication_campaigns to authenticated;
grant select on table public.communication_messages to authenticated;
grant select on table public.communication_recipients to authenticated;
grant select on table public.communication_delivery_events to authenticated;
grant select on table public.communication_attachments to authenticated;
grant select on table public.communication_suppressions to authenticated;
grant select on table public.communication_preferences to authenticated;

grant all on table public.communication_sender_settings to service_role;
grant all on table public.communication_templates to service_role;
grant all on table public.communication_drafts to service_role;
grant all on table public.communication_campaigns to service_role;
grant all on table public.communication_messages to service_role;
grant all on table public.communication_recipients to service_role;
grant all on table public.communication_delivery_events to service_role;
grant all on table public.communication_attachments to service_role;
grant all on table public.communication_suppressions to service_role;
grant all on table public.communication_preferences to service_role;

drop policy if exists communication_sender_settings_select_managers
  on public.communication_sender_settings;
create policy communication_sender_settings_select_managers
on public.communication_sender_settings
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists communication_templates_select_managers
  on public.communication_templates;
create policy communication_templates_select_managers
on public.communication_templates
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists communication_drafts_select_managers
  on public.communication_drafts;
create policy communication_drafts_select_managers
on public.communication_drafts
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists communication_campaigns_select_managers
  on public.communication_campaigns;
create policy communication_campaigns_select_managers
on public.communication_campaigns
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists communication_messages_select_managers
  on public.communication_messages;
create policy communication_messages_select_managers
on public.communication_messages
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists communication_recipients_select_managers
  on public.communication_recipients;
create policy communication_recipients_select_managers
on public.communication_recipients
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists communication_delivery_events_select_managers
  on public.communication_delivery_events;
create policy communication_delivery_events_select_managers
on public.communication_delivery_events
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists communication_attachments_select_managers
  on public.communication_attachments;
create policy communication_attachments_select_managers
on public.communication_attachments
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists communication_suppressions_select_managers
  on public.communication_suppressions;
create policy communication_suppressions_select_managers
on public.communication_suppressions
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists communication_preferences_select_managers
  on public.communication_preferences;
create policy communication_preferences_select_managers
on public.communication_preferences
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

create or replace function private.require_communication_manager()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated');
  end if;

  if not coalesce((select private.can_manage_club()), false) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  v_club := (select private.current_profile_club_id());
  if v_club is null then
    return jsonb_build_object('ok', false, 'code', 'no_club');
  end if;

  return jsonb_build_object('ok', true, 'club_id', v_club, 'user_id', v_uid);
end;
$$;

create or replace function public.get_communication_sender_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_gate jsonb;
  v_club uuid;
  v_settings public.communication_sender_settings%rowtype;
  v_candidate text;
  v_club_name text;
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  v_club := (v_gate->>'club_id')::uuid;

  select c.name, private.normalize_communication_email(c.sluzbeni_email)
    into v_club_name, v_candidate
  from public.club as c
  where c.id = v_club;

  select *
    into v_settings
  from public.communication_sender_settings as s
  where s.club_id = v_club;

  return jsonb_build_object(
    'ok', true,
    'display_name', coalesce(v_settings.display_name, v_club_name),
    'from_local_part', 'noreply',
    'reply_mode', coalesce(v_settings.reply_mode, 'reply_enabled'),
    'reply_to_email', v_settings.reply_to_email,
    'reply_to_confirmed', v_settings.reply_to_confirmed_at is not null,
    'reply_to_candidate', v_candidate,
    'branding_enabled', coalesce(v_settings.branding_enabled, true),
    'custom_sending_domain', v_settings.custom_sending_domain,
    'custom_sending_domain_status', coalesce(v_settings.custom_sending_domain_status, 'none'),
    'reply_ready',
      coalesce(v_settings.reply_mode, 'reply_enabled') = 'no_reply'
      or (
        v_settings.reply_to_confirmed_at is not null
        and private.is_valid_communication_email(v_settings.reply_to_email)
      )
  );
end;
$$;

create or replace function public.save_communication_sender_settings(
  p_display_name text,
  p_reply_mode text,
  p_reply_to_email text,
  p_confirm_reply_to boolean,
  p_branding_enabled boolean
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
  v_name text := btrim(coalesce(p_display_name, ''));
  v_mode text := lower(btrim(coalesce(p_reply_mode, '')));
  v_reply text := private.normalize_communication_email(p_reply_to_email);
  v_confirm boolean := coalesce(p_confirm_reply_to, false);
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  v_club := (v_gate->>'club_id')::uuid;
  v_uid := (v_gate->>'user_id')::uuid;

  if v_name = '' then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  if v_mode not in ('no_reply', 'reply_enabled') then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  if v_reply is not null and not private.is_valid_communication_email(v_reply) then
    return jsonb_build_object('ok', false, 'code', 'invalid_reply_to');
  end if;

  if v_mode = 'reply_enabled' and v_confirm and v_reply is null then
    return jsonb_build_object('ok', false, 'code', 'missing_reply_to');
  end if;

  insert into public.communication_sender_settings (
    club_id,
    display_name,
    from_local_part,
    reply_mode,
    reply_to_email,
    reply_to_confirmed_at,
    branding_enabled,
    updated_by,
    updated_at
  ) values (
    v_club,
    v_name,
    'noreply',
    v_mode,
    v_reply,
    case when v_confirm and v_reply is not null then now() else null end,
    coalesce(p_branding_enabled, true),
    v_uid,
    now()
  )
  on conflict (club_id) do update
    set display_name = excluded.display_name,
        reply_mode = excluded.reply_mode,
        reply_to_email = excluded.reply_to_email,
        reply_to_confirmed_at = case
          when v_confirm and excluded.reply_to_email is not null then now()
          when excluded.reply_to_email is not distinct from public.communication_sender_settings.reply_to_email
            then public.communication_sender_settings.reply_to_confirmed_at
          else null
        end,
        branding_enabled = excluded.branding_enabled,
        updated_by = excluded.updated_by,
        updated_at = now();

  return public.get_communication_sender_settings();
end;
$$;

create or replace function public.create_communication_template(
  p_name text,
  p_category text,
  p_subject text,
  p_html_body text,
  p_text_body text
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
  v_id uuid;
  v_category text := lower(btrim(coalesce(p_category, '')));
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  if v_category not in ('operational', 'financial', 'marketing') then
    return jsonb_build_object('ok', false, 'code', 'invalid_category');
  end if;

  if length(btrim(coalesce(p_name, ''))) = 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  v_club := (v_gate->>'club_id')::uuid;
  v_uid := (v_gate->>'user_id')::uuid;

  insert into public.communication_templates (
    club_id, name, category, subject, html_body, text_body, created_by, updated_by
  ) values (
    v_club,
    btrim(p_name),
    v_category,
    coalesce(p_subject, ''),
    coalesce(p_html_body, ''),
    coalesce(p_text_body, ''),
    v_uid,
    v_uid
  )
  returning id into v_id;

  return jsonb_build_object('ok', true, 'template_id', v_id);
end;
$$;

create or replace function public.create_communication_draft(
  p_category text,
  p_reply_mode text,
  p_subject text,
  p_html_body text,
  p_text_body text,
  p_template_id uuid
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
  v_id uuid;
  v_category text := lower(btrim(coalesce(p_category, '')));
  v_mode text := lower(btrim(coalesce(p_reply_mode, 'reply_enabled')));
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  if v_category not in ('operational', 'financial', 'marketing') then
    return jsonb_build_object('ok', false, 'code', 'invalid_category');
  end if;

  if v_mode not in ('no_reply', 'reply_enabled') then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  v_club := (v_gate->>'club_id')::uuid;
  v_uid := (v_gate->>'user_id')::uuid;

  insert into public.communication_drafts (
    club_id, template_id, category, reply_mode, subject, html_body, text_body, created_by, updated_by
  ) values (
    v_club,
    p_template_id,
    v_category,
    v_mode,
    coalesce(p_subject, ''),
    coalesce(p_html_body, ''),
    coalesce(p_text_body, ''),
    v_uid,
    v_uid
  )
  returning id into v_id;

  return jsonb_build_object('ok', true, 'draft_id', v_id);
end;
$$;

create or replace function public.create_communication_campaign(
  p_category text,
  p_reply_mode text,
  p_idempotency_key text,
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
  v_id uuid;
  v_category text := lower(btrim(coalesce(p_category, '')));
  v_mode text := lower(btrim(coalesce(p_reply_mode, 'reply_enabled')));
  v_key text := btrim(coalesce(p_idempotency_key, ''));
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  if v_category not in ('operational', 'financial', 'marketing') then
    return jsonb_build_object('ok', false, 'code', 'invalid_category');
  end if;

  if v_mode not in ('no_reply', 'reply_enabled') then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  if v_key = '' then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  v_club := (v_gate->>'club_id')::uuid;
  v_uid := (v_gate->>'user_id')::uuid;

  insert into public.communication_campaigns (
    club_id, draft_id, category, status, reply_mode, initiated_by, idempotency_key
  ) values (
    v_club, p_draft_id, v_category, 'draft', v_mode, v_uid, v_key
  )
  returning id into v_id;

  return jsonb_build_object('ok', true, 'campaign_id', v_id);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
end;
$$;

create or replace function public.create_communication_message(
  p_campaign_id uuid,
  p_subject text,
  p_html_body text,
  p_text_body text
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
  v_campaign public.communication_campaigns%rowtype;
  v_settings jsonb;
  v_id uuid;
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  v_club := (v_gate->>'club_id')::uuid;
  v_uid := (v_gate->>'user_id')::uuid;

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

  v_settings := public.get_communication_sender_settings();

  insert into public.communication_messages (
    club_id,
    campaign_id,
    status,
    category,
    snapshot_subject,
    snapshot_html,
    snapshot_text,
    from_display_name,
    from_address,
    reply_to_email,
    created_by
  ) values (
    v_club,
    v_campaign.id,
    'draft',
    v_campaign.category,
    coalesce(p_subject, ''),
    coalesce(p_html_body, ''),
    coalesce(p_text_body, ''),
    coalesce(v_settings->>'display_name', 'ABASA'),
    'noreply@abasa.invalid',
    case
      when v_campaign.reply_mode = 'reply_enabled'
        and coalesce((v_settings->>'reply_to_confirmed')::boolean, false)
        then v_settings->>'reply_to_email'
      else null
    end,
    v_uid
  )
  returning id into v_id;

  return jsonb_build_object('ok', true, 'message_id', v_id);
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
  v_email text := private.normalize_communication_email(p_email);
  v_skip text;
  v_id uuid;
  v_kind text := lower(btrim(coalesce(p_source_kind, '')));
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  v_club := (v_gate->>'club_id')::uuid;

  if v_kind not in ('member', 'parent', 'coach', 'group', 'program', 'individual') then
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

  if p_email is null or btrim(p_email) = '' then
    v_skip := 'missing_email';
    v_email := null;
  elsif not private.is_valid_communication_email(p_email) then
    v_skip := 'invalid_email';
    v_email := private.normalize_communication_email(p_email);
  elsif exists (
    select 1
    from public.communication_recipients as r
    where r.campaign_id = p_campaign_id
      and r.email_normalized = v_email
      and r.skip_reason is null
  ) then
    v_skip := 'duplicate';
  end if;

  insert into public.communication_recipients (
    club_id,
    campaign_id,
    message_id,
    email_original,
    email_normalized,
    display_name,
    source_kind,
    member_id,
    parent_id,
    coach_id,
    group_id,
    program_id,
    related_member_ids,
    skip_reason
  ) values (
    v_club,
    p_campaign_id,
    p_message_id,
    p_email,
    v_email,
    p_display_name,
    v_kind,
    p_member_id,
    p_parent_id,
    p_coach_id,
    p_group_id,
    p_program_id,
    coalesce(p_related_member_ids, '{}'::bigint[]),
    v_skip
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
  v_settings jsonb;
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  v_club := (v_gate->>'club_id')::uuid;

  select m.campaign_id
    into v_campaign_id
  from public.communication_messages as m
  where m.id = p_message_id;

  if v_campaign_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  perform 1
  from public.communication_campaigns as c
  where c.id = v_campaign_id
  for update;

  select *
    into v_message
  from public.communication_messages as m
  where m.id = p_message_id
  for update;

  if v_message.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_message.club_id is distinct from v_club then
    return jsonb_build_object('ok', false, 'code', 'cross_club');
  end if;

  if not private.communication_status_can_transition(v_message.status, v_next) then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition');
  end if;

  if v_next = 'queued' then
    v_settings := public.get_communication_sender_settings();
    if exists (
      select 1
      from public.communication_campaigns as c
      where c.id = v_message.campaign_id
        and c.reply_mode = 'reply_enabled'
    ) then
      if coalesce((v_settings->>'reply_to_confirmed')::boolean, false) is not true
         or not private.is_valid_communication_email(v_settings->>'reply_to_email') then
        return jsonb_build_object('ok', false, 'code', 'missing_reply_to');
      end if;

      update public.communication_messages
        set reply_to_email = v_settings->>'reply_to_email'
      where id = v_message.id
        and status = 'draft';
    else
      update public.communication_messages
        set reply_to_email = null
      where id = v_message.id
        and status = 'draft';
    end if;
  end if;

  -- E1 never performs live delivery. Provider acceptance is recorded only as sent.
  if v_next = 'delivered' and v_message.status is distinct from 'sent' then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition');
  end if;

  update public.communication_messages
    set status = v_next,
        submitted_at = case when v_next = 'queued' then now() else submitted_at end,
        sent_at = case when v_next = 'sent' then now() else sent_at end,
        delivered_at = case when v_next = 'delivered' then now() else delivered_at end
  where id = v_message.id;

  perform private.apply_pending_communication_events(v_message.id);
  perform private.refresh_communication_campaign_status(v_message.campaign_id);

  select m.status
    into v_next
  from public.communication_messages as m
  where m.id = v_message.id;

  return jsonb_build_object('ok', true, 'status', v_next);
end;
$$;

create or replace function public.record_communication_delivery_event(
  p_message_id uuid,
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
  v_campaign_id uuid;
  v_event text := lower(btrim(coalesce(p_event_type, '')));
  v_id uuid;
begin
  -- Delivery events are written by the trusted server path, not by club managers.
  if auth.uid() is not null then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  select m.campaign_id
    into v_campaign_id
  from public.communication_messages as m
  where m.id = p_message_id;

  if v_campaign_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  perform 1
  from public.communication_campaigns as c
  where c.id = v_campaign_id
  for update;

  select *
    into v_message
  from public.communication_messages as m
  where m.id = p_message_id
  for update;

  if v_message.id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_event not in (
    'queued', 'sending', 'sent', 'delivered', 'bounced', 'failed', 'complained', 'cancelled'
  ) then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  if length(btrim(coalesce(p_provider_event_id, ''))) = 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  insert into public.communication_delivery_events (
    club_id, message_id, provider, provider_event_id, event_type, occurred_at
  ) values (
    v_message.club_id,
    v_message.id,
    'resend',
    btrim(p_provider_event_id),
    v_event,
    coalesce(p_occurred_at, now())
  )
  returning id into v_id;

  return jsonb_build_object(
    'ok', true,
    'event_id', v_id,
    'status_changed', private.apply_pending_communication_events(v_message.id)
  );
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'duplicate_event');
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

revoke all on function private.normalize_communication_email(text) from public, anon;
revoke all on function private.is_valid_communication_email(text) from public, anon;
revoke all on function private.communication_status_can_transition(text, text) from public, anon;
revoke all on function private.refresh_communication_campaign_status(uuid) from public, anon, authenticated;
revoke all on function private.require_communication_manager() from public, anon, authenticated;
grant execute on function private.require_communication_manager() to service_role;

revoke all on function public.get_communication_sender_settings() from public, anon;
revoke all on function public.save_communication_sender_settings(text, text, text, boolean, boolean) from public, anon;
revoke all on function public.create_communication_template(text, text, text, text, text) from public, anon;
revoke all on function public.create_communication_draft(text, text, text, text, text, uuid) from public, anon;
revoke all on function public.create_communication_campaign(text, text, text, uuid) from public, anon;
revoke all on function public.create_communication_message(uuid, text, text, text) from public, anon;
revoke all on function public.add_communication_recipient(uuid, uuid, text, text, text, bigint, bigint, uuid, uuid, uuid, bigint[]) from public, anon;
revoke all on function public.transition_communication_message_status(uuid, text) from public, anon;
revoke all on function public.record_communication_delivery_event(uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.save_communication_preference(text, boolean, boolean, boolean) from public, anon;
revoke all on function public.add_communication_suppression(text, text, text, uuid) from public, anon;

grant execute on function public.get_communication_sender_settings() to authenticated, service_role;
grant execute on function public.save_communication_sender_settings(text, text, text, boolean, boolean) to authenticated, service_role;
grant execute on function public.create_communication_template(text, text, text, text, text) to authenticated, service_role;
grant execute on function public.create_communication_draft(text, text, text, text, text, uuid) to authenticated, service_role;
grant execute on function public.create_communication_campaign(text, text, text, uuid) to authenticated, service_role;
grant execute on function public.create_communication_message(uuid, text, text, text) to authenticated, service_role;
grant execute on function public.add_communication_recipient(uuid, uuid, text, text, text, bigint, bigint, uuid, uuid, uuid, bigint[]) to authenticated, service_role;
grant execute on function public.transition_communication_message_status(uuid, text) to authenticated, service_role;
grant execute on function public.record_communication_delivery_event(uuid, text, text, timestamptz) to service_role;
grant execute on function public.save_communication_preference(text, boolean, boolean, boolean) to authenticated, service_role;
grant execute on function public.add_communication_suppression(text, text, text, uuid) to authenticated, service_role;

commit;
